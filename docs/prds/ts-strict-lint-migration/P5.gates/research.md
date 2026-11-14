# Phase 5 gates 구현 리서치

조사일 2026-11-14. 기준 커밋 `d8a01a3`(브랜치 `feat/ts-strict-lint-migration`), 참조 프로젝트 sas-devc `dd5bb4d`. 대상 버전은 lint-staged 17.6.0, husky 9.1.7, ESLint 10.13.0, typescript-eslint 8.72.0, TypeScript 6.0.3, pnpm 11.2.2, actions/setup-node v7.0.0(ci.yml 고정 SHA `8207627`)이다.

범위는 Prettier·ESLint·tsc·테스트를 훅·CI 에 연결하는 것뿐이다. knip·jscpd·시크릿 검사·억제 원장·공용 하네스(`harness/common-ts`)는 다음 PRD 몫이라 조사하지 않았다.

표기: **[사실]** 공식 문서·유지보수 저장소·이 저장소 파일에서 읽은 것, **[실측]** 직접 돌려 본 것, **[추론]** 사실에서 이끈 판단, **[권장]** 선택 권고. 사용자 판단이 남은 곳은 `U번호`로 표시하고 끝 절에 모았다.

## 0. 요약

1. **pre-commit** 은 `node scripts/checkDocIds.ts` 다음에 `pnpm exec lint-staged --concurrent false` 를 둔다. lint-staged 설정은 `package.json` 의 `"lint-staged"` 키에 두고, 코드 파일은 비타입 설정(`eslint.untyped.config.ts`)으로 `eslint --fix → prettier --write → eslint 재검사` 를 순서대로 돈다.
2. **pre-push** 는 git 환경 해제 블록 뒤에 `typecheck → lint(타입 인식) → format:check → test` 를 게이트마다 `|| { echo …; exit 1; }` 블록으로 둔다. 타입 인식 lint 에는 `--cache` 를 쓰지 않는다(두 공식 문서가 명시).
3. **CI** 는 같은 job 에 `typecheck`·`lint` run 단계를 추가한다. setup-node v7 이 `tsc`·`eslint-stylish` problem matcher 를 이미 등록하므로 새 action 없이 주석이 달린다.
4. **scripts** 는 sas-devc 이름을 따른다: `typecheck`, `lint`, `lint:fix`, `lint:staged`, `lint:staged:check`, `format:staged`.
5. **반드시 같이 고칠 테스트**: `scripts/__tests__/hooks.prePush.test.ts` 의 가짜 `pnpm` 은 `run test` 가 아닌 호출에 `exit 2` 를 돌려준다. pre-push 에 게이트를 앞에 붙이면 이 테스트가 깨지고, 이 테스트는 `pnpm run test` 에 속하므로 pre-push·CI 가 모두 RED 가 된다.
6. **새로 알게 된 함정 두 가지**
   - lint-staged 17.6.0 은 작업이 고친 tracked 파일을 원래 staged 대상이 아니어도 모두 stage 한다.
   - pnpm 11 의 `verifyDepsBeforeRun` 기본값이 `install` 이라, 훅 안의 `pnpm run`·`pnpm exec` 가 의존성 자동 설치를 일으킬 수 있다.

---

## Q1. lint-staged 17 구성

### Q1-1 설정 위치

- **KEY_INSIGHT**
  - [사실] 17.6.0 은 `package.json` 의 `"lint-staged"` 키, `.lintstagedrc(.json|.yaml|.yml|.mjs|.cjs|.js)`, `lint-staged.config.(mjs|cjs|js)` 를 지원한다. `-c/--config` 로 경로를 줄 수도 있다. README 기본 예시는 `package.json` 키다.
  - [사실] 자동 탐색 목록에는 `lint-staged.config.(ts|mts|cts)` 도 있다(저장소 `lib/configFiles.js`). README 는 "Node.js 버전이 지원하면" `.ts` 를 쓸 수 있다고만 적는다.
  - [사실] sas-devc 는 `package.json` 키를 쓴다(`sas-devc/package.json`).
- **APPLIES_TO**
  - [권장] `package.json` 키로 둔다. sas-devc 와 같은 구조이고, README 의 기본형이다. 새 파일·lint·tsconfig 에 영향이 없다.
  - 계약 테스트(`gitHooks.contract.test.ts:10`)가 이미 package.json 을 파싱하므로 설정 고정 단언을 바로 붙일 수 있다.
- **GOTCHA**
  - [실측] 루트에 `lint-staged.config.ts` 를 두면 이 저장소의 `unicorn/filename-case`(camelCase, `eslint.config.ts:53-56`)에 걸린다. 타입 인식 lint 대상이 되니 tsconfig `include` 도 늘려야 한다.
  - [사실] v17 은 확장자 없는 `.lintstagedrc` 를 YAML 로 읽고, YAML 파서 `yaml` 은 선택 의존성으로 바뀌었다.
- **출처**
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#configuration
  - https://github.com/lint-staged/lint-staged/blob/main/lib/configFiles.js
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/MIGRATION.md#v17

### Q1-2 ESLint --fix 와 Prettier --write 순서, eslint-config-prettier

- **KEY_INSIGHT**
  - [사실] 배열 안의 명령은 순차 실행되고, 앞 명령이 0 으로 끝나야 다음 명령이 돈다. README 의 수정 예시는 `"*.ts": ["eslint --fix", "prettier --write"]` 처럼 ESLint 먼저, Prettier 나중이다.
  - [사실] eslint-config-prettier 는 Prettier 와 충돌하거나 불필요한 ESLint 규칙을 끈다. flat config 에서는 다른 설정 뒤에 둔다. Prettier 공식 문서는 linter 는 품질 규칙에, Prettier 는 포맷에 쓰라고 권한다.
- **APPLIES_TO**
  - [권장] sas-devc 와 같은 3단계로 간다: `pnpm run lint:staged`(eslint --fix) → `pnpm run format:staged`(prettier --write) → `pnpm run lint:staged:check`(eslint 재검사).
  - 재검사가 꼭 필요한 근거는 공식 문서에 없다. Codex 조사 결과도 eslint-config-prettier 를 쓰면 대체로 불필요하다고 본다(추론). 재검사는 Prettier 출력이 ESLint 규칙을 다시 어기지 않았음을 커밋 시점에 보증하는 값싼 안전장치로 둔다. 비용은 비타입 1~~10 파일 기준 약 2.6~~5.4초다. 빼는 선택지는 U4 에 둔다.
