# Plan: P1 제목 id 공개 모듈과 규칙 전환 (`headingIds.ts` · 서빙 경로 격리 · README 앵커 검사 전환)

## Summary

저장소 안 제목 id 규칙을 `github-slugger` 2.0.0 동작(R1) 하나로 만들고, 소비자·검사기·README 가 함께 쓰는 공개 모듈 `scripts/lib/headingIds.ts`(`slug`·`createSlugger`)를 연다. 이 모듈은 조회 경로(summary·feeds·wiki 와 `parse`·`derive`·`parseVault`)에서 도달할 수 없어야 하므로 ESLint 금지 zone · 실행 로드 관측 · 정적 import 폐쇄 검사 세 겹으로 격리한다. 기계가 읽는 `contract.json` 에 모듈 표면을 싣고, README 앵커 검사의 자작 근사(`githubSlug`)를 공개 `slug` 로 대체한다. 실제 위키 문서와 기존 위키링크 해석(`slugifyHeading`·`derive.ts`)은 이 phase 에서 건드리지 않는다.

## User Story

As a 이 저장소의 유지보수자이자 소비자(sas-webfront) 개발자,
I want 제목 id 규칙이 표준 패키지 한 곳에 정의되고 같은 코드로 호출되기를,
So that 렌더 id · 링크 검사 · README 앵커가 같은 결과를 내고 규칙이 갈라지지 않는다.

## Problem → Solution

위키 본문은 `slugifyHeading`(자작·`-+` 축약), README 앵커 검사는 `githubSlug`(GitHub 근사), 소비자는 `slug.ts` 복사본(접미사 `-2`)을 써서 규칙이 셋이다 → 공개 `headingIds.ts` 가 SSOT 가 되고 저장소 안 비-위키 쪽 사용처(README 검사)가 그것을 쓴다. 위키 본문·위키링크 쪽 `slugifyHeading` 은 Phase 3 에서 위키링크와 함께 삭제한다.

## Metadata

- **Complexity**: Medium (신규 의존성 1 · 신규 모듈 1 · 설정 3(eslint·knip·contract.json) · 테스트 개정 5 · 신규 테스트 4)
- **Source PRD**: `docs/prds/markdown-links/prd.md`
- **PRD Phase**: 1 — 제목 id 공개 모듈과 규칙 전환
- **Estimated Files**: 신규 5(모듈 1·테스트 4) + 개명 1 + 수정 10 내외

---

## UX Design

N/A — 내부 변경. 소비자(sas-webfront)에게 보이는 변화는 `contract.json` 의 `modules` 키 추가와 공개 모듈 신설뿐이며 응답(summary·feeds·wiki)은 바뀌지 않는다.

### Interaction Changes

| Touchpoint       | Before                | After                                | Notes                                                 |
| ---------------- | --------------------- | ------------------------------------ | ----------------------------------------------------- |
| 소비자 제목 id   | 자체 `slug.ts` 복사본 | 공개 `headingIds.ts`(전달은 Phase 4) | 이 phase 는 모듈만 연다                               |
| `contract.json`  | 최상위 7키            | `modules` 추가(8키)                  | 엄격 판독기·fixture 같은 커밋에서 갱신                |
| README 앵커 검사 | `githubSlug` 근사     | 공개 `slug`                          | 「두 슬러거는 달라야 한다」 단언은 양성 단언으로 교체 |

---

## Mandatory Reading

| Priority | File                                                        | Lines                                          | Why                                                                                                            |
| -------- | ----------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| P0       | `docs/prds/markdown-links/prd.md`                           | Phase 1 상세·Decisions Log·Open Questions      | 범위와 성공 신호                                                                                               |
| P0       | `docs/prds/markdown-links/contract.md`                      | §3 · AC1~AC5                                   | 공개 모듈 계약과 수용 기준                                                                                     |
| P0       | `docs/prds/markdown-links/architecture.md`                  | 모듈·서빙 격리·Knip·contract.json 절           | 설계 근거                                                                                                      |
| P0       | `scripts/test-utils/githubSlug.ts`                          | 전체                                           | 제거할 `githubSlug` 와 남길 README 스캔 헬퍼의 경계                                                            |
| P0       | `scripts/__tests__/readme.invariant.source-scan.test.ts`    | 33~~60 · 121~~190                              | `githubSlug`·`slugifyHeading` 사용 지점, 교체 대상                                                             |
| P0       | `scripts/test-utils/contractFile.ts`                        | 49~~122 · 208~~222                             | 엄격 키 판독기(`readRecord`)                                                                                   |
| P0       | `scripts/__tests__/servingCostProfile.invariant.test.ts`    | 60~~135 · 237~~340                             | 로드 관측 관찰자 6종(`warm`·`warmFeeds`·`hitFeeds`·`hitWiki`·`argumentErrorSummary`·`coldFeeds`)과 `countUrls` |
| P0       | `scripts/test-utils/runtimeLoad.ts`                         | 53~74                                          | `SCHEMA_VALIDATOR_PACKAGES` 허용 목록(불변)                                                                    |
| P1       | `eslint.config.ts`                                          | 379~414 (`import-x/no-restricted-paths` zones) | zone 추가 위치                                                                                                 |
| P1       | `knip.config.ts`                                            | `entry`                                        | 진입점 선언 방식과 주석 관례                                                                                   |
| P1       | `scripts/__tests__/publicContract.contract.test.ts`         | 160~210                                        | 계약 fixture(최소 정상 입력)와 거절 케이스                                                                     |
| P1       | `harness/test-utils/repositoryPolicy.ts`                    | 113~116                                        | 실제 ESLint 설정을 쓰는 `repositoryLinter()`                                                                   |
| P2       | `scripts/lib/schemaValidator.ts`                            | 1~10                                           | 서드파티 import 방식·`dependencies` 선례(ajv)                                                                  |
| P2       | `.claude/skills/sas-tdd-implement/references/lock-tests.md` | 판정·허용                                      | 값 재기입(잠금) 회피 기준                                                                                      |

## External Documentation

