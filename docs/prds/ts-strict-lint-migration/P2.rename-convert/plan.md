# Plan: P2 rename-convert — 일괄 개명과 `.mjs`→`.ts` 확장자 전환

## Summary

`scripts/`·`harness/`·vitest 설정의 코드 파일을 이름 규칙에 맞게 개명하고 확장자를 `.ts`로 바꾼다. 내용은 평문 JS 그대로 두고 타입은 붙이지 않는다(Phase 3). 모든 커밋이 테스트·포맷을 통과하고, 개명 커밋은 git이 rename으로 인식하며, 산출물과 파일별 커버리지가 개명 전과 같아야 한다. 부모 저장소 소비처를 위해 엔드포인트 3개에 한시적 `.mjs` 껍데기를 둔다.

## User Story

As a sas-wiki 유지보수자(와 함께 일하는 LLM 에이전트),
I want 모든 코드 파일이 최종 이름과 `.ts` 확장자를 갖되 동작은 그대로인 상태,
So that Phase 3에서 파일을 다시 옮기지 않고 타입만 붙이고, Phase 4에서 sas-devc 공용 이름 규칙을 추가 개명 없이 켤 수 있다.

## Problem → Solution

테스트 이름에 `.verify`·`.smoke`·`.plumbing`·계획 식별자가 섞여 있고, 도우미가 `__tests__/helpers`에 있으며, 모듈이 kebab과 `.mjs`다 → 이름 규칙과 sas-devc 공용 규칙을 모두 통과하는 이름, `scripts/test-utils/` 도우미, camelCase `.ts` 모듈. 옛 경로를 쓰는 외부 소비처는 껍데기로 유지한다.

## Metadata

- **Complexity**: XL (파일 약 210개 이동, 치환 약 650곳. 대부분 기계 치환이고 기능 코드 무변경)
- **Source PRD**: `docs/prds/ts-strict-lint-migration/prd.md`
- **PRD Phase**: Phase 2 rename-convert
- **Estimated Files**: 약 225 (이동 206, 삭제 3, 신규 5, 설정·문서 약 10)

---

## UX Design

### Before

N/A — 내부 변경(개발 도구). 위키 산출물과 CLI 동작은 바뀌지 않는다.

### After

N/A — 내부 변경.

### Interaction Changes

| Touchpoint                          | Before                                       | After                                          | Notes                                             |
| ----------------------------------- | -------------------------------------------- | ---------------------------------------------- | ------------------------------------------------- |
| 직접 실행 명령                      | `node scripts/summary.mjs`                   | `node scripts/summary.ts` (`.mjs`도 한시 유지) | 껍데기는 `summary`·`feeds`·`wiki` 3개뿐           |
| 커밋 훅                             | `node scripts/check-doc-ids.mjs`             | `node scripts/checkDocIds.ts`                  | 껍데기 없음(저장소 내부 호출)                     |
| `pnpm run test:harness`             | `--config vitest.harness.config.js`          | `--config vitest.harness.config.ts`            |                                                   |
| 부모 저장소(sas-webfront) 개발 서버 | `scripts/{summary,feeds,wiki}.mjs` 자식 실행 | 같은 경로로 동작, 단 부모 Node ≥ 24.12 필요    | 껍데기가 `.ts`를 import 하므로 Node 조건이 생긴다 |
| 편집기                              | `.mjs`에 `checkJs` 진단                      | `.ts` 진단(오류 수 약 3,289)                   | Phase 3 기준선으로 다시 기록                      |
| `git blame`                         | 전 커밋 그대로                               | 개명 커밋을 건너뛰려면 로컬 설정 1회           | `.git-blame-ignore-revs`, 안내는 README `## 개발` |

---

## Mandatory Reading

| Priority       | File                                                                  | Lines    | Why                                                      |
| -------------- | --------------------------------------------------------------------- | -------- | -------------------------------------------------------- |
| P0 (critical)  | `docs/prds/ts-strict-lint-migration/P2.rename-convert/rename-map.tsv` | all      | 옛→새 경로의 **정본**. research.md 3절 표보다 우선한다   |
| P0 (critical)  | `docs/prds/ts-strict-lint-migration/P2.rename-convert/research.md`    | 175-253  | 커밋 설계, rename 실측, 코드모드 규칙 표                 |
| P0 (critical)  | 같은 파일                                                             | 553-587  | C0 목록과 C3 사람 손질 목록                              |
| P0 (critical)  | 같은 파일                                                             | 304-316  | 동일성 검증 방법과 순서 주의                             |
| P1 (important) | 같은 파일                                                             | 254-302  | vitest·Node 사실(설정 로더 가림, coverage, 타입 제거)    |
| P1 (important) | 같은 파일                                                             | 318-358  | blame 무시 목록과 갱신 지점 표                           |
| P1 (important) | 같은 파일                                                             | 589-616  | 위험 R1~R15와 미확인 항목                                |
| P1 (important) | `harness/wiki-documents/__tests__/git-hooks.contract.test.mjs`        | 16-34    | 훅 명령 문자열 단언                                      |
| P1 (important) | `harness/wiki-documents/__tests__/ci-artifacts.contract.test.mjs`     | 30-45    | CI 인라인 import 3파일을 tmp 로 복사해 실행              |
| P2 (reference) | `docs/prds/ts-strict-lint-migration/naming-rules.md`                  | 0절, 3절 | 0절이 sas-devc 우선 기준. 정규식 3절은 0절로 일부 대체됨 |

## External Documentation

