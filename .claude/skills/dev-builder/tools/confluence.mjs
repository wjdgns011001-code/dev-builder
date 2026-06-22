#!/usr/bin/env node
// confluence.mjs — dev-builder 산출물을 Confluence 페이지로 게시한다.
// 의존성 0 (Node 18+ 글로벌 fetch 사용). jira 스킬과 동일한 크리덴셜을 재사용한다.
//
// 사용법:
//   node confluence.mjs publish \
//     --personal <개인페이지ID> --project <프로젝트명> \
//     --title "01. 요구사항서" --file <경로.md> --map <맵파일.json>
//
//   node confluence.mjs ensure-project --personal <ID> --project <명> --map <맵파일>
//
// - 프로젝트 페이지(=디렉토리)를 개인 페이지 하위에 1회 생성하고, 그 아래 산출물 페이지를 생성/갱신.
// - 페이지 ID는 --map 파일에 기록해 멱등하게 재실행 가능.
// 결과: {pageId, url} JSON 을 stdout 으로 출력.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---------- 크리덴셜 ----------
function loadCreds() {
  const envSite = process.env.ATLASSIAN_SITE;
  const envEmail = process.env.ATLASSIAN_EMAIL;
  const envToken = process.env.ATLASSIAN_TOKEN;
  if (envSite && envEmail && envToken) return { site: envSite, email: envEmail, token: envToken };
  const p = path.join(os.homedir(), '.config', 'w-skill', 'jira.json');
  if (!fs.existsSync(p)) {
    throw new Error(`크리덴셜을 찾을 수 없습니다. jira 스킬 설정(${p})을 먼저 완료하거나 ATLASSIAN_* 환경변수를 설정하세요.`);
  }
  const j = JSON.parse(fs.readFileSync(p, 'utf8')).jira;
  return { site: j.site, email: j.email, token: j.token };
}

const { site: SITE, email: EMAIL, token: TOKEN } = loadCreds();
const AUTH = 'Basic ' + Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64');

// ---------- API ----------
async function api(method, apiPath, body) {
  const headers = { Authorization: AUTH, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(SITE + apiPath, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  if (!res.ok) throw new Error(`${method} ${apiPath} -> ${res.status}: ${text.slice(0, 400)}`);
  return json;
}

async function getSpaceKey(personalId) {
  const page = await api('GET', `/wiki/api/v2/pages/${personalId}`);
  const space = await api('GET', `/wiki/api/v2/spaces/${page.spaceId}`);
  return space.key;
}

async function findPage(spaceKey, title, parentId) {
  const q = encodeURIComponent(title);
  const r = await api('GET', `/wiki/rest/api/content?spaceKey=${spaceKey}&title=${q}&expand=version,ancestors&limit=100`);
  const results = r.results || [];
  if (!parentId) return results[0] || null;
  return results.find(p => (p.ancestors || []).some(a => String(a.id) === String(parentId))) || null;
}

async function createPage(spaceKey, title, parentId, storage) {
  return api('POST', '/wiki/rest/api/content', {
    type: 'page', title, space: { key: spaceKey },
    ancestors: parentId ? [{ id: String(parentId) }] : undefined,
    body: { storage: { value: storage, representation: 'storage' } },
  });
}

async function updatePage(page, storage) {
  return api('PUT', `/wiki/rest/api/content/${page.id}`, {
    id: String(page.id), type: 'page', title: page.title,
    version: { number: page.version.number + 1 },
    body: { storage: { value: storage, representation: 'storage' } },
  });
}

async function ensurePage(spaceKey, title, parentId, storage, knownId) {
  let page = null;
  if (knownId) {
    try { page = await api('GET', `/wiki/rest/api/content/${knownId}?expand=version`); } catch { page = null; }
  }
  if (!page) page = await findPage(spaceKey, title, parentId);
  if (page) { await updatePage(page, storage); return page.id; }
  const created = await createPage(spaceKey, title, parentId, storage);
  return created.id;
}

// ---------- Markdown -> Confluence storage ----------
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function inline(text) {
  return text.split(/(`[^`]+`)/g).map(p => {
    if (/^`[^`]+`$/.test(p)) return '<code>' + esc(p.slice(1, -1)) + '</code>';
    let t = esc(p);
    t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, txt, url) => `<a href="${url}">${txt}</a>`);
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
    return t;
  }).join('');
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
}

function codeMacro(lang, code) {
  const langAttr = lang ? `<ac:parameter ac:name="language">${lang}</ac:parameter>` : '';
  const safe = code.replace(/]]>/g, ']]&gt;');
  return `<ac:structured-macro ac:name="code" ac:schema-version="1">${langAttr}<ac:plain-text-body><![CDATA[${safe}]]></ac:plain-text-body></ac:structured-macro>`;
}

function indentOf(l) { return (l.match(/^(\s*)/)[1] || '').length; }

let TASK_ID = 0; // mdToStorage 호출마다 0으로 리셋. Confluence task-id 유니크 용도.