| Topic            | Source                                                                                                                                    | Key Takeaway                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 의존성 선언 의미 | npm Docs「Specifying dependencies and devDependencies in a package.json file」, npm Docs「package.json › dependencies / devDependencies」 | `dependencies` 는 운영에서 필요한 패키지, `devDependencies` 는 로컬 개발·테스트용                                             |
| 설치 범위        | pnpm Docs「pnpm install › --prod」                                                                                                        | `--prod` 는 devDependencies 를 설치하지 않는다 — 공개 모듈이 쓰는 런타임 패키지는 `dependencies` 로 선언하는 편이 의미가 맞다 |
| 슬러거 규칙·상태 | `Flet/github-slugger` README·소스(`index.js`), npm 레지스트리 메타 (상위 research.md 에 교차검증 기록)                                    | 2.0.0 ISC·의존성 0·ESM, `slug(string)` 함수와 `GithubSlugger` 클래스, 중복은 `-1`·`-2`                                        |

---

## Patterns to Mirror

### 서드파티 import·의존성 선언 선례

```ts
// SOURCE: scripts/lib/schemaValidator.ts:3
import { Ajv2020 } from 'ajv/dist/2020.js'
```

`package.json` 의 `dependencies` 에 `"ajv": "8.20.0"`(정확 고정, `saveExact: true`).

### 엄격 키 판독기

```ts
// SOURCE: scripts/test-utils/contractFile.ts:208-222
function readRecord(
  value: unknown,
  at: string,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  const record = readOpenRecord(value, at)
  const missing = required.filter((key) => !Object.hasOwn(record, key))
  if (missing.length > 0) throw new TypeError(`${at}: 빠진 키 ${missing.join(', ')}`)
  const allowed = new Set([...required, ...optional])
  const extra = Object.keys(record).filter((key) => !allowed.has(key))
  if (extra.length > 0) throw new TypeError(`${at}: 계약에 없는 키 ${extra.join(', ')}`)
  return record
}
```

### 로드 관측 단언

```ts
// SOURCE: scripts/__tests__/servingCostProfile.invariant.test.ts:129-130
const countUrls = (observation: CliObservation, fragment: string) =>
  observation.loadedUrls.filter((url) => url.includes(fragment)).length
```

### import zone

```ts
// SOURCE: eslint.config.ts:389-397
{
  target: ['./scripts/*.ts', './scripts/lib/*.ts'],
  from: ['./scripts/__tests__', './scripts/lib/__tests__', './scripts/lib/__fixtures__'],
  message: '제품 코드에서 테스트 자산을 import 하지 않는다',
},
```

### 테스트 파일 이름·종류

`대상.종류.test.ts` (`.test`·`.contract`·`.invariant`·`.source-scan`). 가까운 import 는 상대경로, 먼 import 는 `#scripts/*` 별칭. 테스트 제목에 PRD 사례 ID(R·AC 번호)를 쓰지 않는다(`harness/enforce/case-ids.json` 충돌).

---

## Files to Change

### 제품 코드·설정

| File                                 | Action | Justification                                                                                   |
| ------------------------------------ | ------ | ----------------------------------------------------------------------------------------------- |
| `package.json`                       | UPDATE | `dependencies` 에 `"github-slugger": "2.0.0"`                                                   |
| `pnpm-lock.yaml`                     | UPDATE | `pnpm add` 결과(직접 편집 금지)                                                                 |
| `scripts/lib/headingIds.ts`          | CREATE | `slug`·`createSlugger` 래퍼                                                                     |
| `knip.config.ts`                     | UPDATE | `entry` 에 `scripts/lib/headingIds.ts` 추가(주석으로 외부 소비 진입점임을 밝힘, 억제 주석 금지) |
| `eslint.config.ts`                   | UPDATE | `import-x/no-restricted-paths` 에 조회 경로 → `headingIds.ts` zone 추가                         |
| `scripts/contract.json`              | UPDATE | `modules.headingIds` 추가                                                                       |
| `scripts/test-utils/contractFile.ts` | UPDATE | `PublicContract.modules` 타입 + `readModules` + `parsePublicContract` 최상위 키                 |

### 테스트·지원

| File                                                                                                        | Action                    | Justification                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/__tests__/headingIds.test.ts`                                                                  | CREATE                    | `slug`·`createSlugger` 동작(리터럴 코퍼스·무상태·접미사)                                                                                                   |
| `scripts/lib/__tests__/headingIds.contract.test.ts`                                                         | CREATE                    | 실제 위키 제목 전수가 `github-slugger` 직접 호출과 같은 값(비공허 하한 포함)                                                                               |
| `scripts/lib/__tests__/headingIds.source-scan.test.ts`                                                      | CREATE                    | 모듈의 import 가 `github-slugger` 하나뿐(Node 내장 없음)·세 CLI 의 정적 import 폐쇄에 없음                                                                 |
| `scripts/lib/__tests__/headingIdsZone.guard.source-scan.test.ts`                                            | CREATE                    | 실제 ESLint 설정으로 `parse.ts`·`derive.ts`·`parseVault.ts`·CLI 진입점이 `headingIds.ts` 를 import 하면 실패하고 테스트 경로는 허용됨 (위치 확정은 Task 1) |
| `scripts/test-utils/githubSlug.ts` → `scripts/test-utils/readmeMarkdown.ts`                                 | RENAME(`git mv`) + UPDATE | `githubSlug` 함수와 「근사」 머리 주석 제거, README 스캔 헬퍼(`extractHeadings`·`extractAnchorLinks`·`extractMarkerBlock`·`readMarkdown`)만 남김           |
| `scripts/__tests__/readme.invariant.source-scan.test.ts`                                                    | UPDATE                    | `githubSlug` → 공개 `slug`, 「달라야 한다」 단언 → 양성 단언                                                                                               |
| `scripts/__tests__/readme.contract.source-scan.test.ts` · `readmePayloadShape.contract.source-scan.test.ts` | UPDATE                    | 동적 import 경로만 `readmeMarkdown.ts` 로                                                                                                                  |
| `scripts/__tests__/publicContract.contract.test.ts`                                                         | UPDATE                    | fixture 에 `modules`, 모듈 표면 결속·거절 케이스                                                                                                           |
| `scripts/__tests__/servingCostProfile.invariant.test.ts`                                                    | UPDATE                    | 관찰자 전부에 `headingIds.ts` 로드 0 · `unexpectedNodeModuleUrls` 빈 배열                                                                                  |

## NOT Building

- 위키 문서 변환·`slugifyHeading`·`withDedupSuffix`·`derive.ts` 의 앵커 해석·위키링크 코드 삭제(Phase 3).
- 링크·제목 검사기와 mdast 파서 devDependency 4개(Phase 2). `github-slugger` 이외의 의존성은 이 phase 에서 추가하지 않는다.
- README 본문(위키링크 절·소비자 절)·`docs/memory`·소비자 전달 문서(Phase 4). 단, README 를 검사하는 **테스트**는 이 phase 에서 바꾼다.
- `contractVersion` 인상. 응답 wire 가 바뀌지 않고 첫 태그가 없다(`git tag` 비어 있음).
- 소비자(sas-webfront) 수정, 사용자 소유 보호 설정 파일의 열람·수정, push·PR, 이력 재작성(`--amend`·rebase·squash·force-push), `git branch -D`.

---

## Step-by-Step Tasks

### Task 1: 사전 조사 확정 (코드 변경 없음, 결과는 이 문서 `## Task 1 결과` 에 기록)

