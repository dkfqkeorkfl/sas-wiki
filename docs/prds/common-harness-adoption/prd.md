# sas-devc 공용 하네스 적용 (common-harness-adoption)

## Problem Statement

sas-wiki 는 엄격한 TypeScript 와 정본·보조 린트까지 갖췄지만(직전 PRD `ts-strict-lint-migration`), 이름·경로·주석·억제 승인 같은 규칙은 아직 sas-devc 공용 하네스(`@sas/eslint-plugin-common-ts`)로 집행되지 않는다. 시크릿·미사용 코드·중복 검사(secretlint·knip·jscpd)는 설치만 돼 있고 어떤 게이트에도 연결되지 않았다. 그대로 두면 규칙 위반과 근거 없는 억제가 계속 쌓이고, sas-devc 를 쓰는 다른 프로젝트와 규칙·도구 버전이 어긋난다.

## Evidence

- 직전 PRD 는 공용 하네스 결함(#44 오탐 등) 때문에 공용 ESLint 조각을 커밋 `ba25a07` 에서 빼고 이 PRD 로 넘겼다. 그 뒤 sas-devc main 이 #44·#58·#62·#64 등을 닫았다(2026-11-17 `c0a6e91`).
- 2026-11-17 설치 직후 실측: 공용 규칙을 켜지 않은 상태에서 typecheck·lint 통과, `pnpm test` 111파일 1,449건, `test:harness` 36파일 307건 통과. 지난 측정에서 공용 규칙을 켜면 주석·제목 위반이 235/36건이었다(재측정 필요).
- secretlint 13.0.7·knip 6.43.0·jscpd 5.4.2 는 devDependencies 에만 있고 설정·스크립트·훅·CI 단계가 없다(research.md 4.1).
- 공용 `common-ts copy run` 은 서브모듈 `sas-devc` 때문에 exit 2 로 멈춘다(실측, research.md 첫머리 후속 확인).

## Proposed Solution

sas-devc main 을 설치 기준으로 삼아(서브모듈 `c0a6e91`, `install.sh typescript` 배치본) 공용 ESLint 설정 팩토리와 승인 파일·집행 테스트를 이 저장소에 연결하고, 공용 규칙 위반을 해소한 뒤 secretlint·knip·jscpd 를 훅과 CI 에 단계적으로 올린다. 공용 하네스는 결함이 있어도 적용하고 결함은 상류 이슈로 보고한다. 설정의 기준점은 sas-devc(훅·린트·도구 설정)와 sas-memo(CI)다. 자체 규칙을 새로 만들기보다 공용 하네스를 쓰는 것이 sas-devc 소비 프로젝트 사이의 규칙 일치와 유지 비용 면에서 낫다.

## Key Hypothesis

We believe 공용 하네스 집행과 시크릿·미사용·중복 게이트 will 규칙 위반과 근거 없는 억제가 커밋·푸시 단계에서 막히게 할 것이다 for 이 저장소에서 일하는 사용자와 코딩 에이전트.
We'll know we're right when 공용 규칙을 켠 상태에서 lint·공용 check·집행 테스트가 0 위반으로 통과하고, knip·jscpd 가 error 모드로 pre-push·CI 에 들어가며, 기존 테스트 전량과 `cache/*.json` 산출물이 그대로일 때.

## What We're NOT Building

- 기능 변경, `cache/*.json` 산출물 형식 변경 — 이 PRD 는 품질 장치만 바꾼다.
- `.claude/`·`.devcontainer/`·`.codex/` 의 내용 수정 — sas-devc 설치로 받는 상류 자산이며, 받은 것은 별도 chore 커밋으로만 남긴다.
- sas-webfront 대응과 PR 생성 — sas-webfront 를 맞춘 뒤 사용자가 정한다.
- 뮤테이션 실행 — PR 직전에만 한다.
- 억제 승인 절차 문서(R6 문서화) — 공용 하네스가 억제를 막는다. 막힐 때의 공용 메시지는 승인 절차를 안내하지 않지만(Phase 5 실측) 저장소에 따로 적지 않고 상류 개선을 기다린다(sas-devc #75, 사용자 2026-11-18 재확인, Decisions Log).
- sas-devc 에만 있는 새 ESLint 플러그인(n·promise·jsonc 등)·stylelint·stryker 도입 — 범위 밖 후보.

## Success Metrics

| Metric         | Target                                                                     | How Measured                                                  |
| -------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 공용 규칙 위반 | 0 (`eslint . --max-warnings=0` 공용 조각 포함)                             | `pnpm run lint`                                               |
| 공용 CLI check | 사용하는 check 전부 exit 0                                                 | `common-ts <명령> check` (aliases, rule-decisions, grants 등) |
| 기존 테스트    | 전량 통과, 건수 감소 없음(기준 1,449 / 307)                                | `pnpm test`, `pnpm run test:harness`                          |
| 산출물 동일성  | `cache/*.json` 동일(가변 필드 제외)                                        | 전후 빌드 비교                                                |
| coverage       | 하한 86/76/92/89 유지                                                      | `pnpm run test:coverage`                                      |
| 게이트         | secretlint pre-commit·CI, knip·jscpd error 모드로 pre-push·CI, 시크릿 0 건 | 훅·CI 실행 결과                                               |
| 타입·서식      | tsc 0, prettier 0                                                          | `pnpm run typecheck`, `pnpm run format:check`                 |

## Open Questions

- [x] prettier-ignore 정책(U14): 금지(공용 comment-restrictions 로 강제)인가, 승인 대상처럼 운영하는가 — 금지로 결정(사용자 2026-11-18), Phase 4 에서 215줄 제거·금지 패턴 적용.
- [ ] `lint:strict`(`import-x/no-cycle`) CI 도입 여부(U11) — Phase 6 에서 측정 뒤 결정. 집행 테스트는 `harness-enforce` project 로 `test:coverage` 에 포함되어 별도 CI 단계를 두지 않는다(Phase 5). diff-cover·`pnpm audit`(#2 때문에 비차단만 가능)은 범위 밖 후보.
- [ ] `copy run` 의 서브모듈 거부가 상류에서 언제 풀리는가 — 다른 소비 프로젝트가 sas-devc #65 로 등록했고(2026-11-17), 이 저장소는 내용을 검토해 같은 재현 사례를 댓글로 보탰다. Phase 7 에서 상류 상태를 보고 대체 여부를 정한다.
- [x] `no-unapproved-suppressions` 의 메시지가 고정이라 "사용자 승인 뒤 등록" 안내가 충분한가 — 부족하다(Phase 5 실측: "This suppression form is forbidden or unknown." 등 세 문장이 승인 ID 문법·승인표·절차를 말하지 않는다). sas-devc #75(enhancement)로 등록했다(사용자 지시 2026-11-18).
- [ ] Windows 호스트에서 pnpm 12·Vitest 5·공용 하네스가 동작하는가 — Phase 7 에서 사용자에게 한 번에 요청.
- [ ] `engines.node >=24.15.0` 이 Vitest 5.0.5 가 거부하는 Node 25 를 허용한다 — sas-devc 와 같은 값을 유지하고(사용자 결정 2026-11-17) sas-devc #70 으로 보고했다. 상류가 바꾸면 재설치 때 함께 맞춘다.
- [ ] Vitest 5.1.0(5.0.5 의 fsModuleCache 동시 삭제 경쟁 `ENOTEMPTY` 수정)·secretlint 14(preset-recommend 내장, 13.x preset 은 deprecated) 전환 — sas-devc 와 함께 올린다. 간헐 실패가 `ENOTEMPTY` 로 관측되면 우선순위를 올린다.

---

## Users & Context

**Primary User**

- **Who**: 이 저장소를 유지하는 1인 개발자와, 그 지시로 코드를 쓰는 코딩 에이전트(Claude Code·Codex).
- **Current behavior**: 공용 규칙 대신 개별 린트 설정과 계약 테스트로 품질을 지키고, 시크릿·미사용·중복 검사는 하지 않는다.
- **Trigger**: sas-devc 공용 하네스의 결함이 상류에서 해소됐고(#44 등), 공용 규칙 적용을 다음 PRD 로 미뤄 둔 상태다.
- **Success state**: 에이전트가 규칙을 어기거나 억제를 쓰면 훅·린트가 막고 안내하며, 사용자는 승인표로만 예외를 연다.

**Job to Be Done**
When 에이전트가 코드를 바꿀 때, I want to 공용 규칙과 게이트가 위반을 자동으로 막고 예외는 승인으로만 열리게, so I can 규칙 감시를 사람이 하지 않고 sas-devc 소비 프로젝트들과 같은 기준을 쓸 수 있다.

**Non-Users**
sas-webfront 등 이 위키를 소비하는 쪽 — 산출물 형식이 바뀌지 않으므로 영향이 없다.

---

## Solution Detail

### Core Capabilities (MoSCoW)

| Priority | Capability                                                                        | Rationale                                                         |
| -------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Must     | R1 버전 통일(pnpm 12 완료, Vitest 5.0.5, 공용 도구 하한 정렬)                     | 공용 하네스가 sas-devc 의 pnpm 이상을 요구하고 도구 기준을 맞춘다 |
| Must     | R2 sas-devc `c0a6e91` 설치본과 서브모듈 고정(완료)                                | 공용 하네스의 기준 리비전                                         |
| Must     | R3 공용 ESLint 설정 팩토리 재적용(새 API)                                         | 이름·경로·주석·Vitest·억제 규칙 집행                              |
| Must     | R4 `harness/enforce/` 승인 파일과 집행 테스트·수집                                | 공용 check 와 파일 간 대조 규칙 집행                              |
| Must     | R5 공용 규칙 위반 해소                                                            | 0 위반이어야 게이트를 켤 수 있다                                  |
| Must     | R6 억제 예외 원장 = 공용 grants(`inline.grants.json`), pre-commit·CI 검사         | 억제를 승인표 한곳으로 모은다                                     |
| Must     | R7 secretlint·knip·jscpd 게이트                                                   | 직전 PRD 에서 미룬 검사                                           |
| Must     | R9 공용 결함은 결함이 있어도 적용하고 상류 이슈로 보고                            | 사용자 방침                                                       |
| Must     | R10 마무리: 커밋 품질 훅 복구 확인, Windows 호스트 검증                           | 직전 PRD 에서 미룬 항목                                           |
| Must     | R11 동일성·안전망(기능 불변, 산출물 동일, 테스트 전량 통과)                       | 품질 장치만 바꾼다                                                |
| Should   | R8 테스트 래퍼(`testSandbox`)를 공용 `copy run` 으로 대체                         | 서브모듈 때문에 막혀 마지막 phase 로 미룸                         |
| Won't    | 억제 절차 별도 문서, sas-devc 전용 플러그인·stylelint·stryker 도입, 뮤테이션 실행 | Decisions Log·What We're NOT Building                             |

### MVP Scope

공용 ESLint 조각과 승인 파일이 켜진 상태에서 lint·공용 check·기존 테스트가 통과하는 것(Phase 1~4). 게이트 승격과 래퍼 대체는 그 위에 쌓는다.

### User Flow

에이전트가 코드를 고친다 → pre-commit(doc id, lint-staged: ESLint·Prettier·secretlint, grants pre-commit 검사)이 위반·억제를 막고 안내한다 → 억제가 필요하면 에이전트가 사용자에게 승인 등록을 요청한다 → pre-push(typecheck·lint·format·knip·jscpd·secretlint·test, v9fs 면 임시 클론)와 CI 가 최종 판정한다.

---

## Technical Approach

**Feasibility**: HIGH — 설치·버전(pnpm 12)·기준선이 이미 통과했고, 공용 API 변경점이 확인됐다(research.md 2.5).

**Architecture Notes**

- 연결 방식: installer 배치(`install.sh typescript` → `harness/common-ts`, `"file:harness/common-ts"`) + 서브모듈 `sas-devc` 로 리비전 기록. 서브모듈은 유지한다(Decisions Log).
- 공용 API 변경 대응: `createRepositoryScanConfig` 삭제, `createNamingConfig` 에 `folderFilenameCase`·`filenameTokens` 필수, 테스트 이름 옵션 제거(토큰 표로 표현), `explicit-rules.json` 의 `scope` 필드 제거. `commonPolicyConfig` 는 7857fd8 의 우리 배열 이름이다.
- 승인 파일 컨벤션: `harness/enforce/` 최상위. `<기능>.json`(프로젝트 소유), `<기능>.project.json`(공용 기본에 병합), `<이름>.grants.json`(억제 승인표). `.local.*` 는 쓰지 않는다(sas-devc 에서 개인용·미추적 의미). 대체형 목록 restricted-messages 는 공용 기본의 상위집합이어야 한다(explicit-rules 는 파일 없이 공용 기본을 쓴다, Phase 3 결정). 형식은 주석 없는 JSON·Prettier 서식, 첫 키 `$schema`(설치본 `dist/schemas/...`). 커스텀 계약 테스트로 파일 이름 문법, `.local.` 금지, `$schema` 실재·이름 일치, restricted-messages 상위집합 여부를 고정한다(Phase 5).
- 게이트 배치: pre-commit 은 스테이징 파일만(시계 의존 grants 검사 포함), pre-push 는 저장소 전체(v9fs 면 `prePushSandbox`), CI 가 최종 판정. 같은 게이트 안에서 같은 검사는 한 번만, `|| true`·warn 강등 금지. CI action 40자 SHA 고정 유지.
- 억제 강제 수단: `common-ts/no-unapproved-suppressions`, `@eslint-community/eslint-comments/require-description`·`no-unlimited-disable`, `@typescript-eslint/ban-ts-comment`, `suppression-grants check --forbidden-type secretlint`. secretlint 13.1.0 의 preset-recommend 는 `filter-comments` 룰을 내장해 `secretlint-disable` 주석이 기본으로 동작한다(Phase 2 확인, 현재 0 건). 그래서 secretlint 억제 차단은 `suppression-grants check --forbidden-type secretlint`(Phase 5)가 맡는다.
- 린트 정책: 정본 우선 — 겹치는 보조 규칙은 끄고 typescript-eslint 만 strict, 나머지는 recommended 에서 불필요한 것을 끈다(직전 PRD 방침 계승). 공용 하네스 규칙은 sas-devc 를 우선한다.
- 스택 브랜치: `feat/ts-strict-lint-migration` 위에 쌓으므로 베이스 브랜치 쪽 파일 수정은 최소화한다.
- 승격: knip 은 이슈 유형별 warn 래칫(0건 유형은 처음부터 error), jscpd 는 baseline(`--fail-on-new-clones`). 기간은 이 PRD 의 phase 안.
- `harness/` 는 보호 훅이 잠근다. 승인 파일·집행 테스트를 쓰는 phase(3·4·5, 필요하면 6)에서만 사용자가 해제하고, 끝나면 복구·차단을 확인한다. `eslint.config.ts` 는 config-protection 대상이라 사용자가 변경안을 적용한다.
- `/workspace` 는 Windows 9p 마운트라 전체 검증은 Linux 복사본(또는 v9fs 래퍼)에서 한다.

**Technical Risks**

| Risk                                                                                                          | Likelihood | Mitigation                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Vitest 5 coverage 수치 변동(glob 루트 상대 매칭, ast-v8-to-istanbul)                                          | M          | 하한 유지, 파일 목록·카운터 대조로 원인 분류 뒤 결정                                                                         |
| 새 공용 패턴(comment-restrictions 기본 3패턴 병합 등)으로 위반 증가                                           | M          | Phase 3 재측정, Phase 4 규모 확정                                                                                            |
| 테스트 이름 토큰(`seam`·`helpers`, 금지 패턴 `e2e`·`spec`·`integration`)과 공용 표 충돌                       | M          | 프로젝트 토큰 표(`filename-tokens.project.json`)에 추가, 금지 패턴 재설계                                                    |
| `copy run` 서브모듈 거부가 풀리지 않음                                                                        | M          | `testSandbox` 유지, 상류 이슈 상태 확인                                                                                      |
| 공용 하네스 결함으로 진행 불가                                                                                | L          | 그 phase 안에서 할 수 있는 데까지 하고 상류 이슈를 기다린다                                                                  |
| `minimumReleaseAge`(1440분)로 갓 나온 버전 해석 불가                                                          | L          | 안정 버전 선택(secretlint 13.1.0)                                                                                            |
| #28: `listTrackedFiles` 가 인덱스 기준이라 `git add` 전 새 파일은 집행 테스트가 못 봐 로컬 통과·CI 실패       | M          | Phase 5: 집행 테스트 실패 메시지와 README 에 "새 파일은 `git add` 뒤 검사된다" 를 남김                                       |
| 서브모듈 유지로 출처가 둘(서브모듈 SHA·설치본) — SHA 불일치를 감지 못하고 병합 설치 뒤 옛 파일이 남을 수 있음 | M          | 재설치 때 `harness/common-ts` 의 삭제 파일을 diff 로 확인. 설치본에 출처 기록이 없어 단일성 계약은 Phase 7 설치 방식 정리 때 |
| `install.sh` 재설치가 `AGENTS.md`·`.claude/` 를 덮음                                                          | M          | 재설치분은 별도 chore 커밋, 프로젝트 고유 내용은 README 등에 둔다                                                            |

---

## Implementation Phases

<!--
  STATUS: pending | in-progress | complete
  PARALLEL: phases that can run concurrently (e.g., "with 3" or "-")
  DEPENDS: phases that must complete first (e.g., "1, 2" or "-")
  PRP: link to generated plan file once created
-->

| #   | Phase                        | Description                                                                                  | Status      | Parallel | Depends | PRP Plan                     |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------- | ----------- | -------- | ------- | ---------------------------- |
| 1   | 버전 기반                    | Vitest 5.0.5·coverage-v8, 공용 도구 하한 정렬(정확 고정), coverage 재측정과 기준선 기록      | complete    | -        | -       | `P1.version-base/plan.md`    |
| 2   | secretlint·knip·jscpd 도입   | secretlint 설정·스크립트·pre-commit·CI, knip·jscpd 설정과 측정(보고 전용)                    | complete    | with 3   | 1       | `P2.secret-dup-scan/plan.md` |
| 3   | 공용 ESLint 조각과 승인 파일 | 새 API 로 `eslint.config.ts` 재작성(사용자 적용), `harness/enforce/` 승인 파일, 위반 재측정  | complete    | with 2   | 1       | `P3.common-eslint/plan.md`   |
| 4   | 공용 규칙 위반 해소          | 별칭, Vitest 수명 주기, 주석·제목, 사례 ID, prettier-ignore, test-targets                    | complete    | -        | 3       | `P4.rule-violations/plan.md` |
| 5   | 집행 테스트·수집과 억제 승인 | `harness/enforce/__tests__` 집행 테스트, Vitest 수집, grants 검사 pre-commit·CI              | complete    | -        | 4       | `P5.enforce-tests/plan.md`   |
| 6   | 게이트 승격                  | knip 래칫→error, jscpd baseline, pre-push·CI 정렬(sas-devc 훅·sas-memo CI)                   | in-progress | -        | 2, 5    | `P6.gate-promotion/plan.md`  |
| 7   | 마무리                       | `copy run` 대체 판단, 상류 이슈 등록, 보호 복구 확인, 커밋 품질 훅 복구, Windows 호스트 검증 | pending     | -        | 6       | -                            |

### Phase Details

**Phase 0(완료, phase 표 밖): sas-devc 설치**

- 2026-11-17 사용자가 `install.sh typescript` 를 실행하고, 서브모듈을 `c0a6e91` 로, `packageManager` 를 pnpm 12.16.1 로 올렸다. 커밋 `ba613fc`(에이전트 자산·공용 훅), `3055406`(서브모듈·common-ts·pnpm 12·락파일).
- 기준선: typecheck·lint 통과, test 111파일 1,449건, test:harness 36파일 307건, format:check 통과(리서치 문서 서식 수정 뒤).

**Phase 1: 버전 기반**

- **Goal**: R1 의 남은 버전 통일을 끝내고 이후 phase 의 기준선을 잡는다.
- **Scope**: Vitest·`@vitest/coverage-v8` 5.0.5. 양쪽이 쓰는 공용 도구(prettier, typescript-eslint, secretlint 13.1.0 등)를 sas-devc 선언 하한 이상으로, 표기는 정확 고정 유지. coverage 를 Vitest 4/5 에서 측정해 파일 목록·4지표를 대조한다. pnpm 12 의 `engineStrict`·`minimumReleaseAge` 영향 확인. `engines.node` 는 sas-devc 와 같은 값(현재 둘 다 `>=24.15.0`)을 유지한다. 강제 수단 `strictPeerDependencies`·`savePrefix: ''` 채택 여부는 이 phase plan 에서 정한다. 버전 단계마다 별도 커밋.
- **Success signal**: typecheck·lint·format·test·test:harness·test:coverage 통과, coverage 하한 유지(떨어지면 원인 분류 뒤 사용자 결정).
- **결과(완료)**: 커밋 `e6b1687`(남은 `^` 13건 정확 고정 + `strictPeerDependencies`·`saveExact`), `c434863`(prettier 3.9.6·secretlint·preset 13.1.0·typescript-eslint 8.72.1, sas-devc 락 값), `b244b33`(`pnpm dedupe`), `e719f96`(Vitest·coverage-v8 5.0.5), `7c28d60`(pnpm 12 문구). 이후 phase 의 기준선은 Vitest 5.0.5 에서 test 111파일 1,449건, test:harness 36파일 307건, coverage 대상 31파일 91.08/85.37/95.67/91.99(v4 대비 파일 동일, 차이 0.11%p 이하, 계측기 차이). dedupe 전후 wiki 본문 67개 렌더와 summary·feeds 출력 동일. README 의 `pnpm run summary -- --env dev` 오류 문구를 실제 출력(`알 수 없는 인자: --`, exit 2)으로 바로잡음. 감사 지적 1건(Node 25 엔진 불일치)은 sas-devc 와 같은 값 유지로 두고 sas-devc #70 으로 보고.

**Phase 2: secretlint·knip·jscpd 도입**

- **Goal**: R7 의 도구를 연결하고 위반 규모를 잰다.
- **Scope**: `.secretlintrc.json`(preset-recommend), `.secretlintignore`(`sas-devc/` 포함), `secretlint`·`secretlint:staged`(`--no-glob`) 스크립트, lint-staged `"*"` 블록, CI 단계. knip 설정(벤더 사본 `harness/common-*`·`sas-devc/` 제외)과 `.jscpd.json`(대상 `scripts` 와 프로젝트 소유 `harness/*`) — 측정만 하고 게이트 실패로 두지 않는다. 시크릿 이력 스캔은 gitleaks 일회성으로 한 번 확인한다.
- **Success signal**: secretlint 0 건(위양성은 근거와 함께 제외), knip·jscpd 측정값 기록.
- **결과(완료)**: 커밋 `cef95d3`(계약 테스트, 사용자 적용), `8603134`(secretlint 연결), `adb1c03`(knip·jscpd 측정 설정), `175a689`(감사 수정). secretlint 13.1.0 은 pre-commit(lint-staged 마지막 `"*"` 블록, `secretlint:staged` = `--maskSecrets --no-glob --no-gitignore`)과 CI(Install 직후 `Secret scan (secretlint)`)에 연결됐고 작업 트리 0 건, 커밋 이력 gitleaks v8.30.1 일회성 스캔 0 건(ref 8·커밋 371). `--no-gitignore` 는 `git add -f` 로 넣은 무시 대상 파일이 스테이징 검사를 비켜 가는 것을 막는다(감사 지적, 재현 확인). 그래서 `.secretlintignore` 에는 서브모듈 `sas-devc` 만 둔다. 측정: knip exports 37(test-utils 36)·types 25(test-utils 16)·그 외 유형 0·설정 힌트 0, jscpd(테스트 제외) 8 클론 96 줄 0.71%. knip·jscpd 는 훅·CI 미연결. CI 계약 테스트에 `continue-on-error` 금지와 `if:` 는 산출물 저장 단계 하나뿐이라는 단언을 더했다. test 1,449·test:harness 308·coverage 91.08/85.37/95.67/91.99 로 기준선과 같다.

**Phase 3: 공용 ESLint 조각과 승인 파일**

- **Goal**: R3·R4(승인 파일)로 공용 규칙을 켠다.
- **Scope**: 7857fd8 의 `eslint.config.ts` 를 출발점으로 새 API 에 맞춰 재작성한다. 그때의 `commonPolicyConfig` 배열과 `import-x/no-restricted-paths` zones 를 재적용하고, `eslint.untyped.config.ts` 의 `common-ts/filename-export-match`·`relative-near-import` 끔은 유지한다(`createRepositoryScanConfig` 제외, `createNamingConfig` 에 토큰 표, `filenameRoles.roleSuffixes` 는 토큰 표로 옮김, `import-x/no-nodejs-modules`·`common-ts/prefer-package-imports` 명시). 승인 파일: `explicit-rules.json`(scope 제거, 공용 기본의 상위집합), `restricted-messages.json`, `inline.grants.json`, `comment-restrictions.project.json`(`.local` 개명), `filename-tokens.project.json`(`seam`·`helpers` 추가, 금지 패턴 재설계), `folder-filename-case.project.json`(필요 시), `rule-decisions.json`, `case-ids.json`. `eslint.config.ts` 는 사용자 적용, `harness/enforce/` 는 보호 해제 필요. 의존성 정확 고정을 강제하는 린트(`package-json/restrict-dependency-ranges` `rangeType: 'pin'` 후보)를 판별한다(Phase 1 결정) — 판별 결과 표기 강제 장치는 두지 않는다(사용자 결정 2026-11-18, Decisions Log).
- **Success signal**: 공용 check(`rule-decisions`·`restricted-messages`·`suppression-grants`·`case-ids`) 실행 가능, 공용 규칙 위반 재측정표.
- **결과(완료)**: 커밋 `c386590`(승인 파일 정비 + 공용 조각 연결, `eslint.config.ts`·`eslint.untyped.config.ts` 는 사용자 적용), `9ec968c`(import zones 정리, 없는 픽스처 경로 정정), `7cfd6d9`(감사 수정: eslint-comments 중복 보고 제거). 공용 설정 팩토리 5개(Naming·Path·Comment·Vitest·Suppression)를 `eslint.config.ts` 끝에 붙이고, 프로젝트 재정의(억제 주석 3블록, `explicit-common`·`alias-preference`, 임시 off 블록)는 rule-decisions 가 읽도록 default export 안 리터럴 블록으로 둔다. 승인 파일: `comment-restrictions.project.json` 개명, `explicit-rules.json` 삭제(공용 기본, TS 규칙 4건은 rule-decisions 로), grants baseline `7857fd8`, `filename-tokens.project.json`(`helpers`·`seam`, 금지 패턴 재설계)·`case-ids.json`(빈 원장) 신설. 공용 check: rule-decisions·restricted-messages·suppression-grants(full)·explicit-rules pass, case-ids 16·filename-tokens 98·test-targets 4 위반(Phase 4 몫, 입력 오류 없음). 공용 규칙 위반 재측정 351건(error 253, warn 98), 104/212파일: `no-reference-patterns` 213(19파일, 모두 `scripts/__tests__`), `test-filename-kind` 98(warn, 98파일), `vitest/valid-title` 36(9파일), `test-filename` 3, `vitest-fake-lifecycle` 1. 경로·별칭·억제·디렉터리·role 위반과 제품 코드 위반은 0 이다. 남은 위반은 `sas-wiki/adoption-pending-*` 블록이 그 파일에서만 끈다. lint 53초. test 1,449·test:harness 308·coverage 91.08/85.37/95.67/91.99·build 로 기준선과 같다.

**Phase 4: 공용 규칙 위반 해소**

- **Goal**: R5 로 공용 규칙 위반을 0 으로 만든다.
- **Scope**: `#scripts/*`·`#harness/*` 별칭과 먼 상대 import 치환, Vitest 수명 주기 설정과 직접 `process.env` 쓰기 등, 주석·제목 재작성, 사례 ID, prettier-ignore(정책은 U14 결정), test-targets. 기계 치환 커밋은 `.git-blame-ignore-revs` 에 넣는다. Phase 3 에서 넘긴 것: 위반 351건의 규칙·파일 목록은 `eslint.config.ts` 의 `sas-wiki/adoption-pending-*` 블록과 P3 plan 「구현 결과」에 있다. 고친 파일은 목록에서 빼고 비면 블록을 지운다(rule-decisions 항목도 함께). 테스트 이름 주제 조각 98개 처리(U1: 주제를 kind 로 등록 / `test-filename-kind` 끔 / target 에 합쳐 개명 / 개명 + 공유 범주만 등록, 리서치 권고는 개명 + 범주)와 `seam` 토큰 유지 여부(U8)는 이 phase plan 에서 사용자가 정한다. `case-ids` 겹침 16개(FP1·FP3·FP4·V1·R3·AN1·SC1~~3·LX1~~3·OT1~4)는 같은 계약이면 원장 등록, 아니면 ID 변경. `test-targets` 의 kind 2개 3건과 소유 이탈 1건(`generator.multiWriter`).
- **Success signal**: lint 0, 공용 check 통과, 테스트 건수 동일, `cache/*.json` 동일.
- **결과(완료)**: 커밋 `e21c2fc`(P4 문서의 레거시 접두사 표기 수정), `78b8b79`(cli.entrypoints 수명 주기), `7d9812a`·`83e3637`(주석·제목 재작성 19파일), `ac46ac3`(사례 ID 14개 계열 개명), `dfdaf6a`·`5a81bf5`(prettier-ignore 215줄 제거와 서식), `b87c1bf`(prettier-ignore 금지 패턴), `64b896f`(테스트 101개 개명·프로젝트 kind 5종 등록·`seam` 삭제), `b01d516`(case-ids 원장 R3·AN1), `90e4b33`(임시 블록 5개 삭제, `eslint.config.ts` 사용자 적용 1회), `ec9e3a4`(blame 무시 목록), `76ffbc6`(vitest 설정 주석), `f492028`(감사 수정). PRD 범위 중 별칭·먼 상대 import·Vitest 자동 복원 설정·직접 `process.env` 쓰기는 이미 끝나 있었다(위반 0). 공용 규칙이 예외 없이 저장소 전체에 적용되고, 공용 check 6종(rule-decisions·restricted-messages·suppression-grants full·case-ids·filename-tokens·test-targets)과 explicit-rules 가 통과한다. 테스트 1,449·하네스 308, 두 스위트의 수집 테스트 이름이 개명 전과 같고(가드 30건·파일 111개), coverage 91.08/85.37/95.67/92.00, build·build-dev 산출물이 기준선과 같다(sourceCommit 제외).

**Phase 5: 집행 테스트·수집과 억제 승인**

- **Goal**: R4(집행)·R6 으로 파일 간 대조 규칙과 억제 승인을 집행한다.
- **Scope**: `harness/enforce/__tests__/` 집행 테스트, `createHarnessTestPatterns` 로 Vitest 수집(`projects` 와 Vitest 5 상속 기본값 확인), `vitest.harness.config.ts` 흡수 검토, grants 검사 pre-commit(`--mode pre-commit`)·CI(`--mode full`), 승인 파일 계약 테스트 4종. 매니페스트 관계 계약: 공통 패키지의 정확 버전이 sas-devc 선언 범위를 semver 로 만족, `packageManager`·`engines.node` 가 sas-devc 와 같음(수동 `.contract`, sas-devc 포인터를 올릴 때 실행), `minimumReleaseAgeExclude` 항목이 `이름@정확버전` 이고 락에 있음(자동 guard)(Phase 1 결정). 버전 값·설정 존재만 단언하는 잠금 테스트는 두지 않는다. 억제가 막힐 때의 공용 메시지를 확인한다. Phase 3 에서 넘긴 것: 공용 정책 배열 export(집행 테스트가 import 할 때), 공용 check 6종(rule-decisions·restricted-messages·suppression-grants·case-ids·filename-tokens·test-targets)의 집행 테스트·게이트 연결과 명령 인자(P3 plan 「Validation Commands」), `suppression-settings` 검사는 `adoption-pending` 블록을 비운 뒤에 연결(공용 규칙 off 재정의가 약화로 보일 수 있다), `vitest.config.ts` 의 `documentGuardTests` 패턴(kind 1개 문법에 맞춤). 의존성 표기 강제 장치는 두지 않는다(2026-11-18). Phase 4 에서 넘긴 것: 프로젝트 kind 5종·case-ids 원장·주석 금지 패턴(prettier-ignore 포함)을 계약 테스트로 고정할지, `test-targets` 를 게이트에 연결할 때 `--source-include` 에 test-utils 를 넣을지(지금 측정은 포함), `documentGuardTests` 패턴(주석은 Phase 4 에서 kind 하나 문법으로 고침).
- **Success signal**: 집행 테스트 녹색, 고의 위반을 넣으면 각각 붉어짐, 수집 집합 검증.
- **결과(완료)**: 커밋 `c6a488a`(plan), `d643474`·`8fc4240`(집행 테스트 7개 RED·수집 projects 3개·`eslint.config.ts` named export — 사용자 적용 1회·문서 guard 이동·knip vitest 진입점), `4d0f56c`·`f513d2b`(pre-commit 억제 승인 검사·secretlint 표지 금지, 인자는 `package.json` 스크립트 한 곳), `5c054a3`(README), `2e10a0f`(REFACTOR + phase 감사 F1·F2·F3 수정). 수집은 폴더 기준 projects `scripts`·`harness-enforce`(자동)·`harness-self`(수동)이고 `vitest.harness.config.ts` 를 흡수했다. 공용 check(test-targets·case-ids·rule-decisions·lint-bypass·restricted-messages+공용 기본 포함 관계·explicit-rules·suppression-grants full·secretlint 금지)와 주석 패턴·승인 파일 계약·`minimumReleaseAgeExclude` guard 가 `test`·`test:coverage` 에서 돈다. 수동 sas-devc 매니페스트 관계 guard(semver)는 `test:harness`. 테스트 1,496(자동 118파일)·하네스 317(37파일), coverage 91.08/85.37/95.67/92.00 불변, build·build-dev 산출물 불변. 알려진 공백: 공용 금지 검사가 `.sh`·`.toml`·확장자 없는 파일을 건너뛴다(sas-devc #76, 우회 없음). v9fs `/workspace` 에서 pre-commit 억제 검사 두 개가 커밋마다 약 48초(27·21초)를 더한다(Linux 3~4초).

**Phase 6: 게이트 승격**

- **Goal**: R7 을 error 모드로 확정하고 훅·CI 를 정렬한다.
- **Scope**: knip 유형별 warn→error, jscpd baseline 게이트, pre-push(typecheck → lint → format:check → knip → jscpd → secretlint → test), CI(sas-memo 순서: install → secretlint → format → lint → knip → jscpd → typecheck → test:coverage(집행 테스트·grants full·secretlint 금지 포함, Phase 5) → build → 산출물 검증). `lint:strict` 도입은 측정 뒤 결정(U11). Phase 2 에서 넘긴 것: jscpd baseline 은 `harness/enforce/jscpd.baseline.json` 에 두고 사용자만 갱신한다(`pnpm exec jscpd --config .jscpd.json --update-baseline` 을 사용자가 실행·승인, 커밋 메시지에 사유, `package.json` 에 갱신 스크립트 없음). knip 의 warn 은 종료 코드에 들어가지 않으므로 warn 건수 증가를 막을지(유형별 건수 비교 가드) 정한다. `treatTagHintsAsErrors` 여부. `Bash(*--update-baseline*)` 차단 규칙(사용자 설정). 설정 약화 가드(벤더 제외 목록의 파일 간 일치, `.secretlintignore` 범위, ignore 사유 주석, preset 유지, knip `ignore` 키 금지·`rules` 비약화, `.jscpd.json` 의 `failOnNewClones`·baseline 경로·ignore 범위)와 gitignore 대상 강제 추가 검사(`git ls-files -ci --exclude-standard` 가 비어 있음 — CI 전체 시크릿 스캔은 강제 추가된 무시 대상 추적 파일을 건너뛴다)의 위치는 `harness/enforce/__tests__/`(자동 집행 project). 설정 약화는 공용 `suppression-settings`, 인자 약화는 `suppression-invocations`(생기면 `gitHooks.contract` 의 게이트 정의 change detector 를 대체한다. 단 이 수집기는 `common-ts` 호출을 인식하지 않는다 — Phase 5 실측). `git ls-files -ci --exclude-standard` 는 사용자 전역 제외(`core.excludesFile`)를 배제하고 실행한다. jscpd baseline(`harness/enforce/jscpd.baseline.json`)은 공용 스키마가 없어 승인 파일 계약 대상이 아니다. v9fs 위 pre-commit 억제 검사 비용(커밋마다 약 48초)을 줄일지(범위·`copy run`) 검토.
- **Success signal**: knip·jscpd error 모드로 통과, 실제 push 의 게이트 통과.

**Phase 7: 마무리**

- **Goal**: 미룬 항목을 닫는다.
- **Scope**: (1) `copy run` 대체(R8): 상류가 서브모듈을 허용했으면 sas-devc 를 다시 설치해 `testSandbox` 를 대체하고 `lib/sandbox.ts` 는 `prePushSandbox` 전용으로 축소한다(`prePushSandbox` 는 유지. 대체 전제: common-ts `46a9a4f` 이후, 오프라인 설치용 store, 1 GiB 한도, `--collect`·`--map-paths`), 아니면 `testSandbox` 유지를 기록. (2) 상류 이슈(R9): 결함은 드러난 phase 에서 바로 plan 에 기록하고, 진행을 막는 결함은 그 phase 에서 #12 형식(증상·원인·영향·제안·완료 조건, 열린·닫힌 이슈 중복 대조, 플랫폼 전용 제안 금지)으로 등록한다. 나머지 후보(research.md 6장)는 여기서 같은 형식으로 등록한다. Phase 3 에서 더해진 후보: rule-decisions 검사가 공백을 무시한다고 문서화했지만 TypeScript 출력기가 여러 줄·한 줄 객체 리터럴을 다르게 찍어 같은 식이 불일치로 판정됨, 공용 억제 조각이 eslint-comments 이름 공간을 `eslint-comments` 로 고정해 `@eslint-community/eslint-comments` 프리셋과 같은 규칙이 두 번 보고됨(sas-devc 자신의 설정도 같다). Phase 5 에서 등록: #75(억제 차단 메시지가 승인 절차를 안내하지 않음, enhancement), #76(금지 검사가 `.sh`·`.toml`·확장자 없는 파일을 조용히 건너뜀, bug — 저장소는 우회 없이 알려진 공백으로 둔다). Phase 5 후속 후보: 승인 파일 이름·`$schema` 키 순서 검사를 ESLint JSON 규칙으로 옮기기(`@eslint/json`·보호 설정 변경 필요, 감사 F4), 서브모듈 SHA·설치본 출처 단일성(설치본에 출처 기록이 없음). 단 `copy run` 의 서브모듈 거부는 다른 소비 프로젝트가 등록하므로 이 저장소는 등록하지 않고 그 이슈를 검토만 한다. (3) `harness/` 보호 복구와 차단 확인. (4) 커밋 품질 훅(`pre:bash:commit-quality`) 복구 안내 뒤 임시 클론에서 문서·`.ts` 커밋 통과 확인. (5) Windows 호스트 검증을 사용자에게 한 번에 요청(node·pnpm 버전, `pnpm install`, `stat -f -c %T .`, typecheck·lint 시간, `pnpm test`·`test:harness`, 훅 시간; 알려진 위험: `GIT_CONFIG_GLOBAL=/dev/null` 단언, `sh` 로 훅을 띄우는 테스트, `uuid`).
- **Success signal**: 각 항목 완료 또는 사유와 함께 미검증 표시.

### Parallelism Notes

Phase 2(게이트 도구 설정·측정)와 Phase 3(ESLint 조각·승인 파일)은 바꾸는 파일이 대부분 겹치지 않아 병렬로 할 수 있다(Phase 2 는 도구 설정·lint-staged·CI, Phase 3 는 `eslint.config.ts`·`harness/enforce/`). 둘 다 `package.json` 을 건드리면 순서를 맞춘다. Phase 4 이후는 앞 phase 의 결과(위반 0, 집행 테스트 녹색)를 전제하므로 순차다.

---

## Decisions Log

| Decision                           | Choice                                                                                                                                                                                                                 | Alternatives                                         | Rationale                                                                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PRD·브랜치 이름                    | `common-harness-adoption`, `feat/ts-strict-lint-migration` 위에 쌓음                                                                                                                                                   | `shared-harness-gates`                               | 사용자 결정 2026-11-17                                                                                                                                                               |
| 버전 통일 포함                     | 이 PRD 의 첫 단계에 포함                                                                                                                                                                                               | 리서치 후 결정, 제외                                 | 사용자 결정 2026-11-17. pnpm 12 는 설치와 함께 완료, Vitest 5 는 Phase 1                                                                                                             |
| 버전 통일 순서                     | pnpm 12 → 공용 하네스 → Vitest 5, 단계마다 커밋                                                                                                                                                                        | 동시 갱신                                            | 공용 문서가 `file:` 반영 때문에 sas-devc 의 pnpm 이상을 요구. 동시 갱신은 실패 원인을 가를 수 없다(research.md 3.4)                                                                  |
| 설치 시점                          | PRD 전에 `/workspace` 에 바로 설치                                                                                                                                                                                     | 임시 클론에서 설치·측정                              | 사용자 결정 2026-11-17 — 설치하고 상황을 본 뒤 계획                                                                                                                                  |
| 설치 범위 밖 파일(.claude 등)      | 별도 chore 커밋으로 받음(`ba613fc`)                                                                                                                                                                                    | common-ts 만 남기고 되돌림                           | 사용자 결정 2026-11-17. 상류 지침 개정이고 프로젝트 고유 내용 손실 없음                                                                                                              |
| 서브모듈과 `copy run`              | 서브모듈 유지, `copy run` 대체는 마지막 phase 로 미룸                                                                                                                                                                  | 서브모듈 제거 + installer, archive(.tgz)             | 사용자 결정 2026-11-17. 상류 이슈는 다른 소비 프로젝트가 등록·검토하고 이 저장소는 등록된 이슈를 검토만 한다. 적용은 최대한 늦춘다                                                   |
| 억제 승인 절차 문서(R6)            | 별도 문서를 쓰지 않음                                                                                                                                                                                                  | README.md, `harness/enforce/README.md`, AGENTS.md    | 사용자 결정 2026-11-17. 공용 하네스가 억제를 막고 안내하므로 에이전트가 그때 사용자에게 승인을 요청한다                                                                              |
| Windows 호스트 검증                | Phase 7 에서 한 번에 요청                                                                                                                                                                                              | 제외                                                 | 사용자 결정 2026-11-17                                                                                                                                                               |
| 승인 파일 이름                     | `comment-restrictions.project.json` 등 `.project.json`, `.local` 금지                                                                                                                                                  | `.local.json` 유지                                   | 리서치 권고 채택(사용자 2026-11-17, Phase 3 적용). sas-devc 는 `*.local.*` 를 개인용·미추적으로 쓴다                                                                                 |
| explicit-rules·restricted-messages | restricted-messages 는 공용 기본의 상위집합 파일 유지. explicit-rules 는 파일을 지우고 공용 기본, 직접 결정한 TS 규칙 4건은 rule-decisions 로                                                                          | 상위집합 파일(`scope` 제거)                          | 사용자 결정 2026-11-18(Phase 3). explicit-rules 상위집합은 코어 규칙 분석 오류(sonarjs 동명 규칙)·TS 규칙 미검사(실측)                                                               |
| 테스트 이름 토큰                   | 프로젝트 토큰 표에 `seam`·`helpers` 추가, 금지 패턴 재설계                                                                                                                                                             | 공용 기본만 쓰고 파일 개명                           | 리서치 권고 채택(Phase 3 적용). 주제 조각 처리는 Phase 4 에서 U1 (d1)·`seam` 삭제로 결정(아래 행)                                                                                    |
| knip·jscpd 승격                    | knip 유형별 warn 래칫, jscpd baseline(새 중복만), 기간은 이 PRD 안. baseline 파일 위치와 갱신 승인 방식은 Phase 2 plan 에서 정한다                                                                                     | 즉시 error, jscpd 비율 threshold                     | 리서치 권고 채택(plan 에서 재확인). knip 공식 adopt-gradually, jscpd 5.4.1+ baseline                                                                                                 |
| secretlint                         | 13.1.0 유지(gitleaks 대신), 이력 스캔은 일회성                                                                                                                                                                         | 14.x, gitleaks 상시                                  | 리서치 권고 채택(plan 에서 재확인). gitleaks 는 유지보수 모드, 14.x 는 `minimumReleaseAge` 에 걸림                                                                                   |
| devDependencies 정렬 범위          | 양쪽이 쓰는 공용 도구만 sas-devc 하한 이상, 정확 고정 유지                                                                                                                                                             | lockfile 값과 정확 일치, sas-devc 전용 플러그인 도입 | 리서치 권고 채택(plan 에서 재확인). 새 플러그인 도입은 범위 밖 후보                                                                                                                  |
| prePushSandbox                     | 정당한 예외로 유지                                                                                                                                                                                                     | `copy run` 에 깨끗한 트리 전제                       | 리서치 권고 채택(plan 에서 재확인). 공용 도구는 커밋 스냅샷을 지원하지 않는다                                                                                                        |
| grants CI 모드                     | full 만                                                                                                                                                                                                                | range 추가                                           | 리서치 권고 채택(plan 에서 재확인). rebase 로 committer 시각이 바뀌면 range 가 오탐할 수 있다                                                                                        |
| coverage 하한                      | 86/76/92/89 유지, 떨어지면 원인 분류 뒤 결정                                                                                                                                                                           | 재측정값으로 재고정                                  | 리서치 권고 채택(plan 에서 재확인)                                                                                                                                                   |
| 린트 정본 우선                     | 겹치는 보조 규칙은 끄고 typescript-eslint 만 strict                                                                                                                                                                    | 보조 규칙 전부 유지                                  | 직전 PRD 방침 계승(사용자 결정 2026-11-06)                                                                                                                                           |
| 스택 브랜치                        | 베이스 브랜치 파일 수정 최소화                                                                                                                                                                                         | 베이스에서 직접 수정                                 | rebase 충돌을 줄인다                                                                                                                                                                 |
| untyped 설정의 공용 규칙 끔        | `eslint.untyped.config.ts` 의 `filename-export-match`·`relative-near-import` 끔 유지                                                                                                                                   | 켬                                                   | 리서치 권고 채택(Phase 3 적용). 켜면 TypeScript Program 이 없어 설정 로드가 멈춘다(실측)                                                                                             |
| Phase 1 목표 버전                  | sas-devc 락이 해석한 값(vitest·coverage-v8 5.0.5, prettier 3.9.6, secretlint·preset 13.1.0, typescript-eslint 8.72.1)                                                                                                  | 성숙한 최신 패치                                     | 사용자 결정 2026-11-17. 공용 하네스가 검증한 조합과 같다                                                                                                                             |
| 의존성 표기·pnpm 설정              | 레지스트리 의존성 전부 정확 고정(dependencies 포함), `strictPeerDependencies: true`, `saveExact: true`, `minimumReleaseAge` 기본                                                                                       | devDependencies 만 고정, `savePrefix: ''`            | 사용자 결정 2026-11-17(권고 채택). `saveExact` 는 기본값일 뿐이며 표기 강제 장치는 두지 않는다(사용자 결정 2026-11-18). 의존성 업데이트는 Dependabot 을 sas-devc 와 비슷하게 쓸 예정 |
| `pnpm dedupe`                      | 별도 커밋으로 포함                                                                                                                                                                                                     | 하지 않음                                            | 사용자 결정 2026-11-17. 런타임 파서가 바뀌어 되돌리기 쉽게 분리. 출력 동일 확인                                                                                                      |
| 하한 정렬의 뜻                     | 이 저장소 정확 버전이 sas-devc 선언 범위를 semver 로 만족                                                                                                                                                              | 하한 이상만                                          | 사용자 결정 2026-11-17(권고 채택). major 가 갈라지는 것도 막는다                                                                                                                     |
| jscpd baseline 위치·갱신           | `harness/enforce/jscpd.baseline.json`, 갱신은 사용자만, 갱신 스크립트 없음, 생성은 Phase 6                                                                                                                             | 루트 `.jscpd/baseline.json`(에이전트 갱신 가능)      | 사용자 결정 2026-11-17. 승인 없는 중복 증가를 막는다. 간접 갱신·설정 약화는 Phase 6 가드로                                                                                           |
| jscpd 측정 범위                    | `scripts`·프로젝트 소유 `harness`, 테스트(`__tests__`·`*.test.ts`) 제외, test-utils 포함                                                                                                                               | 테스트 포함(117 클론)                                | 사용자 결정 2026-11-17. 상류·공식 예시와 같다                                                                                                                                        |
| 보호 경로 계약 테스트 수정         | `blocked-edit-fallback` 변경안을 사용자가 적용                                                                                                                                                                         | 해당 phase 에서 `harness/` 보호 해제                 | 사용자 결정 2026-11-17(Phase 2)                                                                                                                                                      |
| secretlint 스테이징 검사 범위      | `secretlint:staged` 에 `--no-gitignore`, `.secretlintignore` 에 gitignore 대상 폴더를 다시 적지 않음                                                                                                                   | `.gitignore` 존중(상류 sas-devc 와 같음)             | Phase 2 감사 지적. secretlint 는 `--no-glob` 파일에도 `.gitignore` 를 적용해 강제 스테이징 파일이 빠졌다                                                                             |
| grants baseline                    | `inline.grants.json` 의 baseline 을 `7857fd8`(승인 표지를 처음 넣은 커밋)로 교체                                                                                                                                       | 표지가 있는 다른 커밋                                | 사용자 결정 2026-11-18. `8a75cbb` 에는 표지가 없어 grants 검사 실패                                                                                                                  |
| 공용 규칙 위반 해소 기간           | 위반이 남은 공용 규칙만 위반 파일 목록으로 좁힌 `sas-wiki/adoption-pending-*` 블록에서 끔(`test-filename-kind` 만 규칙 전체)                                                                                           | 측정 전용 설정, ESLint bulk suppressions             | 사용자 결정 2026-11-18. 위반 0 인 공용 규칙은 바로 게이트. bulk suppressions 는 warn 미지원·공용 `lint-bypass` 위반                                                                  |
| 프로젝트 재정의 블록 형태          | default export 안 객체 리터럴(`sas-wiki/<이름>`), rule-decisions 에 기록                                                                                                                                               | 배열 변수 spread(7857fd8·sas-devc)                   | 공용 rule-decisions 검사는 리터럴 블록만 읽는다. 여러 줄 식은 원본과 같은 줄 모양으로 기록                                                                                           |
| `prefer-package-imports` 위치      | 일반 파일 off(`explicit-common`), `eslint.config.ts` 한 곳만 error(`alias-preference`)                                                                                                                                 | 모든 파일 error                                      | Phase 3 감사. 저장소 tsconfig 를 보는 규칙이라 공용 문서·sas-devc 처럼 설정 파일 한 곳에 건다                                                                                        |
| eslint-comments 중복               | 공용 범위(`{scripts,harness}/**/*.ts`)에서 프리셋 `@eslint-community/eslint-comments` 의 겹치는 5규칙을 끄고 공용 `eslint-comments/*` 를 정본으로                                                                      | 그대로 둠(두 번 보고)                                | Phase 3 감사. 범위 밖 파일은 프리셋 유지. 상류 후보(Phase 7)                                                                                                                         |
| 테스트 이름(U1)                    | target = 테스트가 다루는 부모 폴더의 모듈(저장소 단위는 주제 명사), kind = 공용 15종 또는 프로젝트 5종(identity·visibility·commits·suppression·exclusion), 겹치면 owner+Topic                                          | kind 검사 끔, 주제를 target 에 합침, 주제 92종 등록  | 사용자 결정 2026-11-18(d1). sas-devc 와 같은 owner.kind. 주제를 합치면 68개의 소스 연결이 조용히 끊긴다                                                                              |
| `seam` 토큰(U8)                    | 삭제                                                                                                                                                                                                                   | 유지                                                 | (d1) 에 따름. 범주가 아니라 시험 기법이고 쓰는 파일이 없어졌다                                                                                                                       |
| 프로젝트 kind `exclusion`          | 한 대상(documentState)만 쓰지만 등록 유지(단일 사용 예외)                                                                                                                                                              | 공용 kind 재사용·삭제                                | 사용자가 승인한 5종. "서로 다른 target 2개 이상" 기준의 예외로 기록                                                                                                                  |
| prettier-ignore(U14)               | 금지: 215줄 제거·서식 적용, `comment-restrictions.project.json` 패턴으로 차단. 파일 단위 `.prettierignore` 는 유지                                                                                                     | 승인 대상, 허용                                      | 사용자 결정 2026-11-18. 196줄이 문서에 없는 줄 끝 형태였고 이유 주석이 없었다. 공용 grants 는 prettier-ignore 를 집계하지 않는다                                                     |
| case-ids 원장                      | 같은 계약을 다른 층에서 확인하는 ID 만 등록(R3·AN1). 번호만 겹친 ID 는 한쪽 계열을 번호 보존해 개명                                                                                                                    | 겹침 전부 등록                                       | 원장은 공유 승인이지 충돌 승인이 아니다                                                                                                                                              |
| blame 무시 목록                    | 기계적 서식 커밋만(`5a81bf5`). 개명 커밋(`64b896f`)은 kind 등록이 섞여 넣지 않음                                                                                                                                       | 개명 커밋 포함                                       | 파일 전체 개명은 git blame 이 따라간다. 정책 변경 줄의 출처를 가리지 않는다(Phase 4 감사)                                                                                            |
| 테스트 수집(P5 U1)                 | 폴더 기준 projects `scripts`·`harness-enforce`(자동)·`harness-self`(수동), `createHarnessTestPatterns`, `vitest.harness.config.ts` 흡수, 문서 guard 를 `harness/enforce/__tests__/wikiDocuments.guard.test.ts` 로 이동 | kind 로 자동·수동 구분, 설정 파일 둘 유지            | 사용자 결정 2026-11-18. 공용 패턴은 폴더로만 가른다. project 별 수집 1건 이상은 수동 수집 계약이 확인한다(passWithNoTests 는 루트 전용)                                              |
| grants 검사 배치(P5 U4)            | pre-commit(`--mode pre-commit`, 승인 시간 창) + 집행 테스트 full. CI range 백스톱 없음                                                                                                                                 | CI range 모드                                        | 사용자 결정 2026-11-18. 에이전트는 설정상 `--no-verify` 를 쓸 수 없다                                                                                                                |
| 억제 검사 인자의 출처(P5 U6)       | `package.json` 스크립트 `suppression:grants`·`suppression:secretlint` 한 곳. 훅이 `--mode`·`--now` 를 붙이고 집행 테스트가 같은 인자를 해석해 full 로 돈다                                                             | 테스트 상수, `collectSuppressionInvocations`         | 공용 수집기는 분석기 실행 파일만 인식해 `common-ts` 호출에 빈 결과(실측)                                                                                                             |
| secretlint 표지 금지 범위(P5)      | 추적 파일 전체, sas-devc gitlink·`.claude`·공용 하네스·`docs/prds` 제외                                                                                                                                                | 6개 PRD 문서 표현 수정                               | 사용자 결정 2026-11-18. secretlint 는 따옴표 인용을 표지로 따르지 않는다(실측)                                                                                                       |
| 금지 검사 파일 형식 공백(P5)       | 우회 코드 없이 sas-devc #76 으로 보고, 알려진 공백                                                                                                                                                                     | 저장소 보완 guard                                    | 사용자 결정 2026-11-18. 지금 추적 파일에 해당 표지 없음                                                                                                                              |
| 억제 승인 안내(R6 재확인)          | 저장소에 두지 않는다(README·훅 문구 없음)                                                                                                                                                                              | README 절, pre-commit 실패 문구                      | 사용자 결정 2026-11-18. 공용 메시지가 안내하지 않는다는 실측 보고 뒤 2026-11-17 결정 유지, 상류 #75                                                                                  |
| 버전 판정(P5 U8)                   | `semver` 7.8.6·`@types/semver` 7.8.0 정확 버전 devDependency(+`yaml` 2.9.1)                                                                                                                                            | 직접 판정                                            | 사용자 결정 2026-11-18                                                                                                                                                               |
| 승인 검사 분석기 범위(P5 U7)       | eslint·typescript 에 coverage·jscpd·knip 추가                                                                                                                                                                          | 2종 유지                                             | 측정 위반 0. Phase 6 게이트의 인라인 우회를 막는다                                                                                                                                   |
| 게이트 인자 잠금(P5 REFACTOR)      | `gitHooks.contract` 의 게이트 스크립트 정의를 `changeDetectorTest` 로 표시해 유지                                                                                                                                      | 삭제                                                 | 인자 약화 가드가 생길 때까지 `--max-warnings=0` 등의 약화를 막는다                                                                                                                   |
| 사본 실행의 원본 경로(P5 감사 F3)  | `testSandbox` 가 사본 실행 환경에 `SAS_WIKI_SOURCE_REPO` 를 넘기고 매니페스트 guard 가 그 경로의 서브모듈을 읽는다                                                                                                     | 사본에 서브모듈 채우기                               | v9fs 위 `test:harness` 에서 guard 가 항상 실패했다                                                                                                                                   |
| knip vitest 진입점(P5)             | `vitest.entry: []` — 각 project 의 include 만 진입점                                                                                                                                                                   | 플러그인 기본값                                      | 루트에 include 가 없으면 기본 `**/*.test.*` 가 서브모듈 테스트를 잡아 161건을 새로 보고                                                                                              |
| 공용 하네스 결함                   | 결함이 있어도 적용하고 #12 형식 상류 이슈로 보고, 진행 불가 시 그 phase 에서 대기                                                                                                                                      | 범위 축소                                            | 사용자 방침(2026-11-06)                                                                                                                                                              |

---

## Research Summary

**Market Context**

이 PRD 는 내부 품질 장치다. 기준 구현은 같은 사용자의 sas-devc(공용 하네스 생산자, 훅·린트·도구 설정)와 sas-memo(CI)다. 업계 관행으로는 knip 의 점진 도입(유형별 warn 에서 error 로), jscpd 의 baseline 으로 새 중복만 막는 방식, GitHub Actions 의 action SHA 고정, 시크릿 검사의 pre-commit + CI 이중 배치가 공식 문서로 권장된다.

**Technical Context** (research.md 요약)

- 공용 하네스는 빌드된 `dist` 로만 소비하며 공식 배치는 installer(`install.sh typescript` + `file:`)와 archive(.tgz) 둘이다. 서브모듈은 리비전 기록용이다.
- 7857fd8 대비 API 변경: `createRepositoryScanConfig` 삭제, `createNamingConfig` 에 `folderFilenameCase`·`filenameTokens` 필수와 테스트 이름 옵션 제거, `explicit-rules.json` 의 `scope` 거부. 나머지 팩토리 4개(`createPathConfig`·`createCommentConfig`·`createVitestConfig`·`createSuppressionConfig`)와 로더는 유효하다.
- 공용 CLI 는 `common-ts <명령> check`(exit 0/1/2)로 aliases·citations·test-targets·filename-tokens·case-ids·lint-bypass·rule-decisions·restricted-messages·suppression-*·copy 등을 제공한다. `--help` 는 불완전(#32)해 문서를 기준으로 쓴다.
- `copy run` 은 서브모듈·중첩 저장소를 오류로 거부한다(문서·코드, 실측 확인). `prePushSandbox`(커밋 스냅샷)는 대체 대상이 아니다.
- Vitest 5.0.5·pnpm 12.16.1 은 정식 릴리스다. Vitest 설정은 필수 수정이 없지만 coverage glob 매칭과 계측이 바뀌어 재측정이 필요하다. pnpm 12 는 `packageManager` 와 락파일을 함께 갱신해야 하고, `minimumReleaseAge` 1440분은 v11 부터의 기본값이다.
- secretlint·knip·jscpd 는 설치만 돼 있다. sas-devc·sas-memo 는 knip·jscpd 를 처음부터 error 로 둔다. secretlint staged 검사에는 `--no-glob` 이 필요하다. gitleaks 는 유지보수 모드다.
- 열린 sas-devc 이슈(#2·#28·#32·#57·#60·#63) 중 적용을 막는 것은 없다. #2 때문에 `pnpm audit` 은 비차단으로만 둘 수 있다.
- 거버넌스 제안: 승인 파일 접미 3종(`.json`·`.project.json`·`.grants.json`), 게이트 책임 경계(pre-commit 스테이징·pre-push 전체·CI 최종), 버전 정렬은 sas-devc SHA 갱신과 같은 변경에서.

---

_Generated: 2026-11-17_
_Status: DRAFT - needs validation_
