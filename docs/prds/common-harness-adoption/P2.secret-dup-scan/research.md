# Phase 2 시크릿·중복 검사 도입 — 리서치

조사일 2026-11-17. 기준 커밋 `8cf83bc`(브랜치 `feat/common-harness-adoption`). sas-devc 서브모듈과 GitHub main은 둘 다 `c0a6e91`이고, sas-memo main은 `3ea066f`다. 도구 버전은 pnpm 12.16.1, Node 24.22.1, secretlint·preset-recommend 13.1.0, knip 6.43.0, jscpd 5.4.2, lint-staged 17.6.0이다.

표기 규칙:

- **[사실]**: 공식 문서·유지보수 저장소(태그 고정 소스)·레지스트리·설치된 패키지 소스로 확인한 내용
- **[실측]**: Linux 클론에서 직접 실행한 결과. 클론 위치는 `/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p2/mclone`(`git clone /workspace`)이고, `CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir <scratchpad>/p2/store`로 설치했다. `/workspace`의 파일·`node_modules`·락파일은 바꾸지 않았다. 클론에는 gitignore된 파일과 서브모듈 작업 트리가 없다.
- **[추론]**: 사실에서 끌어낸 판단. 근거를 함께 적는다.
- **[권고]**: 이 phase plan에 넣을 제안
- 페르소나 출처: (G) 거버넌스 가이드 위임, (S1) Codex 솔 — secretlint·gitleaks 조사, (S2) Codex 솔 — knip·jscpd 조사, (M) 오케스트레이터 직접 확인·실측

## 1. 요약

### 1.1 핵심 사실

| #   | 사실                                                                                                                                                                                                                                                               | 근거      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| F1  | secretlint 13.1.0은 `.gitignore`를 **기본으로 따르고**(v13부터, `--no-gitignore`로 끔), 마스킹도 **기본으로 켜져** 있다(`--no-maskSecrets`로 끔). 끄지 않은 저장소 전체 스캔 결과는 **0건**이다(868개 파일)                                                        | 실측+사실 |
| F2  | gitignore된 디렉터리는 내려가기 전에 잘린다. `.secretlintignore`는 `--no-glob` 명시 파일과 `--no-gitignore` 실행에도 적용된다                                                                                                                                      | 실측+소스 |
| F3  | lint-staged 17.6.0은 파일을 **절대 경로·별도 argv**로 붙인다. 서브모듈·심볼릭 링크는 걸러 넘기지 않는다. 한글·괄호·공백·`[]`·`$`·작은따옴표 경로도 `pnpm run secretlint:staged`로 정상 검출된다                                                                    | 소스+실측 |
| F4  | secretlint는 `--output`을 주면 시크릿을 찾아도 **exit 0**이다. 13.1.0 JSON 출력에는 원문 `sourceContent`가 들어간다. 게이트·보고서에 둘 다 쓰지 않는다                                                                                                             | 사실(S1)  |
| F5  | knip 6.43.0에서 `warn`은 보고만 하고 종료 코드에 들어가지 않는다. 유형별 warn **건수** 래칫 기능은 없다                                                                                                                                                            | 실측+소스 |
| F6  | knip 실측(권고 설정): `exports` 37, `types` 25, 나머지 유형 0, configuration hint 0. 이 중 `test-utils`가 exports 36·types 16을 차지한다                                                                                                                           | 실측      |
| F7  | jscpd 5.4.2(Rust 구현)에는 `--baseline`·`--update-baseline`·`--fail-on-new-clones`·`--baseline-from-ref`가 실제로 있다. baseline은 **경로·줄 번호 없이 내용 해시 → 발생 횟수**만 담는다. 줄 삽입·파일 이름 변경에도 흔들리지 않고, 두 번 만들면 바이트 단위로 같다 | 실측+소스 |
| F8  | jscpd 실측: 테스트를 포함하면 117클론(3.13%), 테스트(`__tests__`·`*.test.ts`)를 빼면 8클론(0.71%). 벤더 사본에서 나온 클론은 0건이다                                                                                                                               | 실측      |
| F9  | `**/harness/**` 전체가 보호 훅으로 쓰기·Bash가 막혀 있다. 그래서 계약 테스트 두 개(`gitHooks`·`ciPipeline`)의 수정은 **사용자가 적용**해야 한다(`blocked-edit-fallback`). 두 테스트는 `test:harness`(수동) 전용이라 게이트가 아니다                                | 사실(G·M) |
| F10 | `.claude/settings.json`이 `Bash(*curl *)`·`Bash(*wget *)`를 막는다. 에이전트는 gitleaks 바이너리를 직접 받을 수 없다                                                                                                                                               | 사실(M)   |

### 1.2 결정 권고

| #   | 권고                                                                                                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | secretlint 설정·스크립트는 sas-devc를 **그대로** 옮긴다. `.secretlintrc.json`(preset-recommend), `secretlint: secretlint --maskSecrets "**/*"`, `secretlint:staged: secretlint --maskSecrets --no-glob`, lint-staged에 `"*"` 블록을 **마지막**으로 추가한다 |
| R2  | `.secretlintignore`에는 `sas-devc`와 `.secret/`를 둔다. 벤더 사본(`harness/common-*`)은 **넣지 않는다**. 이 저장소에 실제로 커밋되는 파일이기 때문이다                                                                                                      |
| R3  | CI는 `Install dependencies` 바로 뒤에 `Secret scan (secretlint)` / `pnpm run secretlint` 단계 하나만 추가한다. knip·jscpd는 이번 phase에 CI·훅에 넣지 않고, Linux 클론에서만 측정한다                                                                       |
| R4  | knip은 `knip.config.ts`(TS, `satisfies KnipConfig`)로 둔다. `tsconfig.json#include`에도 추가한다. `entry: ['scripts/*.{ts,mjs}']`를 명시하고, 제외는 `ignore`가 아니라 부정 `project` 패턴으로 한다. `vitest.config`에 두 설정을 모두 지정한다              |
| R5  | jscpd는 `path: ["."]` + `pattern: "{scripts,harness}/**/*.{ts,mjs}"`로 잡고, 벤더 사본은 `ignore`로 뺀다. 보고서는 `logs/jscpd`에 쓰고, 실패 키(`exitCode`·`threshold`·`failOnNewClones`)는 두지 않는다                                                     |
| R6  | baseline은 **(b) `harness/enforce/jscpd.baseline.json`**에 둔다. 갱신은 사용자만 한다. 갱신 스크립트를 `package.json`에 두지 않는다. 설정 파일이 약해지는 것을 막는 자동 가드를 phase 6에 함께 둔다                                                         |
| R7  | knip 래칫 상태의 정본은 `knip.config.ts#rules`다. 단 warn 유형의 증가는 knip만으로 막을 수 없다. phase 6에서 유형별 건수 비교를 추가할지 정해야 한다                                                                                                        |
| R8  | gitleaks는 v8.30.1(linux x64)을 사용자가 임시 디렉터리에서 받는다. `sha256sum -c`로 검증한 뒤 `gitleaks git --redact=100 --report-format=json`으로 한 번 실행한다(8절)                                                                                      |

## 2. secretlint

### 2.1 CLI 사실(13.1.0)

