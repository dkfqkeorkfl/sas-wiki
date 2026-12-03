# Plan: Phase 6 cleanup — 전환 잔여물 정리와 보호 복구

## Summary

TS 전환이 남긴 `.mjs` 문자열 참조를 분류해 허용 목록 밖 0건으로 만들고, 그 상태를 양방향 가드 테스트로 고정한다. 전환용 정규식 `(?:mjs|ts)` 를 `ts` 로 좁히고, `helpers/*.mjs` 시절의 낡은 주석과 다른 PRD 계약의 'TS 전환 하지 않음' 문장을 고친다. 그 뒤 사용자가 harness 보호와 전역 ECC 훅 `pre:bash:commit-quality` 를 되살리고, 보호 상태에서 게이트가 통과하는지 확인한다. 마지막에 미뤄 둔 Windows 호스트 검증을 사용자에게 한 번에 요청한다.

## User Story

As a 이 저장소를 이어받는 개발자(사람·에이전트),
I want 코드와 주석이 현재 `.ts` 구조만 가리키고, 보호 장치가 원래대로 켜진 상태이기를,
So that 낡은 경로를 따라가 헤매지 않고, 보호된 하네스가 실수로 바뀌지 않는다.

## Problem → Solution

- 지금(2026-11-15 실측): `scripts/`·`harness/wiki-documents`·`harness/test-utils`·`README.md`·`AGENTS.md` 에 `.mjs` 문자열 362건(110파일). 전환용 정규식 `(?:mjs|ts)` 9파일. `helpers/*.mjs`·kebab 파일 이름을 가리키는 주석 다수(test-utils 머리 주석 "vitest 기본 include 는 `*.test.mjs` 만 잡으므로 helpers/*.mjs 는…" 7파일 등). `wiki-document-harness/contract.md:63` 에 "TypeScript 전환은 하지 않는다". harness 보호 해제(미커밋 `harness/common-hooks/config/protectedPaths.json`)와 `pre:bash:commit-quality` 비활성(그 터미널 실행 한정)이 남아 있다.
- 바뀐 뒤: `.mjs` 참조는 등록된 예외(부모 저장소용 껍데기 3개와 그 계약 테스트·README 안내·ESLint 블록, 옛 확장자의 부재를 단언하는 가드 등)뿐이고, 새 가드 테스트가 예외 밖 0건과 죽은 예외를 함께 잡는다. 주석은 현재 파일 이름을 가리킨다. 보호와 훅이 켜진 상태에서 tsc·린트·전체 테스트·커밋 훅이 통과한다.

## Metadata

- **Complexity**: Large(파일 수, 대부분 주석·문자열)
- **Source PRD**: `docs/prds/ts-strict-lint-migration/prd.md`
- **PRD Phase**: 6 cleanup
- **Estimated Files**: 약 110(UPDATE), CREATE 1(가드 테스트)

---

## UX Design

Internal change — no user-facing UX transformation. 사용자 쪽 변화는 보호·훅이 다시 켜지는 것뿐이다.

### Interaction Changes

| Touchpoint                              | Before               | After                                       | Notes                          |
| --------------------------------------- | -------------------- | ------------------------------------------- | ------------------------------ |
| 에이전트가 `harness/**` 를 고치려 할 때 | 허용(PRD 기간 해제)  | 보호 훅이 차단                              | 사용자가 복구                  |
| 커밋                                    | lint-staged 게이트만 | + 전역 ECC `pre:bash:commit-quality`        | 사용자가 그 비활성 실행을 끝냄 |
| 새 코드에 `.mjs` 경로                   | 막는 것 없음         | 가드 테스트(`pnpm run test`·푸시·CI)가 실패 | 예외는 레지스트리에 등록       |

---

## Mandatory Reading