- **ACTION**: 아래를 직접 확인하고 달라진 점을 Notes 에 기록한다.
- **조사 항목**:
  1. `github-slugger` 2.0.0 설치 직후 `node_modules/github-slugger/index.d.ts` 의 내보내기 — 이름 있는 `slug` 함수·기본 export 클래스 `GithubSlugger#slug`·`reset` 의 시그니처, 두 번째 인자 `maintainCase`(래퍼가 노출하지 않는다).
  2. 새 `dependencies` 항목이 영향을 줄 수 있는 결속 테스트: `harness/enforce/__tests__/knipSettings.guard.source-scan.test.ts`(선언된 의존성 읽기 — `devDependencies` 만 보는 지점 확인)·`textRequirements.guard`(package.json 필수 형태)·`harness/wiki-documents/__tests__/gitHooks.contract.test.ts`(`dependencies` 에 `uuid` 가 없음을 단언 — 다른 패키지에 영향 없음 확인)·`pnpmWorkspace.guard`.
  3. 새 파일의 git 등록 결속: 추적 파일만 읽는 가드(`trackedIgnores`·`commentScan` 등)에서 신규 파일이 빠지지 않는지(커밋은 호출 측이 `git add` 한 뒤 수행).
  4. `eslint.config.ts` 의 zone 변경이 `restrictedMessages.guard` 에 걸리는지(zone `message` 필수는 충족, `no-restricted-paths` 는 공용 정책이 이미 덮음 — 프로젝트 추가 파일 `restricted-messages.project.json` 변경 불필요 확인).
  5. zone 동작 테스트 위치: `scripts/` 테스트가 `eslint` 와 `#eslint-config` 를 import 할 수 있는지(`scripts → harness` zone 은 `./harness` 만 막는다). 막히면 `harness/enforce/__tests__/` 로 옮기고 README 의 집행 테스트 목록·수집 계약에 맞춘다.
  6. `pnpm-workspace.yaml` 의 `minimumReleaseAge`(pnpm 기본 1440분)가 2.0.0(2022-10-27 릴리스)에 영향이 없음을 `pnpm add` 출력으로 확인.
  7. 하네스 승인·정책 파일 점검(수정 필요 여부만 확인, 변경이 필요하면 경로를 Task 1 결과에 적는다): `harness/enforce/filename-tokens.project.json`(새 테스트 파일 이름의 대상·종류 토큰 — `headingIdsZone`·`guard`·`source-scan`·`contract`·`readmeMarkdown` 이 허용인지 `harness/enforce/__tests__` 의 이름 검사 실행으로 확인), `rule-decisions.json`·`inline.grants.json`·`case-ids.json`·`restricted-messages.project.json`·`text-requirements.project.json`. 수정이 필요하고 보호로 막히면 `blocked-edit-fallback` 으로 사용자에게 적용을 넘긴다.
  8. README↔코드 대조: `readme.contract.source-scan.test.ts`·`readmePayloadShape.contract.source-scan.test.ts` 가 `contract.json` 키·구조를 README 서술과 대조하는지(`modules` 추가로 깨지는지) 확인한다. README 본문 갱신은 Phase 4 이므로, 깨진다면 이 phase 에서 테스트 쪽의 최소 수정과 Phase 4 로 넘길 README 항목을 Task 1 결과에 적는다.
  9. `knip.config.ts` 의 `entry` 변경이 `knipSettings.guard`(엔트리 스텁 생성)·`textRequirements`(knip 설정 필수·금지 키)에 미치는 영향.
  10. 현재 `summary`·`feeds`·`wiki` 실행이 `unexpectedNodeModuleUrls` 빈 배열인지(제품 코드가 읽는 서드파티는 `ajv` 계열과 `uuid`(`newDocId.ts`, 조회 경로 밖) 뿐임을 import 목록으로 확인함) — 관찰자별 실측.
- **VALIDATE**: 각 항목(1~10)의 결과가 `## Task 1 결과` 에 한 줄씩 있다.

### Task 2: 의존성 추가 (환경 준비)

- **ACTION**: `pnpm add --save-exact github-slugger@2.0.0` (선언 위치 `dependencies` — 결정 근거는 Notes). 네트워크가 필요하고 `package.json`·`pnpm-lock.yaml`·`node_modules` 가 바뀐다.
- **GOTCHA**: `/workspace` 는 느린 마운트라 설치가 느리다. 설치 후 `pnpm install --offline --frozen-lockfile --ignore-scripts` 가 사본에서 통과해야 한다(이후 모든 테스트 스크립트가 이 형태). 락 파일은 직접 편집하지 않는다. `package.json` 에 `^`·`~` 범위가 들어가면 정확 고정으로 고친다.
- **VALIDATE**: `package.json` `dependencies` 에 `"github-slugger": "2.0.0"`, `pnpm-lock.yaml` 에 2.0.0 단일 항목. `knip` 은 아직 모듈이 없으므로 이 시점에는 돌리지 않는다.

