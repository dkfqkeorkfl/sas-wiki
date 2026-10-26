# Plan: P1 foundation — Node 상향, 도구 설치, 기준선 측정

## Summary

`.mjs`→`.ts` 전환과 린트 도입의 바탕을 만든다. Node 하한을 24.12로 올리고, TypeScript·ESLint·보조 플러그인·품질 도구를 정확 버전으로 설치하며, 측정용 `tsconfig.json`과 ESLint 설정(타입 인식·비타입 두 진입점)을 둔다. 게이트(훅·CI 단계)는 켜지 않는다. 마지막으로 이후 phase의 결정에 필요한 기준선(타입 오류 규모, 린트 시간·위반 수, knip·jscpd 수치, harness 이름 위반 규모)을 재서 이 문서에 기록한다.

## User Story

As a sas-wiki 유지보수자(와 함께 일하는 LLM 에이전트),
I want 타입 검사·린트·품질 도구가 정확 버전으로 설치되고 기준선이 측정된 상태,
So that 다음 phase(개명·엄격 타입·규칙·게이트)를 실측 수치에 근거해 계획하고 실행할 수 있다.

## Problem → Solution

TypeScript·ESLint·knip·jscpd·secretlint가 없고 Node 하한은 22.13, 위반 규모는 scripts의 `checkJs` 추정치만 있다 → Node 24.12 하한(설치 단계에서 강제), 도구 설치(정확 고정), 측정용 설정, scripts·harness 양쪽의 실측 기준선이 있다. 기능·산출물·테스트는 바뀌지 않는다.

## Metadata

- **Complexity**: Medium (파일 9개, 설정·의존성 변경, 측정 다수. 기능 코드 무변경)
- **Source PRD**: `docs/prds/ts-strict-lint-migration/prd.md`
- **PRD Phase**: Phase 1 foundation
- **Estimated Files**: 9 (생성 3, 수정 6)

---

## UX Design

### Before

N/A — 내부 변경(개발 도구). 사용자 화면·CLI 동작 변화 없음.

### After

N/A — 내부 변경.

### Interaction Changes

| Touchpoint                         | Before            | After                                                   | Notes                                    |
| ---------------------------------- | ----------------- | ------------------------------------------------------- | ---------------------------------------- |
| `pnpm install`(Node 24.12 미만)    | 경고 후 설치      | `ERR_PNPM_UNSUPPORTED_ENGINE`로 실패                    | `engineStrict: true` 효과                |
| `pnpm install`(호스트·컨테이너)    | devDependency 5개 | 새 도구 15개 추가, `unrs-resolver` 설치 스크립트는 거부 | 각 환경에서 한 번씩 다시 설치해야 한다   |
| 편집기(VS Code)에서 `.mjs` 열기    | 타입 진단 없음    | `checkJs` 진단이 보인다                                 | 측정 기간의 임시 상태. Phase 3에서 해소  |
| `pnpm exec eslint`·`tsc`·`knip` 등 | 명령 없음         | 실행 가능(게이트에는 연결 안 됨)                        | `package.json` scripts는 추가하지 않는다 |
| 커밋·푸시 훅, CI 단계              | 기존 그대로       | 기존 그대로(CI는 Node 24로만 바뀜)                      | 게이트 도입은 Phase 5                    |

---

## Mandatory Reading

| Priority       | File                                                                | Lines          | Why                                                                                       |
| -------------- | ------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| P0 (critical)  | `docs/prds/ts-strict-lint-migration/P1.foundation/research.md`      | 1-25, 135-153  | 결론 요약, 설치 순서                                                                      |
| P0 (critical)  | `docs/prds/ts-strict-lint-migration/P1.foundation/research.md`      | 170-330        | tsconfig·ESLint 설정의 사실과 함정                                                        |
| P0 (critical)  | `docs/prds/ts-strict-lint-migration/P1.foundation/research.md`      | 331-424        | 측정 명령의 정확한 옵션                                                                   |
| P0 (critical)  | `package.json`                                                      | all            | 수정 대상. scripts 값은 계약 테스트가 단언하므로 건드리지 않는다                          |
| P0 (critical)  | `pnpm-workspace.yaml`                                               | all            | 수정 대상. 영어 주석 관행                                                                 |
| P0 (critical)  | `.github/workflows/ci.yml`                                          | 37-41          | `node-version`과 그 위 주석만 바꾼다                                                      |
| P1 (important) | `harness/wiki-documents/__tests__/ci-pipeline.contract.test.mjs`    | 60-69          | CI `- run:` 4줄을 정확히 단언 — 단계 추가 금지                                            |
| P1 (important) | `harness/wiki-documents/__tests__/test-selection.contract.test.mjs` | 23-55          | 훅·CI·scripts(`pre*`/`post*` 포함)가 `test:harness`에 닿지 않아야 한다                    |
| P1 (important) | `harness/wiki-documents/__tests__/git-hooks.contract.test.mjs`      | 16-34          | 훅 명령·`prepare`·`uuid` 위치 단언 — 훅을 건드리지 않는다                                 |
| P1 (important) | `vitest.config.js`                                                  | all            | 수집·coverage 범위. `scripts/` 아래 새 `.mjs`는 coverage 분모가 된다                      |
| P1 (important) | `README.md`                                                         | 855-880        | 869행 "eslint 를 쓰지 않는다" 문장 수정 대상                                              |
| P2 (reference) | `docs/prds/ts-strict-lint-migration/toolchain.md`                   | 15-75, 129-150 | 도구·tsconfig 기본안, 측정 계획, 표준 이탈 목록(이 plan이 갱신하는 항목 있음, Notes 참조) |
| P2 (reference) | `docs/prds/ts-strict-lint-migration/naming-rules.md`                | 36-52          | harness 이름 위반 측정에 쓸 KEBAB 정규식 초안                                             |
| P2 (reference) | `scripts/__tests__/helpers/tracked-scan.mjs`                        | 1-30, 180-215  | 일부 가드 테스트가 git이 아는 파일 전체를 스캔한다. 새 파일·README 수정이 걸릴 수 있다    |

## External Documentation

| Topic                       | Source                                                           | Key Takeaway                                                                           |
| --------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| pnpm 빌드 스크립트 허용     | https://pnpm.io/settings/build#allowbuilds                       | `pnpm-workspace.yaml` 최상위 `allowBuilds` 맵, `strictDepBuilds` 기본 true             |
| pnpm engines 강제           | https://pnpm.io/settings/cli#enginestrict                        | 문서 문장과 달리 11.2.2는 루트 engines 불일치를 경고만 한다(실측). `engineStrict` 필요 |
| ESLint TS 설정 파일         | https://eslint.org/docs/latest/use/configure/configuration-files | `.ts` 설정은 jiti ≥ 2.2.0 필요. JS·TS 설정이 같이 있으면 JS 우선                       |
| ESLint 무시 경로            | https://eslint.org/docs/latest/use/configure/ignore              | `.gitignore` 자동 반영 없음. `includeIgnoreFile`·`globalIgnores` 사용                  |
| typescript-eslint 타입 린트 | https://typescript-eslint.io/troubleshooting/typed-linting/      | `projectService`는 `tsconfig.json`만 찾는다. 설정 파일은 tsconfig `include`에 넣는다   |
| disableTypeChecked          | https://typescript-eslint.io/users/configs/#disable-type-checked | 자체 규칙 63개만 끈다. 다른 플러그인의 타입 인식 규칙은 따로 끈다                      |
| ESLint 성능 측정            | https://eslint.org/docs/latest/extend/stats                      | `--stats`, `TIMING=all`, `--concurrency off`                                           |
| tsc 진단                    | https://github.com/microsoft/TypeScript/wiki/Performance         | `--extendedDiagnostics` 항목                                                           |
| knip                        | https://knip.dev/reference/cli                                   | `--reporter json --no-exit-code`, 기본 project 패턴이 `.mjs` 포함                      |
| jscpd 5                     | https://jscpd.dev/reference/cli                                  | `--format`은 스캔 언어, 출력은 `--reporters json --output`, `--gitignore` 없음         |