| Priority | File                                                                                  | Lines            | Why                                                                                    |
| -------- | ------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------- |
| P0       | `scripts/__tests__/legacySweep.test.ts`                                               | 1-130, 300-360   | 예외 레지스트리(정확 경로·`covers`·`why`·`liveness`)와 양방향 강제(LS0·LS3·LS5)의 모범 |
| P0       | legacySweep 이 쓰는 추적 파일 스캔 도우미(`scripts/test-utils/` 아래)                 | all              | 스캔 재사용                                                                            |
| P0       | `scripts/{summary,feeds,wiki}.mjs`, `scripts/__tests__/cli.legacyEntrypoints.test.ts` | all              | 남길 껍데기와 그 계약                                                                  |
| P1       | `README.md`                                                                           | 906, 939 근처    | `.mjs` 언급(게이트 설명의 확장자 목록, 부모용 진입점 절)                               |
| P1       | `eslint.config.ts`                                                                    | 192-197          | `sas-wiki/legacy-shells` 블록(사용자 적용 파일, 수정하지 않음)                         |
| P1       | `scripts/__tests__/deadValues.guard.test.ts`                                          | 404-440, 525-584 | 옛 확장자 부재를 단언하는 가드(MD1·MD2) — `.mjs` 가 의도된 자리                        |
| P1       | `docs/prds/wiki-document-harness/contract.md`                                         | 63               | "TypeScript 전환은 하지 않는다"                                                        |
| P2       | `docs/prds/ts-strict-lint-migration/P2.rename-convert/plan.md`                        | 「구현 결과」    | Phase 6 으로 넘긴 주석 목록                                                            |

## External Documentation

없음(새 외부 의존·버전 판단 없음).

---

## Patterns to Mirror

### EXCEPTION_REGISTRY — 정확 경로와 존재 이유를 가진 예외

// SOURCE: scripts/**tests**/legacySweep.test.ts:107-125

```ts
// 각 엔트리는 **4요소**를 갖는다. 하나라도 없으면 등재하지 않는다:
//   ① `path`     정확 경로. glob·정규식 금지(LS5 가 강제)
//   ② `covers`   그 파일 안에서 **어떤 줄**이 면제되는지. 파일 통째 면제 금지
//   ③ `why`      "왜 이것은 레거시가 아닌가" 한 문장
//   ④ `liveness` ★ 그 예외가 **여전히 필요함**을 독립적으로 관측하는 방법(죽으면 LS3 red)
```

### SCOPE_FILTER — 스캔 대상 술어

// SOURCE: scripts/**tests**/legacySweep.test.ts:85-89

```ts
const isProductionSource = (rel: string) =>
  rel.startsWith('scripts/') &&
  /\.(?:mjs|ts)$/u.test(rel) &&
  !rel.includes('__tests__/') &&
  !rel.startsWith('scripts/test-utils/')
```

### LEGACY_SHELL — 부모용 껍데기(남긴다)

// SOURCE: scripts/feeds.mjs:1-11

```js
#!/usr/bin/env node
// 부모 저장소(sas-webfront) 개발 서버가 이 경로를 자식 프로세스로 띄운다.
// 부모가 `.ts` 경로로 옮기면 지운다.
import { main } from './feeds.ts'
```

---

## Files to Change