### Task 3: RED — 공개 모듈 테스트와 격리 테스트

- **ACTION**: 구현보다 먼저 실패하는 테스트를 쓴다.
- **IMPLEMENT**:
  - `headingIds.test.ts`
    - `slug`: 리터럴 코퍼스(위키·README 실제 제목에서 고른 것 — `dev / prod`→`dev--prod`, `달러인덱스(DXY) 메커니즘`→`달러인덱스dxy-메커니즘`, `교차 투자·중복 관계`→`교차-투자중복-관계`, `xAI·X Corp 합병이 선례가 되지 못하는 이유`→`xaix-corp-합병이-선례가-되지-못하는-이유`, `sas-wiki`→`sas-wiki`, 대문자·숫자·`_`·`-` 보존, 연속 공백 → 하이픈 여러 개). 기대값은 `github-slugger` 호출로 유도하지 않고 리터럴로 적는다.
    - `slug` 무상태: 같은 입력을 여러 번 호출해도 같은 값(접미사가 붙지 않음).
    - `createSlugger`: 첫 `a`→`a`, 둘째 `a`→`a-1`, 셋째→`a-2`; 이미 쓰인 결과와 부딪히는 경우(`a`,`a`,`a-1` 입력 시 세 번째가 `a-1-1`); 인스턴스끼리 독립(두 번째 `createSlugger()` 는 처음부터 시작); `slug` 함수는 `createSlugger` 상태에 영향을 받지 않는다.
  - `headingIds.contract.test.ts`: 실제 `wiki/**/*.md` 의 `extractHeadingsWithLines(body)`(`scripts/lib/parse.ts`) 제목 텍스트 전수를 `slug` 와 `github-slugger` 의 `slug` 를 **직접 import 해** 비교(래퍼가 정규화·변형을 끼워 넣는 것을 막는다). 비공허 앵커: 제목 수 ≥ 800(실측 845), 래퍼 결과가 현행 `slugifyHeading` 결과와 다른 제목이 존재함(실측 227건 — 하한 ≥ 100 으로만 단언, 값 재기입 금지). 현 코퍼스의 제목은 인라인 마크다운 기호가 없어 원문=평문이다(Phase 2 의 AST 입력과 구분되는 이 테스트의 전제를 주석으로 적는다).
  - `headingIds.source-scan.test.ts`: `headingIds.ts` 소스의 import 지정자 집합이 `github-slugger` 뿐(`node:` 접두·상대 import 없음, `process`·`require` 없음). `summary.ts`·`feeds.ts`·`wiki.ts` 에서 시작해 정적 `import`·동적 `import()`·`export … from` 의 상대 경로를 따라간 폐쇄(`checkDocIds.ts` 는 서빙 CLI 가 아니므로 제외)에 `lib/headingIds.ts` 가 없다. 폐쇄가 비어 있지 않음을 앵커로(`lib/parse.ts` 가 폐쇄에 있음).
  - `headingIdsZone.guard.source-scan.test.ts`: `repositoryLinter()`(또는 동등한 실제 설정)으로 `lintText` — (a) `scripts/lib/parse.ts` 경로의 가상 소스가 `import { slug } from './headingIds.ts'` 하면 `import-x/no-restricted-paths` 오류, (b) `scripts/summary.ts`·`scripts/lib/derive.ts`·`scripts/lib/parseVault.ts` 에서도 같음, (c) 일반 `import` 외에 `export { slug } from './headingIds.ts'` 재export 와 동적 `import('./headingIds.ts')` 도 같은 경로에서 오류(규칙이 동적 import 를 잡지 못하면 그 사실을 테스트 주석과 Task 1 결과에 적고 동적 경로는 정적 폐쇄 검사가 맡는다), (d) 같은 import 가 `scripts/lib/__tests__/` 의 테스트 경로에서는 오류 없음(양성 앵커 — zone 이 과도하지 않음).
  - `publicContract.contract.test.ts`: fixture 에 `modules` 추가, `modules` 의 빠진 키·남는 키·`exports` 가 문자열 배열이 아님을 거절, 실제 계약의 `modules.headingIds.entry` 가 저장소에 존재하고 `exports` 이름 집합이 그 파일의 실제 내보내기와 같으며 각 이름이 함수임(값을 테스트에 다시 적지 않고 계약↔코드 관계로 본다).
  - `servingCostProfile.invariant.test.ts`: `warm`(summary `--out`)·`warmFeeds`(feeds `--out`)·`hitFeeds`·`hitWiki`·`argumentErrorSummary`·`coldFeeds` 각각에 `countUrls(obs, '/lib/headingIds.ts') === 0` 과 `unexpectedNodeModuleUrls(obs.loadedUrls)` 빈 배열. 정상 `summary` **stdout** 실행(`--out` 없음)은 기존 관찰자에 없으므로 새 관찰자(`summaryStdout`, `--env dev`, 같은 시드 vault)를 `beforeAll` 에 추가한다 — 정상 실행·`--out` 실행 모두가 대상이다. 각 관찰자의 `exitCode`·`loadedUrls.length > 0` 앵커가 이미 있는 곳은 재사용하고 빠진 곳만 보강한다. 짝(양성) 앵커: 같은 관측기가 `headingIds.ts` 를 import 하는 진입점에서는 로드를 본다 — 합성 진입점을 `runCliWithLoadLog` 에 넘길 수 있는지 Task 1 에서 확인하고, 어렵다면 `headingIds.ts` 를 직접 import 하는 자식 프로세스 1회 관측으로 대체한다.
  - README 검사 전환은 파일 개명(`git mv`)과 묶여 있어 RED 단계가 아니라 Task 5 에서 한 번에 한다.