| Topic               | Source                                                     | Key Takeaway                                                                  |
| ------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 공용 이름 규칙      | sas-devc `dd5bb4d` `harness/common-ts/core/pure/naming.ts` | 주제는 영문자·숫자만, 폴더 예외는 `__tests__`뿐, `helpers` 폴더 금지          |
| 공용 규칙 소비 예시 | sas-devc `dd5bb4d` `eslint.config.mjs`                     | `harness/**`도 camelCase, kebab은 ESLint 규칙 파일만                          |
| rename 감지         | research.md 2.3 (iv), 출처 G1·G4·G5·G13                    | `-M` 기본 50%, 옛 경로에 파일이 남으면 rename 으로 짝지어지지 않는다          |
| blame 무시          | research.md 2.6, 출처 G2·G10·G19                           | 40자 SHA, 루트 고정, `#` 주석 가능, 설정한 파일이 없으면 `git blame` 이 fatal |
| vitest 설정 로더    | research.md 2.4 (a), 출처 V1·V3·V10                        | 기본 번들 로더는 옛 `.js` 지정자를 가린다. `--configLoader native`로 드러낸다 |

---

## Patterns to Mirror

### COMMIT_MESSAGE

```text
refactor(P2): 이름 규칙에 맞춰 파일을 개명하고 확장자를 .ts 로 바꾼다

<무엇을 왜. 사람이 손댄 곳은 본문에 적는다>

PRP-Auto: true
```

타입은 커밋의 실제 성격을 따른다(동작 불변이면 `refactor`, 새 동작이면 `feat`). 본문 끝 trailer 를 유지한다.

### CLI_ENTRY_GUARD

```js
// SOURCE: scripts/feeds.mjs (가드는 그대로 둔다)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
```

`summary`는 같은 가드에 `main()`만 부른다. 껍데기로 실행하면 이 가드는 거짓이므로 껍데기가 `main`을 직접 부른다.

### EXTENSION_AGNOSTIC_MATCH

```js
// C0 에서 쓰는 형태. Phase 6 에서 `ts` 로 좁힌다.
const SOURCE_FILE = /\.(?:mjs|ts)$/u
const files = tracked.filter((file) => SOURCE_FILE.test(file))
expect(files.length).toBeGreaterThan(0)
```

### TEST_STRUCTURE

```js
// SOURCE: scripts/__tests__/cli.smoke.test.mjs (자식 프로세스 실행 방식)
// spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' }) 후 status·stdout 단언
```

---

## Files to Change

| File                                                                             | Action | Justification                                         |
| -------------------------------------------------------------------------------- | ------ | ----------------------------------------------------- |
| `rename-map.tsv` 의 199행(코드)                                                  | MOVE   | C3 개명                                               |
| `rename-map.tsv` 의 7행(픽스처 JSON)                                             | MOVE   | C1 이동                                               |
| `scripts/__tests__/helpers/artifact-fixtures.mjs`                                | DELETE | C1, `artifact.read` 안으로 인라인                     |
| `scripts/__tests__/helpers/dead-value-tokens.mjs`                                | DELETE | C1, `dead-values.guard` 안으로 인라인                 |
| `scripts/__tests__/helpers/draft-id-collision-vault.mjs`                         | DELETE | C2, 소비처 0                                          |
| `.prettierignore`                                                                | UPDATE | C1, **보호 파일**. 사용자 적용, 에이전트는 스테이징만 |
| `scripts/summary.mjs`, `feeds.mjs`, `wiki.mjs`                                   | CREATE | C4, 개명 뒤 새로 만드는 껍데기                        |
| `scripts/__tests__/cli.legacyEntrypoints.test.ts`                                | CREATE | C4, 껍데기 동작 보증                                  |
| `package.json`, `.husky/pre-commit`, `.github/workflows/ci.yml`, `tsconfig.json` | UPDATE | C3, 경로·확장자                                       |
| `README.md`, `docs/위키-작성-가이드.md`                                          | UPDATE | C5, 경로 치환 / C6, blame 안내                        |
| `.git-blame-ignore-revs`                                                         | CREATE | C6                                                    |

## NOT Building

- 타입 주석, JSDoc 제거, `.ts` 관용 문법 전환 - Phase 3.
- `harness/enforce/` 집행 테스트, 공용 규칙을 켜는 ESLint 설정 변경 - Phase 4.
- `.source-scan` 종류 부여, 제목·주석의 계획 식별자 정리 - Phase 4(사용자 결정).
- 역사 서술 주석의 `.mjs` 정리 - Phase 6.
- harness와 scripts 도우미 중복 제거, 경로 상수 집중화 - 범위 밖.
- 부모 저장소 수정 - 이 컨테이너에 없고 별도 작업이다.
- knip·jscpd 설정 - Phase 5.
- `docs/prds/` 아래 과거 문서의 `.mjs` 언급 - 역사 기록이다.
- `.claude/`·`.devcontainer/`·`.codex/`의 `.mjs` - 범위 밖이고 scripts·harness 를 참조하지 않는다.

---

## Step-by-Step Tasks

**공통**: 커밋은 경로를 명시해 stage 한다(`git add -A`·`commit -a` 금지, `.claude/config/protected-paths.json` 제외). 각 커밋 전 `pnpm test`, `pnpm run test:harness`, `pnpm run format:check` 통과가 조건이다. `test:harness`는 훅·CI가 돌리지 않으므로 빠뜨리면 안 된다. `--no-verify` 금지. 스택 베이스 브랜치(`feat/wiki-document-harness`)에서 온 파일은 경로·확장자 치환과 이 plan 의 항목 외에는 손대지 않는다.

### Task P: sas-devc 공용 하네스 설치 (완료, 커밋 `8bce3cf`)