---

## Patterns to Mirror

이 phase는 기능 코드를 쓰지 않는다. 따를 것은 설정 파일의 서술 관행이다.

### CONFIG_COMMENT_RATIONALE (설정 값마다 이유를 주석으로, 파일의 기존 언어로)

```yaml
# SOURCE: pnpm-workspace.yaml:1-5 (영어 주석)
# Keep sas-wiki as its own pnpm workspace root. Without this file, `pnpm -C`
# walks up to the parent workspace and never installs sas-wiki devDependencies.
packages:
  - '.'
nodeLinker: hoisted
```

```yaml
# SOURCE: .github/workflows/ci.yml:37-41 (한국어 주석)
- uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0
  with:
    # package.json engines.node(>=22.13.0) 의 하한 메이저에서 검증한다.
    node-version: 22
    cache: pnpm
```

### ROOT_CONFIG_MODULE (루트 설정 파일 형식)

```js
// SOURCE: vitest.config.js:1-4 — defineConfig 기본 내보내기 + 공유 값은 named export
import { defineConfig } from 'vitest/config'

// 같은 문서 분야에서 guard 종류만 자동 집행한다. 복수 종류의 뒤쪽 접미도 허용한다.
export const documentGuardTests = ['harness/wiki-documents/__tests__/*.guard{,.*}.test.mjs']
```

```js
// SOURCE: vitest.harness.config.js:1-14 — 변형 설정은 기본 설정을 import 해 확장한다(<도구>.<변형>.config)
import productConfig, { documentGuardTests } from './vitest.config.js'
export default defineConfig({ ...productConfig, test: { ...productConfig.test /* … */ } })
```

### FORMAT

`.prettierrc.json`: printWidth 100, semi false, singleQuote, trailingComma all, endOfLine lf. 새 파일은 `pnpm exec prettier --write <파일>`로 맞춘다.

### TEST_STRUCTURE

이 phase는 새 테스트를 쓰지 않는다(Testing Strategy 참조). 기존 계약 테스트 형식은 `harness/wiki-documents/__tests__/ci-pipeline.contract.test.mjs:21-70`(파일을 읽어 줄 단위로 단언).

---

## Files to Change

| File                                                       | Action | Justification                                                                 |
| ---------------------------------------------------------- | ------ | ----------------------------------------------------------------------------- |
| `package.json`                                             | UPDATE | `engines.node` `>=24.12.0`, 새 devDependencies 15개(`pnpm add`가 기록)        |
| `.github/workflows/ci.yml`                                 | UPDATE | `node-version: 24`와 그 위 주석 한 줄                                         |
| `pnpm-workspace.yaml`                                      | UPDATE | `engineStrict: true`, `allowBuilds: { unrs-resolver: false }`(각각 이유 주석) |
| `pnpm-lock.yaml`                                           | UPDATE | `pnpm add`가 생성                                                             |
| `tsconfig.json`                                            | CREATE | 최종 옵션 + 측정 기간 임시 `allowJs`·`checkJs`                                |
| `eslint.config.ts`                                         | CREATE | 타입 인식 기본 설정(프리셋 조립·parser·파일 그룹·무시 경로)                   |
| `eslint.untyped.config.ts`                                 | CREATE | 비타입 파생 진입점(`disableTypeChecked` + 다른 플러그인의 타입 인식 규칙 off) |
| `README.md`                                                | UPDATE | 869행 "eslint 를 쓰지 않는다"가 ESLint 설정 도입 커밋부터 사실과 어긋난다     |
| `docs/prds/ts-strict-lint-migration/P1.foundation/plan.md` | UPDATE | 「Baseline Measurements」 절에 측정 결과 기록                                 |

## NOT Building

- 게이트 배선: `.husky/*` 수정, lint-staged·secretlint·knip·jscpd 설정 파일, CI 새 단계, `package.json` scripts 추가와 그 이름(`typecheck`·`lint`·`jscpd` 등) 결정(측정은 `pnpm exec`). Phase 5.
- CI의 Node 24.12.0 하한 잡(PRD Could). CI 단일 잡과 `- run:` 4줄 계약을 유지하려고 도입하지 않는다. 하한 보증은 `engines` + `engineStrict`로 대신한다.
- typescript-eslint 파서의 TS 버전 범위 강제 옵션(toolchain.md 2절의 `onUnsupportedTypeScriptVersion: 'error'`). TS 6.0.3이 지원 범위 안이라 Phase 1에는 영향이 없고, 실제 옵션 이름(파서 문서의 `warnOnUnsupportedTypeScriptVersion` 등)을 확인해 Phase 4에서 둔다.
- 개별 규칙 on/off 판정, 규칙 판정표·가드(G1~G7), unicorn 끌 규칙 확정, 이름 규칙 설정. Phase 4. 이 phase의 ESLint 설정은 프리셋 조립·parser·파일 그룹·무시 경로와 측정 조건에 필요한 `no-undef` off만 담는다.
- 개명, 확장자 전환, 타입 주석 추가, 린트 위반 수정. Phase 2·3.
- 기존 의존성 13개의 정확 고정과 `savePrefix: ''`(기본값: 새 도구만 `-E`). 후속 후보로만 기록한다.
- toolchain.md 7절 중 4번 커버리지 기준선 저장(개명 직전 커밋 기준이 필요해 Phase 2 시작 시점), 5번 jscpd baseline 파일 생성(baseline 방식은 게이트와 함께 Phase 5), 6번 secretlint·gitleaks 전체 이력 스캔(Phase 5). 5번의 knip·jscpd warn 수 측정과 7번 harness `checkJs` 측정은 이 phase에서 한다(M1·M5·M6).
- `eslint-config-prettier`·`@eslint/compat`·`eslint-import-resolver-typescript`·`@types/hast` 등 이후 phase 판단 의존성.
- `.claude/config/protected-paths.json`의 미커밋 변경(사용자가 harness 보호를 PRD 기간 동안 해제해 둔 것). 어떤 커밋에도 넣지 않는다.

---

## Step-by-Step Tasks

### Task 0: 호스트(Windows) 기준선 — 사용자 실행

- **ACTION**: 사용자에게 호스트에서 아래를 실행하고 결과를 알려 달라고 요청한다. 에이전트가 대신 실행할 수 없다.
- **IMPLEMENT**:
  ```text
  node -v                      # 24.12.0 이상이어야 한다
  pnpm -v                      # 11.2.2 (packageManager 고정)
  pnpm install
  pnpm run format:check
  pnpm test
  ```
- **MIRROR**: N/A
- **IMPORTS**: N/A
- **GOTCHA**: Task 2의 `engineStrict: true` 이후에는 Node 24.12 미만 호스트에서 `pnpm install`이 실패한다. 그래서 Task 2 커밋 전에 `node -v`를 확인해야 한다. 실패 항목(알려진 위험: `GIT_CONFIG_GLOBAL=/dev/null` 단언, `sh`로 훅을 띄우는 테스트)이 나오면 이 PRD에서 고칠지 후속으로 미룰지 사용자가 정한다.
- **VALIDATE**: 결과(Node·pnpm 버전, 각 명령 성공 여부, 실패 테스트 이름)를 「Baseline Measurements」 B0에 기록. `node -v`가 24.12.0 이상이 아니면 Task 2로 넘어가지 않고 사용자에게 보고한다. Task 1은 Task 0과 무관하게 진행할 수 있다.