- **MIRROR**: 테스트 파일 이름·종류 · 로드 관측 단언 · 엄격 키 판독기.
- **GOTCHA**: 테스트 제목에 `R1`·`AC3` 등 사례 ID 를 쓰지 않는다. 기대값을 구현에서 유도하지 않는다(리터럴). 설정·상수 재기입 잠금을 만들지 않는다(`lock-tests.md`). git 이 필요한 테스트는 `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace` 가 설정된 환경에서 실행한다(사본 실행기는 이미 방어한다).
- **VALIDATE**: 사본에서 새 테스트만 실행 → 실패 사유가 모두 「모듈·계약 키·zone 미구현」이다(테스트 오타·수집 실패가 아님). 변경 전부터 통과하는 회귀 성격(서빙 관측의 기존 단언)은 GREEN 인계 사항에 따로 표시한다.

### Task 4: GREEN — 모듈·계약·설정

- **ACTION**: 테스트를 통과시키는 최소 구현.
- **IMPLEMENT**:
  - `scripts/lib/headingIds.ts`:

    ```ts
    import GithubSlugger, { slug as githubSlug } from 'github-slugger'

    export interface HeadingSlugger {
      slug(text: string): string
    }

    export function slug(text: string): string {
      return githubSlug(text)
    }

    export function createSlugger(): HeadingSlugger {
      const slugger = new GithubSlugger()
      return { slug: (text) => slugger.slug(text) }
    }
    ```

    (정확한 import 형태는 Task 1-1 결과로 확정. `maintainCase` 인자와 `reset` 은 노출하지 않는다. 파일 머리 주석에 「조회 경로 금지·소비자 공개 모듈·접미사는 중복 방어용(첫 중복 `-1`)·규칙의 정의는 github-slugger 2.0.0 동작이며 GitHub 렌더와의 완전 일치는 보장하지 않는다(위키 제목 전수는 일치 확인)」를 적는다 — PRD·plan 등 저장소 내부 문서를 참조하지 않는다.)

  - `contract.json`: 최상위에 `"modules": { "headingIds": { "entry": "scripts/lib/headingIds.ts", "exports": ["createSlugger", "slug"] } }`(기존 파일의 키 배치 관례에 맞춰 위치 결정).
  - `contractFile.ts`: `ContractModule`(`entry: string`, `exports: string[]`)·`PublicContract.modules: Record<string, ContractModule>`, `readModules`(`readOpenRecord` + `readRecord(fields, at, ['entry','exports'])`, `exports` 는 비어 있지 않은 문자열 배열), `parsePublicContract` 필수 키에 `modules` 추가.
  - `knip.config.ts`: `entry: ['scripts/*.ts', 'scripts/lib/headingIds.ts']` + 이유 주석(외부 소비자가 import 하는 공개 모듈이라 저장소 안 사용처가 없어도 미사용으로 보고하지 않는다. 억제 주석 아님).
  - `eslint.config.ts`: zone 추가

    ```ts
    {
      target: ['./scripts/*.ts', './scripts/lib/*.ts'],
      from: './scripts/lib/headingIds.ts',
      message: '제목 id 공개 모듈은 소비자·검사용이다. 조회 경로(CLI·parse·derive·parseVault)에서 import 하지 않는다',
    },
    ```

- **MIRROR**: `schemaValidator.ts` import 방식, 엄격 키 판독기, 기존 zone 배열.
- **GOTCHA**: zone 의 `target` 이 `scripts/lib/*.ts` 전체라 `headingIds.ts` 자신도 target 이지만 자기 import 는 없다. 테스트 경로(`__tests__`)는 target 글롭 밖이라 허용된다. `contract.json` 에 사람용 설명 키를 넣지 않는다(엄격 판독기가 거절). `export default` 는 쓰지 않는다(`exports` 목록과 이름 대응).
- **VALIDATE**: Task 3 의 새 테스트 전부 통과, `pnpm run typecheck`, `pnpm run lint:strict`, `pnpm run knip`(설정 변경이므로 영향 범위로 1회).

### Task 5: README 앵커 검사 전환

- **ACTION**: `git mv scripts/test-utils/githubSlug.ts scripts/test-utils/readmeMarkdown.ts` 하고 `githubSlug` 함수와 「GitHub 슬러그 근사」 머리 주석(왜 `github-slugger` 를 안 쓰나·프로덕션 슬러거 경고)을 제거한다. README 스캔 헬퍼는 그대로 둔다.
- **IMPLEMENT**:
  - `readme.invariant.source-scan.test.ts`: `loadSlugModule` 경로를 `readmeMarkdown.ts` 로, `githubSlug(...)` 호출을 `#scripts/lib/headingIds.ts` 의 `slug` 로 교체(이 테스트는 `scripts/` 안에 있어 제품 모듈 import 가 허용된다). 파일 머리·각 케이스 주석에서 「자작 슬러거·우리 근사·프로덕션 슬러거를 쓰지 마라」 서술을 「규칙의 정의는 공개 `slug`(github-slugger)이며 README 의 GitHub 렌더와의 일치는 육안 확인 대상」으로 고친다. 코퍼스에서 `expected: null`·`pin` 항목(근사 출력을 고정하던 3건)과 구두점 allowlist 케이스는 근거가 사라지므로 제거한다(값을 테스트에 다시 적는 잠금이 되고, 규칙의 정의가 패키지 한 곳이 되었다). 확인된 리터럴 기대값 항목은 유지하되 공개 `slug` 로 계산한다. 중복 검사 케이스는 제목 텍스트가 아니라 `slug(제목)` 기본 id 의 중복을 본다(펜스 제외·README 내부 링크 출처·대상 검사는 유지).
  - 「`slugifyHeading` 은 `dev / prod` 를 다르게 슬러그한다」 케이스 교체: `slugifyHeading` import 를 지우고 「공개 `slug('dev / prod') === 'dev--prod'` 이고 실제 README 의 `](#dev--prod)` 링크가 공개 `slug` 로 만든 제목 id 집합에 있다」 양성 단언으로 바꾼다(테스트 제목에 사례 ID 없이).
  - `readme.contract.source-scan.test.ts`·`readmePayloadShape.contract.source-scan.test.ts`: 동적 import 경로를 `readmeMarkdown.ts` 로.