- **ACTION**: `chore(P2): sas-devc 공용 하네스를 설치한다`. 사용자 결정으로 Phase 2 앞에서 한다. 이 커밋 뒤의 상태를 기준선으로 삼는다.
- **IMPLEMENT**:
  1. (사용자) 서브모듈을 `dd5bb4d`로 갱신하고 `pnpm --dir sas-devc install --frozen-lockfile`, 이어서 저장소 루트에서 `./sas-devc/install.sh typescript`. 보호 파일을 덮어쓰고 서브모듈 git 이 소유자 문제로 막혀 있어 에이전트가 대신하지 않는다.
  2. 결과 검토: `.claude/`·`.devcontainer/`·`.codex/`·`AGENTS.md`·`harness/common-*` 변경 목록. 저장소 고유 내용이 덮였으면 사용자에게 보고한다.
  3. (사용자) 설치 결과를 먼저 stage 한 뒤, 작업 트리의 `harness/common-hooks/config/protectedPaths.json`에서 `**/harness/**` 항목을 뺀다. 인덱스에는 원본이 남고 해제분은 **커밋하지 않는다.** `common-hooks`·`common-scripts` 보호 항목은 유지한다.
  4. (사용자) `.prettierignore`에 `harness/common-*` 3개와 설치가 관리하는 `.claude`·`.codex`·`.devcontainer` 추가. sas-devc 는 세미콜론을 써서 우리 포맷과 다르고, 맞춰도 다음 설치가 되돌린다. `blocked-edit-fallback` 절차를 따른다.
  5. `.gitignore`에 `!harness/common-ts/dist/` 추가. `dist`가 무시되므로 이대로면 CI·다른 클론에 패키지 빌드 결과가 없다.
  6. `tsconfig.json`에서 `harness/common-*` 제외. 서브모듈을 커밋에 포함한다.
  7. `package.json`: `engines.node`를 `>=24.15.0`으로, `pnpm add -D`로 `harness/common-ts`를 연결하고 lockfile 을 함께 커밋한다. `pnpm-workspace.yaml` 주석의 하한도 고친다.
- **GOTCHA**:
  - 설치 뒤 Claude 훅은 `harness/common-hooks/`의 `protectPaths`·`protectCommit`·`protectPush`가 된다. 복합 셸로 쓴 git 호출은 차단되므로 git 명령은 한 번에 하나씩 단독으로 실행한다. 일부 파일 커밋은 stage 뒤 일반 `git commit`으로 한다.
  - `AGENTS.md`가 sas-devc 판으로 바뀐다.
  - 호스트 Node 가 24.15 미만이면 `engineStrict`로 설치가 실패한다. 호스트 확인은 마지막 Windows 검증에 넣는다.
  - 트리 클린 점검의 예외 파일이 `harness/common-hooks/config/protectedPaths.json`으로 바뀐다.
- **VALIDATE**: 공통 조건, `pnpm exec common-ts --help`류 실행 확인, 보호 해제 뒤 `harness/wiki-documents`에 쓰기 가능, CI 동등 조건으로 `pnpm install --frozen-lockfile`.

### Task 0: 기준선 저장 (커밋 없음)

- **ACTION**: C0 직전 상태를 `logs/baseline/p2/`에 저장한다.
- **IMPLEMENT**: 다음 순서를 지킨다.
  ```bash
  mkdir -p logs/baseline/p2
  pnpm exec vitest list --json=logs/baseline/p2/list-pre-scripts.json
  pnpm exec vitest list --config vitest.harness.config.js --json=logs/baseline/p2/list-pre-harness.json
  pnpm run test:coverage && cp logs/coverage/coverage-summary.json logs/baseline/p2/coverage-pre.json
  pnpm run build && cp cache/summary.prod.json logs/baseline/p2/summary-pre.json && cp cache/feeds.prod.json logs/baseline/p2/feeds-pre.json
  pnpm run build-dev && cp cache/summary.dev.json logs/baseline/p2/summary-dev-pre.json && cp cache/feeds.dev.json logs/baseline/p2/feeds-dev-pre.json
  ```
- **MIRROR**: P1의 `logs/baseline/` 관례(gitignore 대상).
- **GOTCHA**: 테스트 → 빌드 → 복사 순서다. 빌드 직후 바로 복사한다.
- **VALIDATE**: 파일 7개 존재, `vitest list` 건수 1,093(104파일)·279(35파일).

### Task 1: C0 자기참조 테스트를 확장자 무관으로 (커밋 C0)

- **ACTION**: `test(P2): 자기참조 테스트를 확장자와 무관하게 만든다`. `.mjs` 상태에서 통과하고 개명 뒤에도 실제로 검사하도록 바꾼다.
- **IMPLEMENT**: research.md 4.1절 8개 항목.
  1. `scripts/__tests__/helpers/artifact-keys.mjs:137` `retargetVault` 정규식을 `\.(?:mjs|ts)\b`로.
  2. `dead-values.guard.test.mjs:404-417` MD1: `.mjs`·`.ts` 둘 다 reject 단언.
  3. 같은 파일 `:420-430` MD2: 고아 테스트 패턴 두 확장자.
  4. `build.v3p1-plumbing.test.mjs:41, 74-82` RN2: 두 확장자.
  5. `endsWith('.mjs')`·`endsWith('.test.mjs')` 필터를 정규식으로 바꾸고 앵커가 없으면 `length > 0` 추가: `cursor.cli-contract.test.mjs:352`, `dead-values.guard.test.mjs:435`, `legacy-sweep.test.mjs:80-84, 334`, `serving.cost-profile.test.mjs:167, 182`, `lib/__tests__/feed.prefix-closure.test.mjs:41`, `harness/wiki-documents/__tests__/test-selection.contract.test.mjs:10`.
  6. `build.p6-plumbing.test.mjs:146` Usage 정규식.
  7. `build.v3p1-plumbing.test.mjs:113` 정규식.
  8. `atomic.concurrency.test.mjs:28`, `seed-example-vault.test.mjs:31`: `fileURLToPath(new URL('./helpers/x.mjs', import.meta.url))` 형태로.