### Task 1: Node 하한 상향 (커밋 C1)

- **ACTION**: `package.json`과 CI의 Node 버전을 올린다.
- **IMPLEMENT**:
  - `package.json`: `"engines": { "node": ">=24.12.0" }`. 다른 키는 건드리지 않는다.
  - `.github/workflows/ci.yml` 37-41행:
    ```yaml
    - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0
      with:
        # engines.node 하한(>=24.12.0)의 메이저 24 에서 검증한다. check-latest 기본값(false)이라 러너에
        # 캐시된 24.x 를 쓰고, 하한 24.12.0 자체는 검증하지 않는다.
        node-version: 24
        cache: pnpm
    ```
  - 커밋 메시지 예: `feat(P1): Node 하한을 24.12 로 올린다`(본문에 이유: 24.12부터 타입 제거 stable).
- **MIRROR**: CONFIG_COMMENT_RATIONALE
- **IMPORTS**: N/A
- **GOTCHA**: `node-version-file: package.json`은 범위를 25·26으로 해석할 수 있어 쓰지 않는다. CI `- run:` 줄은 4줄 그대로다(`ci-pipeline.contract.test.mjs`). 고정 SHA·`cache: pnpm`은 바꾸지 않는다.
- **VALIDATE**: `pnpm run format:check`, `pnpm test`, `pnpm run test:harness` 전부 통과(설정 변경이므로 전체 실행). CI 러너가 실제로 고른 Node 24.x는 푸시 뒤 job 로그로 확인해 B0ci에 적는다.

### Task 2: 도구 설치 (커밋 C2, 원자 커밋)

- **ACTION**: engines 강제와 빌드 스크립트 허용 목록을 먼저 쓰고, 새 도구를 정확 버전으로 한 번에 설치한다.
- **IMPLEMENT**:
  1. `mkdir -p logs/baseline` 후 설치 전 런타임 의존성 해석 스냅샷: `pnpm list --prod --depth Infinity --json > logs/baseline/prod-deps.before.json`.
  2. `pnpm-workspace.yaml` 끝에 추가(기존 주석·키 유지, 영어 주석):

     ```yaml
     # Fail `pnpm install` on a Node older than package.json engines (>=24.12.0, where type
     # stripping is stable). Without this pnpm 11 only warns and installs anyway.
     engineStrict: true

     allowBuilds:
       # unrs-resolver's postinstall (napi-postinstall) only re-installs a missing native binding
       # for legacy npm. pnpm installs the platform binding from optionalDependencies, so it stays off.
       unrs-resolver: false
     ```

  3. 설치(한 명령, 해석 1회):
     ```bash
     pnpm add -D -E typescript@6.0.3 @types/node@24.19.2 eslint@10.13.0 @eslint/js@10.0.1 \
       typescript-eslint@8.72.0 jiti@2.7.0 eslint-plugin-unicorn@79.0.0 eslint-plugin-import-x@4.17.1 \
       @vitest/eslint-plugin@1.6.28 @eslint-community/eslint-plugin-eslint-comments@4.8.1 \
       lint-staged@17.6.0 secretlint@<S> @secretlint/secretlint-rule-preset-recommend@<S> \
       knip@6.43.0 jscpd@5.4.2
     ```
     `<S>`: 실행 시점에 발행 후 1일이 지난 최신 secretlint를 본체·preset 같은 버전으로 쓴다(2026-10-27T00:52Z 이전 13.0.7, 이후 13.1.0). 나머지는 위 버전 그대로다.
  4. 출력의 ignored builds 목록과 `git diff pnpm-workspace.yaml`을 확인한다. placeholder(`set this to true or false`)나 `minimumReleaseAgeExclude` 자동 항목이 생겼으면 멈추고 보고한다(새 빌드 스크립트는 개별 판단, `dangerouslyAllowAllBuilds`·`strictDepBuilds: false` 금지).
  5. 설치 후 스냅샷: `pnpm list --prod --depth Infinity --json > logs/baseline/prod-deps.after.json` → 루트의 `dependencies` 트리(이름·버전·경로)가 before와 동일해야 한다(런타임 의존성 해석이 바뀌면 `cache/*.json` 동일성 전제가 흔들린다). `nodeLinker: hoisted`에서는 루트 `node_modules`로 끌어올린 새 dev 도구의 전이 의존성이 `unsavedDependencies`에 나타나므로 이 키는 비교에서 뺀다(파일 바이트 비교는 이 키 때문에 항상 다르다). 다르면 커밋하지 않고 보고한다.
  6. `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` 세 파일을 한 커밋으로. 커밋 메시지 예: `feat(P1): 타입 검사·린트·품질 도구를 정확 버전으로 설치한다`.
- **MIRROR**: CONFIG_COMMENT_RATIONALE
- **IMPORTS**: N/A
- **GOTCHA**:
  - `allowBuilds`를 쓰기 전에 설치하면 placeholder가 써 넣어지고 `ERR_PNPM_IGNORED_BUILDS`로 실패한다. 실패해도 세 파일이 바뀌어 있을 수 있으니 diff를 확인하고 `git checkout -- package.json pnpm-lock.yaml pnpm-workspace.yaml`로 되돌린 뒤 다시 한다.
  - 버전을 빼고 `pnpm add typescript` 등을 하면 `latest`(TS 7.0.2, @types/node 26.6.5)가 들어온다. `pnpm update --latest` 금지(vitest 5로 오른다).
  - `minimumReleaseAge`·`strictDepBuilds`를 명시하지 않는다(명시하면 strict가 켜져 CI 설치가 실패할 수 있다).
  - `-w`는 필요 없다(`packages: ['.']`). 기존 devDependencies 버전은 바꾸지 않는다.
  - 설치 커밋 뒤 호스트에서도 `pnpm install`이 필요하다(named volume 분리). 사용자에게 안내하고, 호스트에서 `pnpm exec eslint --version`·`pnpm exec jscpd --version`이 도는지 확인을 요청한다(Defender 반응 포함). `eslint --version`은 플러그인을 읽지 않으므로 unrs 바인딩 로드 확인은 Task 3 뒤 M9에서 한다.
- **VALIDATE**: `pnpm install --frozen-lockfile` 깨끗이 종료, prod 의존성 스냅샷 동일, `pnpm test`·`pnpm run test:harness`·`pnpm run format:check` 통과(의존성 매니페스트·락파일 변경이므로 전체 실행).

### Task 3: tsconfig·ESLint 설정 도입 (커밋 C3)