- **GOTCHA**: 세 테스트 모두 동적 import 의 `loadError` 패턴(헬퍼 부재를 케이스 실패로 만드는 규범)을 유지한다. `slugifyHeading` 은 `parse.ts` 에 그대로 남는다(Phase 3 삭제) — README 검사만 더 이상 쓰지 않는다.
- **VALIDATE**: 세 README 테스트 통과, `rg 'githubSlug' scripts harness` 결과 없음(README 본문·문서의 서술은 Phase 4 범위).

### Task 6: REFACTOR 후보 확인 (구현 담당 보고)

- 새 테스트 사이의 중복(리터럴 코퍼스가 `headingIds.test`·README 검사에 걸쳐 있음)과 `headingIds.source-scan` 의 정적 import 폐쇄 도우미가 `scripts/test-utils/` 의 기존 소스 스캔 헬퍼(`sourceSyntax.ts` 등)와 겹치는지 확인해 재사용한다. 새 공용 헬퍼가 필요하면 test-utils 에 두고 `__tests__` 를 import 하지 않는다.

### Task 7: 검증·PRD 반영

- **ACTION**: 영향 범위 검증 → phase 마지막에 `sas-prp-task` 가 mini/full 감사와 `--regression unit-integration` 을 수행한다(이 plan 의 범위 밖). 이 phase 의 **성공 신호**: 모든 정적 게이트(`typecheck`·`lint:strict`·`format:check`·`knip`·`dup:report`·`secretlint`)와 `test`·`test:harness` 가 초록이고, summary·feeds·wiki 실행의 `headingIds.ts` 로드가 0, `unexpectedNodeModuleUrls` 가 빈 배열.
- **PRD 반영**: `sas-prp-task` 가 Phase 1 Status 를 `complete` 로 바꿀 때 Decisions Log 에 아래 결정 5건과 Open Questions 해소(접미사 `-1`·의존성 위치·`modules` 표현)를 옮긴다.

---

## Testing Strategy

### Unit / Contract / Source-scan

| Test                      | Input                                                                | Expected                                            | Edge?                   |
| ------------------------- | -------------------------------------------------------------------- | --------------------------------------------------- | ----------------------- |
| `slug` 코퍼스             | `달러인덱스(DXY) 메커니즘` 등 리터럴                                 | 리터럴 기대값                                       | 기호 삭제               |
| `slug` 연속 공백          | `a  b`                                                               | `a--b`                                              | 축약 없음               |
| `slug` 무상태             | 같은 입력 2회                                                        | 같은 값                                             | 상태 누수               |
| `createSlugger` 접미사    | `a`,`a`,`a`                                                          | `a`,`a-1`,`a-2`                                     | 첫 중복 `-1`            |
| `createSlugger` 충돌 회피 | `a`,`a`,`a-1`                                                        | 셋째 `a-1-1`                                        | 접미사끼리 충돌         |
| `createSlugger` 독립      | 두 인스턴스                                                          | 각자 처음부터                                       | 전역 상태               |
| 위키 제목 전수            | 실제 위키 제목 ≥ 800                                                 | 래퍼 = 패키지 직접 호출                             | 비공허 앵커             |
| import 지정자             | `headingIds.ts` 소스                                                 | `github-slugger` 만                                 | Node 내장 금지          |
| 정적 폐쇄                 | 세 CLI 의 상대 import 폐쇄                                           | `headingIds.ts` 없음 · `parse.ts` 있음              | 동적 import 포함        |
| zone                      | 가상 소스(import·재export·동적 import × 금지 경로 4곳 + 테스트 경로) | 금지 경로 오류·테스트 경로 허용                     | 과도한 금지 방지        |
| 계약 판독                 | `modules` 빠진 키·남는 키·비배열                                     | 거절                                                | 엄격 판독               |
| 계약↔코드                 | `modules.headingIds`                                                 | 파일 존재·내보내기 집합 일치                        | 값 재기입 아님          |
| 서빙 로드                 | 관찰자 7종(기존 6 + summary stdout)                                  | `headingIds.ts` 0건·`unexpectedNodeModuleUrls` `[]` | 관측기 생존 앵커        |
| README 양성               | `dev / prod`                                                         | 공개 `slug` 로 `dev--prod`, README 링크 해소        | 옛 「달라야 한다」 대체 |

### Edge Cases Checklist

- [x] 빈 문자열·공백만 있는 제목(`slug('')` 결과를 코퍼스에 포함 — 빈 id 거절은 Phase 2 검사기의 몫이며 래퍼는 변형하지 않는다)
- [x] 한글·영문·숫자·`_`·`-` 보존, 이모지·서로게이트 쌍은 패키지 결과 그대로
- [x] 같은 제목 반복의 접미사와 충돌 회피
- [x] 비공허 앵커(제목 수 하한·정적 폐쇄에 `parse.ts` 존재·로드 관측의 `loadedUrls.length > 0`)
- [ ] 동시 접근·네트워크 실패·권한 거부: 해당 없음(순수 함수·정적 파일)

## Validation Commands

사본 실행기는 동시에 두 개 돌리지 않는다. 파일 일부만 돌릴 때는 `--run` 안에 파일을 지정한다.

### Static Analysis

```bash
pnpm run typecheck
pnpm run lint:strict
pnpm run format:check
pnpm run knip
```

EXPECT: 오류 0, knip 보고 0(`headingIds.ts` 미사용 보고 없음)

### 영향 범위 테스트

```bash
pnpm exec common-ts replica sync --dest /tmp/sas-wiki/test --run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm exec vitest run --project scripts scripts/lib/__tests__/headingIds scripts/__tests__/publicContract scripts/__tests__/servingCostProfile scripts/__tests__/readme'"
```

EXPECT: 모두 통과

### Full Test Suite (phase 마지막 감사의 회귀 — 호출 측이 실행)

