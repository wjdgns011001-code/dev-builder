---
name: dev-builder
description: 사용자가 만들고 싶은 프로그램을 단계별 재질의를 통해 개발하는 플랫폼. "~을 만들고 싶어", "~프로그램 개발해줘", "앱 만들어줘" 같은 요청에 사용. 요구사항서·기능명세서·설계서 등 산출물을 단계마다 생성하고, 평가 루브릭으로 부족한 점을 채운 뒤 사용자 승인을 거쳐 다음 단계로 진행하여 최종 결과물까지 완성한다.
---

# Dev Builder — 단계별 개발 플랫폼

사용자의 막연한 아이디어를 **재질의(clarification)** → **산출물 생성** → **자가 평가** → **보완** → **사용자 승인(gate)** 의 반복으로 실제 동작하는 프로그램까지 끌어올리는 오케스트레이터다.

## 핵심 원칙

1. **한 번에 한 단계씩.** 현재 단계의 산출물이 평가를 통과하고 사용자 승인을 받기 전에는 다음 단계로 넘어가지 않는다.
2. **재질의 우선.** 추측하지 말고 모르는 것은 물어본다. 단, 한 번에 핵심 질문 2~4개로 묶어 질문하고, 합리적 기본값이 있으면 "이렇게 가정했습니다"라고 명시한 뒤 진행한다.
3. **모든 단계는 산출물을 남긴다.** 산출물은 `projects/<프로젝트명>/` 아래 마크다운으로 저장하고, 승인 시 Confluence 자식 페이지로 게시한다([phases/publishing.md](phases/publishing.md)).
4. **생성하면 평가한다.** 산출물을 만든 직후 [rubric.md](rubric.md) 기준으로 스스로 채점하고, 미달 항목을 보완한 뒤 사용자에게 보여준다.
5. **상태를 추적한다.** 매 단계 종료 시 `projects/<프로젝트명>/STATE.md`를 갱신해 현재 단계·결정사항·미해결 질문을 기록한다.

## 진행 단계 (Pipeline)

| 단계 | 이름 | 산출물 | 가이드 |
|------|------|--------|--------|
| 0 | 착수 (Intake) | `STATE.md` 생성, 프로젝트 폴더 | 아래 "시작하기" |
| 1 | 요구사항 정의 | `01-requirements.md` | [phases/01-requirements.md](phases/01-requirements.md) |
| 2 | 기능 명세 | `02-functional-spec.md` | [phases/02-spec.md](phases/02-spec.md) |
| 3 | 설계 | `03-design.md` | [phases/03-design.md](phases/03-design.md) |
| 4 | 작업 분해 | `04-tasks.md` | [phases/04-tasks.md](phases/04-tasks.md) |
| 5 | 구현 | 실제 코드 + `05-build-log.md` | [phases/05-implementation.md](phases/05-implementation.md) |
| 6 | 검증·평가 | `06-evaluation.md` | [phases/06-evaluation.md](phases/06-evaluation.md) |
| 7 | 최종 인도 | `07-delivery.md` (README·사용법) | [phases/07-delivery.md](phases/07-delivery.md) |

## 시작하기

사용자가 만들고 싶은 것을 말하면:

1. **프로젝트 식별** — 짧은 영문 kebab-case 이름을 정한다(예: `todo-app`). 모호하면 사용자에게 확인한다.
2. **작업공간 생성** — `projects/<프로젝트명>/` 폴더와 `STATE.md`를 만든다. STATE 양식은 [templates/STATE.md](templates/STATE.md) 참고.
3. **이미 진행 중인 프로젝트인지 확인** — 해당 폴더에 `STATE.md`가 있으면 현재 단계를 읽고 그 지점부터 이어간다.
4. **1단계(요구사항 정의)로 진입** — [phases/01-requirements.md](phases/01-requirements.md)의 절차를 따른다.

## 각 단계 공통 루틴

모든 단계에서 아래 루틴을 동일하게 반복한다:

```
① 재질의   : 이 단계에 필요한 정보를 묻는다 (없으면 가정 명시)
② 작성     : 해당 단계 템플릿으로 산출물을 작성/갱신한다
③ 자가평가 : rubric.md 기준으로 채점, 미달 항목 목록화
④ 보완     : 미달 항목을 채워 산출물을 갱신한다
⑤ 요약보고 : 산출물 핵심 + 평가 점수 + 남은 가정/리스크를 사용자에게 보고
⑥ 게이트   : 사용자 승인을 받으면 → Confluence 게시 → STATE.md 갱신 → 다음 단계
```

승인 직후 게시는 [phases/publishing.md](phases/publishing.md)의 명령을 따른다. 게시 URL은 STATE.md와 보고에 남긴다.

## 산출물 위치 규칙

```
projects/
  <프로젝트명>/
    STATE.md                 # 진행 상태 (항상 최신 유지)
    01-requirements.md
    02-functional-spec.md
    03-design.md
    04-tasks.md
    05-build-log.md
    06-evaluation.md
    07-delivery.md
    .confluence-map.json     # 산출물 ↔ Confluence 페이지 ID 매핑
    src/                     # 실제 구현 코드
```

## Confluence·Jira 연동

- 산출물은 승인 시 Confluence에 자동 게시된다. 설정은 [config.json](config.json), 절차는 [phases/publishing.md](phases/publishing.md).
- 게시 도구: `tools/confluence.mjs` (의존성 0, markdown→storage 변환, 멱등 갱신).
- 4단계에서 작업별 Jira 이슈를 생성해 기능 명세 페이지에 링크할 수 있다(쓰기 권한 필요, 사용자 확인 후).

## 평가·보완

산출물 채점 기준과 보완 방법은 [rubric.md](rubric.md)에 정의되어 있다. "평가만 다시 해줘", "부족한 점 채워줘" 요청 시 현재 단계 산출물에 대해 ③~④를 다시 수행한다.