- **ACTION**: 루트 `tsconfig.json`, `eslint.config.ts`, `eslint.untyped.config.ts`를 만들고 README 문장을 고친다.
- **IMPLEMENT**:
  - `tsconfig.json`(JSONC, 값의 이유는 주석으로):
    ```jsonc
    {
      "compilerOptions": {
        // Node 24 가 지원하는 ES2025 전체 + Node 24 에 있는 ESNext 두 조각. ESNext.Collection 은
        // Node 24 에 없는 Map.prototype.getOrInsert 를 선언하므로 넣지 않는다.
        "target": "es2025",
        "lib": ["es2025", "ESNext.Array", "ESNext.Error"],
        "module": "nodenext",
        "moduleResolution": "nodenext",
        "types": ["node"],
        "strict": true,
        "noEmit": true,
        "erasableSyntaxOnly": true,
        "verbatimModuleSyntax": true,
        "rewriteRelativeImportExtensions": true,
        "allowImportingTsExtensions": true,
        "isolatedModules": true,
        "skipLibCheck": true,
        "noUncheckedIndexedAccess": true,
        "exactOptionalPropertyTypes": true,
        "noImplicitOverride": true,
        "noFallthroughCasesInSwitch": true,
        "noImplicitReturns": true,
        // 미사용 변수의 정본은 @typescript-eslint/no-unused-vars 다.
        "noUnusedLocals": false,
        "noUnusedParameters": false,
        "forceConsistentCasingInFileNames": true,
        // 전환 전 측정용 임시 값. include 범위의 JS 가 0 이 되는 커밋에서 둘 다 지운다.
        "allowJs": true,
        "checkJs": true,
      },
      "include": [
        "scripts",
        "harness",
        "vitest.config.js",
        "vitest.harness.config.js",
        "eslint.config.ts",
        "eslint.untyped.config.ts",
      ],
    }
    ```
    `noPropertyAccessFromIndexSignature`는 넣지 않는다(CLI 플래그로만 측정). 최종 서식(후행 쉼표 등)은 `prettier --write` 결과를 따른다.
  - `eslint.config.ts`(구조만. 규칙 개별 선택은 하지 않는다):
    - `defineConfig`·`globalIgnores`·`includeIgnoreFile`은 ESLint 10의 `eslint/config`에서 가져온다(research.md 6.5절). `includeIgnoreFile`이 `eslint/config`에 없으면 멈추고 보고한다. `@eslint/compat` 같은 새 의존성을 임의로 추가하지 않는다.
    - 무시: `includeIgnoreFile(<repo>/.gitignore)` + `globalIgnores(['wiki/', 'sas-devc/', 'docs/', '.claude/', '.codex/', '.agents/', '.devcontainer/', '.serena/', '.cc-suite/'])`.
    - `files: ['**/*.{js,mjs,ts}']` 그룹: `@eslint/js` `configs.recommended`, `tseslint.configs.strictTypeChecked`, `tseslint.configs.stylisticTypeChecked`, `languageOptions.parserOptions = { projectService: true, tsconfigRootDir: import.meta.dirname }`, `eslint-plugin-unicorn` `configs.recommended`, `@eslint-community/eslint-plugin-eslint-comments/configs`의 `recommended`, `eslint-plugin-import-x` `flatConfigs.recommended`, 그리고 `no-undef: 'off'`(TS 프로젝트 공식 권고, `.mjs` 측정에서 Node 전역 오탐 방지). 프리셋을 통째로 켜는 것(특히 import-x)은 기준선 측정용이다. 필요한 규칙만 개별로 켜는 일은 Phase 4 판정표가 맡는다(toolchain.md 2·4절).
    - 테스트 그룹 `files: ['**/__tests__/**/*.{js,mjs,ts}', '**/*.test.{js,mjs,ts}']`: `@vitest/eslint-plugin` `configs.recommended`.
    - 기본 내보내기는 위 배열이고, 같은 배열을 named export(`typed`)로도 내보낸다(`vitest.config.js`의 named export 관행).
  - `eslint.untyped.config.ts`: `import { typed } from './eslint.config.ts'` 뒤에 같은 `files`로 `tseslint.configs.disableTypeChecked`를 붙이고, typescript-eslint 밖 플러그인 중 `meta.docs.requiresTypeChecking`이 참인 활성 규칙을 off 한다. 그런 규칙이 없으면 그 사실을 주석 한 줄로 적는다(찾는 방법: 세션 스크래치패드의 보조 스크립트로 각 플러그인 `rules[*].meta.docs.requiresTypeChecking`을 열거).
  - 두 설정 파일 머리에 한국어 주석으로 역할을 적는다: 아직 git 훅·CI 게이트에 연결하지 않은 측정·도입 단계이고, 규칙 개별 판정은 이후 판정표로 확정한다는 것. PRD·plan 경로는 인용하지 않는다(장기 존속 산출물의 자기완결성).
  - `README.md` 869행을 사실에 맞게 최소 수정한다. 예: "TypeScript 전환에 맞춰 ESLint(타입 인식 설정 `eslint.config.ts`, 비타입 설정 `eslint.untyped.config.ts`)를 도입하는 중이다. 아직 git 훅·CI 게이트에는 연결하지 않았다." README의 다른 절은 건드리지 않는다.
  - 새 파일과 README를 `pnpm exec prettier --write`로 포맷한다.
  - 커밋 메시지 예: `feat(P1): 측정용 tsconfig 와 ESLint 타입 인식·비타입 설정을 둔다`.
- **MIRROR**: ROOT_CONFIG_MODULE, CONFIG_COMMENT_RATIONALE, FORMAT
- **IMPORTS**: `eslint/config`(`defineConfig`, `globalIgnores`, `includeIgnoreFile`), `@eslint/js`, `typescript-eslint`, `eslint-plugin-unicorn`, `eslint-plugin-import-x`, `@vitest/eslint-plugin`, `@eslint-community/eslint-plugin-eslint-comments/configs`, 필요 시 `node:path`·`node:url`
- **GOTCHA**:
  - `files`에 `.mjs`를 빠뜨리면(`**/*.{js,ts}` 복사) 측정 대상이 사라진다.
  - `eslint -c`를 쓰면 `files`·`ignores` 기준이 CWD다. 항상 저장소 루트에서 실행한다.
  - `.gitignore` 반영이 없으면 `logs/coverage` 생성물과 `.claude`·`.devcontainer`의 `.mjs`까지 린트한다. `--fix`를 쓰지 않는다(이 phase는 위반을 고치지 않는다).
  - jiti 로드에서 `tsconfigRootDir: import.meta.dirname`이 동작하는지 미확인이다. `--print-config`로 parserOptions를 확인하고, 안 되면 `fileURLToPath(new URL('.', import.meta.url))`로 바꾼다.
  - `import-x` `flatConfigs.recommended`가 해석기 오류로 설정 로드를 깨면, 프리셋 없이 플러그인만 등록하고 그 사실을 측정 기록에 적는다(새 resolver 의존성 추가 금지).
  - 설정 파일은 tsc 대상이다. 설정 파일 자체에서 나는 타입 오류는 억제 주석(`@ts-ignore`·`@ts-expect-error`·`eslint-disable`)으로 숨기지 않는다. 플러그인 타입이 `defineConfig`와 맞지 않으면 원인을 보고한다.
  - `scripts/` 아래에 측정·보조 스크립트를 두지 않는다(coverage 분모·knip·이름 규칙 대상이 된다). 보조 스크립트는 세션 스크래치패드에만 둔다.
  - `scripts/__tests__/helpers/tracked-scan.mjs`를 쓰는 가드가 git이 아는 새 파일·README를 스캔한다. 전체 테스트로 확인하고, 걸리면 가드를 끄지 말고 원인을 보고한다.
- **VALIDATE**:
  - `pnpm exec eslint -c eslint.config.ts --print-config scripts/feeds.mjs`와 `-c eslint.untyped.config.ts`가 오류 없이 설정을 출력하고, 비타입 쪽은 `projectService`가 false다.
  - `pnpm exec eslint -c eslint.config.ts scripts/summary.mjs`가 설정 오류·파싱 오류(`ruleId === null` 또는 `fatal`) 없이 끝난다(규칙 위반은 있어도 된다).
  - `pnpm exec tsc -p tsconfig.json --noEmit --pretty false`가 실행되고 `eslint.config.ts`·`eslint.untyped.config.ts`에서 나는 오류는 0이다(나머지 `.mjs` 오류 수는 측정치).
  - `pnpm test`, `pnpm run test:harness`, `pnpm run format:check` 통과(도구 설정 변경이므로 전체 실행).

### Task 4: 기준선 측정과 기록 (커밋 C4)

