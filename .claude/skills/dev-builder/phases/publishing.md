# 산출물 Confluence 게시 (Publishing)

각 단계 산출물을 승인 후 **Confluence 자식 페이지로 자동 게시**한다. 설정은 [config.json](../config.json)의 `confluence` 블록을 따른다.

## 페이지 계층

```
개인 페이지 (config.confluence.personalPageId)
└─ <프로젝트명>            ← 프로젝트(디렉토리) 페이지, 자식 목록 매크로 포함
   ├─ 01. 요구사항서
   ├─ 02. 기능 명세서       ← Jira 이슈 링크 삽입(4단계 이후)
   ├─ 03. 설계서
   ├─ 04. 작업 분해
   ├─ 06. 검증·평가
   └─ 07. 최종 인도
```

산출물당 1 페이지. 페이지 ID 매핑은 `projects/<프로젝트명>/.confluence-map.json`에 저장되어 재실행 시 **갱신(멱등)** 된다.

## 게시 명령

```bash
node .claude/skills/dev-builder/tools/confluence.mjs publish \
  --personal <config.confluence.personalPageId> \
  --project <프로젝트명> \
  --title "01. 요구사항서" \
  --file projects/<프로젝트명>/01-requirements.md \
  --map projects/<프로젝트명>/.confluence-map.json
```

- 출력: `{pageId, title, url}` — 사용자에게 URL을 보고한다.
- 프로젝트 페이지가 없으면 자동 생성된다.
- 크리덴셜: `~/.config/w-skill/jira.json`(jira 스킬) 재사용. 없으면 `ATLASSIAN_SITE/EMAIL/TOKEN` 환경변수.

## 게이트 연동

각 단계 공통 루틴의 ⑥ 게이트에서, 사용자 승인 직후:
1. 해당 산출물을 위 명령으로 게시한다.
2. 게시 URL을 STATE.md와 사용자 보고에 남긴다.

게시는 실패해도 로컬 산출물·파이프라인 진행을 막지 않는다(게시 실패 시 사유를 보고하고 계속).

## 제목 규칙 (단계 → 페이지 제목)

| 단계 | 페이지 제목 |
|------|-------------|
| 1 | 01. 요구사항서 |
| 2 | 02. 기능 명세서 |
| 3 | 03. 설계서 |
| 4 | 04. 작업 분해 |
| 6 | 06. 검증·평가 |
| 7 | 07. 최종 인도 |

## Jira 링크 (2단계 기능 명세 ↔ 4단계 작업분해)

- 4단계에서 작업(T-n)별 Jira 이슈를 생성하면, 그 이슈 키를 **기능 명세서의 각 기능 항목**에 링크로 추가하고 02 페이지를 다시 게시한다.
- 기능 명세 마크다운에 `[PROJ-123](https://wisenut.atlassian.net/browse/PROJ-123)` 형태로 넣으면 변환기가 링크로 렌더링한다.
- Jira 이슈 **생성**은 쓰기 권한이 필요하므로, 프로젝트 키·이슈 타입을 사용자에게 확인한 뒤 수행한다(config.jira 참고).