- **GOTCHA**
  - [사실] 같은 파일이 두 glob 에 걸리면 두 작업이 동시에 그 파일을 고쳐 race condition 이 난다. README 의 해법은 `"!(*.ts)": "prettier --write"` 와 `"*.ts": ["eslint --fix", "prettier --write"]` 처럼 glob 을 겹치지 않게 나누는 것이다.
- **출처**
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#task-concurrency
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#running-multiple-commands-in-a-sequence
  - https://github.com/prettier/eslint-config-prettier#readme
  - https://prettier.io/docs/integrating-with-linters

### Q1-3 glob 경합과 `--concurrent false`

- **KEY_INSIGHT**
  - [사실] 기본값은 `--concurrent true` 로, glob 이 다른 작업들이 병렬로 돈다. `false` 는 모든 작업을 직렬로 돌린다. 한 glob 의 배열 안 하위 작업은 이 옵션과 무관하게 항상 순차다.
  - [사실] 17.3.0 부터는 배열 안에 배열을 한 단계 더 두면 그 안의 작업이 병렬로 돈다.
- **APPLIES_TO**
  - [권장] glob 은 겹치지 않게 짠다: 코드 `*.{js,mjs,ts}`, 나머지 `!(*.{js,mjs,ts})`.
  - 그 위에 sas-devc 와 같은 `--concurrent false` 를 둔다. glob 을 겹치지 않게 짜면 병렬이어도 안전하지만, 나중에 glob 이 늘 때 race 를 막아 준다. 대가는 코드 작업과 나머지 파일 포맷이 직렬로 도는 몇 초다.
  - glob 범위는 경로로 좁히지 않고 basename 으로 받는다. 무엇을 제외할지는 각 도구(ESLint `globalIgnores`, `.prettierignore`)가 맡는다. README "Ignoring files" 는 "ignoring any files should be configured in the task itself" 라고 적는다.
- **GOTCHA**
  - sas-devc 의 `{src,harness}/**` 경로 한정을 그대로 옮기면 안 된다. 이 저장소는 `scripts/`, 루트 설정 파일 등도 lint 대상이라 빠지는 파일이 생긴다.
- **출처**
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#--concurrent-numberboolean
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/CHANGELOG.md (17.3.0)
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#how-can-i-ignore-files-from-eslintignore

### Q1-4 부분 스테이징·stash 동작 (17.6.0 변경 주의)