- **ACTION**: 아래 측정을 컨테이너에서 실행하고 「Baseline Measurements」에 수치를 채운다. 원자료는 `logs/baseline/`(gitignore·prettierignore 대상)에 두고 커밋하지 않는다. 집계 보조 스크립트는 세션 스크래치패드에만 둔다.
- **IMPLEMENT**: 공통으로 환경(Node·pnpm·도구 버전, 커밋 SHA, 대상 파일 수)을 함께 적고, 시간은 캐시 없이 3회 중앙값이다. 모든 수치는 scripts·harness·루트 설정을 나눠 적는다. harness는 사용자가 이 PRD 기간 동안 보호를 해제해 두었으므로 포함하며, 읽기만 한다. B1부터 B6까지의 비고에는 toolchain.md 7절 8번의 측정 전 추정치(tsc 3초에서 10초, knip 3초에서 15초, jscpd 수 초, 타입 인식 ESLint 전체 10초에서 40초)와의 대조를 한 줄씩 적는다.
  - M0 컨테이너 기준선: Task 3 커밋 뒤 `node -v`, `pnpm -v`, `pnpm run format:check`, `pnpm test`와 `pnpm run test:harness`의 파일·테스트 건수(기준 104/1,093, 35/279 이상).
  - M1 tsc: `pnpm exec tsc -p tsconfig.json --noEmit --extendedDiagnostics --pretty false`. Files·Lines·Types·Instantiations·Memory used·Check time·Total time, 오류 수(전체·영역별·상위 오류 코드 10개). `--incremental` 쓰지 않음.
  - M2 `noPropertyAccessFromIndexSignature` 증분: M1과 같은 명령에 `--noPropertyAccessFromIndexSignature`를 붙여 오류 수 차이(주로 TS4111)를 영역별로.
  - M3 ESLint 시간: `pnpm exec eslint -c <설정> --no-cache --concurrency off --stats --format json -o logs/baseline/<이름>.json <대상>`을 타입 인식·비타입 각각. 대상은 파일 1·3·10개와 `scripts harness eslint.config.ts eslint.untyped.config.ts vitest.config.js vitest.harness.config.js` 전체. `TIMING=all`로 타입 인식 전체 실행의 상위 10개 규칙. 비타입 설정의 1·3·10개 중앙값은 "커밋 훅용 린트 3초 이하" 가설과 대조해 결론(충족/미충족)을 함께 적는다. `TIMING` 상위 규칙 3개까지는 그 규칙 하나만 켠 임시 설정으로 따로 실행해 비교한다(toolchain.md 7절 2번). 임시 설정은 `logs/baseline/` 아래에 둔다(gitignore 대상이고, 저장소 `node_modules`에서 플러그인이 해석된다). 측정 뒤 지운다. 하지 못하면 "규칙별 단독 측정은 Phase 3 이후 `.ts` 상태에서 재측정"으로 남긴다.
  - M4 규칙별 위반 수: M3 타입 인식 전체 결과에서 `ruleId`별 개수(영역별). 별도 카운터: `ruleId === null`/`fatal`, `suppressedMessages`. 따로 표시할 묶음: unicorn 전체, Prettier 충돌 후보 4개(`unicorn/empty-brace-spaces`·`number-literal-case`·`no-nested-ternary`·`template-indent`), `unicorn/filename-case`, 끌 후보 `expiring-todo-comments`·`no-abusive-eslint-disable`·`single-line-block-comment-style`·`name-replacements`·`no-null`, typescript-eslint `no-unsafe-*` 계열. 활성 unicorn recommended 규칙 수를 `--print-config`로 확인(정적 집계 336).
  - M5 knip: `pnpm exec knip --reporter json --no-exit-code > logs/baseline/knip.json`. 이슈 유형별 개수. 미사용 의존성은 "배선 전(lint-staged·secretlint·preset·jscpd·jiti 등)", "인라인 미추적(CI heredoc)", "실제 미사용"으로 나눈다. PRD 작성 중 발견한 범위 밖 결함 중 "정적 소비처 0인 테스트 도우미 1개"와 "`__tests__` 사이를 건너뛰는 도우미 import 1건"이 knip 결과에 잡히는지 표시한다.
  - M6 jscpd: `pnpm exec jscpd --format javascript --min-lines 8 --min-tokens 80 --ignore "**/node_modules/**,**/__fixtures__/**" --reporters json --output logs/baseline/jscpd --silent scripts harness` → `statistics.total`(clones·duplicatedLines·percentage), 영역별, 테스트 파일 비중.
  - M7 harness 이름·참조 규모: harness 테스트 파일명(`*.test.mjs`를 `.test.ts`로 바꿔 대입)에 `naming-rules.md`의 KEBAB 정규식을 적용한 통과/위반 수와 위반 목록, harness에서 `.mjs` 문자열을 담은 파일 수, harness 비테스트 모듈 중 kebab이 아닌 파일명 수(R-B1 위반 후보, harness는 kebab이 준수 상태다).
  - M8 바인딩 확인: 컨테이너에서 import-x 규칙이 포함된 M3 실행이 unrs 바인딩 오류 없이 끝났는지. 호스트 결과는 M9(Task 3 뒤 ESLint 1파일 실행)로 받는다.
  - M9 호스트 측정(사용자 실행 요청): Task 3 커밋 뒤 호스트에서 `pnpm exec eslint -c eslint.config.ts scripts/feeds.mjs`가 unrs 바인딩 오류 없이 끝나는지(B8 호스트), `pnpm exec tsc -p tsconfig.json --noEmit --extendedDiagnostics --pretty false`의 Check·Total time·Memory, M6 jscpd 명령 1회의 소요 시간·Defender 반응. 사용자가 실행하지 않으면 "미측정(사유)"로 남기고 Phase 5 게이트 설계 전에 다시 요청한다.
- **MIRROR**: N/A
- **IMPORTS**: N/A
- **GOTCHA**:
  - 측정 전후로 `package.json` scripts를 바꾸지 않는다(knip 결과가 바뀐다).
  - `tsc <파일>`은 TS6에서 TS5112로 실패한다. 항상 `tsc -p`.
  - `.mjs` 대상의 타입 인식 린트는 타입 정보가 부족해 `no-unsafe-*`가 과대 측정되고 시간도 `.ts` 전환 뒤와 다르다. 해석 주석을 함께 적는다.
  - 첫 타입 인식 규칙은 프로그램 생성 비용을 떠안아 항상 느려 보인다. `TIMING` 상위 목록을 그대로 규칙 비용 결론으로 쓰지 않는다.
  - jscpd 5에는 `--gitignore`가 없다(기본 존중). `--threshold`·`--fail-on-new-clones`·`--update-baseline`을 쓰지 않는다.
- **VALIDATE**: 「Baseline Measurements」의 B0~B9 칸이 모두 수치 또는 "실패(사유)"로 채워져 있고, 원자료가 `git status`에 나타나지 않는다. 커밋 메시지 예: `docs(P1): 기준선 측정 결과를 기록한다`.

---

## Testing Strategy

이 phase는 새 테스트를 쓰지 않는다. 바뀌는 것은 의존성·설정이고 기능 동작은 바뀌지 않으므로, 검증은 기존 테스트 전량 통과와 도구 실행 확인으로 한다. 버전 고정·활성 규칙 같은 새 계약을 고정하는 일은 Phase 4의 규칙 판정표·가드(G5·G6)가 맡는다. 설정 문자열을 테스트로 단언하면 정적 분석 도구와 책임이 겹친다.

### Unit Tests