- **MIRROR**: EXTENSION_AGNOSTIC_MATCH.
- **IMPORTS**: 8번은 `node:url`의 `fileURLToPath`.
- **GOTCHA**: 1번을 빠뜨리면 개명 뒤 빌드 체인이 `--vault` 없이 실제 저장소에서 돌아 `cache/*.json`을 덮어쓴다. 2~4번은 빠뜨려도 조용히 통과한다. 새 테스트가 아니라 기존 단언 강화이므로 RED 단계는 없다.
- **VALIDATE**: 공통 조건. `git status`에서 `cache/` 변경 없음.

### Task 2: C1 도우미 인라인과 픽스처 이동 (커밋 C1)

- **ACTION**: `refactor(P2): 한 테스트만 쓰는 도우미를 안으로 옮기고 픽스처를 옮긴다`.
- **IMPLEMENT**:
  - `artifact-fixtures`를 `scripts/lib/__tests__/artifact.read.test.mjs` 안으로 인라인한다. `ARTIFACT_FIXTURE_DIR`은 처음부터 새 경로 `path.join(HERE, '..', '__fixtures__', 'artifact')`로 쓴다.
  - `dead-value-tokens`를 `scripts/__tests__/dead-values.guard.test.mjs` 안으로 인라인한다. **조각 잇기를 유지한다.** 토큰을 리터럴로 합치면 스캐너가 자기 자신을 문다.
  - `git mv`로 `scripts/__tests__/fixtures/artifact/*.json` 7개를 `scripts/lib/__fixtures__/artifact/`로 옮긴다.
  - `.prettierignore:17`을 `scripts/lib/__fixtures__/artifact/truncated.json`으로 바꾼다. 차단 파일이므로 `blocked-edit-fallback` 절차로 스크래치패드에 `draft-1`을 만들어 사용자에게 `!mv -- '<경로>' '/workspace/.prettierignore'`를 제시하고 **적용을 기다린다.** 적용되면 에이전트가 스테이징한다(사용자 승인).
- **MIRROR**: 두 도우미의 기존 주석에서 이유를 설명하는 부분은 인라인 위치로 옮긴다.
- **GOTCHA**: 깨진 `truncated.json`이 무시 목록 밖으로 나가면 `format:check`가 실패하므로 이동과 `.prettierignore`는 같은 커밋이어야 한다. `build.v3p1-plumbing.test.mjs:39`, `dead-values.guard.test.mjs:16`의 주석 언급도 함께 고친다.
- **VALIDATE**: 공통 조건. `git show -M --name-status`에서 JSON 7개가 R100.

### Task 3: C2 소비처 없는 도우미 삭제 (커밋 C2)

- **ACTION**: `test(P2): 소비처가 없는 시딩 도우미를 지운다`. `scripts/__tests__/helpers/draft-id-collision-vault.mjs` 삭제.
- **VALIDATE**: 공통 조건, `git grep draft-id-collision-vault` 코드 참조 0.

### Task 4: C3 개명과 확장자 전환 (커밋 C3)

- **ACTION**: `refactor(P2): 이름 규칙에 맞춰 파일을 개명하고 확장자를 .ts 로 바꾼다`. 한 커밋이다. 영역별로 나누지 않는다(영역 사이 참조가 양방향이고, 순수 개명 커밋은 pre-commit 이 실패한다).
- **IMPLEMENT**:
  1. `rename-map.tsv`의 픽스처 제외 199행을 `git mv`.
  2. 코드모드로 문자열 리터럴만 치환한다. 규칙은 research.md 2.3 (v). 초안 `/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p2/codemod/codemod.mjs`가 없으면 그 표로 다시 만든다. 입력은 `rename-map.tsv`다. 코드모드는 저장소에 넣지 않는다.
  3. 옛 kebab 이름 보조 스캔(`codemod/kebab-refs.mjs`)을 harness 이름까지 넓혀 다시 돌린다. harness 개명은 실측 뒤에 정해졌다.
  4. 사람 손질(research.md 4.2절):
     - 이동한 도우미 4개(`artifactKeys`, `cursorVault`, `generatorRace`, `runtimeLoad`)의 `SCRIPTS_DIR`: `'..'` 하나로.
     - `checkDocIds` 테스트의 `/check-doc-ids/u` → `/checkDocIds/u`. 로그 접두사 `[wiki] check-doc-ids`는 유지.
     - `documentInvariants.grandfathering` 테스트의 치환 문자열을 `from '../../scripts/lib/git.ts'`로.
     - `testSelection.contract` 테스트의 합성 이름 `.test.mjs` → `.test.ts`.
     - `harness/test-utils/vitestProbe.ts`의 생성 설정 include → `harness/**/*.test.ts`.
     - `hooks.prePush` 테스트의 생성 설정 include → `*.guard.test.ts`.
  5. 설정: `package.json` scripts(`--config vitest.harness.config.ts` 포함), `.husky/pre-commit`(`node scripts/checkDocIds.ts`), `ci.yml:53-54` 인라인 import(`./scripts/lib/artifact.ts`, `./scripts/lib/schemaValidator.ts`), `vitest.config.ts`(include `scripts/**/*.test.ts`, guard 글롭 `*.guard{,.*}.test.ts`, coverage include `scripts/**/*.ts`, exclude 에 `**/*.d.ts` 추가), `vitest.harness.config.ts`(`./vitest.config.ts` import, include `harness/wiki-documents/__tests__/*.test.ts`), `tsconfig.json`(`allowJs`·`checkJs` 삭제, include 설정 2개 `.ts`).
  6. 바뀐 파일에만 `prettier --write`.