| 항목                  | 내용                                                                                                                                                                                                                                                                             | 근거                                                                                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--maskSecrets`       | **기본 켜짐**. 도움말 문구: `--no-maskSecrets disable masking of secret values; secrets are masked by default.` 룰이 보고한 값만 `*`로 바꾼다. 파일을 읽지 않게 하는 옵션이 아니다                                                                                               | [실측] `secretlint --help`, [S1] [cli.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/secretlint/src/cli.ts), [filter-mask-secrets.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/core/src/messages/filter-mask-secrets.ts) |
| `.gitignore`          | **기본 존중(since v13)**, `--no-gitignore`로 끈다. globby가 아니라 자체 `@secretlint/walker`가 디렉터리마다 ignore 체인을 쌓는다. 하위 `.gitignore`도 반영하고, ignore된 디렉터리는 내려가기 전에 반환한다. 점으로 시작하는 이름이라는 사실만으로는 제외되지 않는다(`dot: true`) | [실측] 도움말, [S1] [search.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/secretlint/src/search.ts), [walk.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/walker/src/walk.ts)                                             |
| `--no-glob`           | 모든 인자를 리터럴 경로로 다룬다. `.gitignore`·`.secretlintignore` 판정은 그대로 한다. 디렉터리를 넘기면 그 아래를 탐색한다                                                                                                                                                      | [실측], [S1] walk.ts `handleStaticPath`                                                                                                                                                                                                                                        |
| `--secretlintignore`  | 기본 `.secretlintignore`, gitignore 문법(`#` 주석, `!` 부정). 13.1.0에서는 값이 "각 디렉터리에서 찾을 파일 이름"으로 쓰인다. 같은 디렉터리의 `.secretlintignore`와 `.gitignore`는 **한 matcher에 순서대로** 들어가므로 `!` 부정이 서로 영향을 준다. 14.x에서 바뀐다              | [S1] [configuration.md](https://github.com/secretlint/secretlint/blob/v13.1.0/docs/configuration.md#ignoring-files), [ignore-stack.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/walker/src/ignore-stack.ts)                                  |
| 대상 0개              | glob에 일치하는 파일이 없거나 `--no-glob` 경로가 없으면 **exit 2**(`Error: Not found target files`). 존재하는 대상이 모두 ignore되면 **exit 0**. 첫 탐색이 비면 ignore 없이 진단용으로 다시 탐색하는데, 이때 디렉터리 목록을 열거할 수 있다(내용은 룰에 넘기지 않음)             | [실측] 아래 표, [S1] search.ts                                                                                                                                                                                                                                                 |
| 종료 코드             | 0 = 오류 없음(warning·info만 있어도 0, **`--output`을 주면 오류가 있어도 0**), 1 = 오류 있음, 2 = 치명적 오류                                                                                                                                                                    | [실측] `secretlint --help` Exit Status, [S1] index.ts                                                                                                                                                                                                                          |
| `--format json`       | 13.1.0 JSON에는 원문 `sourceContent`가 남는다(14.0에서 제거)                                                                                                                                                                                                                     | [S1] [v13→v14 마이그레이션](https://github.com/secretlint/secretlint/blob/v14.0.0/docs/migrations/v13-to-v14.md)                                                                                                                                                               |
| 인자 없음             | 실행 위치 전체를 탐색한다. lint-staged는 일치 파일이 없으면 작업을 부르지 않으므로 이 경로에 들어가지 않는다                                                                                                                                                                     | [실측]                                                                                                                                                                                                                                                                         |
| lint-staged 인자 형태 | 기본 **절대 경로**(`--relative`로 바꿀 수 있음). `exec(cmd, [...args, ...files])`로 파일마다 별도 argv를 붙여 셸 인용 문제가 없다. 기본 `--diff-filter=ACMR`이고, 서브모듈(160000)·심볼릭 링크는 걸러 낸다                                                                       | [M] 설치본 `lint-staged/lib/generateTasks.js:18-38`, `getDiffCommand.js`, `getStagedFiles.js:41`. [S1] [README](https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#filtering-files)                                                                             |

[실측] 경계 사례(클론, 무작위로 만든 가짜 `ghp_` 토큰):

| 경우                                                                            | 결과                                    |
| ------------------------------------------------------------------------------- | --------------------------------------- |
| `"**/*"` — 무시되지 않은 일반·점 폴더·한글/괄호/`[]` 경로                       | 모두 검출, exit 1                       |
| `"**/*"` — gitignore 대상 `cache/`·`logs/`·`.playwright-mcp/`(끝 `/` 형태)      | 검출 0                                  |
| `--no-gitignore` 로 같은 두 폴더                                                | 2건 검출(gitignore가 원인임을 확인)     |
| `--no-glob` 로 gitignore된 파일을 명시                                          | 검출 0, exit 0                          |
| `--no-glob` + `.secretlintignore` 항목 파일(상대·절대)                          | 검출 0, exit 0                          |
| `--no-gitignore` + `.secretlintignore` 항목                                     | 검출 0(`.secretlintignore`는 계속 적용) |
| glob 0개 일치 / `--no-glob` 없는 경로                                           | exit 2                                  |
| `pnpm run secretlint:staged "<절대경로>/한글 (괄호) [x]/파일 $HOME 'q' (1).md"` | 검출, exit 1                            |
| `--no-maskSecrets` 없이 실행한 출력                                             | 원문 토큰 0건(마스킹)                   |

### 2.2 preset-recommend 13.1.0 룰과 위양성

[사실] 28개 룰이 있다. 탐지 27개(aws, gcp, privatekey, npm, basicauth, slack, sendgrid, shopify, stripe, github, gitlab, grafana, openai, anthropic, groq, huggingface, linear, notion, 1password, database-connection-string, hashicorp-vault, vercel, databricks, docker, figma, cloudflare, tailscale)와 억제 주석 처리용 `filter-comments` 1개다. AWS의 Account ID·Access Key ID 검사는 `enableIDScanRule`(기본 false)을 켤 때만 한다. 근거: [S1] [preset src/index.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/secretlint-rule-preset-recommend/src/index.ts), [M] 설치 번들의 룰 이름 추출 결과가 같은 28개다.

[실측] 클론 전체(`"**/*"`, 868개 파일)에서 **0건**이다. 대상에는 `wiki/` 68개, `scripts` 177개, `docs` 46개, `harness` 488개(벤더 사본 포함), `.claude` 50개, 픽스처 JSON, `pnpm-lock.yaml`이 들어 있다. 실행 시간은 약 0.8초다. 합의 목표인 "0건"은 지금 상태로 이미 충족된다.

[추론] 앞으로 생길 수 있는 위양성 유형(S1):

- 문서·위키에 토큰 형식을 보존한 예제, 인증 URL·DB 연결 문자열
- 테스트가 일부러 만든 정상 형식 토큰
- GCP 서비스 계정·개인 키 JSON 픽스처
- Stripe test 키(탐지 대상이다)

[권고] 위양성이 생기면 다음 순서로 처리한다. 모두 근거를 남긴다.

1. 룰 옵션 `allows`로 그 값만 좁게 허용한다(프리셋 내부 `rules` 배열).
2. `secretlint-disable-next-line <ruleId> -- 사유`
3. `.secretlintignore`는 파일 전체를 빼는 것이라 마지막 수단이다.

sas-devc 억제 결정 문서는 "Secretlint 무시 주석"을 금지 표지로 둔다(G, `/workspace/sas-devc/docs/memory/decisions/suppression-approval-design.md`). 따라서 2번을 쓰려면 이후 phase의 억제 승인 체계(`*.grants.json`)와 맞춰야 한다. 목표가 0건이므로 이번 phase에는 억제가 필요 없다.

### 2.3 `.secret/`를 읽지 않음을 보장하는 방법

[사실]

- 루트 `.gitignore`에 `.secret/`가 있다. secretlint 13.1.0은 이것을 기본으로 따르고, ignore된 디렉터리는 내려가지 않는다(F2).
- `.secretlintignore` 항목은 `--no-gitignore`로 실행해도 적용된다[실측].
- 단, ignore는 "검사 제외"이지 파일시스템 접근 통제가 아니다(S1). 접근될 수 있는 예외 경로는 세 가지다.
  1. 대상이 0개일 때의 재탐색(디렉터리 목록만 열거)
  2. 그 폴더 안의 파일을 직접 인자로 넘김
  3. 그 폴더를 가리키는 심볼릭 링크를 직접 넘김

[추론]

- 이 저장소의 실제 호출에서는 세 예외가 일어나지 않는다.
  - `"**/*"`는 저장소에 파일이 있으므로 0개가 되지 않는다.
  - lint-staged는 gitignore된 파일을 넘기지 않는다. 사용자가 `git add -f`로 강제 추가한 경우만 예외다. 이때도 `--no-glob` 판정에서 ignore된다.
  - lint-staged는 심볼릭 링크를 걸러 낸다.
- CI 체크아웃에는 `.secret/`가 없다. pre-push 임시 클론에도 gitignore된 파일은 따라오지 않는다.

[권고]

1. `.secretlintignore`에 `.secret/`를 **명시**한다. `.gitignore` 수정이나 `--no-gitignore` 실행에도 버티는 이중 장치다.
   - 거버넌스 가이드(G)는 "gitignore 대상은 다시 적지 않는다"를 권했다. 하지만 이 항목은 보안 요구 사항이고, 실측으로 `--no-gitignore`에 대한 효과를 확인했다. 그래서 예외로 둔다. G의 가드 제안 G2(`.secretlintignore` 항목 ⊆ 서브모듈 경로)는 "서브모듈 + 보호 비밀 폴더"로 넓힌다.
2. 이 줄은 **Edit/Write 도구로만** 쓴다. Bash 명령 문자열에 `.secret/`가 들어가면 `permissions.deny`와 보호 훅이 막는다. 보호 훅은 Write·Edit에서 내용이 아니라 `file_path`만 본다(`harness/common-hooks/protectPaths.mjs` `classify()`).
3. 스크립트에 `--no-gitignore`·`--output`·`--format json`을 넣지 않는다.
4. 남는 틈은 "강제 추가된 `.secret/` 파일을 secretlint가 보지 않는 것"이다. 이 틈은 phase 6 가드로 막는 것을 제안한다. `git ls-files -ci --exclude-standard`가 비어 있음(gitignore 대상의 추적 파일이 0)을 단언하는 방식이다. 파일 이름만 보고 내용은 읽지 않는다. [실측] 현재 결과는 0건이다.

### 2.4 설정안

```json
// .secretlintrc.json — sas-devc·sas-memo와 바이트 동일
{
  "rules": [
    {
      "id": "@secretlint/secretlint-rule-preset-recommend"
    }
  ]
}
```

```gitignore
# .secretlintignore
# `sas-devc` is a git submodule — a separate repository with its own secretlint run. This repo
# commits only the gitlink, and CI does not check submodules out.
sas-devc

# MCP tokens live here (gitignored). Listed again so a `--no-gitignore` run or a .gitignore edit
# still never opens the folder.
.secret/
```

- 사유 주석 형식은 `.prettierignore` 선례(영어 사유 → 경로)를 따른다(G).
- 벤더 사본(`harness/common-ts`·`common-hooks`·`common-scripts`)은 넣지 않는다(G). prettier·ESLint 제외 사유는 "다른 저장소의 포맷 정책"인데, 이 사유는 시크릿 스캔에 해당하지 않는다. 벤더 사본은 이 저장소에 커밋되는 실제 파일이다. [실측] 지금 0건이다.
- `node_modules`·`.git`은 secretlint 기본 제외이고, `logs`·`cache` 등은 gitignore가 처리한다.

```jsonc
// package.json (발췌)
"secretlint": "secretlint --maskSecrets \"**/*\"",
"secretlint:staged": "secretlint --maskSecrets --no-glob",
"lint-staged": {
  "*.{js,mjs,ts}": ["pnpm run lint:staged", "pnpm run format:staged", "pnpm run lint:staged:check"],
  "!(*.{js,mjs,ts})": ["pnpm run format:staged"],
  "*": ["pnpm run secretlint:staged"]
}
```

- `--maskSecrets`는 13.1.0 기본값이라 효과는 없다. sas-devc·sas-memo와 같은 문자열로 두어 대조를 쉽게 하고 의도를 드러낸다.
- `--no-glob`은 공식 README가 lint-staged용으로 권한다(G). sas-memo에는 이 옵션이 없지만 따르지 않는다.
- `"*"` 블록을 마지막에 두면 `--concurrent false`의 직렬 실행에서 ESLint·Prettier 수정이 끝난 뒤의 커밋 내용을 스캔한다(G). sas-devc·sas-memo도 마지막에 둔다.

### 2.5 14.x 변화(참고, 이번엔 13.1.0 유지)

[사실] v14.0.0의 주요 변화(S1, [릴리스](https://github.com/secretlint/secretlint/releases/tag/v14.0.0), [마이그레이션](https://github.com/secretlint/secretlint/blob/v14.0.0/docs/migrations/v13-to-v14.md)):

- 공식 룰이 core에 내장되고, preset-recommend 등 내장 룰 패키지는 별도 발행이 중단된다. 룰 ID는 유지된다.
- 설정 파일이 없으면 추천 프리셋으로 실행한다.
- `--secretlintrc`는 cwd 기준 정확한 경로가 된다.
- `--secretlintignore`가 기본 파일에 더하는 추가 파일이 된다.
- 기본 제외·gitignore·secretlintignore를 각각 판정한 뒤 결합하므로 `!` 부정이 서로를 풀지 못한다. matcher도 바뀐다.
- JSON의 `sourceContent`가 제거된다.

[추론] 14.x로 올리면 `@secretlint/secretlint-rule-preset-recommend` devDependency를 정리해야 할 수 있다. knip `ignoreDependencies` 항목도 바뀔 수 있다. 이번 범위 밖이다.

## 3. knip

### 3.1 설정 형식

[사실]

- 자동 탐색 순서는 `knip.json` → `knip.jsonc` → `.knip.json(c)` → `knip.ts` → `knip.js` → `knip.config.ts` → `knip.config.js`이고, 처음 찾은 것을 쓴다. `package.json#knip`은 기본으로 읽힌 뒤 덮어써진다(S2, [knip.dev configuration](https://knip.dev/overview/configuration), 설치본 `knip/dist/constants.js:3-12`).
- 이 저장소의 실행형 설정은 TS(`eslint.config.ts`, `vitest.config.ts` 등)이고, 데이터 설정은 JSON이다. sas-devc는 `knip.config.ts`, sas-memo는 `knip.jsonc`다(G).

[페르소나 간 충돌] S2는 "현재 요구에는 `knip.jsonc`로 충분"이라고 추론했다. G는 `knip.config.ts`를 권했다. 근거는 기존 TS 설정 컨벤션, sas-devc 동일 형식, `satisfies KnipConfig`로 키 오타를 pre-push·CI의 `tsc`가 잡는다는 점이다. 이 문서는 G를 따른다. S2의 추론은 이 저장소 컨벤션을 검토하지 않은 일반론이다.

[권고] `/workspace/knip.config.ts`. `tsconfig.json#include`에 `"knip.config.ts"`를 추가한다. 빠지면 타입 인식 ESLint가 이 파일을 파싱하지 못한다(G, [사실] 현재 include는 루트 TS 설정을 하나씩 나열한다).

### 3.2 entry·플러그인 자동 감지

[사실]

- 기본 entry는 `{index,cli,main}.*`·`src/{index,cli,main}.*`, project는 `**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}`다. 직접 지정하면 기본값을 대체하지만, 플러그인·manifest가 찾는 entry는 계속 더해진다(S2).
- `package.json#imports`의 `#scripts/*`·`#harness/*`는 Oxc resolver가 기본으로 해석한다. wildcard target은 entry로 등록되지 않는다(S2, 설치본 `dist/util/resolve.js:37-64`, `dist/util/package-json.js:251-285`).
- vitest·eslint·lint-staged·husky 플러그인은 각 devDependency가 있으면 자동으로 켜진다(S2, [knip.dev plugins](https://knip.dev/reference/plugins/vitest)).

[실측] 설정별 결과(클론, 스크립트 4개를 추가한 package.json 기준):

| 설정                                                               | files | exports | types | devDependencies | hint |
| ------------------------------------------------------------------ | ----: | ------: | ----: | --------------: | ---: |
| 설정 없음(기본값)                                                  |   424 |      54 |    35 |               3 |    — |
| `project` 허용 목록만(vitest config 미지정)                        |    38 |      53 |    35 |               2 |    — |
| + `vitest.config: [두 설정]`                                       |     0 |      37 |    25 |               0 |    0 |
| 부정 `project`(`!harness/common-*`, `!sas-devc`)만                 |     8 |      37 |    25 |               0 |    — |
| 부정 `project` + `!{.claude,.codex,.devcontainer}/**` (**권고안**) |     0 |      37 |    25 |               0 |    0 |
| 권고안에서 `entry` 제거                                            |     0 |      38 |    25 |               0 |    — |

- 기본값의 `files` 424건은 벤더 사본·`.devcontainer`·하네스 테스트(entry 미인식)에서 나온다.
- `vitest.harness.config.ts`는 자동으로 감지되지 않는다. `test:harness`가 `node scripts/testSandbox.ts vitest ... --config ...`로 감싸 부르기 때문이다(S2 추론, 실측으로 확인). knip `vitest.config` 옵션에 두 설정을 모두 적어야 `harness/wiki-documents/__tests__/*.test.ts` 38개가 entry가 된다.
- `entry`를 빼면 `scripts/checkDocIds.ts: main`이 미사용 export로 추가 보고된다. **S2는 "husky 플러그인이 `.husky/pre-commit`의 `node scripts/checkDocIds.ts`를 entry로 인식한다"고 했으나, 실측은 인식하지 않았다.** 실측을 따라 `entry: ['scripts/*.{ts,mjs}']`를 명시한다.
  - `scripts/` 최상위 파일은 모두 CLI 진입점이다: summary·feeds·wiki·checkDocIds·prePushSandbox·testSandbox `.ts`와 `.mjs` 껍데기 3개.
  - 내부 모듈은 `scripts/lib`에 있으므로, 이렇게 지정해도 S2가 우려한 "내부 모듈까지 entry가 되어 탐지가 약해지는 문제"는 생기지 않는다.
- devDependency `jscpd`·`secretlint`는 스크립트가 없으면 미사용으로 보고되고, 스크립트를 추가하면 사라진다. `@secretlint/secretlint-rule-preset-recommend`는 `.secretlintrc.json`에서만 참조되므로 sas-devc·sas-memo처럼 `ignoreDependencies`에 사유와 함께 넣는다.
- `@sas/eslint-plugin-common-ts`(`file:harness/common-ts`)는 `eslint.config.ts`가 import하므로 사용으로 판정된다(미사용 보고 없음).
- 실행 시간은 2~3초(Linux 클론)다.

### 3.3 제외 방법

[사실]

- `ignore`는 분석은 계속하고 보고만 숨긴다. 6.43.0에서 deprecated는 아니지만 일반 제외 수단으로는 쓰지 말라고 권한다(S2, [configuring-project-files](https://knip.dev/guides/configuring-project-files)).
- `ignoreFiles`는 `files` 보고만 숨긴다.
- 부정 `project` 패턴은 미사용 파일 후보 범위에서 뺀다.
- sas-devc 억제 결정 문서는 "Knip `ignore`"를 금지 표지로 둔다(G).

[권고] 부정 `project` 패턴을 쓴다. 범위는 `.prettierignore`의 "sas-devc install.sh가 둔 파일" 묶음과 같게 한다(`harness/common-{ts,hooks,scripts}`, `.claude`, `.codex`, `.devcontainer`)와 서브모듈 `sas-devc`. 프롬프트가 든 세 벤더 사본만 빼면 `.devcontainer/post-create/*.mjs` 3개와 `.claude/skills/*/scripts/*.mjs` 5개가 `files`로 잡힌다[실측]. `ignore` 키는 쓰지 않는다.

### 3.4 rules·옵션 의미

[사실](S2 소스, 실측 교차)

- 6.43.0 이슈 유형은 17개다: `files`, `dependencies`, `devDependencies`, `optionalPeerDependencies`, `unlisted`, `binaries`, `unresolved`, `exports`, `types`, `nsExports`, `nsTypes`, `enumMembers`, `namespaceMembers`, `duplicates`, `catalog`, `catalogReferences`, `cycles`.
- 기본 severity는 `cycles`만 warn이고 나머지는 error다. `nsExports`·`nsTypes`·`cycles`는 기본 보고 대상이 아니다. `duplicates`는 중복 export이며, jscpd의 코드 복제와는 다르다.
- `error`는 보고하고 실패 건수에 넣는다. `warn`은 보고만 하고 실패 건수에서 뺀다. `off`는 생략한다. [실측] `rules: { exports: 'warn', types: 'warn' }`로 실행하면 62건이 보고되지만 exit 0이다.
- `--max-issues`(기본 0)는 error 합계의 전역 예산이다. 유형별 warn 건수 래칫은 없다.
- `--no-exit-code`는 이슈·hint로 인한 exit 1만 억제한다. 설정 로드 실패(exit 2)는 억제하지 않는다. [실측] exit 0을 확인했다.
- `treatConfigHintsAsErrors: true`는 configuration hint(쓸모없는 ignore, 매칭 없는 패턴, 중복 entry 등)가 있으면 exit 1을 낸다. sas-devc가 `treatTagHintsAsErrors`와 함께 켠다.
- `--reporter json` 출력은 `{"issues":[{file, <유형>: [{name,line,col,pos}...]}]}`이다. **severity·hint는 포함되지 않는다.**

### 3.5 측정 전용 형태

```ts
// knip.config.ts (권고안 — 실측에 쓴 설정과 같다)
import type { KnipConfig } from 'knip'

export default {
  // scripts/ 최상위는 모두 CLI 진입점이다(.mjs 는 부모 저장소가 띄우는 껍데기).
  // husky 플러그인이 .husky/pre-commit 의 checkDocIds.ts 를 entry 로 잡지 못해 명시한다(실측).
  entry: ['scripts/*.{ts,mjs}'],
  // sas-devc install.sh 가 둔 파일과 서브모듈은 이 저장소 소유 코드가 아니다(.prettierignore 와 같은 묶음).
  project: [
    '**/*.{js,mjs,ts}',
    '!harness/common-{ts,hooks,scripts}/**',
    '!sas-devc/**',
    '!{.claude,.codex,.devcontainer}/**',
  ],
  // test:harness 는 testSandbox.ts 로 감싸 부르므로 플러그인이 하네스 설정을 찾지 못한다.
  vitest: { config: ['vitest.config.ts', 'vitest.harness.config.ts'] },
  // Knip does not resolve rule IDs from .secretlintrc.json.
  ignoreDependencies: ['@secretlint/secretlint-rule-preset-recommend'],
  treatConfigHintsAsErrors: true,
} satisfies KnipConfig
```

- 스크립트는 `"knip": "knip"`이다(sas-devc·sas-memo와 같음). 이번 phase에는 훅·CI에 연결하지 않는다. 지금 이 명령은 exit 1(error 62건)이라 그대로 게이트로 쓸 수 없다. 측정 전용 스크립트로 `--no-exit-code`를 붙인 변형을 따로 두는 안도 있으나, 이름이 둘이 되고 phase 6에서 다시 지워야 하므로 권하지 않는다.
- `rules`는 이번 phase에 두지 않는다(G). 측정은 Linux 클론에서 한다.

```bash
pnpm exec knip --no-progress --no-exit-code --reporter json > logs/knip.json   # 기계 집계
pnpm exec knip --no-progress --no-exit-code --reporter symbols                    # 사람용·hint 확인
```

### 3.6 실측 상세(권고안)

| 유형         | 건수 | 파일 수 | 그중 `test-utils`(`scripts/test-utils`)                                                                                                                     |
| ------------ | ---: | ------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exports`    |   37 |       7 | 36건·6파일. 제품은 `scripts/lib/ignore.ts: IGNORE_FEEDS_FILE` 1건                                                                                           |
| `types`      |   25 |      14 | 16건·8파일. 제품 9건·6파일(`feed.ts`, `headState.ts`, `payloads.ts`, `feedSurvival.ts`, `wikilinkPlugin.ts`, `harness/wiki-documents/documentIntegrity.ts`) |
| 그 외 15유형 |    0 |       — | `files`·`dependencies`·`devDependencies`·`unlisted`·`binaries`·`unresolved`·`duplicates`·`enumMembers` 등                                                   |

[추론] phase 6 래칫 초안: 0건 유형은 처음부터 `error`(합의 사항), `exports`·`types`는 `warn`에서 시작한다. 그러나 F5에 따라 warn 건수 증가는 knip만으로 막히지 않는다(9절 Q6).

## 4. jscpd

### 4.1 실제 구현과 설정 키

[사실] jscpd 5.4.2 npm 패키지는 플랫폼별 **Rust 바이너리**(`jscpd-linux-x64-gnu` 5.4.2)를 실행한다. 클론에는 `@jscpd/*` JS 패키지가 없다. 따라서 v4 문서·동작을 근거로 쓰면 틀린다(S2, 설치본 `node_modules/jscpd/run-jscpd.js`).

| 키                       | 5.4.2 동작·기본값                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| `path`                   | 배열. 없으면 cwd. 명시한 `--config` 안에서는 설정 파일 폴더 기준                                   |
| `pattern`                | 단일 glob, scan root 상대                                                                          |
| `ignore`                 | 경로 glob 배열(상대 패턴은 any-depth 변형도 더함)                                                  |
| `format`                 | 생략 시 지원 형식 전체                                                                             |
| `minTokens` / `minLines` | 50 / 5                                                                                             |
| `reporters` / `output`   | `["console"]` / `"report"`(**cwd 기준**)                                                           |
| `exitCode`               | 기본 미설정 → 클론이 있어도 exit 0                                                                 |
| `threshold`              | 기본 미설정. 설정하면 `exitCode`보다 먼저 판정                                                     |
| `absolute`               | false. 보고서 경로는 scan root 상대                                                                |
| `ignorePattern`          | 파일 경로가 아니라 **소스 내용**에 적용하는 정규식                                                 |
| `gitignore`              | v4 호환 키로 받아들이고 **조용히 무시**. 5.x는 기본으로 gitignore를 따르고 `--no-gitignore`로 끈다 |
| `noSymlinks`             | 호환 키(`followSymlinks` 반전)                                                                     |

근거: S2 [cli.rs 631-708](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/cli.rs#L631), [options.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/options.rs#L179), [M] `jscpd --help`.

[실측] `path: ["scripts", ...]`처럼 여러 루트를 주면 보고서 이름이 루트 상대가 된다(예: `lib/gitWalk.ts`, `vitestProbe.ts`). 어느 폴더의 파일인지 모호해진다. `path: ["."]` + `pattern`이면 `scripts/lib/gitWalk.ts`처럼 저장소 상대가 된다.

### 4.2 baseline 지원과 안정성

[사실] 네 플래그가 모두 있다(experimental 표시 없음).

- `--baseline <FILE>`
- `--update-baseline`(`--baseline` 또는 `--changed` 필요)
- `--fail-on-new-clones [N]`(기본 0, baseline 계열 필요)
- `--baseline-from-ref <REF>`(같은 설정으로 ref 트리를 임시 worktree에서 다시 스캔)

설정 키는 `baseline`·`failOnNewClones`이고, `updateBaseline`은 CLI 동작이다. 근거: [M] `jscpd --help`, S2 [cli.rs 364-387](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/cli.rs#L364), [docs/rust.md](https://github.com/kucherenko/jscpd/blob/v5.4.2/docs/rust.md#L311).

[사실] 파일 형식은 `{"version":1,"fingerprints":{"<16hex>":<횟수>}}`이다.

- 지문은 클론 두 조각의 **전체 줄 원문**을 정렬하고 CR을 제거해 XXH3-64로 만든 해시다. 경로·줄·열은 입력에 들어가지 않는다.
- `--update-baseline`을 함께 주면 새 클론 실패 판정을 건너뛴다. 검사 명령에 섞으면 래칫이 무력화된다.
- 근거: S2 [baseline.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd-reporter/src/baseline.rs#L25), [hash.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd-core/src/hash.rs#L23), [main.rs 1314-1324](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/main.rs#L1314).

[실측] (`.jscpd/baseline.json`, 117 지문)

| 시나리오                                                | 결과                                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------------------- |
| baseline 생성                                           | `117 fingerprints added`. 3.1KB. 키가 정렬돼 있다                       |
| 같은 트리에서 다시 생성                                 | `0 added, 0 removed`. **바이트 동일**                                   |
| 클론이 있는 파일 맨 앞에 무관한 7줄 삽입                | `--fail-on-new-clones` exit 0(새 클론 0)                                |
| 그 파일 `git mv`로 이름 변경                            | exit 0                                                                  |
| 기존 클론 구간을 복사한 새 파일 추가                    | `Found 118 clones (1 new)`, exit 1(`allowed: 0`)                        |
| 같은 상태에서 `--fail-on-new-clones=5`                  | exit 0                                                                  |
| `prettier --check` / `secretlint` 로 baseline 파일 검사 | 둘 다 통과. 생성 파일이 Prettier 형식과 일치하고 hex 지문도 오탐이 없다 |

[추론] 운영상 특성(S2):

- 줄 이동·경로 변경에는 강하다.
- 반면 baseline에 있는 중복 조각 **안쪽**을 고치면 새 해시가 되어 "새 클론"으로 잡힐 수 있다.
- 클론을 지워도 일반 검사는 baseline을 줄이지 않는다. 낡은 허용 횟수가 남아, 같은 내용을 다시 들여오면 통과할 수 있다. 중복을 제거하면 baseline도 갱신해 허용량을 줄여야 한다.
- "특정 위치에만 허용한 예외"가 아니라 "이 내용의 중복을 N회 허용"이다.

### 4.3 테스트 제외와 임계

[사실]

- sas-devc `.jscpd.json`은 `**/*.{test,spec}.*`, `**/__tests__/**`, `**/*.d.{ts,mts}`를 뺀다. 임계·exitCode는 없고 reporters `console,json`, output `logs/jscpd`다.
- sas-memo는 `**/*.test.ts(x)`, `**/test-utils/**`, `**/*.d.*`를 빼고 `minTokens 25`·`minLines 3`·`exitCode 1`·`failOnEmpty`로 게이트를 건다.
- jscpd 5.4.2 공식 CI 예시도 `**/*.test.*,**/*.spec.*`를 뺀다(S2, [ci-and-hooks.md](https://github.com/kucherenko/jscpd/blob/v5.4.2/docs/ci-and-hooks.md#L95)).

[실측] 범위 비교(권고 범위 = `scripts` + 프로젝트 소유 `harness`, 벤더 사본 제외. 벤더 사본 클론은 어느 경우에도 0건):

| 범위                                 | 파일 |     줄 | 클론 | 중복 줄(%)    | 쌍 분류                                                                                   |
| ------------------------------------ | ---: | -----: | ---: | ------------- | ----------------------------------------------------------------------------------------- |
| 테스트 포함                          |  208 | 45,151 |  117 | 1,415 (3.13%) | test↔test 106, test↔test-utils 3, prod↔prod 5, prod↔test-utils 2, test-utils↔test-utils 1 |
| 테스트 제외(`__tests__`·`*.test.ts`) |   61 | 13,537 |    8 | 96 (0.71%)    | prod↔prod 5, prod↔test-utils 2, test-utils↔test-utils 1                                   |

테스트를 뺐을 때 남는 8건:

- `checkDocIds.ts`↔`wiki.ts`(17줄), `checkDocIds.ts`↔`feeds.ts`(10), `feeds.ts`↔`wiki.ts`(11) — CLI 진입부의 공통 처리로 보인다
- `lib/generator.ts` 내부(18), `lib/gitWalk.ts` 내부(11)
- `lib/git.ts`↔`test-utils/payloadBuilders.ts`(6), `lib/git.ts`↔`test-utils/vaultFacts.ts`(12)
- `test-utils/driftedVault.ts` 내부(11)

[권고]

- `__tests__`·`*.test.ts`는 측정 범위에서 **빼는 것을 권한다**. 두 상류와 공식 예시가 모두 같고, 테스트 포함 시 결과의 91%가 테스트끼리의 반복이다.
- 합의 범위에 든 `harness/test-utils`와 `scripts/test-utils`는 남긴다. sas-memo와 다르지만, 제품↔헬퍼 복제를 잡는다.
- 임계(`minTokens` 등)는 기본값을 유지한다(sas-devc와 같음).
- 테스트 제외 여부는 baseline 크기(117 대 8)를 크게 바꾸므로 사용자 확인 항목으로 둔다(9절 Q3).

### 4.4 설정안과 보고서 위치

```json
{
  "path": ["."],
  "pattern": "{scripts,harness}/**/*.{ts,mjs}",
  "format": ["typescript", "javascript"],
  "ignore": [
    "harness/common-ts/**",
    "harness/common-hooks/**",
    "harness/common-scripts/**",
    "**/*.d.ts",
    "**/__tests__/**",
    "**/*.test.ts"
  ],
  "reporters": ["console", "json"],
  "output": "logs/jscpd"
}
```

- 대상 표현은 G의 권고대로 **부정 목록**(`harness` 전체 + 벤더 사본 제외)이다.
  - 앞으로 생기는 프로젝트 소유 harness 폴더도 자동으로 측정된다. prettier·ESLint·tsconfig의 제외 방식과도 같다.
  - `harness/enforce/*.json`은 `pattern`·`format`으로 빠진다.
  - [실측] 허용 목록(`harness/{wiki-documents,test-utils}`)과 결과가 같다(117/8).
- 보고서는 `logs/jscpd/jscpd-report.json`이다. `logs`는 gitignore 대상이다(sas-devc와 같은 경로).
- 스크립트는 `"jscpd": "jscpd --config .jscpd.json"` 하나만 둔다(G). sas-devc의 `dup:report`+`jscpd` 별칭은 같은 역할에 이름이 둘이고, phase 6에서 게이트가 되면 `report`라는 이름이 맞지 않게 된다.
- [실측] 실행 시간은 0.1~0.3초다.

## 5. baseline 위치·갱신 승인 대안 비교

[사실]

- 보호 정책(`harness/common-hooks/config/protectedPaths.json`)은 `**/harness/**`의 write·bash를 막는다. 루트 설정 파일(`knip.config.ts`, `.jscpd.json`, `.secretlint*`, `package.json`)은 보호되지 않는다.
- `harness/enforce/`에는 이미 `inline.grants.json`·`rule-decisions.json`·`explicit-rules.json`·`restricted-messages.json`·`comment-restrictions.local.json`이 있다.
- sas-devc 결정 문서: "승인은 사람만 한다. 쓰기 CLI를 두지 않는다"(G, `suppression-approval-design.md`).
- 훅은 스스로를 OS 보안 경계가 아니라고 밝힌다. 간접 실행은 보지 못한다(G, `harness/common-hooks/README.md`).

| 기준                                                                                   | (a) 루트 근처(`.jscpd/baseline.json` 등) | (b) `harness/enforce/jscpd.baseline.json`                                                              |
| -------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 에이전트의 직접 쓰기(Write/Edit)                                                       | 가능                                     | 차단                                                                                                   |
| `jscpd --update-baseline` 간접 쓰기                                                    | 가능                                     | **가능**: 명령 문자열에 경로가 없으면 훅이 보지 못한다(baseline 경로를 `.jscpd.json`에서 읽음)         |
| 설정 약화(`.jscpd.json`의 `ignore` 확대, `failOnNewClones` 상향, `baseline` 경로 변경) | 가능                                     | 가능(설정 파일은 보호 밖)                                                                              |
| "승인 없이 중복을 늘리는 경로" 차단                                                    | 없음                                     | 직접 쓰기만 막는다. 간접 갱신·설정 약화는 별도 장치가 필요하다                                         |
| 운영 비용                                                                              | 낮다                                     | 사용자가 갱신을 직접 실행하거나 승인해야 한다. 중복 조각 안쪽을 고칠 때마다 갱신이 필요할 수 있다(4.2) |
| 상류·기존 관례                                                                         | 없음                                     | 이 저장소 `harness/enforce/` 원장 묶음, sas-devc "사람만 승인" 결정과 일치                             |

[추론] (b)는 필요조건이지 충분조건이 아니다(G). 승인 없는 증가를 실제로 막으려면 다음 세 가지가 함께 있어야 한다.

1. baseline 파일을 보호 경로에 둔다.
2. 검사 명령에 `--update-baseline`이 들어가지 않게 한다.
3. 설정 파일(`.jscpd.json`·`knip.config.ts`)이 약해지지 않았음을 확인하는 **자동 실행** 가드를 둔다.

[권고]

- **(b)를 택한다.** 파일 이름은 기존 `<범위>.<종류>.json` 선례에 맞춰 `jscpd.baseline.json`으로 한다(G 추론).
- phase 6에서 `.jscpd.json`에 `"baseline": "harness/enforce/jscpd.baseline.json"`, `"failOnNewClones": 0`을 넣는다. 명시한 `--config`에서 상대 경로는 설정 파일 폴더 기준이다(S2).
- 갱신 스크립트를 `package.json`에 두지 않는다. 갱신은 사용자가 아래 명령을 직접 실행하거나 승인한다. 커밋 메시지에 사유를 남긴다.

  ```bash
  pnpm exec jscpd --config .jscpd.json --update-baseline
  ```

- [실측] baseline 파일은 Prettier 형식과 일치하므로 `.prettierignore`에 넣을 필요가 없다. G는 "형식이 다를 수 있다"고 추론했으나, 실측으로 해소했다.
- `Bash(*--update-baseline*)` `permissions.deny` 백스톱을 둘지는 사용자가 정한다. `.claude/settings.json`은 보호 파일이다(9절 Q4).
- **knip 래칫 상태의 정본은 `knip.config.ts#rules`**다(공식 위치, [adopt-gradually](https://knip.dev/guides/adopt-gradually)). 별도 파일로 빼도 설정 파일의 참조를 끊으면 우회되므로 이득이 없다. 대신 phase 6 가드가 "기준 커밋보다 약해지지 않음"(error→warn/off 금지, `ignore` 키 금지)을 단언한다(G의 G5).
- 이번 phase의 범위는 위치와 승인 방식의 **결정까지**다. baseline 생성은 phase 6에서 범위가 확정된 뒤에 한다(S2: 범위·버전·민감도 확정 후 초기 승인).

## 6. 기준점 대조(sas-devc main `c0a6e91`, sas-memo main `3ea066f`)

| 항목                  | sas-devc                                                                                                                      | sas-memo                                                                                                                                              | 이 저장소 권고                         | 판정                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------- |
| `.secretlintrc.json`  | preset-recommend 1개                                                                                                          | 같음                                                                                                                                                  | 같음                                   | **그대로**                                                                              |
| `.secretlintignore`   | `node_modules/`                                                                                                               | 없음                                                                                                                                                  | `sas-devc`, `.secret/`(사유 주석)      | **고침**: `node_modules`는 기본 제외라 불필요. 서브모듈·비밀 폴더 추가                  |
| `secretlint` 스크립트 | `secretlint --maskSecrets "**/*"`                                                                                             | 같음                                                                                                                                                  | 같음                                   | **그대로**                                                                              |
| `secretlint:staged`   | `secretlint --maskSecrets --no-glob`                                                                                          | `secretlint --maskSecrets`(`--no-glob` 없음)                                                                                                          | sas-devc와 같음                        | **sas-devc 채택**(공식 README 권고)                                                     |
| lint-staged           | 코드 블록 `{src,harness}/**`… + css + 나머지 + `"*"` 마지막                                                                   | 코드·json/md·css + `"*"` 마지막                                                                                                                       | 기존 두 블록 + `"*"` 마지막            | `"*"` 블록만 **그대로** 옮김. 나머지는 이 저장소 블록 유지                              |
| `.husky/pre-commit`   | `pnpm exec lint-staged --concurrent false`                                                                                    | —                                                                                                                                                     | 변경 없음(`checkDocIds` → lint-staged) | 변경 불필요                                                                             |
| `.husky/pre-push`     | typecheck → lint:strict → format:check → **knip → dup:report → secretlint** → lint:harness:docs → test:strict                 | —                                                                                                                                                     | 이번 phase는 변경 없음                 | **보류**: secretlint 추가 여부는 Q2. knip·jscpd는 phase 6                               |
| `knip` 설정           | `knip.config.ts`, workspaces `.`·`harness/*`, `ignoreDependencies` preset, `treatConfigHintsAsErrors`·`treatTagHintsAsErrors` | `knip.jsonc`, 수동 entry, `ignoreIssues`, `ignoreDependencies` 5개, `ignoreBinaries`                                                                  | `knip.config.ts`(3.5)                  | **고침**: 단일 workspace. 벤더는 부정 project. `treatTagHintsAsErrors`는 phase 6 결정   |
| `knip` 스크립트       | `knip`                                                                                                                        | `knip`                                                                                                                                                | `knip`                                 | **그대로**(훅·CI 미연결)                                                                |
| `.jscpd.json`         | `path ["."]`, `pattern {src,harness}/**`, 테스트·d.ts·dist 제외, `console,json`, `logs/jscpd`                                 | 다수 path, `crossFormats`, test·test-utils 제외, `ignorePattern`(import/export 줄), `minTokens 25`·`minLines 3`·`absolute`·`failOnEmpty`·`exitCode 1` | sas-devc 형태 + 벤더 사본 제외(4.4)    | **sas-devc 형태로 고침**: `src`→`scripts`. sas-memo의 게이트 키는 측정 전용과 맞지 않음 |
| jscpd 스크립트        | `dup:report` + `jscpd` 별칭                                                                                                   | `jscpd: jscpd --config .jscpd.json`                                                                                                                   | sas-memo 형태 하나                     | **sas-memo 채택**(G)                                                                    |
| CI secretlint         | (CI 없음, pre-push)                                                                                                           | Install 직후 `Secret scan (secretlint)` / `pnpm run secretlint`                                                                                       | 같음                                   | **그대로**. 이 저장소 규칙에 맞게 action SHA 고정·단계 이름 유지                        |
| CI knip·jscpd         | —                                                                                                                             | Lint 뒤 `Dead code (knip)`·`Duplicate code (jscpd)`(게이트)                                                                                           | 이번 phase 미추가                      | **phase 6**에 같은 위치·이름으로                                                        |
| 버전 표기             | `^` 범위                                                                                                                      | `^` 범위, jscpd만 5.4.1 정확                                                                                                                          | 정확 고정(이미 설치)                   | 이 저장소 정책 유지                                                                     |

## 7. CI·훅 배치안과 계약 테스트 수정안

### 7.1 CI

[권고] `/workspace/.github/workflows/ci.yml`의 `Install dependencies` 바로 뒤에 넣는다.

```yaml
- name: Install dependencies
  run: pnpm install --frozen-lockfile
# 자격증명·토큰 유입 차단. pre-commit(lint-staged)이 1차 예방이고, 이 단계는 훅 우회(--no-verify)·
# 미설치 환경까지 막는 백스톱이다. 비용이 낮고 심각도가 높아 정적 검사보다 먼저 돈다.
- name: Secret scan (secretlint)
  run: pnpm run secretlint
# 정적 검사를 먼저 돌려 테스트·빌드 전에 빠르게 실패를 알린다.
- name: Format check (prettier)
```

- 새 action이 없으므로 SHA 고정 규칙은 영향을 받지 않는다.
- CI 체크아웃에는 서브모듈 작업 트리와 `.secret/`가 없다.
- knip·jscpd 측정 단계를 지금 넣지 않는 이유는 둘이다(G).
  - 측정만 하려면 실패를 숨겨야(`|| true`·`continue-on-error`, 원칙상 금지) 하거나, 모든 유형을 warn으로 만들어 근거 없이 래칫 상태를 미리 정하게 된다.
  - 게이트가 아닌 단계를 계약 테스트로 고정했다가 phase 6에 또 고쳐야 한다.
  - 대신 수치는 Linux 클론 측정으로 plan에 남긴다.

### 7.2 훅

- pre-commit: 변경 없음. lint-staged 설정만 바뀐다.
- pre-push: 이번 합의 범위에 없으므로 변경하지 않는다. sas-devc는 pre-push에 secretlint를 둔다. CI는 push 뒤에 돌기 때문에 `--no-verify` 커밋의 시크릿은 이미 원격에 올라간 뒤에 잡힌다. 추가 여부는 9절 Q2다. 넣으면 `GATES` 상수, pre-push 순서 테스트, `prePushSandbox.ts`의 게이트 목록도 함께 바꿔야 한다.

### 7.3 계약 테스트 수정안

[사실] 두 파일 모두 `harness/` 아래라 에이전트가 쓸 수 없다(F9). `blocked-edit-fallback`으로 변경안을 준비하고 사용자가 적용한다. 두 파일은 `test:harness` 수동 회귀 전용이다(`vitest.config.ts`의 일반 `test`는 `*.guard*.test.ts`만 수집). 따라서 이 수정만으로는 게이트 효과가 없다. 기계적 게이트는 CI의 secretlint 단계와 pre-commit의 lint-staged다.

`/workspace/harness/wiki-documents/__tests__/gitHooks.contract.test.ts`:

```ts
// 57-71행: expected 에 두 항목 추가, 제목에 시크릿 검사 추가
secretlint: 'secretlint --maskSecrets "**/*"',
'secretlint:staged': 'secretlint --maskSecrets --no-glob',

// 73-82행: 블록 추가 + 키 순서 고정(toEqual 은 키 순서를 보지 않는다)
expect(pkg['lint-staged']).toEqual({
  '*.{js,mjs,ts}': ['pnpm run lint:staged', 'pnpm run format:staged', 'pnpm run lint:staged:check'],
  '!(*.{js,mjs,ts})': ['pnpm run format:staged'],
  '*': ['pnpm run secretlint:staged'],
})
expect(Object.keys(pkg['lint-staged'] as object)).toEqual(['*.{js,mjs,ts}', '!(*.{js,mjs,ts})', '*'])
```

- 84-104행 규칙(작업은 `^pnpm run [\w:-]+$`, 스크립트 인자에 `.`·`/`로 끝나는 인자 없음): `secretlint:staged`의 인자는 `secretlint`, `--maskSecrets`, `--no-glob`이라 **통과**한다.
  - 전체 스캔 `secretlint`는 lint-staged가 부르지 않으므로 이 규칙의 대상이 아니다. 대상이 되더라도 `"**/*"` 토큰은 `.`도 `/`로 끝나는 인자도 아니다.
  - secretlint는 파일을 고치지 않으므로, 이 규칙이 막으려던 "작업이 고친 파일이 다시 stage됨" 위험이 원래 없다(G).
- 1-6행 머리 주석에 "모든 스테이징 파일을 마지막에 secretlint로 검사한다"를 추가한다.

`/workspace/harness/wiki-documents/__tests__/ciPipeline.contract.test.ts` 102-116행:

```ts
it('이름 붙인 단계가 설치 → 시크릿 검사 → 포맷 → 린트 → 타입 → 테스트+커버리지 → 빌드 → prod 산출물 순으로 돈다', () => {
  expect(steps.map(({ name, run }) => ({ name, run }))).toEqual([
    { name: 'Checkout', run: undefined },
    { name: 'Setup pnpm', run: undefined },
    { name: 'Setup Node.js', run: undefined },
    { name: 'Install dependencies', run: 'pnpm install --frozen-lockfile' },
    { name: 'Secret scan (secretlint)', run: 'pnpm run secretlint' },
    { name: 'Format check (prettier)', run: 'pnpm run format:check' },
    { name: 'Lint', run: 'pnpm run lint' },
    { name: 'Typecheck', run: 'pnpm run typecheck' },
    { name: 'Test + coverage', run: 'pnpm run test:coverage' },
    { name: 'Build', run: 'pnpm run build' },
    { name: 'Verify prod artifact pair', run: '|' },
    { name: 'Store prod artifact pair', run: undefined },
  ])
})
```

머리 주석 9-10행의 순서 설명도 함께 고친다. README「git 훅과 CI」표의 pre-commit·CI 칸, lint-staged 문단, CI 단계 목록(4번)도 고친다(G).

### 7.4 설정을 지키는 가드(phase 6 연계, 제안만)

G가 제안한 자동 가드다. 위치는 `harness/enforce/` 수집 연결(Phase 3)에 달려 있다(9절 Q1).

| #   | 잡을 것                                                                                                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | 벤더 목록이 `tsconfig.json#exclude`·`.prettierignore`·ESLint globalIgnores·knip 부정 project·`.jscpd.json` ignore 사이에서 어긋남(관계 단언) |
| G2  | `.secretlintignore` 항목이 "서브모듈 경로 + 보호 비밀 폴더" 밖으로 넓어짐(이 문서 2.3의 수정)                                                |
| G3  | ignore 항목에 사유 주석이 없음                                                                                                               |
| G4  | `.secretlintrc.json`에서 preset이 빠지거나 약해짐. 가짜 토큰 픽스처를 실제로 검출하는 기능 테스트와 함께 둠                                  |
| G5  | knip `ignore` 키 등장, `rules`가 기준 커밋보다 약해짐                                                                                        |
| G6  | `.jscpd.json`의 `failOnNewClones`>0, `baseline` 경로가 `harness/enforce/` 밖, ignore가 허용 목록 밖으로 넓어짐                               |
| +   | `git ls-files -ci --exclude-standard`가 비어 있음(gitignore 대상 파일이 강제 추가되지 않음, 2.3)                                             |

## 8. gitleaks 일회성 이력 스캔

[사실]

- 최신 안정 릴리스는 **v8.30.1**(2026-03-21 02:17:58 UTC, prerelease·draft 아님). GitHub MCP `list_releases`와 S1의 releases API 조회가 일치한다.
- 자산은 `gitleaks_8.30.1_linux_x64.tar.gz`, 체크섬 파일은 `gitleaks_8.30.1_checksums.txt`다.
- GitHub 자산 digest(SHA-256)는 `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`다(S1, [expanded_assets](https://github.com/gitleaks/gitleaks/releases/expanded_assets/v8.30.1)).
- 체크섬 파일 본문 형식(`sha256  파일명`)은 GoReleaser 기본값에서 추론한 것이고, 본문은 직접 확인하지 못했다.
- cosign 서명·attestation은 없다(Attestations 페이지 "No attestations"). 체크섬 검증은 전송 무결성 확인일 뿐 게시자 서명 검증이 아니다.
- 서브커맨드는 `gitleaks git [repo]`다. `detect`·`protect`는 v8.19.0부터 deprecated다([README](https://github.com/gitleaks/gitleaks/blob/v8.30.1/README.md#commands), [cmd/git.go](https://github.com/gitleaks/gitleaks/blob/v8.30.1/cmd/git.go)).
- 기본 내부 명령은 `git log -p -U0 --full-history --all --diff-filter=tuxdb`다. `--log-opts`를 주면 이 기본값을 **대체**하므로 전체 이력 옵션을 직접 다시 써야 한다.
- 종료 코드는 0 = 발견 없음, 1 = 발견 **또는 스캔 오류**다(둘을 구분할 수 없다).
- `--redact`(=100)는 JSON 보고서의 `Secret`·`Match`·`Line`을 가린다. 커밋 메시지 등 다른 필드는 다시 스캔하지 않는다. `-v`의 보조 출력 일부는 가려지지 않으므로 쓰지 않는다.
- 서브모듈 저장소의 이력은 재귀 스캔하지 않는다. 확실히 빼려면 `--ignore-submodules=all`을 쓴다.
- `--all`은 로컬에 있는 ref만 대상이다.

[사실] 에이전트 Bash는 `curl`·`wget`이 막혀 있다(F10). [권고] 다음 명령은 **사용자가 직접** 실행한다.

- 대상은 `/workspace`가 아니라 Linux 클론이다. 9p는 느리고, 클론에는 gitignore된 `.secret/`가 없어 작업 트리 쪽 노출도 없다.
- 이력에 있는 커밋만 보므로 결과는 같다. 단 클론은 로컬 ref만 가지므로 `git fetch --all`로 원격 브랜치를 받은 뒤 실행한다.

```bash
(
  set -eu
  umask 077
  scan_repo='/tmp/sas-wiki-gitleaks/repo'          # git clone /workspace 후 git fetch origin '+refs/heads/*:refs/remotes/origin/*'
  scan_tmp="$(mktemp -d /tmp/sas-wiki-gitleaks.XXXXXX)"
  scan_version='8.30.1'
  scan_archive="gitleaks_${scan_version}_linux_x64.tar.gz"
  scan_checksums="gitleaks_${scan_version}_checksums.txt"
  scan_base="https://github.com/gitleaks/gitleaks/releases/download/v${scan_version}"
  cd "$scan_tmp"
  curl -fsSL "$scan_base/$scan_archive" -o "$scan_archive"
  curl -fsSL "$scan_base/$scan_checksums" -o "$scan_checksums"
  awk -v name="$scan_archive" '$2 == name { print; n++ } END { if (n != 1) exit 1 }' "$scan_checksums" > linux-x64.sha256
  sha256sum -c linux-x64.sha256
  # 체크섬 파일과 GitHub 자산 digest 를 교차 확인한다(같은 배포처라 서명 검증은 아니다).
  test "$(cut -d' ' -f1 linux-x64.sha256)" = 551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
  tar -xzf "$scan_archive" gitleaks
  set +e
  ./gitleaks git "$scan_repo" \
    --redact=100 \
    --report-format=json \
    --report-path="$scan_tmp/report.json" \
    --log-opts="--full-history --all --diff-filter=tuxdb --ignore-submodules=all --no-ext-diff --no-textconv"
  scan_status=$?
  set -e
  printf 'report: %s\nexit: %s\n' "$scan_tmp/report.json" "$scan_status"
  exit "$scan_status"
)
```

- 결과 기록은 건수와 (커밋 SHA·파일·룰 ID)만 plan에 남긴다. 보고서 파일은 저장소에 넣지 않고, 확인 후 임시 디렉터리째 지운다.
- exit 1이면 보고서를 열어 발견인지 실행 오류인지 먼저 가린다.
- 대안: 사용자가 `gh release download v8.30.1 --repo gitleaks/gitleaks --pattern 'gitleaks_8.30.1_{linux_x64.tar.gz,checksums.txt}'`로 받아도 된다. 이후 절차는 같다.

## 9. 미결·사용자 확인 필요 항목

| #   | 질문                                                                                                                                         | 권장                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Q1  | 7.4 가드의 위치: Phase 3에서 `harness/enforce/`를 자동 수집에 연결한 뒤 둘지, 지금 `harness/wiki-documents/__tests__/*.guard.test.ts`에 둘지 | enforce(메모리의 결정과 일치). 이번 phase는 가드 없이 진행                                 |
| Q2  | pre-push에 `pnpm run secretlint`를 추가할지(합의 범위 밖, sas-devc는 둠)                                                                     | 추가를 권함(비용 ~1초, CI 전 마지막 로컬 방어). 승인 시 `GATES`·`prePushSandbox` 동반 수정 |
| Q3  | jscpd 측정·baseline에서 테스트(`__tests__`·`*.test.ts`)를 뺄지                                                                               | 뺀다(8클론 대 117클론, 상류·공식 예시와 일치). `test-utils`는 남긴다                       |
| Q4  | `Bash(*--update-baseline*)` `permissions.deny` 백스톱을 둘지(사용자만 설정 가능)                                                             | 둔다(간접 갱신 경로 차단)                                                                  |
| Q5  | 벤더 사본을 secretlint 대상에 남길지(합의 문구는 서브모듈만 명시)                                                                            | 남긴다(커밋되는 파일, 현재 0건)                                                            |
| Q6  | phase 6의 "warn 래칫"이 warn 건수 증가까지 막아야 하는지. knip은 warn을 종료 코드에 넣지 않는다                                              | 막으려면 JSON 유형별 건수를 기준값과 비교하는 가드가 필요하다. phase 6 plan에서 정한다     |
| Q7  | `.secretlintignore`에 `.secret/` 명시(G는 gitignore 대상 재기재 반대)                                                                        | 명시한다(`--no-gitignore` 실측 근거)                                                       |
| Q8  | `treatTagHintsAsErrors`(sas-devc 사용)를 지금 넣을지                                                                                         | phase 6에서 태그 사용 여부와 함께 결정                                                     |

## 10. 출처

공식 문서·유지보수 저장소:

- secretlint v13.1.0: [packages/secretlint/README.md](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/secretlint/README.md), [src/cli.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/secretlint/src/cli.ts), [src/search.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/secretlint/src/search.ts), [walker/src/walk.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/walker/src/walk.ts), [walker/src/ignore-stack.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/walker/src/ignore-stack.ts), [docs/configuration.md](https://github.com/secretlint/secretlint/blob/v13.1.0/docs/configuration.md), [preset-recommend src/index.ts](https://github.com/secretlint/secretlint/blob/v13.1.0/packages/@secretlint/secretlint-rule-preset-recommend/src/index.ts)
- secretlint v14.0.0: [release](https://github.com/secretlint/secretlint/releases/tag/v14.0.0), [docs/migrations/v13-to-v14.md](https://github.com/secretlint/secretlint/blob/v14.0.0/docs/migrations/v13-to-v14.md)
- lint-staged v17.6.0: [README](https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md), [lib/getSpawnedTask.js](https://github.com/lint-staged/lint-staged/blob/v17.6.0/lib/getSpawnedTask.js)
- knip 6.43.0: [configuration](https://knip.dev/overview/configuration), [reference/configuration](https://knip.dev/reference/configuration), [configuring-project-files](https://knip.dev/guides/configuring-project-files), [adopt-gradually](https://knip.dev/guides/adopt-gradually), [rules-and-filters](https://knip.dev/features/rules-and-filters), [CLI](https://knip.dev/reference/cli), [configuration-hints](https://knip.dev/reference/configuration-hints), [plugins](https://knip.dev/reference/plugins/vitest), [src/util/create-options.ts @knip@6.43.0](https://github.com/webpro-nl/knip/blob/knip%406.43.0/packages/knip/src/util/create-options.ts#L45)
- jscpd v5.4.2: [rust/crates/cpd/src/cli.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/cli.rs#L364), [options.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/options.rs#L179), [main.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd/src/main.rs#L1314), [cpd-reporter/src/baseline.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd-reporter/src/baseline.rs#L25), [cpd-core/src/hash.rs](https://github.com/kucherenko/jscpd/blob/v5.4.2/rust/crates/cpd-core/src/hash.rs#L23), [docs/rust.md](https://github.com/kucherenko/jscpd/blob/v5.4.2/docs/rust.md#L311), [docs/ci-and-hooks.md](https://github.com/kucherenko/jscpd/blob/v5.4.2/docs/ci-and-hooks.md#L95)
- gitleaks v8.30.1: [release](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), [expanded_assets](https://github.com/gitleaks/gitleaks/releases/expanded_assets/v8.30.1), [README](https://github.com/gitleaks/gitleaks/blob/v8.30.1/README.md#commands), [cmd/git.go](https://github.com/gitleaks/gitleaks/blob/v8.30.1/cmd/git.go), [cmd/root.go](https://github.com/gitleaks/gitleaks/blob/v8.30.1/cmd/root.go), [sources/git.go](https://github.com/gitleaks/gitleaks/blob/v8.30.1/sources/git.go), [report/finding.go](https://github.com/gitleaks/gitleaks/blob/v8.30.1/report/finding.go), [.goreleaser.yml](https://github.com/gitleaks/gitleaks/blob/v8.30.1/.goreleaser.yml)
- Git: [git-log](https://git-scm.com/docs/git-log), [gitsubmodules](https://git-scm.com/docs/gitsubmodules#_description)

기준점(GitHub MCP `get_file_contents`, main):

- `dkfqkeorkfl/sas-devc@c0a6e91`: `.secretlintrc.json`, `.secretlintignore`, `knip.config.ts`, `.jscpd.json`, `.husky/pre-commit`, `.husky/pre-push`, `package.json`(서브모듈 작업 트리 `/workspace/sas-devc`와 같은 커밋)
- `dkfqkeorkfl/sas-memo@3ea066f`: `.github/workflows/ci.yml`, `knip.jsonc`, `.jscpd.json`, `.secretlintrc.json`, `package.json`(`.secretlintignore` 없음)
- sas-devc 결정 문서: `/workspace/sas-devc/docs/memory/decisions/suppression-approval-design.md`, `/workspace/sas-devc/docs/memory/decisions/shared-harness-design.md`

이 저장소:

- `/workspace/package.json`, `/workspace/.husky/pre-commit`, `/workspace/.husky/pre-push`, `/workspace/.github/workflows/ci.yml`, `/workspace/.gitignore`, `/workspace/.prettierignore`, `/workspace/pnpm-workspace.yaml`, `/workspace/tsconfig.json`, `/workspace/vitest.config.ts`, `/workspace/vitest.harness.config.ts`, `/workspace/eslint.config.ts`
- `/workspace/harness/wiki-documents/__tests__/gitHooks.contract.test.ts`, `/workspace/harness/wiki-documents/__tests__/ciPipeline.contract.test.ts`
- `/workspace/harness/common-hooks/protectPaths.mjs`, `/workspace/harness/common-hooks/config/protectedPaths.json`, `/workspace/.claude/settings.json`

설치된 패키지 소스(클론 `node_modules`): `secretlint`·`@secretlint/*` 13.1.0, `lint-staged/lib/{generateTasks,getDiffCommand,getStagedFiles}.js` 17.6.0, `knip/dist/*` 6.43.0, `jscpd/run-jscpd.js`·`jscpd-linux-x64-gnu` 5.4.2.

실측 명령(클론에서 실행):

```bash
pnpm exec secretlint --maskSecrets "**/*" --format json            # 868 파일, 0건(로컬 측정 전용. JSON 은 원문을 담으므로 산출물로 남기지 않는다)
pnpm exec knip --no-progress --reporter json                       # exports 37, types 25
pnpm exec knip --no-progress --reporter symbols                    # configuration hint 0
pnpm exec jscpd --config .jscpd.json --reporters json              # 테스트 포함 117클론 3.13% / 제외 8클론 0.71%
pnpm exec jscpd --config .jscpd.json --reporters silent --baseline .jscpd/baseline.json --update-baseline
pnpm exec jscpd --config .jscpd.json --reporters silent --baseline .jscpd/baseline.json --fail-on-new-clones
```

## 부록. 신뢰도와 루프 기록

- 루프 0회로 종료했다.
  - DoD "확인할 것" 8항목이 모두 충족됐다. 단 gitleaks 체크섬 본문 형식은 부분 충족(추론)이다.
  - 핵심 결정(secretlint 동작, knip entry, jscpd baseline)은 문서·소스·실측 세 갈래로 교차 확인했다.
- 페르소나 간 충돌과 처리:
  1. knip 설정 형식: S2 `jsonc` 대 G `config.ts` → G 채택. S2의 근거는 일반론이다.
  2. husky 플러그인의 entry 인식: S2 "인식함" 대 실측 "인식 안 함" → 실측 채택.
  3. `.secretlintignore`의 gitignore 대상 재기재: G 반대 대 보안 요구·실측 → 재기재. Q7로 확인 요청.
  4. baseline 파일의 Prettier 충돌: G 추론 → 실측으로 해소(충돌 없음).
- 남은 불확실성:
  - `/workspace`(v9fs, 서브모듈 작업 트리 있음)에서 직접 실행하지 않았다. `.secretlintignore` 없이 로컬 전체 스캔을 하면 `sas-devc` 작업 트리를 읽는다. 권고안의 `sas-devc` 항목이 이를 막는다.
  - Windows 호스트 실행은 검증하지 않았다.