| Test                                         | Input                     | Expected Output                | Edge Case? |
| -------------------------------------------- | ------------------------- | ------------------------------ | ---------- |
| 기존 scripts 테스트 + 자동 수집 harness 가드 | `pnpm test`               | 104파일 1,093건 이상 전량 통과 | No         |
| 기존 harness 회귀(계약 포함)                 | `pnpm run test:harness`   | 35파일 279건 이상 전량 통과    | No         |
| CI 계약                                      | `ci-pipeline.contract`    | `- run:` 4줄 유지              | Yes        |
| 수집 계약                                    | `test-selection.contract` | `test:harness` 간접 호출 없음  | Yes        |

### Edge Cases Checklist

- [ ] Node 24.12 미만에서 `pnpm install`이 실패한다(`engineStrict`) — 컨테이너에서는 재현하지 않고 research.md 3.4절 실측을 근거로 둔다
- [ ] `allowBuilds`에 없는 빌드 스크립트가 새로 나타남 → 멈추고 보고
- [ ] 런타임 의존성 해석 변화 → prod 스냅샷 비교로 검출
- [ ] 호스트 Windows에서 네이티브 바인딩·jscpd 바이너리 로드 실패 → 사용자 확인으로 검출
- [ ] ESLint 설정이 `.claude/`·`logs/`를 린트함 → 무시 경로 확인

---

## Validation Commands

### Static Analysis

```bash
pnpm exec tsc -p tsconfig.json --noEmit --pretty false
```

EXPECT: 실행된다. 설정 파일(`eslint*.config.ts`) 오류 0. `.mjs` 오류 수는 측정치로 기록(0이 목표가 아님).

```bash
pnpm exec eslint -c eslint.config.ts --print-config scripts/feeds.mjs
pnpm exec eslint -c eslint.untyped.config.ts --print-config scripts/feeds.mjs
```

EXPECT: 두 설정 모두 로드된다. 비타입 쪽 `projectService` false.

### Unit Tests

```bash
pnpm test
pnpm run test:harness
```

EXPECT: 전량 통과, 건수 감소 0.

### Full Test Suite

```bash
pnpm install --frozen-lockfile
pnpm run format:check
pnpm test
pnpm run test:harness
```

EXPECT: 전부 통과(Task 1·2·3 각 커밋 뒤).

### Database Validation (if applicable)

N/A

### Browser Validation (if applicable)

N/A

### Manual Validation

- [ ] 사용자: 호스트 `node -v` ≥ 24.12.0, `pnpm install && pnpm run format:check && pnpm test` 결과 공유(Task 0)
- [ ] 사용자: Task 2 커밋 뒤 호스트 `pnpm install`, `pnpm exec eslint --version`, `pnpm exec jscpd --version`
- [ ] 사용자: Task 3 커밋 뒤 호스트 ESLint 1파일(unrs 바인딩)·tsc `--extendedDiagnostics`·jscpd 1회(M9)
- [ ] `git diff pnpm-workspace.yaml`에 placeholder·`minimumReleaseAgeExclude` 없음
- [ ] `git status`에 `logs/baseline/` 원자료가 나타나지 않음
- [ ] 어떤 커밋에도 `.claude/config/protected-paths.json`이 들어가지 않음(경로를 명시해 stage)

---

## Acceptance Criteria

- [ ] `engines.node` `>=24.12.0`, CI `node-version: 24`, `engineStrict: true`
- [ ] 새 도구 15개가 정확 버전으로 `devDependencies`에 있고 `allowBuilds`는 `unrs-resolver: false` 하나
- [ ] 런타임 의존성 해석 불변
- [ ] `tsconfig.json`·`eslint.config.ts`·`eslint.untyped.config.ts`가 로드되고 설정 파일 자체의 타입 오류 0
- [ ] 게이트(훅·CI 단계·scripts) 변화 없음
- [ ] 기존 테스트 전량 통과, `format:check` 통과
- [ ] 「Baseline Measurements」 B0~B9 기록 완료(사용자 실행 항목은 "미측정(사유)" 허용)
- [ ] README 869행이 사실과 맞음

## Completion Checklist

- [ ] 설정 주석이 파일의 기존 언어·서술 관행을 따른다
- [ ] 억제 주석·`--fix`·검사 제외를 쓰지 않았다
- [ ] 측정 보조 스크립트가 저장소에 남지 않았다
- [ ] 새 파일이 Prettier 포맷을 통과한다
- [ ] 범위 밖 변경 없음(scripts·훅·기존 의존성 버전)
- [ ] 계획 밖 판단이 필요했던 항목은 보고했다

## Risks

| Risk                                                               | Likelihood | Impact | Mitigation                                                                                      |
| ------------------------------------------------------------------ | ---------- | ------ | ----------------------------------------------------------------------------------------------- |
| 호스트 Node가 24.12 미만이라 `engineStrict` 뒤 호스트 설치 실패    | M          | M      | Task 0에서 먼저 확인. 미달이면 Task 2 전에 사용자에게 보고                                      |
| 새 전이 의존성의 빌드 스크립트가 `allowBuilds` 밖에서 나타남       | M          | L      | 설치 출력·diff 확인 후 멈추고 개별 판단                                                         |
| `pnpm add`가 런타임 의존성 해석을 바꿔 산출물 동일성 전제가 흔들림 | L          | H      | prod 스냅샷 before/after 비교, 다르면 커밋하지 않고 보고                                        |
| jiti 로드에서 `tsconfigRootDir`·플러그인 타입 불일치               | M          | L      | `--print-config`로 확인, 대체 표현 사용, 억제 대신 보고                                         |
| import-x 프리셋이 해석기 문제로 설정 로드를 깸                     | L          | L      | 프리셋 없이 플러그인만 등록하고 기록                                                            |
| 새 파일·README 수정이 `tracked-scan` 기반 가드에 걸림              | L          | M      | 전체 테스트로 확인, 걸리면 원인 보고(가드를 끄지 않는다)                                        |
| 호스트 Windows에서 서명 없는 jscpd·unrs 바이너리를 Defender가 막음 | L          | M      | 사용자 확인. 막히면 Phase 5 게이트 설계에서 대안 검토                                           |
| 호스트에서 unrs 바인딩이 로드되지 않아 import-x 규칙이 실패        | L          | M      | M9에서 확인. 실패하면 `allowBuilds`를 `unrs-resolver: true`로 바꾸고 양쪽에서 재설치(별도 커밋) |

## Baseline Measurements

Task 0·1·2·4에서 채운다. 원자료는 커밋하지 않는다(`logs/baseline/`).

측정 환경(2026-10-26): 컨테이너(Docker on WSL2), 커밋 `c61d2f9`, Node v24.22.1, pnpm 11.2.2, Task 2의 정확 버전 도구. 시간은 캐시 없이 3회 중앙값. 대상은 `scripts`(154파일) · `harness`(46파일) · 루트 설정 4개(`eslint.config.ts`·`eslint.untyped.config.ts`·`vitest.config.js`·`vitest.harness.config.js`).