function parseList(lines, start) {
  const base = indentOf(lines[start]);
  // GFM 체크박스 리스트 -> Confluence 네이티브 task-list (체크박스)
  const taskMode = /^\s*[-*+]\s+\[[ xX]\]\s/.test(lines[start]);
  if (taskMode) {
    let i = start, html = '<ac:task-list>';
    while (i < lines.length) {
      const l = lines[i];
      if (/^\s*$/.test(l)) { i++; continue; }
      if (indentOf(l) < base) break;
      const m = l.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
      if (!m) break;
      const status = /[xX]/.test(m[1]) ? 'complete' : 'incomplete';
      html += `<ac:task><ac:task-id>${++TASK_ID}</ac:task-id><ac:task-status>${status}</ac:task-status><ac:task-body><span>${inline(m[2])}</span></ac:task-body></ac:task>`;
      i++;
    }
    return [html + '</ac:task-list>', i];
  }
  const ordered = /^\s*\d+\.\s/.test(lines[start]);
  let i = start, html = ordered ? '<ol>' : '<ul>';
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { i++; continue; }
    const ind = indentOf(l);
    const m = l.match(/^\s*([-*+]|\d+\.)\s+(.*)$/);
    if (!m || ind < base) break;
    if (ind > base) { const [sub, ni] = parseList(lines, i); html = html.replace(/<\/li>$/, '') + sub + '</li>'; i = ni; continue; }
    html += '<li>' + inline(m[2]) + '</li>';
    i++;
  }
  html += ordered ? '</ol>' : '</ul>';
  return [html, i];
}

function mdToStorage(md) {
  TASK_ID = 0;
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let i = 0; const out = [];
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      out.push(codeMacro(fence[1] || '', buf.join('\n')));
      continue;
    }
    if (/^\s*$/.test(line)) { i++; continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const lvl = Math.min(h[1].length, 6); out.push(`<h${lvl}>${inline(h[2].trim())}</h${lvl}>`); i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { out.push('<hr/>'); i++; continue; }
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const header = splitRow(line); i += 2; const rows = [];
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
      let t = '<table><tbody><tr>' + header.map(c => `<th>${inline(c)}</th>`).join('') + '</tr>';
      for (const r of rows) t += '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>';
      out.push(t + '</tbody></table>');
      continue;
    }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      out.push('<blockquote><p>' + inline(buf.join(' ')) + '</p></blockquote>');
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) { const [html, ni] = parseList(lines, i); out.push(html); i = ni; continue; }
    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^#{1,6}\s/.test(lines[i]) && !/^```/.test(lines[i]) &&
           !/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) && !/^\s*>/.test(lines[i]) &&
           !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-'))) {
      buf.push(lines[i]); i++;
    }
    out.push('<p>' + inline(buf.join(' ')) + '</p>');
  }
  return out.join('\n');
}

function projectIntroStorage(project) {
  return `<p><strong>${esc(project)}</strong> — dev-builder 플랫폼 산출물. 아래 자식 페이지에서 단계별 산출물을 확인하세요.</p>` +
    `<ac:structured-macro ac:name="children" ac:schema-version="2"/>`;
}

// ---------- args ----------
function parseArgs() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'publish';
  const a = {};
  for (let k = (cmd === argv[0] ? 1 : 0); k < argv.length; k++) {
    if (argv[k].startsWith('--')) {
      const key = argv[k].slice(2);
      const next = argv[k + 1];
      a[key] = (next && !next.startsWith('--')) ? argv[++k] : true;
    }
  }
  return { cmd, a };
}

function loadMap(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return { spaceKey: null, projectPageId: null, pages: {} }; } }
function saveMap(f, m) { fs.writeFileSync(f, JSON.stringify(m, null, 2) + '\n', 'utf8'); }

async function renamePage(pageId, newTitle) {
  const page = await api('GET', `/wiki/rest/api/content/${pageId}?expand=version,body.storage`);
  return api('PUT', `/wiki/rest/api/content/${pageId}`, {
    id: String(pageId), type: 'page', title: newTitle,
    version: { number: page.version.number + 1 },
    body: { storage: { value: page.body.storage.value, representation: 'storage' } },
  });
}

// ---------- main ----------
async function main() {
  const { cmd, a } = parseArgs();

  // rename: 페이지 제목만 변경 (--page <id> --title <새제목>) — personal/project 불필요
  if (cmd === 'rename') {
    if (!a.page || !a.title) throw new Error('rename 은 --page <ID> --title <새제목> 이 필요합니다.');
    await renamePage(a.page, a.title);
    console.log(JSON.stringify({ pageId: String(a.page), title: a.title, renamed: true }));
    return;
  }

  if (!a.personal) throw new Error('--personal <개인페이지ID> 가 필요합니다.');
  if (!a.project) throw new Error('--project <프로젝트명> 이 필요합니다.');
  if (!a.map) throw new Error('--map <맵파일경로> 가 필요합니다.');

  const map = loadMap(a.map);
  if (!map.spaceKey) map.spaceKey = await getSpaceKey(a.personal);

  // 프로젝트(디렉토리) 페이지 보장
  if (!map.projectPageId) {
    map.projectPageId = await ensurePage(map.spaceKey, a.project, a.personal, projectIntroStorage(a.project), null);
  } else {
    // 인트로 갱신(자식 매크로 유지)
    try { await ensurePage(map.spaceKey, a.project, a.personal, projectIntroStorage(a.project), map.projectPageId); } catch { /* ignore */ }
  }

  if (cmd === 'ensure-project') {
    saveMap(a.map, map);
    console.log(JSON.stringify({ projectPageId: map.projectPageId, url: `${SITE}/wiki/spaces/${map.spaceKey}/pages/${map.projectPageId}` }));
    return;
  }

  // publish 산출물 페이지
  if (!a.title) throw new Error('--title <페이지제목> 이 필요합니다.');
  if (!a.file) throw new Error('--file <md경로> 가 필요합니다.');
  const md = fs.readFileSync(a.file, 'utf8');
  const storage = mdToStorage(md);
  map.pages = map.pages || {};
  const pageId = await ensurePage(map.spaceKey, a.title, map.projectPageId, storage, map.pages[a.title]);
  map.pages[a.title] = pageId;
  saveMap(a.map, map);
  console.log(JSON.stringify({ pageId, title: a.title, url: `${SITE}/wiki/spaces/${map.spaceKey}/pages/${pageId}` }));
}

main().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