| File                                                                                       | Action        | Justification                                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/__tests__/<이름>.guard.test.ts`(가드, 이름은 기존 관례로 RED 에서 확정)           | CREATE        | `.mjs` 참조의 예외 밖 0건·죽은 예외·코퍼스 비공허를 강제                                                                                       |
| `scripts/**`·`harness/wiki-documents/**`·`harness/test-utils/**` 의 `.mjs` 참조 약 105파일 | UPDATE        | 낡은 주석·경로 정정, 테스트 픽스처 이름을 `.ts` 로, `(?:mjs                                                                                    | ts)`를`ts` 로 |
| `README.md`                                                                                | UPDATE        | 낡은 `.mjs` 언급 정리(부모용 진입점 절은 유지)                                                                                                 |
| `docs/prds/wiki-document-harness/contract.md`                                              | UPDATE        | :14·:23-25·:35-36·:51·:56·:58·:63·:158 의 현재형 문장(린트 미도입, 전수 개명·TS 전환 안 함, `.mjs` 이름 규칙)에 이 PRD 에서 바꿨다는 사후 기록 |
| `harness/common-hooks/config/protectedPaths.json`                                          | 사용자 복구   | 커밋하지 않던 보호 해제를 되돌린다(에이전트는 손대지 않는다)                                                                                   |
| 메모리 `harness-unlock-uncommitted`·`commit-quality-hook-off`                              | UPDATE/DELETE | 복구 뒤 낡은 사실 정리                                                                                                                         |

## NOT Building

- sas-devc 공용 하네스, R11 원장, knip·jscpd·시크릿 검사, 판정표 가드 배선 — 다음 PRD(판정 일지 내용의 사용자 재확인은 Task 3 ④ 에서 한다). `AGENTS.md` 원장 안내도 원장이 없으므로 다음 PRD.
- `scripts/{summary,feeds,wiki}.mjs` 껍데기와 `cli.legacyEntrypoints` 테스트 제거 — 부모 저장소(sas-webfront)가 `.ts` 경로로 옮긴 뒤. 이 phase 에서는 예외로 등록하고 남긴다.
- `eslint.config.ts` 수정 — `legacy-shells` 블록은 껍데기가 남는 동안 필요하다.
- 공용 주석 규칙에 걸리는 남은 주석 235건·제목 36건 — 다음 PRD(공용 하네스와 함께).
- 다른 PRD(wiki-document-harness)의 PRD 본문·plan 의 역사 기록 — 당시 결정의 기록이므로 고치지 않는다. 계약(contract.md)의 현재형 문장만 사후 기록을 단다.
- GitHub CI 첫 실행 확인 — PR 단계(`sas-prp-pr`).
- 뮤테이션 — PR 직전까지 보류.

---

## Step-by-Step Tasks

### Task 1: `.mjs` 참조 분류와 가드(RED)

- **ACTION**: 남은 `.mjs` 참조를 분류하고, 예외 레지스트리를 가진 가드 테스트를 쓴다.
- **IMPLEMENT**:
  - 스캔 범위: 추적 파일 중 `scripts/`, `harness/wiki-documents/`, `harness/test-utils/`, `README.md`, `AGENTS.md`, `package.json`, `vitest*.config.ts`, `eslint*.config.ts`, `tsconfig.json`, `.github/`, `.husky/`(`.husky/_` 제외). 문서 폴더(`docs/`)·`wiki/`·서브모듈·`harness/common-*` 는 범위 밖.
  - 패턴: `\.mjs\b`.
  - 예외 레지스트리(legacySweep 4요소 규범): 정확 경로 + 면제 줄 범위(파일 통째 금지) + 이유 + liveness. 예상 예외(분류 결과로 확정):
    - `scripts/{summary,feeds,wiki}.mjs` 자체(파일 이름) — liveness: 파일이 존재한다.
    - `scripts/__tests__/cli.legacyEntrypoints.test.ts` 의 껍데기 경로 — liveness: 껍데기가 존재한다.
    - `README.md` 「부모가 쓰는 `.mjs` 진입점」 절 — liveness: 껍데기가 존재한다.
    - `eslint.config.ts` `sas-wiki/legacy-shells` 블록의 `scripts/*.mjs` — liveness: 껍데기가 존재한다.
    - 옛 확장자의 **부재**를 단언하는 가드(예: deadValues MD1·MD2 의 `fingerprint.mjs`) — liveness: 그 단언 줄이 남아 있고 대상 파일이 없다.
  - 양방향: 예외 밖 0건(과다), 죽은 예외(과소) red, 코퍼스 비공허(스캔 파일 수 하한), 예외 경로는 정확 경로만(glob 금지), 감도 증명(임시 저장소의 `.mjs` 참조 1건을 잡는다).
  - 이 RED 는 지금 상태에서 예외 밖 참조가 수백 건이라 실패한다(의도). 예외 레지스트리는 위 범주로 먼저 쓰고, 분류 중 새 정당한 범주가 나오면 이유와 함께 보고한다.
- **MIRROR**: EXCEPTION_REGISTRY, SCOPE_FILTER.
- **GOTCHA**:
  - 가드 파일 자신이 `.mjs` 를 패턴으로 적어야 한다 — 기존 가드의 자기 참조 회피 방식(조각 잇기)을 따르거나, 자기 자신을 이유와 함께 예외로 둔다.
  - 파일 이름은 기존 이름 규칙(`<subject>.<kind>.test.ts`, `.guard` 는 자동 수집)을 따른다.
- **VALIDATE**: 새 가드가 예외 밖 참조 목록(파일:줄)을 내며 실패한다.

### Task 2: 참조 정리(GREEN)

- **ACTION**: 예외 밖 `.mjs` 참조를 모두 고쳐 가드를 통과시킨다.
- **IMPLEMENT**:
  - 주석: 옛 파일 이름(`helpers/tmp-git-vault.mjs`, `feed.mjs`, `invariants.mjs`, `*.test.mjs` 등)을 현재 경로(`test-utils/tmpGitVault.ts` 등)로 바꾸거나, 이름이 필요 없는 문장이면 이름을 뺀다. test-utils 7파일의 "vitest 기본 include 는 `*.test.mjs` 만 잡으므로 helpers/*.mjs 는 테스트로 수집되지 않는다" 는 현재 수집 규칙(`vitest.config.ts` include)에 맞게 고치거나 지운다. Phase 2 가 넘긴 항목(`serving.costProfile` 의 `helpers/` 설명, `deadValues.guard` 토큰 블록의 번호·옛 경로, 각 도우미의 `helpers/*.mjs` 설명) 포함.
  - 코드·테스트의 전환용 정규식 `(?:mjs|ts)` → `ts`. 단, 옛 확장자의 부재를 단언하는 가드는 `.mjs` 를 그대로 검사한다(예외).
  - 테스트 픽스처가 임시 저장소에 만드는 파일 이름(`offender.mjs`, `text.mjs`, `clean-a.mjs` 등)은 스캐너 범위가 `.ts` 로 좁혀지면 `.ts` 로 바꾼다.
  - 실측 수치를 담은 주석(예: "실측 162 · `.mjs` 131")은 사실 기록이면 현재 수치로 갱신하거나 시점을 밝힌다. 하한 리터럴을 쓰는 단언의 값은 바꾸지 않는다(필요하면 보고).
  - `README.md:906` 의 "`.js`·`.mjs`·`.ts` 파일은" 과 `package.json` lint-staged glob `*.{js,mjs,ts}` 는 `.mjs` 껍데기가 남는 동안 필요하다. 유지하고 예외로 등록한다.
  - `docs/prds/wiki-document-harness/contract.md` 의 현재형 문장 중 이 PRD 가 바꾼 것에 사후 기록을 단다: :14·:158(린트 미도입), :63(전수 개명·TypeScript 전환 안 함), :23-25·:35-36·:51·:56·:58(`.mjs` 파일 이름·`.test.mjs`·`.helpers.mjs` 규칙). 문장을 지우지 않고 "(이후 `ts-strict-lint-migration` 에서 …했다.)" 꼴로 덧붙인다. 이 파일은 가드 스캔 범위(`docs/` 제외) 밖이라 수동으로 확인한다.
  - 기계적 치환 위주의 정리 커밋(주석·경로·확장자 일괄 치환)은 SHA 를 `.git-blame-ignore-revs` 에 더한다(Phase 2 와 같은 방식, 별도 커밋).
- **MIRROR**: 기존 주석 어조(한국어, 사실 위주).
- **GOTCHA**:
  - 일부 가드는 소스 문자열을 스캔한다(deadValues, legacySweep, serving.costProfile, readme.* 계약). 문자열을 바꾸면 그 가드의 단언이 달라질 수 있다. 바꾸기 전에 해당 문자열을 rg 로 찾고, 단언이 깨지면 의도를 보존하는 쪽으로 단언을 같이 고친다(약화 금지, 보고).
  - 하네스 테스트(`harness/wiki-documents/__tests__`)는 `pnpm run test:harness` 로 수집된다. 둘 다 돌린다.
  - 범위가 크다(약 105파일). 폴더 단위 묶음으로 나눠 진행하고 묶음마다 관련 테스트를 돌린다.
- **VALIDATE**: Linux 복사본에서 새 가드·tsc·두 린트·prettier 0, `pnpm run test`·`test:harness` 전체 통과.

### Task 3: harness 보호 복구와 차단 확인(사용자 + 에이전트 확인)

- **ACTION**: Task 1·2 가 커밋된 뒤 사용자가 보호를 되살리고, 에이전트가 차단 동작을 확인한다.
- **IMPLEMENT**:
  1. 에이전트: 남은 harness 편집이 없는지 확인하고 사용자에게 복구를 요청한다. 복구 방법은 사용자가 정한다(예: `! git checkout -- harness/common-hooks/config/protectedPaths.json`). 에이전트는 이 파일을 직접 되돌리지 않는다.
  2. 에이전트: 보호 상태에서 `harness/wiki-documents/` 아래 파일에 대한 Edit 시도가 보호 훅에 차단되는지 확인한다(차단되면 성공, 실제 변경 없음). 우회 시도는 하지 않는다.
  3. 에이전트: 보호 상태의 Linux 복사본에서 tsc·두 린트·`format:check`·`test`·`test:harness`, 문서 한 줄 커밋으로 커밋 훅, `/workspace` 에서 로컬 bare 원격(스크래치패드)으로 실제 push 해 pre-push 훅(v9fs 임시 클론 경로)이 통과하는지 확인한다. GitHub 로는 push 하지 않는다.
  4. 사용자: 보호 해제 중에 만든 판정 일지 `harness/enforce/rule-decisions.json`(와 같은 폴더의 승인 파일)의 내용을 다시 확인한다. 가드 배선과 공용 하네스 연결은 다음 PRD 몫이다. 에이전트는 확인용 요약(항목 수, 정본·보조 판정 분포, 바뀐 이력)만 준비한다.
- **GOTCHA**: 보호 훅의 경로 판정 오탐(sas-devc #14 류)은 우회하지 않고 보고한다.
- **VALIDATE**: `git status` 에 `protectedPaths.json` 변경 없음, 차단 확인 기록, 게이트 통과.

### Task 4: 전역 ECC 훅 `pre:bash:commit-quality` 복구(사용자)

- **ACTION**: 사용자에게 비활성 실행(`ECC_DISABLED_HOOKS=…pre:bash:commit-quality … claude -r`)을 끝내고 일반 실행으로 다시 열도록 안내한다.
- **IMPLEMENT**: 복구 뒤 문서 한 줄 커밋과 `.ts` 한 파일 커밋으로 그 훅과 lint-staged 가 함께 통과하는지 확인한다. 그 훅의 비밀값 검사를 이 저장소 게이트가 대신하지 않는다(시크릿 검사는 다음 PRD)는 점을 사용자에게 알린다.
- **VALIDATE**: 두 커밋이 훅 통과, 메모리 `commit-quality-hook-off` 갱신 또는 삭제.

### Task 5: Windows 호스트 검증 요청(사용자, 마지막)

- **ACTION**: 미뤄 둔 Windows 호스트 항목을 한 번에 요청하고 결과를 기록한다.
- **IMPLEMENT**: 사용자에게 Windows 호스트(Git Bash)에서 실행할 명령과 기대 결과를 한 목록으로 준다.
  - `node -v`(24.15 이상), `pnpm install`(네이티브 바인딩·Defender 반응)
  - `stat -f -c %T .` 출력(v9fs 가 아니어야 함)
  - `pnpm run typecheck`(시간), `pnpm run lint`(시간), `pnpm run format:check`
  - `pnpm test`(제자리 실행, 시간, 통과 수 — 기준 1,441건 이상), `pnpm run test:harness`
  - 문서 한 줄 커밋(커밋 훅 시간), 로컬 bare 원격으로 push(푸시 훅 시간, 제자리 경로)
  - Phase 1 기준선의 알려진 위험: `GIT_CONFIG_GLOBAL=/dev/null` 단언, `sh` 로 훅을 띄우는 테스트
  - 의존성을 설치하지 않은 호스트에서 커밋하면 커밋 훅의 `checkDocIds` 가 `uuid`(devDependency)를 못 찾아 실패한다(Phase 5 리서치 U8). README 의 「git 훅과 CI」 에 "훅은 `pnpm install` 을 한 환경에서 돈다" 를 적을지 결과를 보고 사용자와 정한다.
- **VALIDATE**: 결과 표. 실패 항목은 이 PRD 에서 고칠지 후속으로 미룰지 사용자가 정한다.

### Task 6: sas-devc #62 후속 코멘트와 메모리 정리

- **ACTION**: 먼저 #62 에 상류 결정(코멘트·닫힘·sas-devc 변경)이 났는지 확인한다. 났으면 이 저장소가 맞출 변경을 사용자에게 보고하고(이 PRD 에서 할지 다음 PRD 에서 할지 사용자가 정한다), 안 났으면 이슈 #62 에 sas-wiki 구현과 실측(임시 클론·사본 방식, 시간, 실제 push 검증이 찾은 함정: pnpm 11 `verifyDepsBeforeRun` 의 링크된 node_modules 삭제 시도, 로컬 clone 소유자 검사의 `.git` 경로, 재사용 경로 검증)을 코멘트로 보탠다(이슈 본문에서 약속). 플랫폼 전용 제안은 넣지 않는다.
- **IMPLEMENT**: 메모리 `harness-unlock-uncommitted`(보호 복구로 예외 소멸), `commit-quality-hook-off`(복구 완료) 를 갱신·삭제하고 MEMORY.md 색인을 맞춘다.
- **VALIDATE**: 코멘트 URL, 메모리 색인 일치.

---

## Testing Strategy

| Test                    | Input                                               | Expected Output  | Edge Case?       |
| ----------------------- | --------------------------------------------------- | ---------------- | ---------------- |
| mjs 가드: 예외 밖 0건   | 추적 파일 스캔                                      | 위반 0           |                  |
| mjs 가드: 죽은 예외     | 예외 대상이 사라진 레지스트리                       | red              | 껍데기 제거 시   |
| mjs 가드: 코퍼스 비공허 | 스캔 파일 수                                        | 하한 이상        | 스캔 0 통과 방지 |
| mjs 가드: 정확 경로     | 레지스트리 경로                                     | glob·정규식 없음 |                  |
| mjs 가드: 감도          | 임시 저장소에 `.mjs` 참조 1건                       | 그 파일:줄 보고  | legacySweep 선례 |
| 기존 가드 회귀          | deadValues·legacySweep·serving.costProfile·readme.* | 통과             | 문자열 변경 영향 |

---

## Validation Commands

`/workspace` 는 v9fs 라 `pnpm test` 는 임시 사본에서 돈다. 전체 검증은 Linux 복사본(세션 스크래치패드 `p4/fv.sh`)도 쓴다.

```bash
pnpm run typecheck
pnpm run lint
pnpm exec eslint --config eslint.untyped.config.ts --max-warnings=0 .
pnpm run format:check
pnpm run test
pnpm run test:harness
```

EXPECT: 모두 0·통과(test 1,441건·test:harness 307건 이상). 뮤테이션은 돌리지 않는다.

### Manual Validation

- [x] 보호 복구 뒤 harness 편집이 차단된다
- [ ] commit-quality 훅 복구 뒤 커밋 두 종류가 통과한다(사용자 결정으로 다음 PRD 로 미룸)
- [ ] Windows 호스트 결과 표(사용자 결정으로 미룸, 미검증)

---

## Acceptance Criteria

- [x] `.mjs` 참조는 등록된 예외뿐이고 가드가 이를 고정한다
- [x] 전환용 `(?:mjs|ts)` 가 남지 않는다(부재 가드의 의도된 `.mjs` 제외)
- [x] 낡은 `helpers/*.mjs` 주석이 남지 않는다
- [x] 보호가 복구된 상태에서 게이트가 통과한다(전역 훅 복구는 사용자 결정으로 다음 PRD)
- [ ] Windows 호스트 검증 결과가 기록된다(사용자 결정으로 미룸, 미검증)

## Completion Checklist

- [x] 단언 약화 없음, 억제 주석 없음
- [x] 주석이 plan·PRD 를 참조하지 않음
- [x] `eslint.config.ts`·`protectedPaths.json` 을 에이전트가 고치지 않음
- [x] 메모리 정리

## Risks

| Risk                                             | Likelihood | Impact | Mitigation                                  |
| ------------------------------------------------ | ---------- | ------ | ------------------------------------------- |
| 소스 문자열을 스캔하는 가드가 주석 변경으로 깨짐 | H          | M      | 바꾸기 전 rg, 묶음마다 관련 테스트          |
| 정리 범위(약 105파일)가 커서 한 번에 검토 어려움 | M          | M      | 폴더 단위 묶음                              |
| 보호 복구 뒤 남은 harness 수정이 필요해짐        | M          | M      | Task 1·2 를 복구 전에 끝내고 전체 회귀 확인 |
| Windows 호스트에서 새 실패                       | M          | M      | 사용자가 처리 시점 결정                     |

## Notes

- SAS Research: 생략 — 신규 외부 의존·버전 호환성 판단이 없고, 기존 확립 패턴(legacySweep 의 예외 레지스트리·양방향 가드, 기존 주석 어조)만 쓴다.
- 실측(2026-11-15): `.mjs` 362건/110파일(스캔 범위 `scripts`·`harness/wiki-documents`·`harness/test-utils`·`README.md`·`AGENTS.md`), `(?:mjs|ts)` 9파일, test-utils 머리 주석의 낡은 수집 설명 7파일, 껍데기 3개(부모 사용 중).
- Phase 5 에서 넘어온 것 중 GitHub CI 첫 실행은 PR 단계, pnpm `verifyDepsBeforeRun` 명시와 pnpm·Node 통일은 사용자와 시점을 정할 일이라 이 phase 에서 하지 않는다. sas-devc #62 는 Task 6. 임시 사본·클론 위치(`/tmp/sas-wiki-*`)는 README 에 이미 적혀 있다.
- harness 보호는 Task 1·2 를 마친 뒤 복구한다(그 뒤에는 harness 를 고칠 수 없다).

---

## 구현 결과

- **커밋**: `74f2745`(plan) 뒤 `a0b8ba6`(RED 가드)·`bef36fe`(GREEN 정리)·`062c87b`(blame 무시 목록)·`67751fc`(REFACTOR + phase 감사 수정).
- **옛 확장자 정리(Task 1·2)**: 참조 352건(110파일)을 `.ts` 경로로 고쳤다. 남긴 것은 부모 저장소가 쓰는 껍데기 `scripts/{summary,feeds,wiki}.mjs` 와 그 테스트(`cli.legacyEntrypoints`), README 「부모가 쓰는 .mjs 진입점」 절, lint-staged 확장자 줄, 부재 가드(deadValues MD2)다. 새 가드 `scripts/__tests__/legacyExtension.guard.test.ts` 가 예외 레지스트리(정확 경로·covers·why·liveness)로 예외 밖 0건을 고정하고, 죽은 예외를 양방향으로 잡으며, 코퍼스 하한(200파일, 실측 231)과 감도(임시 저장소의 참조 1건)를 단언한다. 껍데기 예외의 liveness 는 주석·빈 줄을 뺀 코드가 이름별 정본 줄 목록과 같을 때만 유지되므로 껍데기에 다른 코드가 끼면 red 가 된다(LF 외 줄 끝 문자 뒤 숨긴 코드 포함). 전환용 `(?:mjs|ts)` 와 낡은 `helpers/*.mjs` 주석은 남지 않았다. `wiki-document-harness/contract.md` 의 'TS 전환·린트 도입 제외' 6곳에 사후 기록을 달았다.
- **보호 복구(Task 3, 2026-11-16)**: 사용자가 `protectedPaths.json` 을 되돌렸다. harness 파일 Edit 가 `[protect-paths] "**/harness/**"` 로 차단되는 것을 확인했고, 보호 상태에서 tsc·타입 인식·비타입 린트·prettier 0, test 1,449건·test:harness 307건 통과, `/workspace` 에서 로컬 bare 원격으로 실제 push 가 임시 클론 경로로 네 게이트를 통과했다. 판정 일지 `harness/enforce/rule-decisions.json` 은 사용자가 재확인했다("확인했고 문제 없음").
- **전역 훅 복구(Task 4)**: 하지 않았다. 사용자 결정(2026-11-17) "훅복구도 우선 sas-devc적용전까지 잠시 대기". `pre:bash:commit-quality` 는 꺼진 채이고, sas-devc 공용 하네스를 적용하는 다음 PRD 에서 되살린 뒤 문서·`.ts` 커밋으로 확인한다. 그동안 그 훅의 console.log·debugger·비밀값 검사가 꺼져 있고 이 저장소 게이트는 비밀값 검사를 대신하지 않는다.
- **Windows 호스트 검증(Task 5)**: 하지 않았다. 사용자 결정(2026-11-17) "호스트 확인은 우선 넘어가줘". 실행 목록(버전·`pnpm install`·`stat -f -c %T .`·typecheck·lint·format:check·제자리 `pnpm test`·`test:harness`·빈 커밋·로컬 bare 원격 push)은 사용자에게 전달했고, 알려진 위험(`GIT_CONFIG_GLOBAL=/dev/null` 단언, `sh` 로 훅을 띄우는 테스트, 의존성 없는 호스트의 `uuid` 커밋 실패와 README 안내 여부)은 미결이다.
- **sas-devc #62(Task 6)**: 상류 결정이 없어 구현과 실측, 실제 push 가 찾은 함정을 [코멘트](https://github.com/dkfqkeorkfl/sas-devc/issues/62#issuecomment-6883303659)로 보탰다. 메모리는 보호 해제 예외를 지우고 훅·Windows 항목을 미룬 상태로 갱신했다.
- **감사**: GREEN 뒤 mini 감사 지적(vitest bin 해석 등)을 고쳤다. phase 마지막은 mini(변경 대부분이 주석 정리와 새 가드 하나). 1차 Medium 2(Windows 경로 구분자, 껍데기 의미 검사 공백)·Low 2 → 재감사 3회 뒤 CLEAN. 회귀(Linux 복사본): test 1,449건·test:harness 307건 통과, tsc·두 린트·prettier 0.
- **미검증**: Windows 호스트 전부, 전역 커밋 품질 훅 복구 뒤 커밋, GitHub CI 실제 실행, 뮤테이션(PR 직전까지 보류).