| ID   | 항목                                                           | scripts            | harness     | 루트 설정         | 환경·명령·비고                                                                   |
| ---- | -------------------------------------------------------------- | ------------------ | ----------- | ----------------- | -------------------------------------------------------------------------------- |
| B0   | 호스트 기준선(Node·pnpm·format:check·test)                     | —                  | —           | —                 | 사용자 보고: Node ≥ 24.12.0, install·format:check·test 전부 통과(상세 수치 없음) |
| B0c  | 컨테이너 기준선(Node·pnpm·format:check·test·test:harness 건수) | —                  | —           | —                 | v24.22.1·11.2.2, format:check 통과, test 104/1,093, test:harness 35/279          |
| B0ci | CI 러너의 실제 Node 24.x(≥24.12.0, job 로그)                   | —                  | —           | —                 | 미측정(브랜치 미푸시)                                                            |
| B1   | tsc 오류 수 / Check·Total time / Memory                        | 2,411(142파일)     | 684(44파일) | 2(설정 1개)       | 합계 3,097. Check 2.72s · Total 5.31s · 295MB                                    |
| B2   | `noPropertyAccessFromIndexSignature` 증분                      | +61                | +9          | 0                 | 합계 +70, 전부 TS4111                                                            |
| B3   | ESLint 시간 1·3·10·전체(타입 인식/비타입, 중앙값)              | —                  | —           | —                 | 타입 인식 12.9/10.7/13.3/45.8s, 비타입 2.6/2.9/5.4/19.5s                         |
| B4   | 규칙별 위반(묶음별 합계, 상위 규칙)                            | 8,432              | 1,966       | 4                 | 합계 10,402, 규칙 106개, fatal 0, 억제 1                                         |
| B5   | knip 이슈 유형별(분류 포함)                                    | 파일 2 · export 46 | export 24   | 파일 1 · 의존성 4 | 범위 밖 파일 19 별도. 5.8s                                                       |
| B6   | jscpd clones·duplicatedLines·percentage                        | 22 · 376(내부)     | 0(내부)     | —                 | 합계 36 · 1,869 · 5.18%, harness↔scripts 14 · 1,493. 1.3s                        |
| B7   | harness 이름 위반·`.mjs` 참조 파일·kebab이 아닌 모듈 수        | —                  | 0 · 44 · 0  | —                 | 테스트 36개 전부 KEBAB 통과                                                      |
| B8   | unrs 바인딩 로드(컨테이너/호스트)                              | —                  | —           | —                 | 컨테이너 정상. 호스트 미측정(사용자 결정: Windows 는 개발 완료 후 마지막에)      |
| B9   | 호스트 tsc 시간·메모리, jscpd 1회(Defender)                    | —                  | —           | —                 | 미측정(같은 사용자 결정)                                                         |

### 측정 상세

- **B1 tsc**(`tsc -p tsconfig.json --noEmit --extendedDiagnostics`): 루트 2건은 `vitest.harness.config.js` 10·12행 TS18048이고 두 ESLint 설정 파일은 0건. 상위 오류 코드: TS7006 1,465 · TS2353 392 · TS2339 315 · TS7005 197 · TS2345 134 · TS7031 133 · TS18047 122 · TS7034 84 · TS2322 79 · TS2532 44(암묵 any 계열이 절반). Files 978(라이브러리 포함), JS 36,387줄, Types 37,405, Instantiations 36,888, Total time 3회 5.44/4.97/5.31s. 측정 전 추정 3초에서 10초 범위 안.
- **B2**: 증분 70건이 전부 TS4111이라 채택하면 인덱스 시그니처 접근 70곳을 `obj['key']`로 바꾸게 된다. 채택 여부는 사용자 판단으로 남긴다.
- **B3 ESLint**(`eslint -c <설정> --no-cache --concurrency off --stats -f json`): 표본은 1개 `scripts/summary.mjs`, 3개는 여기에 `scripts/feeds.mjs`·`scripts/lib/derive.mjs`, 10개는 `scripts/lib`의 5개·`harness/wiki-documents/document-state.mjs`·테스트 1개 추가, 전체는 204파일.
  - 타입 인식은 파일 수와 관계없이 10초 이상이다. `projectService`가 파일 1개를 검사해도 프로젝트 전체 프로그램을 만든다. 전체 45.8s(3회 45.8/36.7/49.1s)는 추정 10초에서 40초를 넘는다.
  - "커밋 훅용 린트 3초 이하" 가설(비타입): 1·3개는 충족(2.6s·2.9s), 10개는 미충족(5.4s). 스테이징 파일이 적을 때만 성립한다.
  - `TIMING=all` 상위 10(타입 인식 전체): import-x/namespace 5,970ms(14.7%) · unicorn/consistent-boolean-name 3,405ms(8.4%) · @typescript-eslint/no-floating-promises 2,909ms(7.2%) · no-misused-promises 2,686ms · no-unsafe-argument 1,683ms · no-deprecated 1,631ms · no-unsafe-enum-assignment 1,481ms · import-x/named 1,293ms · no-unsafe-assignment 698ms · no-confusing-void-expression 452ms.
  - 상위 3개 단독 측정(같은 parser·무시 경로, 그 규칙만 켬, 전체 대상): 모든 규칙 끔 8.8s(파싱·타입 프로그램 고정 비용), import-x/namespace 11.7s, consistent-boolean-name 11.9s, no-floating-promises 12.4s. 규칙 하나가 2.9초에서 3.6초를 더한다. `.mjs` 상태 측정이라 Phase 3 이후 `.ts`에서 다시 잰다.
- **B4 위반**(타입 인식 전체 결과): 플러그인별 @typescript-eslint 7,452 · unicorn 2,824 · vitest 115 · 코어 9 · import-x 2.
  - 상위 규칙: no-unsafe-member-access 2,631 · no-unsafe-assignment 1,403 · no-unsafe-call 1,346 · unicorn/name-replacements 1,152 · no-unsafe-argument 586 · restrict-template-expressions 572 · no-unsafe-return 549 · unicorn/single-line-block-comment-style 377.
  - `no-unsafe-*` 합계 6,515(scripts 5,376 · harness 1,139). `.mjs`에는 타입 정보가 없어 과대 측정이다.
  - unicorn 전체 2,824. Prettier 충돌 후보 4개 합계 28(number-literal-case 27 · no-nested-ternary 1 · empty-brace-spaces 0 · template-indent 0). `unicorn/filename-case` 162(scripts 126 · harness 36). 끌 후보: name-replacements 1,152 · single-line-block-comment-style 377 · no-null 216 · expiring-todo-comments 0 · no-abusive-eslint-disable 0.
  - 활성 unicorn recommended 규칙 338개(정적 집계 336과 2개 차이. Phase 4 판정표가 실제 값을 기준으로 삼는다).
  - 억제 1건: `scripts/lib/__tests__/derive.test.mjs:337` `unicorn/prefer-structured-clone`(근거 주석 있음). R11 원장의 첫 대상이다.
- **B5 knip**(`knip --reporter json --no-exit-code`, 3회 6.2/5.8/5.5s, 추정 3초에서 15초 범위 안):
  - 미사용 파일 22: 범위 밖 19(`.claude`·`.devcontainer`·`sas-devc`, knip 설정이 아직 없어 잡힌다. Phase 5 설정에서 제외), 루트 1(`eslint.untyped.config.ts`, knip ESLint 플러그인이 기본 설정 이름만 인식), scripts 테스트 도우미 2. 그중 `draft-id-collision-vault.mjs`는 실제 소비처 0(PRD 단계에서 찾은 범위 밖 결함, knip이 잡음), `atomic-stress.mjs`는 하위 프로세스 경로 문자열로 쓰여 오탐.
  - 미사용 devDependencies 4: 전부 "배선 전"(secretlint·preset·jscpd·lint-staged). "인라인 미추적(CI heredoc)" 0, "실제 미사용" 0. jiti는 사용 중으로 판정된다.
  - 미사용 export 70: scripts 테스트 도우미 45, harness `test-utils` 24, scripts 프로덕션 1(`scripts/check-doc-ids.mjs`의 `main`).
  - PRD 단계의 다른 범위 밖 결함("`__tests__` 사이를 건너뛰는 도우미 import 1건")은 knip이 잡지 않는다. 경계 규칙(`import-x/no-restricted-paths`, Phase 4)이 맡는다.