- **KEY_INSIGHT** [사실, 17.6.0 README 플래그 표]
  - 기본값으로 백업 stash 를 만들고(`--no-stash` 로 끔), 오류가 나면 작업이 고친 것을 되돌린다(`--no-revert` 로 끔).
  - 부분 스테이징된 파일의 unstaged 변경은 숨겼다가 작업 뒤 되돌린다(`--no-hide-partially-staged` 로 끔).
  - `--hide-unstaged` 는 tracked 파일의 unstaged 변경을 모두 숨긴다(기본 false). `--hide-all` 은 untracked 파일까지 숨긴다.
  - **17.6.0 변경(#1854)**: 작업이 고친 tracked 파일은 원래 staged 대상이 아니었거나 glob 에 맞지 않았어도 모두 stage 한다. CHANGELOG 원문은 "If you have unstaged changes in a file and the task also edits that file, your unstaged changes will be staged too. Use `--hide-unstaged` to hide your changes while tasks run." 이다.
  - 17.5.0 부터 `git add --intent-to-add` 로 올린 파일이 있으면 실행을 거부한다.
- **APPLIES_TO**
  - [권장] 기본 보호(stash·revert·hide-partially-staged)를 그대로 둔다.
  - 작업 명령에는 lint-staged 가 넘긴 파일만 고치는 형태(`.` 나 함수형 전체 실행 없이)만 쓴다. 그러면 #1854 의 부수 stage 가 생기지 않는다. 이 원칙을 계약 테스트의 설정 정확 일치로 고정한다(Q6).
- **GOTCHA**
  - 자동 복원이 실패하면 README 안내대로 `git stash list` 에서 백업을 찾아 복구한다.
  - 초기 커밋이 없는 저장소에서는 백업이 생략될 수 있다. 계약 테스트처럼 임시 저장소에서 실제 lint-staged 를 돌릴 때만 해당한다.
- **출처**
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#command-line-flags
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/CHANGELOG.md (17.6.0 #1854, 17.5.0 #1847)

### Q1-5 `--no-warn-ignored`·`--max-warnings 0`

- **KEY_INSIGHT**
  - [사실] lint-staged 는 기본으로 절대 경로를 넘긴다(`--relative` 기본 false).
  - [사실] ESLint 에 무시 대상 파일을 명시적으로 넘기면 "File ignored because of a matching ignore pattern" 경고가 난다. `--no-warn-ignored`(ESLint 8.51.0+)가 이 경고를 없앤다.
  - [사실] `--max-warnings 0` 이면 경고가 하나만 있어도 종료 코드 1 이다. 기본값은 -1(제한 없음)이고, 설정·내부 오류는 종료 코드 2 다. lint-staged README 는 `--max-warnings=0` 을 "recommended" 라고 적고, 두 플래그를 함께 쓰는 예시 `"eslint --max-warnings=0 --no-warn-ignored"` 를 든다.
- **APPLIES_TO**
  - [권장] `lint:staged`·`lint:staged:check` 에 두 플래그를 모두 둔다. basename glob 이 `harness/common-*`, `.claude/**/*.mjs` 처럼 ESLint 가 무시하는 파일도 넘기기 때문이다.
  - `lint`·`lint:fix` 에는 `--max-warnings=0` 만 둔다. 지금 설정에 `warn` 심각도는 없지만, 앞으로 생겨도 그냥 통과하지 않게 막는다(거버넌스 판정, sas-devc 동일).
- **GOTCHA**
  - `--quiet` 와 함께 쓰면 경고는 숨겨지는데 실패는 나서, 원인이 보이지 않는 실패가 된다. 게이트에서는 `--quiet` 를 쓰지 않는다.
- **출처**
  - https://eslint.org/docs/latest/use/command-line-interface#--no-warn-ignored
  - https://eslint.org/docs/latest/use/command-line-interface#--max-warnings
  - https://eslint.org/docs/latest/use/command-line-interface#exit-codes
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#how-can-i-ignore-files-from-eslintignore

### Q1-6 비타입 설정을 `-c eslint.untyped.config.ts` 로 넘기기 (jiti)

- **KEY_INSIGHT**
  - [사실] lint-staged 는 문자열 명령 뒤에 파일 경로를 붙인다. 그래서 `eslint --config eslint.untyped.config.ts --fix …` 는 `… <staged 파일들>` 로 실행된다. `-c/--config` 를 주면 ESLint 는 설정 파일을 찾지 않고 그 파일을 쓴다.
  - [사실] ESLint 10 이 `.ts/.mts/.cts` 설정을 읽는 길은 두 가지다.
    - 기본: `jiti >= 2.2.0` 설치. 10.13.0 의 `config-loader.js` 가 이 하한을 검사한다.
    - 네이티브: `unstable_native_nodejs_ts_config` 플래그와 Node 의 type stripping.
  - 이 저장소에는 `jiti 2.7.0` 이 있어 별도 플래그가 필요 없다.
  - [사실] `pnpm run <script> <args>` 는 pnpm 11 에서 `--` 없이 인자를 스크립트에 넘긴다.
- **APPLIES_TO**
  - [권장] 설정 지정은 `lint:staged*` 스크립트 한 곳에만 둔다. lint-staged 명령은 `pnpm run lint:staged` 처럼 스크립트를 부르고, 파일 인자는 lint-staged 가 붙인다.
  - `lint` 는 `-c` 없이 자동 탐색으로 `eslint.config.ts` 를 쓴다(sas-devc 동일). `-c eslint.config.ts` 를 명시해도 동작은 같다.
- **GOTCHA**
  - [사실] 네이티브 TS 설정 경로는 ESLint 10.13.0 에서도 `unstable` 플래그다. Node 24 의 type stripping 이 stable 이어도(24.12.0+) 이번 phase 는 jiti 경로를 유지한다.
  - [사실] `.ts` 설정을 읽는다고 그 파일을 타입 검사하지는 않는다.
  - [사실] lint-staged v16 부터 셸을 거치지 않고(`--shell` 제거, 17 은 tinyexec 사용) 명령을 실행한다. 명령 문자열 안의 `&&`·파이프·리다이렉션은 동작하지 않는다.
- **출처**
  - https://eslint.org/docs/latest/use/configure/configuration-files#typescript-configuration-files
  - https://github.com/eslint/eslint/blob/v10.13.0/lib/config/config-loader.js
  - https://pnpm.io/cli/run
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/MIGRATION.md#v16

### Q1-7 스테이징 파일이 없을 때, 버전 요구

- **KEY_INSIGHT**
  - [사실] staged 파일이 없거나 어떤 glob 에도 맞지 않으면 안내만 출력하고 종료 코드 0 으로 끝난다(`lib/runAll.js`). 커밋을 막지 않는다.
  - [사실] 작업이 staged 변경을 모두 없애면(빈 커밋) 기본으로 실패한다(`--allow-empty` 로 허용).
  - [사실] 17.6.0 은 Node `>=22.22.1`, Git `>=2.32.0` 을 요구한다. 이 저장소의 `engines.node >=24.15.0` 은 충족한다.
- **APPLIES_TO**: wiki 문서만 커밋해도 lint-staged 단계는 그냥 통과한다(문서는 `!(*.{js,mjs,ts})` 의 Prettier 대상이다. `.prettierignore` 가 걸러 내는 파일은 `--ignore-unknown` 과 Prettier 무시 규칙에 따른다).
- **GOTCHA**
  - `format:staged` 에 `--ignore-unknown` 이 없으면, Prettier 가 모르는 확장자(이미지 등)를 받았을 때 오류가 난다. sas-devc 의 `prettier --write --ignore-unknown` 을 그대로 쓴다.
- **출처**
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/lib/runAll.js
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/package.json
  - https://prettier.io/docs/cli#--ignore-unknown

---

## Q2. husky 9 훅 작성

### Q2-1 훅 형식·PATH·호출 방식

- **KEY_INSIGHT**
  - [사실] husky 9 의 훅 파일은 명령만 적는다. shebang 과 `. "$(dirname -- "$0")/_/husky.sh"` 줄은 9.1.7 릴리스에서 deprecated 로 표시됐고 "v10 에서 실패" 한다고 예고됐다. `prepare: husky` 가 공식 설치 방식이다.
  - [사실] husky 의 실행 스크립트(`.husky/_/h`)는 `node_modules/.bin` 을 PATH 앞에 붙이고 사용자 훅을 `sh -e` 로 돌린다. 9.1.1 릴리스는 `npx` 없이 로컬 바이너리를 직접 부를 수 있다고 안내한다.
  - [사실] GUI 클라이언트나 Node 버전 관리자 때문에 PATH 가 비면 `~/.config/husky/init.sh` 를 쓰라고 안내한다.
- **APPLIES_TO**
  - [권장] pre-push 게이트는 모두 `pnpm run <script>` 로 부른다.
    - 계약 테스트 두 개는 husky 없이 `sh -e .husky/pre-push` 를 직접 돌리고, PATH 에 가짜 `pnpm` 하나만 넣는다(`gitHooks.contract.test.ts:49-55`, `hooks.prePush.test.ts:50-55`). 바이너리를 직접 부르면 husky 의 PATH 보강에 기대게 되고, 테스트의 가로채기도 우회한다.
    - 플래그는 scripts 한 곳에만 둔다.
  - [권장] pre-commit 은 sas-devc 와 같은 `pnpm exec lint-staged --concurrent false` 로 한다. 중계 스크립트는 두지 않는다.
- **GOTCHA**: 아래 Q2-3 의 pnpm 11 자동 설치.
- **출처**
  - https://github.com/typicode/husky/releases/tag/v9.1.7
  - https://github.com/typicode/husky/blob/v9.1.7/husky
  - https://github.com/typicode/husky/blob/v9.1.7/docs/how-to.md#node-version-managers-and-guis
  - https://typicode.github.io/husky/get-started.html

### Q2-2 실패 메시지·`sh -e`·fail-fast 형식

- **KEY_INSIGHT**
  - [사실] husky 는 `sh -e "$s" "$@"` 로 훅을 돌린다. 훅이 실패하면 stderr 에 `husky - <hook> script failed (code N)` 를 찍고, 코드 127 이면 "command not found in PATH" 안내를 덧붙인다.
  - [사실] Git 은 pre-commit·pre-push 훅이 0 이 아닌 값으로 끝나면 commit·push 를 멈춘다.
  - [사실] POSIX `set -e` 는 AND-OR 목록에서 마지막이 아닌 명령의 실패를 무시한다. 그래서 `a && b && c` 체인은 파일의 마지막 명령일 때만 실패를 전달하고, 뒤에 줄이 붙으면 실패가 묻힌다.
- **APPLIES_TO**
  - [권장] 이 저장소의 기존 형식을 모든 게이트에 그대로 쓴다. 게이트마다 `<명령> || { echo '[wiki] <hook>: <게이트>가 실패해 <commit|push>를 멈췄습니다. 위 사유를 고친 뒤 다시 <commit|push>하세요.' >&2; exit 1; }` 블록을 둔다.
  - 이 형식은 게이트 순서를 바꾸거나 더해도 안전하고, 어느 게이트가 막았는지 알려 준다.
  - sas-devc 의 `&&` 체인(파일 마지막 명령이라 지금은 정상 동작)과 다르다. 이 저장소 쪽이 더 견고하므로 이쪽을 유지한다(거버넌스 판정).
- **GOTCHA**
  - 기존 test 메시지의 `test가 실패` 문구는 남긴다. 계약 테스트가 이 문자열을 확인한다(`gitHooks.contract.test.ts:75`).
- **출처**
  - https://github.com/typicode/husky/blob/v9.1.7/husky
  - https://git-scm.com/docs/githooks#_pre_commit
  - https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html (set -e)

### Q2-3 pnpm·node_modules 가 없는 환경(Windows 호스트)과 fail-closed

- **KEY_INSIGHT**
  - [사실] `pnpm` 이 PATH 에 없으면 명령을 찾지 못해(127) 훅이 실패하고 commit/push 가 막힌다(fail-closed).
  - [사실] **pnpm 11 의 `verifyDepsBeforeRun` 기본값은 `install` 이다.** `pnpm run`·`pnpm exec` 전에 `node_modules` 가 최신이 아니면 자동으로 install 을 돌린다. 그 install 이 실패하면(오프라인 등) "prints a warning and runs the command anyway" 다. 허용값은 `install|warn|error|prompt|false` 다.
  - [실측] 이번 조사 중 거버넌스 위임이 `/workspace` 에서 `pnpm exec node -e 0` 을 실행하자 자동 install 이 돌았다. `node_modules` 가 `Packages: +2 -100` 으로 락파일에 맞춰졌고 `prepare`(husky)도 다시 실행됐다. 추적 파일은 바뀌지 않았다(`git status` 로 확인). 앞 phase 리서치도 Linux 복사본에서 같은 자동 설치 시도를 기록했다.
  - [사실] 이미 pre-commit 의 `checkDocIds` 는 `uuid`(devDependency)가 필요하다(`scripts/lib/newDocId.ts:1`). 의존성이 없는 Windows 호스트에서 커밋하면 지금도 실패한다. 훅은 컨테이너에서 돈다는 것이 사실상의 전제다.
- **APPLIES_TO**
  - [추론] Windows 호스트에 pnpm 은 있고 node_modules 가 없거나 낡았다면, 훅의 `pnpm run`·`pnpm exec` 는 실패하기 전에 호스트 볼륨에 자동 install 을 시도한다. 네트워크가 되면 설치하고 게이트를 그대로 돈다. 안 되면 경고 뒤 실행하다가 바이너리가 없어 실패한다. 즉 결과는 fail-closed 지만 "조용히 설치" 라는 부수 효과가 있다.
  - [권장] 게이트는 fail-closed 로 둔다. node_modules 가 없으면 건너뛰는 자체 가드는 만들지 않는다. `verifyDepsBeforeRun` 을 명시할지는 U5 다.
  - 훅 생략이 필요한 사용자는 husky 공식 수단(`HUSKY=0`, `~/.config/husky/init.sh`, `git commit --no-verify`)을 쓴다. 이는 각 사용자의 선택이다.
- **GOTCHA**
  - Windows 에서도 husky 는 Git for Windows 의 `sh` 로 훅을 돈다. 훅 본문은 POSIX sh 로 쓴다(기존 훅도 그렇다).
  - 앞서 잰 ESLint·tsc 시간이 락파일과 어긋난 node_modules 에서 나온 값이라면, 다시 재야 할 수 있다(불확실성).
- **출처**
  - https://pnpm.io/settings/build#verifydepsbeforerun
  - https://github.com/pnpm/pnpm.io/blob/main/blog/releases/11.0.md
  - https://github.com/typicode/husky/blob/v9.1.7/docs/how-to.md#skipping-git-hooks
  - https://git-scm.com/docs/git-commit#Documentation/git-commit.txt---no-verify

### Q2-4 husky 9 상태

- [사실] 최신 릴리스는 v9.1.7(2024-11-18)이고 Node `>=18` 을 선언한다. 패키지 자체가 deprecated 됐다는 공지는 없다. deprecated 대상은 옛 훅 파일 머리줄뿐이고, 이 저장소 훅에는 그 줄이 없다.
- 출처: https://github.com/typicode/husky/releases , https://github.com/typicode/husky/blob/v9.1.7/package.json

---

## Q3. pre-push 구성

### Q3-1 순서와 fail-fast

- **KEY_INSIGHT**
  - [사실] 유지보수 저장소의 순서는 하나로 통일돼 있지 않다.
    - Vitest v4.0.0 의 `ci` 스크립트: `typecheck && lint && build && test:ci`
    - Vite main 의 lint job: build → lint → format → typecheck
    - sas-devc pre-push: typecheck → lint:strict → format:check → … → test:strict
  - [추론] 빠르고 싼 검사를 앞에 두는 것은 관행이지 고정 표준이 아니다. 이 저장소의 측정치로 정하면 된다.
- **APPLIES_TO** [권장] git 환경 해제 블록(맨 위, 모든 게이트에 적용) 다음 순서로 둔다.
  1. `pnpm run typecheck`: 약 5초. 실패를 가장 빨리 돌려준다.
  2. `pnpm run lint`: 타입 인식, 30~34초.
  3. `pnpm run format:check`: CI 에 이미 있는 게이트다. `--no-verify` 로 넘긴 커밋의 포맷도 잡는다. `/workspace` 마운트에서 약 8.1초(거버넌스 실측).
  4. `pnpm run test`: Linux 약 35초.
- **GOTCHA** 시간 예산 [추론, 단순 합]
  - Linux(복사본·CI 급 I/O): 약 80초 안팎. 지금 test 만 도는 것보다 약 45초 늘어난다.
  - `/workspace`(Windows 마운트): test 자체가 이미 6분이 넘고 6파일이 타임아웃 난다. 게이트 추가분은 그에 비해 작다. 마운트 위에서 push 할지, Linux 복사본에서 검증할지는 이번 phase 가 풀 문제가 아니다(U6).
- **출처**
  - https://github.com/vitest-dev/vitest/blob/v4.0.0/package.json
  - https://github.com/vitejs/vite/blob/main/.github/workflows/ci.yml
  - `sas-devc/.husky/pre-push`

### Q3-2 타입 인식 ESLint 와 `--cache`

- **KEY_INSIGHT**
  - [사실] ESLint `--cache` 는 바뀌지 않은 파일의 결과를 재사용한다. `--cache-strategy` 는 `metadata`(기본)와 `content` 두 가지다. ESLint 문서는 캐시가 "does not track dependencies between files" 라고 명시한다.
  - [사실] typescript-eslint FAQ 는 "We don't recommend using `--cache`." 라고 한다. 다른 파일의 타입이 바뀌어도 캐시된 파일은 다시 검사하지 않아, 새 오류를 놓치거나 고친 오류를 계속 재생한다. 유지보수자 설명은 #4694, CLI 디스크 캐시 재현 사례는 #6373 에 있다.
  - [사실] typescript-eslint 문서는 에디터에서도 타입 인식 lint 를 쓰라고 강하게 권한다. 커밋 훅에서 끄라고 권하지는 않는다. `disableTypeChecked` 는 파일 범위에서 타입 인식을 끄는 공식 유틸리티다(8.72.0 은 `projectService: false` 도 설정). 다른 플러그인의 타입 의존 규칙은 직접 꺼야 한다(이 저장소의 6개 off 가 그 처리다).
- **APPLIES_TO** [권장]
  - pre-push·CI 의 타입 인식 lint 는 전체 대상으로, 캐시 없이 돈다.
  - 커밋 단계는 비타입 파생 설정으로 나눈다. 이는 이 저장소의 비용 선택이다. "공식이 커밋 훅에서 비타입을 권한다" 고 적지 않는다.
- **GOTCHA**
  - [사실] typescript-eslint 성능 문서는 타입 인식 lint 시간이 대체로 tsc 시간과 비슷해야 한다고 본다. 지금 tsc 5초 대 lint 30~34초는 조사해 볼 만한 차이다. 다만 원인 진단(규칙별 `TIMING=1` 등)은 이번 범위 밖이라 후속 과제로 둔다.
- **출처**
  - https://eslint.org/docs/latest/use/command-line-interface#caching
  - https://typescript-eslint.io/troubleshooting/faqs/eslint/#can-i-use-eslints---cache-with-typescript-eslint
  - https://github.com/typescript-eslint/typescript-eslint/issues/4694
  - https://github.com/typescript-eslint/typescript-eslint/issues/6373
  - https://typescript-eslint.io/getting-started/typed-linting/#performance
  - https://typescript-eslint.io/troubleshooting/typed-linting/performance/
  - https://typescript-eslint.io/users/configs/#disable-type-checked

### Q3-3 tsc --noEmit (TS 6)

- **KEY_INSIGHT**
  - [사실] TS 6.0 에서는 `tsconfig.json` 이 있는 곳에서 파일 인자를 주면 `TS5112` 오류가 난다("tsconfig.json is present but will not be loaded if files are specified on commandline"). lint-staged 는 파일 인자를 붙이므로, tsc 를 lint-staged 에 문자열로 넣으면 안 된다.
  - [사실] `--incremental` 은 TS 4.0 부터 `--noEmit` 과 함께 쓸 수 있다. `.tsbuildinfo` 가 생기므로 경로를 지정하고 gitignore 에 넣어야 한다.
- **APPLIES_TO** [권장]
  - `typecheck` 는 파일 인자 없이 `tsc --noEmit` 으로 하고, pre-push·CI 에서만 돈다. tsconfig 는 루트 하나라 `-p tsconfig.json` 은 있어도 없어도 같다.
  - `--incremental` 은 넣지 않는다. 5초짜리 단계라 이득이 작고, 캐시 파일 관리가 생긴다.
- **GOTCHA**: `--ignoreConfig` 로 TS5112 를 피하면 프로젝트 전체 타입 검사라는 목적을 잃는다.
- **출처**
  - https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html
  - https://github.com/lint-staged/lint-staged/blob/v17.6.0/README.md#how-can-i-resolve-typescript-tsc-ignoring-tsconfigjson-when-lint-staged-runs-via-husky-hooks
  - https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-0.html#--incremental-with---noemit

---

## Q4. CI

### Q4-1 단계 위치

- **KEY_INSIGHT**
  - [사실] 같은 job 안의 step 은 기본 조건이 `success()` 라, 앞 step 이 실패하면 뒤 step 은 건너뛴다.
  - [사실] Vitest·Vite 는 빌드 의존성 때문에 build 뒤에 lint·typecheck 를 둔다. 이 저장소의 lint·tsc 는 빌드 산출물이 필요 없다.
- **APPLIES_TO**
  - [권장] 기존 `- run: pnpm run X` 형식(이름 없음)을 유지한다. 계약 테스트가 이 형식으로 run 목록을 뽑는다(`ciPipeline.contract.test.ts:61`).
  - 순서는 두 안 중 고른다(U2).
    - **A. 훅과 같은 순서(거버넌스 권장)**: `install --frozen-lockfile → typecheck → lint → format:check → test:coverage → build`. 훅과 CI 의 게이트 목록·순서를 같게 두는 규칙이 하나로 서고, sas-devc 순서와도 맞는다.
    - **B. 기존 format:check 를 맨 앞에 유지(Codex 조사 권장)**: `install → format:check → typecheck → lint → test:coverage → build`. 기존 순서를 덜 바꾼다. 이 안을 고르면 훅도 같은 순서로 맞춘다.
  - 비용 차이는 몇 초다.
- **GOTCHA**: 단계를 다른 job 으로 나누면 YAML 순서만으로 선후가 생기지 않는다. 이 권장은 기존 `verify` job 에 step 을 더하는 것을 전제로 한다.
- **출처**
  - https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions
  - https://github.com/vitest-dev/vitest/blob/main/.github/workflows/ci.yml
  - https://github.com/vitejs/vite/blob/main/.github/workflows/ci.yml

### Q4-2 `--max-warnings 0`

- [사실] Q1-5 와 같다. CI 의 `lint` 스크립트에 포함되므로 CI 에서 따로 붙이지 않는다.

### Q4-3 새 action 없이 GitHub 주석

- **KEY_INSIGHT**
  - [사실, 직접 확인] ci.yml 이 고정한 setup-node v7.0.0(SHA `820762786026…`)의 `src/main.ts` 는 `##[add-matcher]` 로 `tsc.json`, `eslint-stylish.json`, `eslint-compact.json` 세 matcher 를 등록한다. 같은 job 에서 setup-node 뒤에 도는 tsc 출력과 ESLint stylish 출력은 패턴에 맞으면 주석이 된다.
  - [사실] ESLint 10 의 내장 formatter 는 `stylish`(기본), `html`, `json`, `json-with-metadata` 넷이다. `compact`·`unix` 등은 9.0 에서 이미 제거됐다. 기본 stylish 를 그대로 쓰면 된다.
  - [사실] 그 밖의 수단은 워크플로 명령 `::error file=…,line=…::` 이다. 주석 출력과 프로세스 실패는 별개다.
- **APPLIES_TO** [권장]
  - 새 action·formatter 패키지를 들이지 않는다. `pnpm run lint`·`pnpm run typecheck` 를 그대로 돌린다.
  - 게이트의 성공·실패는 종료 코드로 판정한다. 주석은 보조다.
- **GOTCHA** [미검증]
  - stylish 는 절대 경로를 찍는다. 색상 코드·절대 경로가 matcher 와 주석의 파일 연결에 어떻게 작용하는지는 첫 CI 실행에서 확인한다.
  - tsc 는 TTY 가 아니면 pretty 출력을 끄므로(TS 2.9+) CI 에서 `--pretty false` 가 필수는 아니다. 출력이 들쭉날쭉하면 그때 붙인다.
  - 위치 정보가 없는 진단(설정 오류 등)은 로그로만 남는다. 주석 개수에도 상한이 있다.
- **출처**
  - https://github.com/actions/setup-node/blob/v7.0.0/src/main.ts
  - https://github.com/actions/setup-node/blob/v7/.github/eslint-stylish.json
  - https://github.com/actions/setup-node/blob/v7/.github/tsc.json
  - https://eslint.org/docs/latest/use/formatters/#built-in-formatter-options
  - https://eslint.org/docs/latest/use/migrate-to-9.0.0#removed-multiple-formatters
  - https://github.com/actions/toolkit/blob/main/docs/problem-matchers.md
  - https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#setting-an-error-message
  - https://www.typescriptlang.org/docs/handbook/release-notes/typescript-2-9.html#--pretty-output-by-default

### Q4-4 버전 호환

- [사실] 이 조합은 선언된 지원 범위 안이다.
  - ESLint 10.13.0: Node `^20.19.0 || ^22.13.0 || >=24`
  - typescript-eslint 8.72.0: ESLint peer `^8.57.0 || ^9.0.0 || ^10.0.0`, TypeScript peer `>=4.8.4 <6.1.0`
  - 따라서 TS 6.0.3 은 들어가고, TS 6.1 로 올리면 typescript-eslint 도 함께 올려야 한다.
- 출처: https://github.com/eslint/eslint/blob/v10.13.0/package.json , https://github.com/typescript-eslint/typescript-eslint/blob/v8.72.0/packages/typescript-eslint/package.json , https://typescript-eslint.io/users/dependency-versions/

---

## Q5. package.json scripts 이름

- **KEY_INSIGHT**
  - [사실] ESLint·typescript-eslint·TypeScript 공식 문서는 CLI 사용법(`eslint .`, `tsc --noEmit`)만 정의하고, script 이름은 정하지 않는다.
  - [사실] 유지보수 저장소의 실제 이름은 다음과 같다.
    - typescript-eslint 8.72.0: `lint`, `lint-fix`, `typecheck`
    - Vitest 4.0.0: `lint`, `lint:fix`, `typecheck`
    - Vite 7.2.2: `lint`, `typecheck`, 훅에서 `pnpm exec lint-staged`
  - [사실] `type-check`(create-vue), `check-types`(Turborepo 예제)도 쓰인다. 유일한 표준은 없지만 `lint`·`typecheck` 가 가장 흔하다.
  - [사실] sas-devc 는 `lint`, `lint:fix`, `lint:staged`, `lint:staged:check`, `format:staged`, `typecheck` 를 쓴다. 이 저장소는 콜론 네임스페이스(`test:coverage`, `format:check`)를 쓰고, 예외는 `build-dev` 하나다.
- **APPLIES_TO** [권장, sas-devc 와 통일]

  | 이름                | 내용                                                                                |
  | ------------------- | ----------------------------------------------------------------------------------- |
  | `typecheck`         | `tsc --noEmit`                                                                      |
  | `lint`              | `eslint . --max-warnings=0` (타입 인식, `eslint.config.ts` 자동 탐색)               |
  | `lint:fix`          | `eslint . --fix --max-warnings=0`                                                   |
  | `lint:staged`       | `eslint --config eslint.untyped.config.ts --fix --max-warnings=0 --no-warn-ignored` |
  | `lint:staged:check` | `eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored`       |
  | `format:staged`     | `prettier --write --ignore-unknown`                                                 |
  - 비타입 설정 스크립트는 수단(`lint:untyped`)이 아니라 쓰는 시점(`lint:staged*`)으로 이름 짓는다.
  - `typecheck:node`, `lint:strict`, 중계용 `check` 스크립트는 쓰는 곳이 없어 만들지 않는다.

- **GOTCHA**
  - `lint:staged*` 에는 `.` 을 넣지 않는다. 넣으면 staged 파일만이 아니라 전체를 검사하고, 17.6.0 의 부수 stage(Q1-4)도 생길 수 있다.
  - `lint:staged`(스크립트)와 `lint-staged`(도구 이름)는 헷갈리기 쉽다. sas-devc 와 같은 이름을 유지하는 대가로 받아들인다.
- **출처**
  - https://eslint.org/docs/latest/use/getting-started
  - https://typescript-eslint.io/getting-started/#step-3-running-eslint
  - https://www.typescriptlang.org/docs/handbook/compiler-options.html
  - https://github.com/typescript-eslint/typescript-eslint/blob/v8.72.0/package.json
  - https://github.com/vitest-dev/vitest/blob/v4.0.0/package.json
  - https://github.com/vitejs/vite/blob/v7.2.2/package.json
  - https://pnpm.io/cli/run

---

## Q6. 이 저장소 컨벤션과 표준·관행이 어긋나는 지점

### Q6-1 계약 테스트 갱신 (사실·권장)

테스트마다 vitest 설정 소속이 다르다.

- `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`, `ciPipeline.contract.test.ts` 는 `vitest.harness.config.ts` 소속이다. `test:harness` 로 수동 실행하고, 훅·CI 가 자동으로 돌리지 않는다.
- `scripts/__tests__/hooks.prePush.test.ts` 는 `vitest.config.ts` 소속이다. `test`·`test:coverage` 로 pre-push 와 CI 에서 자동 실행된다.

| 테스트                                                 | 지금 단언                                                                                                  | 바꿀 것                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gitHooks.contract.test.ts:24-32`                      | pre-commit 명령 = `['node scripts/checkDocIds.ts']`, pre-push 의 pnpm/node 줄 = `['pnpm run test \|\| {']` | 정확 일치 목록을 새 순서로 바꾼다. 순서가 계약이므로 정확 일치 방식을 유지한다. 구조 단언도 더한다: 게이트 줄마다 `\|\| {` 로 끝나고 블록 안에 `[wiki] <hook>:` 메시지와 `exit 1` 이 있다                                                                                       |
| `gitHooks.contract.test.ts:40-79` (실제 pre-push 실행) | 가짜 pnpm 이 모든 호출에 같은 종료 코드를 돌려주고, trace 는 `['run test', foreign]`                       | 게이트마다 하나씩 실패시키는 `it.each` 로 바꾼다. 실패한 게이트까지만 trace 에 남고, 그 게이트 메시지가 나오고, 종료 코드가 0 이 아니어야 한다. 모두 성공하는 경우도 하나 둔다. git 환경 격리 단언은 모든 호출에 유지한다                                                       |
| 같은 파일(신규)                                        | 없음                                                                                                       | `pkg['lint-staged']` 를 `toEqual` 로 고정한다. `lint:staged*` 는 `--config eslint.untyped.config.ts` 를 담고 `lint` 는 담지 않는다고 단언해, 커밋은 비타입·push 는 타입 인식이라는 의미를 고정한다                                                                              |
| `ciPipeline.contract.test.ts:59-68`                    | run 목록 정확 일치                                                                                         | 새 목록으로 바꾼다. 9행 헤더 주석과 60행 테스트 제목도 고친다                                                                                                                                                                                                                   |
| `scripts/__tests__/hooks.prePush.test.ts:53`           | 가짜 pnpm: `run test` 가 아니면 `exit 2`                                                                   | **필수.** `run test` 는 실제 가드로 넘기고, 나머지 `run <name>` 은 `exit 0`, 그 밖은 `exit 2` 로 바꾼다. 이 테스트의 목적은 문서 집행이라 다른 게이트는 대상이 아니다. 실제 tsc·eslint 를 fixture 에서 돌리면 push 3회 × 약 30초가 늘고, fixture 에 tsconfig·eslint 설정도 없다 |
| `testSelection.contract.test.ts:44-87`                 | 훅·CI 가 `test:harness` 를 부르지 않음                                                                     | 새 게이트는 `test:harness` 를 부르지 않으므로 그대로 통과한다(추론, 코드 읽기 기준)                                                                                                                                                                                             |

- 실제 lint-staged 를 임시 저장소에서 도는 상시 테스트는 두지 않는다. 비용이 크기 때문이다. sas-devc 처럼 구현 뒤 한 번 수동으로 검증하고, Linux 복사본에서 한다.
- 문서 갱신 대상(사실): `README.md:59`(훅 설명), `:869`("아직 git 훅·CI 게이트에는 연결하지 않았다"), `:877-883`, `:901`, `:907`.
- "pre-commit(lint-staged)가 import-x/no-unresolved 로 막는다" 고 적은 주석 세 곳(`scripts/__tests__/build.payloads.test.ts:26-28`, `build.vault.test.ts:35`, `scripts/lib/__tests__/ignore.test.ts:7`)은 배선 뒤에야 사실이 된다. 비타입 설정에서도 이 규칙이 error 인 것은 `--print-config` 로 확인했다(거버넌스 실측).

### Q6-2 충돌 지점 목록

| #   | 지점                       | 이 저장소                                              | 표준·sas-devc                            | 권장                                                                                                                                         |
| --- | -------------------------- | ------------------------------------------------------ | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | lint-staged 설정 위치      | 도구 설정을 루트 개별 파일(`.prettierrc.json` 등)로 둠 | sas-devc·README 기본형은 package.json 키 | package.json 키(U1). 이 저장소의 eslint·vitest·tsconfig 는 원래 package.json 에 둘 수 없는 설정이라, 파일 배치가 저장소 고유의 결정은 아니다 |
| C2  | pre-push 실패 형식         | 게이트별 `\|\| { echo; exit 1; }`                      | sas-devc `&&` 체인                       | 이 저장소 형식(POSIX `set -e` 근거). sas-devc 쪽도 맞출지는 후속 과제                                                                        |
| C3  | 게이트 호출                | `pnpm run`                                             | husky 9 는 바이너리 직접 호출 가능       | push 게이트는 `pnpm run`, 훅의 lint-staged 는 `pnpm exec`                                                                                    |
| C4  | lint-staged glob           | —                                                      | sas-devc 는 `{src,harness}/**` 경로 한정 | basename glob 과 도구별 ignore(README)                                                                                                       |
| C5  | 메시지 접두                | `[wiki] <hook>:`                                       | sas-devc 없음                            | 이 저장소 형식을 모든 게이트로 넓힌다                                                                                                        |
| C6  | `build-dev` 하이픈         | 유일한 비콜론 이름                                     | 콜론 네임스페이스                        | 이번 phase 밖. 후속 과제(U7)                                                                                                                 |
| C7  | pnpm `verifyDepsBeforeRun` | 기본값(install)                                        | sas-devc 도 기본값                       | U5                                                                                                                                           |

---

## 권장 구성 요약

### pre-commit (`.husky/pre-commit`)

```sh
node scripts/checkDocIds.ts || {
  echo '[wiki] pre-commit: 문서 ID 검사가 실패해 commit을 멈췄습니다. 위 사유를 고친 뒤 다시 commit하세요.' >&2
  exit 1
}

pnpm exec lint-staged --concurrent false || {
  echo '[wiki] pre-commit: lint-staged(비타입 lint·포맷)가 실패해 commit을 멈췄습니다. 위 사유를 고친 뒤 다시 commit하세요.' >&2
  exit 1
}
```

- 순서: checkDocIds(빠르고 기존 게이트, wiki 파일만 다룸) → lint-staged(코드·기타 파일). 두 단계가 고치는 파일은 겹치지 않는다.
- checkDocIds 줄에도 블록을 붙일지는 U3 이다.

`package.json` 의 `"lint-staged"`:

```json
{
  "*.{js,mjs,ts}": ["pnpm run lint:staged", "pnpm run format:staged", "pnpm run lint:staged:check"],
  "!(*.{js,mjs,ts})": ["pnpm run format:staged"]
}
```

### pre-push (`.husky/pre-push`)

```sh
# (기존) git local env 해제 블록 그대로

pnpm run typecheck || { echo '[wiki] pre-push: 타입 검사(typecheck)가 실패해 push를 멈췄습니다. …' >&2; exit 1; }
pnpm run lint || { echo '[wiki] pre-push: 타입 인식 lint가 실패해 push를 멈췄습니다. …' >&2; exit 1; }
pnpm run format:check || { echo '[wiki] pre-push: 포맷 검사(format:check)가 실패해 push를 멈췄습니다. …' >&2; exit 1; }
pnpm run test || {
  echo '[wiki] pre-push: 기능·문서 test가 실패해 push를 멈췄습니다. 위 사유를 고친 뒤 다시 push하세요.' >&2
  exit 1
}
```

- 캐시는 쓰지 않는다. `test:harness` 는 지금 결정대로 넣지 않는다.

### CI (`.github/workflows/ci.yml`, 안 A 기준)

```yaml
- run: pnpm install --frozen-lockfile
- run: pnpm run typecheck
- run: pnpm run lint
- run: pnpm run format:check
- run: pnpm run test:coverage
- run: pnpm run build
```

- 안 B 를 고르면 `format:check` 를 install 바로 뒤로 옮기고, 훅도 같은 순서로 맞춘다.
- 새 action 은 없다. setup-node v7 의 matcher 로 주석이 달린다.

### scripts

```json
"typecheck": "tsc --noEmit",
"lint": "eslint . --max-warnings=0",
"lint:fix": "eslint . --fix --max-warnings=0",
"lint:staged": "eslint --config eslint.untyped.config.ts --fix --max-warnings=0 --no-warn-ignored",
"lint:staged:check": "eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored",
"format:staged": "prettier --write --ignore-unknown"
```

### 함께 바꿀 것

- 계약 테스트 3개(Q6-1 표). 이 가운데 `hooks.prePush.test.ts` 는 자동 실행되므로 반드시 고친다.
- README 훅·게이트 서술.

### 구현 뒤 수동 검증 (Linux 복사본)

- 부분 스테이징 파일 커밋
- 무시 대상 파일만 staged 된 커밋
- 문서만 커밋
- 게이트별 실패 시 메시지와 차단
- 첫 CI 실행에서 주석 표시 확인

---

## 미결·사용자 판단 필요

- **U1 lint-staged 설정 위치**
  - A `package.json` 키(권장): sas-devc·README 기본형이고, 새 파일·lint·tsconfig 영향이 없다.
  - B `.lintstagedrc.json`: `.prettierrc.json` 과 같은 배치지만 sas-devc 와 갈린다.
  - C `lint-staged.config.ts`: filename-case 예외와 tsconfig 확장이 필요해 비권장이다.
- **U2 CI·훅의 게이트 순서**
  - A `typecheck → lint → format:check → test` 로 훅·CI·sas-devc 를 통일(거버넌스 권장).
  - B format:check 맨 앞 유지(Codex 조사 권장, 기존 CI 변경 최소).
  - 비용 차이는 몇 초다. 어느 쪽이든 훅과 CI 를 같은 순서로 둔다.
- **U3 checkDocIds 줄에도 실패 블록을 붙일지**
  - 붙이면(권장) 모든 게이트가 같은 형식이 되지만, 계약 테스트의 정확 일치 목록이 바뀐다.
  - 붙이지 않아도 `sh -e` 로 차단은 되고, husky 기본 메시지만 나온다.
- **U4 lint-staged 의 ESLint 재검사(3단계째)를 둘지**
  - 둔다(권장): sas-devc 와 같고, 포맷 뒤 lint 위반을 커밋 시점에 보증한다. 비용은 수 초다.
  - 뺀다: eslint-config-prettier 로 충돌 규칙이 꺼져 있어 대체로 불필요하다는 판단이다(공식 문서가 직접 권장·금지하지는 않음).
- **U5 pnpm `verifyDepsBeforeRun`**
  - 기본(install) 유지: 지금 상태이고 sas-devc 도 같다. 훅이 의존성을 자동 설치·`prepare` 재실행할 수 있다(실측).
  - `pnpm-workspace.yaml` 에 `error`/`warn` 명시: 훅이 조용히 설치하지 않고 실패하거나 경고만 낸다.
  - 정한다면 sas-devc 와 함께 맞추는 것이 통일 원칙에 맞다. 이 phase 에서 할지 별도로 할지도 정해야 한다.
- **U6 `/workspace`(Windows 마운트) 위 pre-push 시간**: test 가 이미 6분 이상이고 타임아웃이 난다. 게이트 추가분(약 45초+)은 그에 비해 작지만, 마운트 위 push 운영 방식(Linux 복사본에서 push 등)을 문서로 안내할지 정해야 한다.
- **U7 `build-dev` → `build:dev` 통일**: 이번 phase 밖이다. 참조처는 `README.md:22,65`, `cursor.cli.contract.test.ts:457`, `summary.artifactSet.test.ts:217`, `testSelection.contract.test.ts:70`, `artifactKeys.ts:67` 이다. 외부 소비자 사용 여부는 확인하지 못했다.
- **U8 Windows 호스트 안내**: 의존성 없는 호스트 커밋은 지금도 `uuid` 때문에 실패한다. "훅은 컨테이너에서" 라는 전제를 README 에 적을지 정해야 한다.

## 신뢰도와 남은 불확실성

- **높음**: lint-staged 17.6.0 플래그·변경점(태그 README·CHANGELOG 직접 확인), setup-node v7.0.0 matcher 등록(고정 SHA 소스 직접 확인), 타입 인식 lint 의 `--cache` 비권장(ESLint·typescript-eslint 두 공식 문서와 이슈), TS 6 TS5112(릴리스 노트와 lint-staged FAQ).
- **중간**: 순서 관행(저장소마다 다름, 측정치 기반 권장), pnpm `verifyDepsBeforeRun` 의 Windows 호스트 동작(문서와 컨테이너 실측뿐, 호스트 미검증).
- **미검증**: GitHub 주석의 실제 표시(절대 경로·색상), `git commit <경로>`(임시 인덱스)에서의 lint-staged 동작, Windows 호스트 훅 실행, 게이트 추가 후 실제 pre-push 소요 시간.
- **측정 전제**: 거버넌스 위임이 node_modules 를 락파일에 맞춰 재설치시켰다. 그 전에 잰 ESLint·tsc 시간은 어긋난 상태에서 나왔을 수 있다.

## 후속 과제 (이번 phase 밖)

- 타입 인식 lint 30~34초 대 tsc 5초 차이의 원인 진단(typescript-eslint 성능 문서 기준).
- sas-devc pre-push 의 `&&` 체인을 게이트별 블록으로 바꿀지 sas-devc 쪽에서 판단(C2).
- `build-dev` 이름 통일(U7), `verifyDepsBeforeRun` 정렬(U5).