```bash
pnpm run test
pnpm run test:harness
```

EXPECT: 회귀 없음. 뮤테이션은 PR 직전에만(이 phase 에서 실행하지 않는다).

### Manual Validation

- [ ] `node scripts/summary.ts --env dev`·`node scripts/feeds.ts --count 3`·`node scripts/wiki.ts --file wiki/KOSPI/삼성전자/삼성전자.md` 가 변함없이 성공한다(응답 불변).
- [ ] 호스트(Windows) 동작은 미검증으로 보고한다.

## Acceptance Criteria

- [ ] 공개 `headingIds.ts` 가 `github-slugger` 2.0.0 과 같은 `slug`·`createSlugger` 결과를 낸다(위키 제목 전수 대조 포함)
- [ ] summary·feeds·wiki 정상·`--out` 실행에서 `headingIds.ts` 로드 0, 서드파티 허용 목록 불변
- [ ] import 금지 zone 이 제품 진입점·`parse/derive/parseVault` 에서 `headingIds.ts` import 를 막는다
- [ ] `contract.json` 모듈 표면이 엄격 판독기·실제 모듈 import 로 결속된다
- [ ] `githubSlug.ts` 가 제거되고 README 앵커 검사가 공개 `slug` 를 쓰며 양성 단언이 있다
- [ ] 모든 정적 게이트와 `test`·`test:harness` 초록, 실제 위키·위키링크 해석은 그대로

## Completion Checklist

- [ ] 새 코드가 기존 패턴(`ajv` import·엄격 판독기·zone 배열)과 같은 모양이다
- [ ] 억제 주석·검사 제외를 쓰지 않았다(knip 은 `entry` 선언)
- [ ] 코드·주석이 저장소 내부 문서(PRD·plan)를 참조하지 않는다
- [ ] 새 의존성은 정확 고정·`pnpm-lock.yaml` 갱신 포함
- [ ] 값 재기입 잠금 테스트가 없다
- [ ] `protectedPaths.json` 을 읽지도 수정하지도 않았다

## Risks

| Risk                                                                                       | Likelihood | Impact                    | Mitigation                                                                  |
| ------------------------------------------------------------------------------------------ | ---------- | ------------------------- | --------------------------------------------------------------------------- |
| 오프라인 사본 설치가 새 패키지를 못 찾음                                                   | M          | 모든 테스트 스크립트 실패 | Task 2 에서 `pnpm add` 직후 사본에서 `--offline --frozen-lockfile` 1회 확인 |
| `GithubSlugger` 기본 export 가 타입/ESM 형태상 `import GithubSlugger, { slug }` 가 안 됨   | L          | 모듈 컴파일 실패          | Task 1-1 에서 `index.d.ts` 로 확정 후 구현                                  |
| zone 이 테스트·README 검사까지 막음                                                        | L          | 테스트 import 실패        | zone `target` 이 `__tests__` 를 포함하지 않음 + 양성 앵커 케이스            |
| 서빙 로드 관측에 양성 앵커를 넣기 어려움                                                   | M          | 관측기 사망과 구분 불가   | 자식 프로세스 1회 관측으로 대체(Task 3)                                     |
| 새 `dependencies` 항목이 문서 집행·하네스 가드의 기대(`devDependencies` 만 허용 등)와 충돌 | L          | 가드 실패                 | Task 1-2 에서 사전 확인                                                     |
| 소비자 `slug.ts`(`-2`)와의 접미사 차이                                                     | H(확정)    | 소비자 렌더 id 불일치     | Phase 4 소비자 전달 사항에 명시, 여기서는 `-1` 로 고정                      |

## Notes

SAS Research: 생략 — 신규 외부 의존·버전 호환성 판단이 상위 PRD 리서치(`docs/prds/markdown-links/research.md`)에서 이미 끝났고(github-slugger 2.0.0 상태·ISC·ESM·의존성 0·제목 845개 대조), 이 phase 는 확립된 저장소 패턴(ajv 어댑터·엄격 판독기·import zone·로드 관측)만 쓴다. 이 phase 가 `github-slugger` 를 실제로 추가하지만 도입 여부의 교차검증은 상위 research 에서 끝났고 남은 새 판단은 선언 위치(`dependencies` vs `devDependencies`)뿐이며 아래에 근거를 적었다.

### 결정 (이 phase 에서 확정)

1. **`github-slugger` 는 `dependencies` 정확 고정 2.0.0.** 근거: (a) `headingIds.ts` 는 소비자가 import 하는 공개 모듈이라 런타임 의존이다 — npm 문서가 `dependencies` 를 운영에서 필요한 패키지, `devDependencies` 를 로컬 개발·테스트용으로 정의한다. (b) pnpm `--prod` 는 devDependencies 를 설치하지 않으므로 공개 모듈만 쓰는 설치 형태에서도 의미가 맞다. (c) `ajv` 가 `dependencies` 인 선례가 있다. 상위 research.md 는 새 의존성을 devDependency 로 권고했으나 그것은 공개 모듈이 없던 전제(검사 전용 사용)였고, 이후 사용자 결정으로 공개 모듈이 생겨 소비자가 import 하는 런타임 의존이 되었다(PRD·architecture 도 `dependencies` 권장). 서빙 경로 격리는 선언 위치가 아니라 실행 로드 관측(`SCHEMA_VALIDATOR_PACKAGES` 불변)과 import zone 이 보장하므로 `dependencies` 여도 조회 CLI 의 기동 비용은 늘지 않는다. 「제품 `dependencies` 가 늘면 서빙 비용이 는다」는 오해는 Phase 4 문서에서 정리한다.
2. **중복 접미사는 `github-slugger` 그대로(첫 중복 `-1`).** 소비자 복사본의 `-2` 와 다르다. 접미사는 화면 중복 방어용이고 집행(링크 대상·중복 판정)은 접미사 없는 기본 id 를 쓰므로 링크 의미에는 영향이 없다. 차이는 Phase 4 소비자 전달 사항에 기록한다.
3. **`contract.json` 은 최상위 `modules.headingIds`(`entry`·`exports`)로 표현하고 `contractVersion` 은 올리지 않는다.** 근거: `contractVersion` 은 응답 봉투 `schemaVersion` 과 같은 값으로 결속돼 있고(wire 불변), 첫 배포 태그가 없어 번호를 올릴 기준점이 없다. 엄격 판독기·fixture 를 같은 커밋에서 갱신해 판독기가 새 키를 거부하는 상태를 남기지 않는다. 미확인: 소비자가 이 저장소를 gitlink 로 고정한 커밋을 배포 기준점으로 보는지, 상류가 `contract.json` 을 엄격히 읽는지는 이 저장소 밖이다(사용자 지시로 범위 밖). 그래서 `modules` 추가를 Phase 4 소비자 전달 사항(「contract.json 에 `modules` 키가 늘었다」)에 반드시 적는다.
4. **README 헬퍼 파일은 `readmeMarkdown.ts` 로 개명한다.** `githubSlug` 함수만 지우고 파일 이름을 남기면 「근사 슬러거」가 계속 있는 것으로 읽힌다. 「`githubSlug.ts` 제거」를 이름까지 충족한다.
5. **정적 import 폐쇄 검사를 추가한다(실행 관측의 보완).** 실행 관측은 실행되지 않은 경로(오류 분기)의 import 를 볼 수 없다. 세 겹(zone·관측·정적 폐쇄)이 서로의 사각을 메운다.