- **MIRROR**: 내용은 평문 JS 유지. 타입 표기를 넣지 않는다.
- **IMPORTS**: 상대 지정자는 `.ts` 확장자를 명시한다.
- **GOTCHA**:
  - `atomicStress`는 `scripts/test-utils/`로 간다. 자식 프로세스로 띄우는 대상이다. coverage `exclude`의 `scripts/test-utils/**`가 이미 덮으므로 이 파일 때문에 설정을 더할 일은 없다. `**/*.d.ts` 제외는 저장소에 `.d.ts`가 0개라 수치에 영향이 없고, sas-devc 설정과 같게 두는 방어용 한 줄이다.
  - `scripts/__tests__/atomic.concurrency` 테스트는 `scripts/lib/__tests__/`로 옮긴다. `new URL` 상대 경로를 코드모드가 다시 계산했는지 확인한다.
  - `seedExampleVault` 테스트는 `scripts/test-utils/__tests__/`로 간다.
  - 남기는 `.mjs`: `node_modules/vitest/vitest.mjs`, vitest-probe 임시 `vitest.config.mjs`, 합성 데이터(`./x.mjs`, `offender.mjs`, `with-line.mjs`, `fixture.config.mjs`).
  - **C3 트리에 `scripts/{summary,feeds,wiki}.mjs`가 남으면 rename 이 깨진다.** 껍데기는 다음 커밋이다.
  - 유사도가 50% 아래인 파일이 나오면 그 파일의 치환을 C5로 미룬다.
- **VALIDATE**: 공통 조건과 아래 「C3 게이트」 전부.

### Task 5: C4 부모 소비처용 `.mjs` 껍데기 (커밋 C4)

- **ACTION**: `feat(P2): 부모 저장소용 .mjs 진입점을 한시적으로 둔다`. RED→GREEN 으로 진행한다.
- **IMPLEMENT**:
  - RED: `scripts/__tests__/cli.legacyEntrypoints.test.ts`. 세 `.mjs`를 자식 프로세스로 실행해 같은 인자의 `.ts` 실행과 종료 코드·stdout·stderr 가 같은지 단언한다. 오류 경로의 종료 코드는 인자 위반 2, 런타임 실패 1 이다(실측).
  - GREEN: 껍데기 3개. 머리 주석에 목적과 제거 조건을 적는다.

    ```js
    // 부모 저장소(sas-webfront) 개발 서버가 이 경로를 자식 프로세스로 띄운다.
    // 부모가 `.ts` 경로로 옮기면 지운다.
    import { main } from './feeds.ts'

    main().catch((error) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    })
    ```

    `summary.mjs`는 `main()`만 부른다.

- **MIRROR**: CLI_ENTRY_GUARD, TEST_STRUCTURE.
- **GOTCHA**:
  - 껍데기는 tsc 범위 밖이다(`allowJs` 삭제). ESLint `projectService`로도 잡히지 않으므로 Phase 3·4에서 타입 인식 대상에서 빼는 처리가 필요하다.
  - 확장자 무관 스캔(CQ3·CQ5, Tier P, serving.costProfile, feed.prefixClosure, MD3)이 껍데기를 보게 된다. 실패하면 껍데기 경로를 상수 하나로 제외하고 사유를 주석으로 남긴다.
  - 테스트 건수가 늘어난다. 기준선 대조는 C3에서 끝낸다.
- **VALIDATE**: 공통 조건. `node scripts/summary.mjs`류 직접 실행 1회.

### Task 6: C5 문서와 안내 문구 (커밋 C5)

- **ACTION**: `docs(P2): 개명한 경로를 README·안내 문구·주석에 반영한다`. **치환만** 한다. 문장을 다시 쓰면 blame 무시 대상에서 빠진다.
- **IMPLEMENT**: README 명령·트리(48-51행 등), 단언하지 않는 Usage 문자열, `사용:` 주석, 제목·단언 메시지의 옛 이름과 `.mjs`, `vitest.config.ts` 근거 주석, `docs/위키-작성-가이드.md:51`, harness seed 사본 usage(자기 경로로 정정).
- **GOTCHA**: 역사 서술(RED 사유, `x.mjs:NN` 인용)은 건드리지 않는다. Phase 6 몫이다. 테스트 제목을 바꾸면 `vitest list` 이름이 바뀌므로 파일별 건수로만 대조한다.
- **VALIDATE**: 공통 조건, `git grep 'node scripts/[a-zA-Z-]*\.mjs' -- README.md`가 껍데기 안내만 남음.

### Task 7: C6 blame 무시 목록과 부모 안내 (커밋 C6)