- **B6 jscpd**(`--min-lines 8 --min-tokens 80`, 3회 1.45/1.16/1.32s, 추정 수 초 범위 안): 197파일 36,059줄 중 36 clones · 1,869줄(5.18%).
  - harness↔scripts 14건 1,493줄은 `harness/test-utils`가 `scripts/__tests__/helpers`를 복사한 것이다(seed-example-vault·polluted-vault·payload-builders·tmp-git-vault).
  - scripts 내부 22건 376줄. 양쪽 모두 테스트·도우미인 중복이 98.9%(1,848줄), 프로덕션은 `scripts/lib/generator.mjs` 내부 21줄 1건뿐이다.
- **B7 harness**: `*.test.mjs` 36개를 `.test.ts`로 바꿔 KEBAB 초안 정규식에 대입하면 36개 모두 통과(위반 0). tracked 46파일 중 `.mjs` 문자열을 담은 파일 44개. 비테스트 모듈 10개 모두 kebab.
- **B8**: 컨테이너에서는 `allowBuilds: { unrs-resolver: false }` 상태로 import-x 규칙(namespace·named 등)이 204파일에서 fatal 0으로 돌았다. 플랫폼 바인딩은 optionalDependencies로 설치된다.

## Notes

**리서치 요약**(전문: [research.md](research.md), 조사일 2026-10-26)

- 버전: typescript 6.0.3, @types/node 24.19.2, eslint 10.13.0, @eslint/js 10.0.1, typescript-eslint 8.72.0, jiti 2.7.0, eslint-plugin-unicorn 79.0.0, eslint-plugin-import-x 4.17.1, @vitest/eslint-plugin 1.6.28, eslint-comments 4.8.1, lint-staged 17.6.0, secretlint·preset 13.0.7(10-27 00:52Z 이후 13.1.0), knip 6.43.0, jscpd 5.4.2. 모두 deprecated·archived 아님, peer 범위 정합, `minimumReleaseAge` 경과.
- pnpm 11: `allowBuilds`는 `pnpm-workspace.yaml` 최상위 맵, `strictDepBuilds` 기본 true(미검토 빌드는 placeholder 기록 후 실패). unrs-resolver의 postinstall은 바인딩이 있으면 no-op이라 `false`로 둔다. `-E`는 그 명령의 의존성만 고정한다. `minimumReleaseAge`를 명시하면 strict가 켜진다.
- engines: 11.2.2는 루트 engines 불일치를 경고만 한다(공식 문서와 다름, 실측). 설치 단계 강제는 `engineStrict: true`.
- TS 6.0: `types` 기본 `[]`, `strict` 기본 true, target 기본 ES2025. `ESNext.Collection`은 Node 24에 없는 `getOrInsert`를 선언한다. Node 24.22.1에는 es2025 lib 전체가 있다. 디렉터리 include는 `allowJs`일 때 `.mjs`를 잡고, `.ts`만 가리키는 include는 TS18003으로 실패한다. TS6에서 tsconfig 옆 `tsc <파일>`은 TS5112.
- tsconfig 배치: `projectService`·VS Code는 `tsconfig.json`만 찾으므로 측정용 설정을 분리하지 않는다. Vite 8의 Oxc 필터가 `.mjs`를 변환하지 않고 설정 로더는 tsconfig를 읽지 않아, tsconfig 추가는 현재 테스트에 영향이 없다(Phase 1 전량 통과로 확인).
- ESLint: `.ts` 설정은 jiti ≥ 2.2.0 필요, 네이티브 로딩은 unstable 플래그. `.gitignore` 자동 반영 없음. `disableTypeChecked`는 typescript-eslint 규칙 63개만 끈다. `eslint -c`의 기준 경로는 CWD. unicorn recommended는 코어 규칙 5개를 끄고 `globals.builtin`을 넣는다(Phase 4 판정표가 반영해야 함).
- 측정: tsc `--extendedDiagnostics`, ESLint `TIMING=all`·`--stats`·`--concurrency off`, knip `--reporter json --no-exit-code`, jscpd `--reporters json`. scripts는 추가하지 않고 원자료는 `logs/baseline/`.
- CI: 고정 SHA는 setup-node v7.0.0, `check-latest` 기본 false, ubuntu-24.04 캐시 Node는 24.21.0(단일 출처). 계약 테스트는 `node-version` 값을 단언하지 않는다.
- 호스트: `/dev/null`은 Git for Windows가 `nul`로 바꾼다(추론, 실행 미확인). 네이티브 바이너리는 환경별로 따로 받는다.
- 미확인(첫 실행에서 확인): unrs 외 전이 빌드 스크립트, 호스트 바이너리·Defender, jiti의 `tsconfigRootDir`, knip의 jiti 판정, unicorn 규칙 수 재확인, 러너의 실제 24.x.

**사용자 결정(2026-10-26, 이 plan 작성 중)**

- `target`·`lib`: `es2025` + `ESNext.Array`·`ESNext.Error`(리서치의 단순화안). PRD·toolchain.md의 "es2024 계열"을 갱신해야 한다.
- ESLint 설정 형식: `eslint.config.ts` + `jiti@2.7.0`, 파생 진입점 `eslint.untyped.config.ts`. PRD 미결 해소.
- `engineStrict: true` 도입. PRD 범위(engines 선언)를 설치 단계 강제로 보강.
- 측정에 harness 포함. 사용자가 이 PRD 작업 기간 동안 harness 보호를 해제해 두었다.

**기본값으로 정한 것(이견 시 변경)**: toolchain.md 7절 중 커버리지 기준선은 Phase 2 시작, jscpd baseline 파일과 시크릿 이력 스캔은 Phase 5로 넘김(research.md 11절 6번), 새 도구만 `-E`(기존 13개 정확 고정과 `savePrefix: ''`는 후속 후보), `allowBuilds`는 이름 단위 `unrs-resolver: false`, `@eslint/js`는 `js.configs.recommended`를 쓰므로 직접 의존성으로 설치, Phase 1에는 scripts·도구 설정 파일 추가 없음, README 869행은 Task 3에서 최소 수정, 새 주석은 파일의 기존 언어.

**PRD 반영 단계(sas-prp-task)에서 갱신할 것**:

- PRD: Architecture Notes·Decisions Log의 `target/lib`(es2024 → es2025), Open Questions의 `eslint.config` 형식 해소, `engineStrict` 추가, Phase 1 Scope의 "harness 쪽 측정은 보호 해제 후" 문장과 Open Questions의 "harness 쪽 … 보호 해제 후 측정 (Phase 2·3)" 해소(M1·M7 결과), Technical Risks의 `allowBuilds` 행에 첫 설치 결과, Phase 1 측정 결과 요약과 `noPropertyAccessFromIndexSignature` 채택 여부(측정 뒤 사용자 판단).
- toolchain.md: 2절(unicorn·vitest 플러그인 버전, jiti·@eslint/js 추가, secretlint 실제 설치 버전, 37행 `allowBuilds` 확인 결과), 3절(lib 표), 4절(설정 파일 형식 미결 해소: `eslint.config.ts` + jiti), 6절(secretlint 버전), 7절(4·5·6번 이관 표기와 실측치 요약), 8절(이탈 사유 문구).

**후속 기록 위치 미정(사용자 피드백 대기)**: `build-dev`→`build:dev` 이름 통일, 기존 의존성 정확 고정, PRD 단계에서 발견한 범위 밖 결함 3건. PRD·plan은 아카이빙되므로 여기에만 남기지 않는다.

**커밋 규칙**: 경로를 명시해 stage한다. `.claude/config/protected-paths.json`(사용자의 harness 보호 해제, 미커밋 유지)은 어떤 커밋에도 넣지 않는다. 훅 우회 옵션을 쓰지 않는다.