6. **README 검사의 근사 전용 pin·구두점 allowlist 는 제거하고 중복 검사는 기본 id 로 바꾼다.** 근거: 규칙의 정의가 공개 `slug`(github-slugger) 하나가 되어 「우리 근사의 현재 출력」을 고정하던 pin 은 패키지 출력을 다시 적는 잠금이 되고, 새 구두점이 GitHub 렌더와 갈리는지는 사람이 GitHub 에서 확인하는 영역이다(잔여 위험으로 인정). 중복 id 는 접미사로 해소되지만 링크는 기본 id 를 가리키므로 기본 id 중복을 실패로 본다.

### Open Questions → Task 대응표

| 상위 PRD Open Question                                                                                                 | 처리                                         |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 중복 접미사 `-1` vs `-2`                                                                                               | Task 3(리터럴 단언)·결정 2                   |
| `github-slugger` 의존성 선언 위치                                                                                      | Task 2·결정 1                                |
| `contract.json` 모듈 표면 표현·판독기                                                                                  | Task 3·4·결정 3                              |
| 비활성 문서 앵커·변환기 수명·내부 쿼리/빈 fragment·참조 링크·`unist-util-visit`/`@types/mdast`·`updated`/`generatedAt` | 이 phase 범위 밖(Phase 2·3·4 plan 에서 확정) |

### 환경 제약

- `harness/**` 수정이 필요한 변경은 예상하지 않지만 Task 1-5·1-7·1-9 에서 점검할 경로를 열거했다: `harness/enforce/` 의 승인·정책 JSON 6종과 (zone 테스트를 옮기게 되면) `harness/enforce/__tests__/`. 수정이 필요하고 보호로 막히면 `blocked-edit-fallback` 으로 처리한다. 사용자 소유 보호 설정 파일은 읽지도 수정하지도 않는다. 새 의존성 설치(`pnpm add`)는 도구 설치라 오케스트레이터(Claude)가 RED 전에 수행한다(GREEN 담당은 설치하지 않는다).
- 사본 실행은 항상 한 번에 하나.

## Task 1 결과 (조사 확정)

구현 중 확인된 결과(plan 작성 시 사실은 그대로 유효하다: 제품 코드의 서드파티 import 는 `ajv/dist/2020.js` 와 조회 경로 밖의 `uuid` 뿐이었고, `git tag` 는 비어 있다).

- **의존성 설치**: `github-slugger` 2.0.0 을 `dependencies` 에 정확 고정으로 추가했고 오프라인 사본 설치(`--frozen-lockfile`)가 이를 찾는다.
- **API 형태**: 이름 있는 `slug(value, maintainCase?)` 와 기본 export 클래스 `GithubSlugger`(`slug`·`reset`·`occurrences`)다. 래퍼는 `slug`·`createSlugger` 둘만 내보내고 `createSlugger()` 는 `slug` 만 드러낸다. 중복 접미사는 첫 중복이 `-1` 이고 이미 쓰인 id 와 겹치면 다음 번호로 넘어간다.
- **zone 테스트 위치**: `scripts/lib/__tests__` 에서 `eslint` 패키지와 `#eslint-config` 별칭을 쓸 수 있어 위치를 옮기지 않았다. `import-x/no-restricted-paths` 는 정적 import·`export … from`·문자열 리터럴 동적 `import()` 를 모두 잡는다(백틱 템플릿 리터럴 동적 import 는 잡지 못하며, 서빙 로드 관측과 정적 폐쇄 스캔이 따로 막는다).
- **로드 관측 양성 앵커**: `runCliWithLoadLog` 로 `lib/headingIds.ts` 를 직접 실행하면 그 모듈과 허용 목록 밖 패키지의 로드가 관측된다. 이 양성 앵커로 관측기 사망과 구분한다. 관찰자는 `summaryStdout` 을 새로 더해 7종이다.
- **이름 토큰·결속**: 새 테스트 이름이 `harness/enforce` 의 이름 규칙·`test-targets` 를 통과한다. `modules` 추가는 README↔계약 결속 테스트(`readme.contract`·`readmePayloadShape`)를 깨지 않는다. `knip` `entry` 추가는 `textRequirements`·`knipSettings` 가드에 영향이 없다.
- **harness 수정 불필요**: 승인·정책 JSON 6종과 `harness/**` 는 수정하지 않았다.
- **커밋 훅 영향**: pre-commit 의 타입 인식 ESLint 가 해석되지 않는 모듈 참조를 오류로 보므로, 아직 없는 모듈을 다루는 RED 테스트는 모듈 지정자를 변수로 두고 결과를 테스트 안 인터페이스로 좁히는 로더로 작성해야 커밋된다.