- **ACTION**: `chore(P2): 기계적 개명 커밋을 blame 에서 제외한다`.
- **IMPLEMENT**:
  - `.git-blame-ignore-revs`: 머리 주석, C3·C5의 40자 SHA, 각 줄 위 `# <커밋 제목>`.
  - README `## 개발`에 문단 하나(새 제목 없이): `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
  - README "부모 workspace 연결 시 별도 조치"에 껍데기의 존재·부모 Node ≥ 24.12 조건·제거 조건을 적는다. 부모의 `wikiSetup.contract.source-scan.test.ts`가 쓰는 경로도 함께 안내한다.
- **GOTCHA**: 전역 설정이나 `prepare` 자동화는 쓰지 않는다. 파일 없는 저장소의 `git blame`이 fatal 이 된다. 새 제목은 `readme.anchors` 단언을 건드린다.
- **VALIDATE**: 공통 조건, `git blame --ignore-revs-file .git-blame-ignore-revs scripts/lib/render.ts` 정상, 두 SHA가 HEAD 조상.

---

## Testing Strategy

### Unit Tests

| Test                              | Input                      | Expected Output                | Edge Case? |
| --------------------------------- | -------------------------- | ------------------------------ | ---------- |
| `cli.legacyEntrypoints` 정상 경로 | `.mjs`와 `.ts`에 같은 인자 | 종료 코드·stdout 동일          | 아니오     |
| `cli.legacyEntrypoints` 오류 경로 | 없는 옵션·경로             | 인자 위반 2, 런타임 실패 1     | 예         |
| C0 강화 단언(MD1·MD2·RN2)         | 옛 이름 `.ts` 일시 생성    | 실패(확인 후 지움, 커밋 안 함) | 예         |

그 밖에는 기존 테스트가 안전망이다. 새 테스트를 쓰지 않는다.

### Edge Cases Checklist

- [x] 대소문자만 다른 개명: 0건(실측)
- [x] 이름 충돌: 0건(실측, `rename-map.tsv`)
- [ ] 옛 지정자가 로더에 가려짐: `--configLoader native`
- [ ] 수집·coverage 에서 조용히 빠짐: 파일 수·행 수 대조
- [ ] 테스트가 저장소 `cache/`를 덮어씀: mtime 확인

---

## Validation Commands

### C3 게이트 (Task 4 완료 조건)

```bash
pnpm test && pnpm run test:harness && pnpm run format:check
pnpm exec vitest list --json=logs/baseline/p2/list-post-scripts.json
pnpm exec vitest list --config vitest.harness.config.ts --json=logs/baseline/p2/list-post-harness.json
pnpm exec vitest list --configLoader native
pnpm exec vitest list --config vitest.harness.config.ts --configLoader native
git grep -n 'vitest\(\.harness\)\?\.config\.js' -- ':!docs/prds'
pnpm run test:coverage && cp logs/coverage/coverage-summary.json logs/baseline/p2/coverage-post.json
pnpm run build && cp cache/summary.prod.json logs/baseline/p2/summary-post.json && cp cache/feeds.prod.json logs/baseline/p2/feeds-post.json
pnpm run build-dev && cp cache/summary.dev.json logs/baseline/p2/summary-dev-post.json && cp cache/feeds.dev.json logs/baseline/p2/feeds-dev-post.json
git diff -M --summary HEAD^ HEAD
pnpm exec tsc --noEmit > logs/baseline/p2/tsc-post.txt; grep -c 'error TS' logs/baseline/p2/tsc-post.txt; grep -c 'TS2307' logs/baseline/p2/tsc-post.txt
```

EXPECT:

- 파일별 테스트 건수 동일, 합계 1,093(104파일)·279(35파일). 옛 경로는 `rename-map.tsv`로 바꿔 대조한다.
- `cache/*.json` 4종(prod·dev의 summary·feeds)이 `generatedAt`·`sourceCommit`을 뺀 깊은 비교로 동일(`codemod/cmp-cache.mjs`).
- 파일별 coverage 4개 지표의 total·covered·pct 동일(`d2/tools/cov-compare.mjs --map`). 하한 86/76/92/89 유지.
- `git grep` 0건(`docs/prds/` 아래 과거 문서는 역사 기록이라 제외).
- TS2307 0건. 남은 옛 지정자 중 정적 import 와 리터럴 동적 `import()`는 tsc 가 잡고, 나머지는 테스트 전량 통과와 남은 `.mjs` 문자열 대조로 잡는다.
- R 행 199개, 50% 미만 0건. 최저 유사도를 기록한다(실측 74%).
- `pnpm test` 전후 `cache/` 수정 시각 불변.
- 설치한 공용 규칙으로 실제 검증: 스크래치 ESLint 설정(`createNamingConfig`, `harness/common-*` 제외)을 `scripts`·`harness`에 돌려 이름 위반 0. 재현 스크립트 대신 이 결과를 근거로 삼는다.
- 옛 이름 `.ts`를 일시 생성해 MD1·MD2·RN2 실패 확인 후 지운다.
- tsc 오류 수를 Phase 3 기준선으로 기록한다(예상 약 3,289).
- 남은 `.mjs` 문자열이 의도적 잔존 목록과 일치한다.

### Full Test Suite

```bash
pnpm test && pnpm run test:harness && pnpm run format:check
```

EXPECT: 모든 커밋에서 통과.

### Manual Validation

- [ ] `git log --follow scripts/lib/docId.ts`가 개명 전 이력을 보여 준다
- [ ] `git diff -M --name-status C3^ C3 -- harness`로 harness 변경을 사용자가 검토한다(R-N18)

---

## Acceptance Criteria

- [ ] 모든 Task 완료, 커밋 CP, C0~C6
- [ ] C3 게이트 전부 통과
- [ ] `scripts/`·`harness/wiki-documents`·`harness/test-utils`에 껍데기 3개 외 `.mjs` 없음, `.js` 설정 없음(`harness/common-*`는 공용 산출물이라 제외)
- [ ] `rename-map.tsv`의 모든 새 경로 존재, 옛 경로 부재(껍데기 3개 제외)
- [ ] 새 이름이 sas-devc 공용 규칙(`test-filename`, `directory-name-case`, `filename-role-suffix`)을 통과한다
- [ ] `.git-blame-ignore-revs`의 SHA가 HEAD 조상

## Completion Checklist

- [ ] 내용 변경 없이 개명만 한 커밋과 의미 변경 커밋이 분리됐다
- [ ] `protected-paths.json`이 어떤 커밋에도 없다
- [ ] 후속 항목이 PRD에 반영됐다(아래 Notes)
- [ ] 타입·린트 작업이 섞이지 않았다

## Risks

| Risk                                                                                           | Likelihood | Impact | Mitigation                                                                                                  |
| ---------------------------------------------------------------------------------------------- | ---------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `retargetVault` 미갱신으로 `cache/` 덮어쓰기                                                   | 낮음       | 높음   | C0 1번, mtime 확인                                                                                          |
| 부재 단언이 조용히 공허해짐                                                                    | 낮음       | 중간   | C0 2~4번, 옛 이름 일시 생성 확인                                                                            |
| 코드모드가 놓친 참조                                                                           | 중간       | 중간   | 4.2 목록, 보조 스캔, 양쪽 스위트 전량 통과                                                                  |
| harness camelCase 개명이 실측 범위 밖                                                          | 중간       | 낮음   | 보조 스캔 재실행, `test:harness` 전량 통과                                                                  |
| 껍데기가 rename 을 깨뜨림                                                                      | 낮음       | 높음   | 별도 커밋(C4)                                                                                               |
| 부모 저장소 Node < 24.12                                                                       | 미확인     | 높음   | README 안내, 사용자 보고. 이 컨테이너에서 확인 불가                                                         |
| 옛 설정 지정자가 로더에 가려짐                                                                 | 중간       | 낮음   | `--configLoader native`, `git grep`                                                                         |
| Windows 호스트 동작(대소문자, `.ts` 실행, 훅 PATH, `atomicStress` BOOTSTRAP 의 `import(self)`) | 미확인     | 중간   | 마지막 Windows 검증 항목                                                                                    |
| 스택 베이스 변경 후 rebase 충돌                                                                | 낮음       | 중간   | 유사도 50% 이상이면 ort 가 rename 을 따라간다(최저 실측 74%). 베이스가 squash 병합되면 `rebase --onto` 필요 |
| `.git-blame-ignore-revs` SHA 무효화(rebase·squash)                                             | 낮음       | 낮음   | merge commit 병합, PR 직전 조상 재확인                                                                      |

## Notes

### 리서치 요약 (research.md)

- 개명 규모: scripts 테스트 103개 중 76개, `scripts/lib` 모듈 13개와 CLI, 도우미 21개(PRD의 22는 실측 정정). 픽스처 7개, harness 46개, 루트 vitest 설정 2개.
- 커밋: 기계적(blame 무시 대상)과 의미 변경을 섞지 않는다. 개명은 한 커밋이다. 스크래치 실측에서 전부 rename 으로 잡혔고 최저 유사도 74%, 중앙값 98%였다.
- 코드모드는 문자열 리터럴만 고치며 자동 치환 약 650곳, 사람 손질은 C0 약 15줄과 C3 약 10줄이다.
- 조용히 깨지는 지점: `retargetVault`, MD1·MD2·RN2 부재 단언, 번들 로더가 가리는 `.js` 지정자, `include`가 놓치는 파일.
- 동일성: 스크래치 실측에서 prod 산출물이 가변 필드를 빼고 같았고 테스트 수도 유지됐다. `.ts` 계측은 부분집합 28파일 112쌍에서 차이 0이었다. 전량 확인은 C3 게이트 몫이다.
- Node: 평문 JS `.ts`는 경고 없이 돌고 타입 제거 결과가 원문과 같았다. 시동 비용은 CLI 1회 약 40ms → 90ms다.
- tsc 오류 수는 개명만으로 3,097 → 약 3,289로 바뀐다(JSDoc 타입 무시).
- blame 무시: C3·C5만 등록하고 C0~C2는 넣지 않는다. 40자 SHA, 로컬 설정 안내는 README `## 개발`, global 설정은 안내하지 않는다.
- 스택: 베이스 변경 뒤 rebase 해도 유사도 50% 이상이면 ort 가 rename 을 따라간다. 베이스가 squash 병합되면 `rebase --onto`가 필요하다(추론).
- 미확인: 전체 스위트 coverage 동일성, 전체 테스트 통과(표본 약 70파일만 실행), Node 24.12.0 바이너리 실행, 부모 저장소의 실제 참조, GitHub 이 ignore-revs 를 읽는 ref, `blame.markUnblamableLines` 조건, Windows 호스트 전부.

### 사용자 결정 (research.md 6절의 해소)

research.md는 결정 전 아카이브다. **어긋나면 이 절과 `rename-map.tsv`가 우선한다.**

| 항목                          | 결정                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| U1 이름                       | 권장안 + `cliEnv.envEnumError`, `atomicGit.silentFailure`. 금지 낱말에 `probe`·`hardening` 추가 전제                       |
| U2 `.source-scan`             | Phase 4로 미룸                                                                                                             |
| U4 `atomic-stress`            | `scripts/test-utils/atomicStress.ts`. 처음에 `__fixtures__`를 골랐으나 공용 규칙 충돌로 변경. R-N15에 spawn 대상 예외 기록 |
| U5 `draft-id-collision-vault` | 삭제                                                                                                                       |
| U6 `dead-value-tokens`        | 인라인                                                                                                                     |
| U7·U8 픽스처                  | 지금 `scripts/lib/__fixtures__/artifact/`로 이동(C1), 사용자 적용 `.prettierignore`를 에이전트가 스테이징                  |
| U9 sas-webfront               | `.mjs` 껍데기 3개 한시 유지                                                                                                |
| U10 harness 변경              | PRD 기간 보호 해제 범위에서 진행                                                                                           |
| U11 병합                      | merge commit 전제, PR 직전 조상 재확인                                                                                     |
| U12 Phase 3 타입 커밋         | Phase 3에서 결정                                                                                                           |
| U13 `atomic.concurrency`      | `scripts/lib/__tests__/`로 이동                                                                                            |
| sas-devc 설치 (신규)          | Phase 2 앞에서 `install.sh typescript` 실행(Task P). 사용자 결정                                                           |
| harness 이름 (신규)           | sas-devc와 같은 camelCase. 모듈·도우미 10개, 테스트 36개 개명. `wiki-documents` 폴더는 kebab 유지                          |

### sas-devc 우선 기준 (2026-11-04 결정)

- Phase 4 규칙은 sas-devc 공용 하네스(`harness/common-ts`, 기준 `dd5bb4d`)로 적용하며, 이 PRD의 설계와 어긋나면 sas-devc가 우선한다.
- 집행 테스트의 위치: sas-devc는 `harness/`가 제공물이라 `src/harness/`에 두지만, **우리는 `harness/enforce/`에 둔다.** sas-devc `src/harness/`는 작성 예제로만 참조한다.
- 이번 phase에서 미리 맞춘 것: 폴더 예외는 `__tests__`뿐이므로 `.ts`를 `__fixtures__`에 두지 않는다, 주제는 영문자·숫자만, `harness/**`도 camelCase. 새 이름은 `test-filename` 문법과 `filename-role-suffix` 판정을 재현한 스크래치 검사를 통과했다.

### 구현 결과

| 항목         | 결과                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| 커밋         | `45e62af` C0, `3a94c7d` C1, `27876c9` C2, `39c2043` C3, `085ad07` C4, `a096bd0` C5, `7e0e66b` C6, `43793f1` REFACTOR |
| 범위 밖 수정 | `caabec2` 추적 파일 스캔의 제곱 시간, `bc4d74c` CI 주석의 Node 하한                                                  |
| rename       | 199건, 그 외 추가·삭제 0, 최저 유사도 74%                                                                            |
| 테스트       | 개명 시 1,093건·279건, 파일별 건수 동일. C4 뒤 1,104건·279건                                                         |
| coverage     | 28파일 112쌍 차이 0. 줄 90.77, 구문 89.67, 함수 94.39, 분기 83.85                                                    |
| 산출물       | `cache/*.json` 4종 가변 필드 제외 동일                                                                               |
| 타입         | TS2307 0건, tsc 오류 3,285건(Phase 3 기준선)                                                                         |
| 이름 규칙    | 공용 `createNamingConfig` 197파일 위반 0건. 틀린 이름에 반응함을 확인                                                |
| 부재 가드    | MD1·MD2·RN2 가 옛 이름 `.ts` 파일에 실패함을 확인                                                                    |
| phase 감사   | full 9차원 + 추가 3항목. Low 2건 해소, 재감사 통과. 전체 단위·통합 회귀 통과, E2E 트랙 없음                          |

계획과 달라진 점:

- C3 사람 손질에 `cursor.cli.contract`의 `productionSources`를 더했다. 도우미가 `__tests__` 밖으로 나가 프로덕션으로 잡혔다. 같은 이동으로 `serving.costProfile`의 `testSources`는 범위가 좁아졌지만 쓰임이 앵커 하나라 그대로 뒀다.
- C3에서 주석의 vitest 설정 이름 8곳도 치환했다. 게이트 기대값 0건을 맞추려는 것이다.
- C4는 RED·GREEN을 한 커밋으로 남겼다. 모든 커밋이 테스트를 통과한다는 조건이 스킬의 RED 커밋보다 우선한다.
- 인자 위반의 종료 코드는 1이 아니라 2다. 1은 런타임 실패다.
- 확장자 무관 스캔은 껍데기 때문에 실패하지 않아 제외 처리가 필요 없었다.
- 전역 ECC 훅 `pre:bash:commit-quality`가 `.ts` 커밋을 막아 C4·C5·REFACTOR는 사용자가 직접 커밋했다. C3만 통과한 까닭은 ESLint 시간 제한으로 보이지만 확인하지 않았다(추론).

### 다음 phase로 넘기는 것

- Phase 3: `.ts` 원문을 tmp 에 `.mjs` 이름으로 복사해 import 하는 곳(`with-line.mjs`, vitest-probe 임시 설정)은 타입 표기가 들어가면 깨진다. 합성 사본 이름을 `.ts`로 바꾼다.
- Phase 3: C3 직후 tsc 수치를 기준선으로 쓴다. 타입 커밋의 ignore-revs 등록 여부를 정한다.
- Phase 4: `.source-scan` 재개명(좁게 13개, 넓게 최대 38개)과 그 커밋의 ignore-revs 등록. `legacy-sweep`이 제목 문자열 `it('LG1:` 개수에 의존하므로 제목 정리와 함께 고친다.
- Phase 6: `(?:mjs|ts)` 표현을 `ts`로 좁힌다. 합성 데이터 `.mjs`를 허용 목록 후보로 등록한다. 기계적 정리 커밋을 ignore-revs 에 추가한다.
- 같은 이름의 소스가 없는 테스트 49개(결정 반영 전 매핑 기준)를 `test-targets`의 제외 또는 `targetOverrides`로 등록.
- `.self` 표지와 `document-rules.guard`의 `harness/enforce/` 이동 여부. 이름이 다시 바뀔 수 있는 harness 테스트는 이 범위뿐이다.
- `.claude/scripts/protect-paths-hook.mjs`, `.claude/config/protected-paths.json` 등 설치로 쓰지 않게 된 옛 파일 정리. 컨테이너의 서브모듈 git 소유자 차단 처리.
- `eslint.config.ts` 보호 훅 문제, G1~G7 중 공용 도구가 대체하지 못하는 프리셋 변동 잠금의 처리, `.mjs` 껍데기의 타입 인식 린트 제외.
- 부모 저장소 경로 갱신 후 껍데기 제거, Phase 6 "남은 `.mjs`" 허용 목록에 껍데기 등록.
