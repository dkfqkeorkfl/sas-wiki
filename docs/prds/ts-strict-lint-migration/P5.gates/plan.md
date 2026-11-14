# Plan: Phase 5 gates — Prettier·ESLint·tsc·테스트 자동 강제

## Summary

커밋 훅은 lint-staged 로 스테이징 파일에 비타입 ESLint 와 Prettier 를 적용하고, 푸시 훅은 타입 검사·타입 인식 린트·포맷 검사·테스트를 차례로 돌린다. CI 는 같은 검사를 이름 붙인 단계로 돌린다. 훅 모양은 sas-devc, CI 모양은 sas-memo 를 따른다(사용자 결정 2026-11-14). 저장소가 Windows 드라이브를 건너 연결된 곳(WSL 9p, 파일시스템 종류 `v9fs`)에 있으면 푸시 훅이 push 대상 커밋을 Linux 임시 폴더에 받아 같은 검사를 돌린다.

## User Story

As a 이 저장소에 커밋·푸시하는 개발자(사람·에이전트),
I want 형식·린트·타입·테스트 위반이 커밋·푸시·PR 단계에서 자동으로 막히기를,
So that 위반이 main 에 들어가지 않고, 느린 Windows 마운트에서도 푸시 검사가 시간 초과 없이 끝난다.

## Problem → Solution

- 지금: pre-commit 은 문서 id 검사만, pre-push 는 `pnpm run test` 만, CI 는 포맷·테스트·빌드만 돈다. ESLint·tsc 는 어디서도 강제되지 않는다. 컨테이너의 `/workspace`(v9fs)에서 push 하면 테스트가 약 410초 걸리고 3~6건이 시간 초과로 실패해 push 가 막힐 수 있다.
- 바뀐 뒤: pre-commit = 문서 id 검사 → lint-staged(비타입 ESLint 자동 수정 → Prettier → 비타입 ESLint 재검사). pre-push = typecheck → lint → format:check → test(sas-devc 순서). CI = install → format:check → lint → typecheck → test:coverage → build → prod 산출물 검증(sas-memo 순서, 단계 이름 부여). v9fs 위에서는 푸시 검사가 Linux 임시 클론에서 돈다.

## Metadata

- **Complexity**: Medium
- **Source PRD**: `docs/prds/ts-strict-lint-migration/prd.md`
- **PRD Phase**: 5 gates
- **Estimated Files**: 약 10(CREATE 2, UPDATE 8)

---

## UX Design

### Before

```
git commit → checkDocIds
git push   → (env 해제) pnpm run test            # /workspace 에서 약 410초, 시간 초과로 막힐 수 있음
CI         → install → format:check → test:coverage → build → prod 검증
```

### After

```
git commit → checkDocIds → lint-staged
             ├ *.{js,mjs,ts}:     lint:staged(--fix) → format:staged → lint:staged:check
             └ !(*.{js,mjs,ts}):  format:staged
git push   → (env 해제)
             ├ 저장소가 v9fs 위:  node scripts/prePushSandbox.ts → 임시 클론에서 아래 체인
             └ 그 밖:             typecheck → lint → format:check → test
CI (verify) → Install → Format check → Lint → Typecheck → Test + coverage → Build → Verify/Store prod pair
```

### Interaction Changes

| Touchpoint                              | Before                | After                                                 | Notes                                                                                   |
| --------------------------------------- | --------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `git commit`                            | 문서 id 만            | + 스테이징 파일 ESLint 자동 수정·Prettier 정리·재검사 | 고친 내용은 lint-staged 가 다시 stage 한다                                              |
| `git push`(Linux·Windows 호스트 디스크) | test 만               | typecheck → lint → format:check → test                | 하나라도 실패하면 멈추고 `[wiki] pre-push:` 안내                                        |
| `git push`(v9fs 위)                     | 제자리 test, 약 410초 | push 대상 커밋을 임시 클론에서 검사                   | 처음 한 번은 클론 비용이 든다. 작업 트리의 미커밋 변경은 검사 대상이 아니다             |
| CI                                      | 이름 없는 4단계       | 이름 있는 단계, lint·typecheck 추가                   | setup-node v7 의 problem matcher 로 tsc·ESLint 오류가 주석으로 달린다(표시 여부 미검증) |

---

## Mandatory Reading

| Priority | File                                                                       | Lines               | Why                                                                                       |
| -------- | -------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| P0       | `.husky/pre-commit`, `.husky/pre-push`                                     | all                 | 바꿀 훅                                                                                   |
| P0       | `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`               | all                 | 훅 명령 목록 정확 일치 단언(test:harness 소속)                                            |
| P0       | `scripts/__tests__/hooks.prePush.test.ts`                                  | 1-120               | 실제 pre-push 를 임시 저장소에서 돌림. 가짜 `pnpm` 이 `run test` 외 호출에 `exit 2`(53행) |
| P0       | `harness/wiki-documents/__tests__/ciPipeline.contract.test.ts`             | all                 | CI `- run:` 목록 정확 일치·SHA 고정·HUSKY 단언                                            |
| P0       | `.github/workflows/ci.yml`                                                 | all                 | 바꿀 CI                                                                                   |
| P0       | `package.json`                                                             | scripts             | 스크립트 추가·lint-staged 키                                                              |
| P1       | `eslint.untyped.config.ts`                                                 | all                 | 커밋 단계 설정(비타입 파생)                                                               |
| P1       | `README.md`                                                                | 19, 51, 59, 873-925 | 「git 훅과 CI」 절과 저장소 구조 설명                                                     |
| P1       | `/workspace/sas-devc/package.json`, `/workspace/sas-devc/.husky/*`         | scripts·lint-staged | 훅 모범(읽기만)                                                                           |
| P1       | sas-memo `.github/workflows/ci.yml`(GitHub `dkfqkeorkfl/sas-memo`, 비공개) | verify job          | CI 모범: 이름 붙인 단계, 정적 검사 → 테스트 → 빌드 순서                                   |
| P2       | `scripts/checkDocIds.ts`                                                   | 1-40                | `scripts/` 의 훅 도구 선례(CLI 진입 가드, 주석 어조)                                      |
| P2       | `docs/prds/ts-strict-lint-migration/P5.gates/research.md`                  | all                 | 근거                                                                                      |

## External Documentation

| Topic               | Source                                                      | Key Takeaway                                                                                                   |
| ------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| lint-staged 17.6.0  | github.com/lint-staged/lint-staged v17.6.0 README·CHANGELOG | 배열은 순차, glob 은 겹치지 않게, `--concurrent false`, 17.6.0 은 작업이 고친 tracked 파일을 모두 stage(#1854) |
| ESLint CLI          | eslint.org/docs/latest/use/command-line-interface           | `--max-warnings 0`, `--no-warn-ignored`, 종료 코드 1/2                                                         |
| 타입 인식 린트 캐시 | ESLint `--cache` 문서, typescript-eslint FAQ                | 타입 인식 규칙에는 `--cache` 를 쓰지 않는다                                                                    |
| TS 6                | TypeScript 6.0 릴리스 노트                                  | tsconfig 가 있을 때 파일 인자를 주면 TS5112. tsc 는 lint-staged 에 넣지 않는다                                 |
| husky 9.1.7         | github.com/typicode/husky                                   | `sh -e` 로 훅 실행, `node_modules/.bin` PATH 보강, 옛 머리줄 deprecated                                        |
| pnpm 11             | pnpm.io/settings `verifyDepsBeforeRun`                      | 기본 `install` — `pnpm run` 전에 의존성 자동 설치가 일어날 수 있다                                             |
| setup-node v7.0.0   | actions/setup-node 고정 SHA 소스                            | `tsc`·`eslint-stylish` problem matcher 등록                                                                    |
| POSIX `set -e`      | pubs.opengroup.org XCU 2.8.1                                | AND-OR 목록 중간의 실패는 `-e` 가 무시한다                                                                     |

---

## Patterns to Mirror

### NAMING_CONVENTION — 스크립트 이름(sas-devc)

// SOURCE: sas-devc/package.json scripts

```json
"format:staged": "prettier --write --ignore-unknown",
"lint:staged": "eslint --fix --max-warnings=0 --no-warn-ignored",
"lint:staged:check": "eslint --max-warnings=0 --no-warn-ignored",
"typecheck": "pnpm run typecheck:node",
"typecheck:node": "pnpm run build:harness && tsc --noEmit -p tsconfig.json"
```

이 저장소에는 `build:harness` 가 없으므로 `typecheck` 는 `tsc --noEmit -p tsconfig.json` 한 줄이다.

### HOOK_SHAPE — sas-devc pre-push

// SOURCE: sas-devc/.husky/pre-push

```sh
pre_push_git_env_names=$(git rev-parse --local-env-vars) || exit 1
for pre_push_git_env_name in $pre_push_git_env_names; do
  unset "$pre_push_git_env_name" || exit 1
done
unset pre_push_git_env_names pre_push_git_env_name

pnpm run typecheck \
  && pnpm run lint:strict \
  && pnpm run format:check \
  ...
  && pnpm run test:strict
```

### ERROR_HANDLING — 이 저장소의 훅 실패 안내

// SOURCE: .husky/pre-push:6-9

```sh
pnpm run test || {
  echo '[wiki] pre-push: 기능·문서 test가 실패해 push를 멈췄습니다. 위 사유를 고친 뒤 다시 push하세요.' >&2
  exit 1
}
```

### CI_STEP — sas-memo 의 이름 붙인 단계

// SOURCE: sas-memo .github/workflows/ci.yml (verify job)

```yaml
- name: Format check (prettier)
  run: pnpm run format:check

- name: Lint
  run: pnpm run lint:strict

- name: Typecheck
  run: pnpm run typecheck
```

### CLI_SCRIPT — scripts/ 의 훅 도구

// SOURCE: scripts/checkDocIds.ts:1-10

```ts
#!/usr/bin/env node
// 커밋 직전 훅 — 이번 커밋에 들어가는 위키 문서마다 문서 id 를 판단한다.
//
// 문서 id 는 한번 정해지면 바뀌면 안 되는 내부 키다. ...
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
```

CLI 진입 가드 `import.meta.url === pathToFileURL(process.argv[1]).href` 를 유지하고 `main` 을 export 해 테스트에서 부른다.

### TEST_STRUCTURE — 실제 훅을 임시 저장소에서 실행

// SOURCE: harness/wiki-documents/**tests**/gitHooks.contract.test.ts:39-81

```ts
const file = path.join(dir, 'pnpm')
writeFileSync(file, '#!/bin/sh\nset -eu\nprintf "%s\\n" "$*" >> "$WIKI_HOOK_TRACE"\n...exit "$WIKI_TEST_EXIT"\n')
chmodSync(file, 0o755)
const result = spawnSync('sh', ['-e', path.join(repoRoot, '.husky/pre-push')], {
  cwd: dir, encoding: 'utf8', timeout: 10_000,
  env: { ...process.env, PATH: dir + path.delimiter + String(process.env.PATH), ... },
})
```

PATH 앞에 가짜 실행 파일(`pnpm`, 필요하면 `stat`·`node`)을 두고 호출 기록을 단언한다.

---

## Files to Change

| File                                                                             | Action | Justification                                                                                                         |
| -------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------- |
| `package.json`                                                                   | UPDATE | scripts `typecheck`·`lint`·`lint:fix`·`lint:staged`·`lint:staged:check`·`format:staged` 추가, `"lint-staged"` 키 추가 |
| `.husky/pre-commit`                                                              | UPDATE | `pnpm exec lint-staged --concurrent false` 추가                                                                       |
| `.husky/pre-push`                                                                | UPDATE | sas-devc 형식 env 해제, v9fs 분기, 4게이트 체인                                                                       |
| `scripts/prePushSandbox.ts`                                                      | CREATE | v9fs 위에서 push 대상 커밋을 임시 클론에 받아 pre-push 를 다시 돌린다                                                 |
| `scripts/__tests__/prePushSandbox.test.ts`                                       | CREATE | 임시 클론 동기화·커밋 선택·종료 코드 전달                                                                             |
| `scripts/__tests__/hooks.prePush.test.ts`                                        | UPDATE | 가짜 `pnpm` 이 `run typecheck                                                                                         | lint | format:check` 를 통과시키도록, 게이트 순서·중단 단언 |
| `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`                     | UPDATE | 명령 목록·lint-staged 설정·scripts 정확 일치, v9fs 분기                                                               |
| `.github/workflows/ci.yml`                                                       | UPDATE | 단계 이름, Lint·Typecheck 추가, sas-memo 순서                                                                         |
| `harness/wiki-documents/__tests__/ciPipeline.contract.test.ts`                   | UPDATE | 이름 붙인 단계의 순서 정확 일치                                                                                       |
| `README.md`                                                                      | UPDATE | 「git 훅과 CI」 표·설명, 저장소 구조의 `.husky/`·`scripts/` 줄                                                        |
| `scripts/lib/sandbox.ts`                                                         | CREATE | 느린 마운트 판단(statfs v9fs), 임시 위치 이름, node_modules 링크 공용                                                 |
| `scripts/testSandbox.ts`                                                         | CREATE | v9fs 에서 작업 트리를 임시 사본에 맞춰 test 명령을 돌린다(Task 7)                                                     |
| `scripts/__tests__/testSandbox.test.ts`, `scripts/lib/__tests__/sandbox.test.ts` | CREATE | Task 7 테스트                                                                                                         |
| `harness/test-utils/vitestProbe.ts`                                              | UPDATE | `commandArgs` 가 `node scripts/testSandbox.ts` 앞머리를 허용                                                          |

## NOT Building

- knip, jscpd, 시크릿 검사(secretlint·gitleaks), R11 억제 원장 검사, sas-devc 공용 하네스와 저장소 검사 — 다음 PRD(사용자 결정 2026-11-13). 설치된 devDependencies(`knip`·`jscpd`·`secretlint`)는 그대로 둔다.
- pnpm `verifyDepsBeforeRun` 명시(research U5) — pnpm·Node 를 sas-devc 와 맞출 때 함께 정한다.
- pnpm·Node 버전의 sas-devc 통일 — 이 phase 에서 하지 않는다. 시점은 사용자와 정한다.
- sas-devc pre-push 의 `lint:harness:docs`·`knip`·`dup:report`·`secretlint` 게이트 — 공용 하네스·부가 검사로 다음 PRD 몫이다. 훅은 범위 안 게이트(typecheck·lint·format:check·test)만 sas-devc 순서로 둔다.
- CI `Verify prod artifact pair` 의 인라인 스크립트를 `scripts/` 파일로 옮기는 일(PRD·toolchain 권장) — 옮기는 근거가 knip 의 import 추적이라 knip 과 함께 다음 PRD 에서 한다.
- PRD Success signal 의 판정표 가드(`rule-decisions` 검사) 배선 — 수단이 공용 하네스 CLI 라 다음 PRD 에서 한다.
- toolchain 의 선택안 `pnpm audit --prod` 주간 실행과 Node 24.12.0 하한 잡 — 단일 잡 원칙에 따라 넣지 않는다.
- `build-dev` → `build:dev` 이름 통일(research U7) — 범위 밖.
- sas-memo CI 의 action 태그 고정(`@v7`)은 따르지 않는다. 이 저장소는 40자 SHA 고정을 유지한다(계약 테스트가 단언하고 GitHub 보안 강화 가이드가 권하는 방식). concurrency·timeout·HUSKY 설정도 현행 유지.
- sas-memo 의 diff-cover·coverage 업로드·E2E·mutation 잡 — 이 저장소에 해당 도구·대상이 없다.
- `.devcontainer` 변경(저장소를 Docker 볼륨으로 옮기기 등) — 범위 밖.
- `test:harness` 의 훅·CI 편입 — 기존 결정(H3) 유지.
- Windows 호스트에서의 훅 실측 — Phase 6.
- harness 보호 복구 뒤 게이트 재확인 — Phase 6.

---

## Step-by-Step Tasks

### Task 1: scripts 와 lint-staged, pre-commit

- **ACTION**: `package.json` 에 스크립트와 lint-staged 설정을 넣고 `.husky/pre-commit` 에 lint-staged 를 잇는다.
- **IMPLEMENT**:
  - scripts(기존 키 순서 뒤에 추가, 값은 정확히):
    - `"typecheck": "tsc --noEmit -p tsconfig.json"`
    - `"lint": "eslint . --max-warnings=0"`
    - `"lint:fix": "eslint . --fix --max-warnings=0"`
    - `"lint:staged": "eslint --config eslint.untyped.config.ts --fix --max-warnings=0 --no-warn-ignored"`
    - `"lint:staged:check": "eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored"`
    - `"format:staged": "prettier --write --ignore-unknown"`
  - lint-staged(`package.json` 최상위 키):
    ```json
    "lint-staged": {
      "*.{js,mjs,ts}": ["pnpm run lint:staged", "pnpm run format:staged", "pnpm run lint:staged:check"],
      "!(*.{js,mjs,ts})": ["pnpm run format:staged"]
    }
    ```
  - `.husky/pre-commit`:
    ```sh
    node scripts/checkDocIds.ts
    pnpm exec lint-staged --concurrent false
    ```
  - `gitHooks.contract.test.ts`: pre-commit 명령 목록을 위 두 줄로, scripts 6개와 lint-staged 설정의 정확 일치 단언을 더한다. 작업 명령이 모두 `pnpm run <script>` 형태이고 `.`·디렉터리 인자가 없음을 단언한다(17.6.0 #1854 의 부수 stage 방지).
- **MIRROR**: NAMING_CONVENTION, sas-devc lint-staged 3단계.
- **GOTCHA**:
  - glob 은 경로 없이 basename 으로 받는다. 제외는 ESLint `globalIgnores` 와 `.prettierignore` 가 맡는다(`--no-warn-ignored`, `--ignore-unknown` 이 무시 대상 경고·오류를 막는다). sas-devc 의 `{src,harness}/**` 한정을 옮기면 `scripts/`·루트 설정이 빠진다.
  - lint-staged 명령 문자열은 셸을 거치지 않는다. `&&`·파이프를 쓰지 않는다.
  - `eslint.config.ts`·`eslint.untyped.config.ts` 는 수정하지 않는다(전역 config-protection 훅 대상, 이번 phase 에 바꿀 필요 없음).
  - `--concurrent false` 는 sas-devc 와 같다. glob 이 겹치지 않아도 둔다.
- **VALIDATE**: Linux 복사본에서 `pnpm run typecheck`, `pnpm run lint`, `gitHooks.contract.test.ts`(수동 하네스 설정으로 이 파일만). 임시 클론에서 고의 위반 커밋(Task 5)으로 lint-staged 동작 확인.

### Task 2: pre-push 게이트 체인

- **ACTION**: `.husky/pre-push` 를 sas-devc 형식으로 바꾸고 4게이트를 잇는다.
- **IMPLEMENT**:
  ```sh
  # 임시 Git 저장소를 쓰는 테스트에 현재 저장소의 Git 환경을 넘기지 않는다.
  pre_push_git_env_names=$(git rev-parse --local-env-vars) || exit 1
  for pre_push_git_env_name in $pre_push_git_env_names; do
    unset "$pre_push_git_env_name" || exit 1
  done
  unset pre_push_git_env_names pre_push_git_env_name

  # (Task 3 의 v9fs 분기가 여기 들어간다)

  # 타입 → 린트 → 포맷 → 기능·문서 test 순으로 검사한다. 검사 장치 회귀(test:harness)는 개발 시 수동 실행한다.
  {
    pnpm run typecheck \
      && pnpm run lint \
      && pnpm run format:check \
      && pnpm run test
  } || {
    echo '[wiki] pre-push: 타입·린트·포맷·test 검사가 실패해 push를 멈췄습니다. 위 사유를 고친 뒤 다시 push하세요.' >&2
    exit 1
  }
  ```
  - 체인은 sas-devc 와 같은 `&&` 순서다. 이 저장소의 실패 안내 블록은 체인 전체를 감싸 유지한다. 체인을 `{ }` 로 묶어 `|| { }` 의 왼쪽에 두므로 `set -e` 의 AND-OR 예외와 무관하게 실패가 전달된다.
  - `hooks.prePush.test.ts` 53행의 가짜 `pnpm`: `run typecheck|lint|format:check` 는 `exit 0`, `run test` 는 기존대로 fixture 가드를 실행, 그 밖은 `exit 2`.
  - `gitHooks.contract.test.ts`: pnpm 명령 줄 목록을 4개로, 실행 순서 추적 단언을 `['run typecheck','run lint','run format:check','run test', foreign]` 꼴로 바꾼다. 앞 게이트가 실패하면 뒤 게이트가 불리지 않음(예: typecheck 실패 시 추적이 `run typecheck` 하나)을 `it.each` 로 더한다. 실패 안내 문구 단언을 새 문구에 맞춘다.
- **MIRROR**: HOOK_SHAPE, ERROR_HANDLING, TEST_STRUCTURE.
- **GOTCHA**:
  - 타입 인식 lint 에 `--cache` 를 쓰지 않는다.
  - 가짜 `pnpm` 이 `run test` 외 호출에 `exit 2` 인 채로 두면 `hooks.prePush.test.ts` 가 깨지고, 이 테스트는 `pnpm run test` 소속이라 푸시·CI 가 모두 실패한다.
  - husky 는 훅을 `sh -e` 로 돈다. 새 줄은 POSIX sh 로 쓴다(Windows 호스트는 Git for Windows `sh`).
- **VALIDATE**: Linux 복사본에서 `hooks.prePush.test.ts` 와 `gitHooks.contract.test.ts` 실행. Task 5 에서 게이트별 고의 위반 push 가 해당 게이트에서 멈추는지 확인.

### Task 3: v9fs 위 푸시 검사를 임시 클론에서

- **ACTION**: 저장소가 v9fs(WSL 9p 로 연결된 Windows 드라이브) 위에 있을 때만 push 대상 커밋을 Linux 임시 폴더의 클론에서 검사한다.
- **IMPLEMENT**:
  - `.husky/pre-push` 의 env 해제 뒤:
    ```sh
    # 저장소가 Windows 드라이브를 WSL 9p 로 건너 연결된 곳(v9fs)이면 파일 I/O 가 수십 배 느려 test 가
    # 시간 초과로 실패한다. push 대상 커밋을 Linux 임시 폴더의 클론에 받아 이 훅을 그 안에서 다시 돈다.
    if [ "$(stat -f -c %T . 2>/dev/null)" = v9fs ]; then
      node scripts/prePushSandbox.ts || {
        echo '[wiki] pre-push: 임시 클론의 검사가 실패해 push를 멈췄습니다. 위 사유를 고친 뒤 다시 push하세요.' >&2
        exit 1
      }
      exit 0
    fi
    ```
    판단이 안 되면(`stat` 실패, 다른 종류) 제자리 체인으로 간다.
  - `scripts/prePushSandbox.ts`(CLI 진입 가드 + export `main`·순수 도우미):
    1. stdin 의 pre-push 줄 `<local ref> <local sha> <remote ref> <remote sha>` 을 읽어, 삭제 push(`local sha` 가 0 40자)를 빼고 중복 없는 `local sha` 목록을 만든다. 없으면 0 으로 끝난다. 줄 형식이 틀리면 오류로 끝난다.
    2. 클론 위치: `path.join(os.tmpdir(), 'sas-wiki-push-' + <저장소 절대 경로 슬러그>)`(예: `/workspace` → `sas-wiki-push-workspace`. scripts 의 `node:crypto` 금지 가드 때문에 해시를 쓰지 않는다). 없으면 `git -c safe.directory=<repo> -c safe.directory=<repo 의 git 디렉터리> clone --quiet --no-checkout <repo> <dir>`.
    3. 커밋마다: `git -c safe.directory=<repo> -C <dir> fetch --quiet <repo> <sha>` → `checkout --quiet --force --detach <sha>` → `clean -fdxq -e node_modules`. `<dir>/node_modules` 가 `<repo>/node_modules` 를 가리키는 심볼릭 링크가 아니면 만든다.
    4. `<dir>` 에서 `sh -e .husky/pre-push` 를 stdin 없이 실행한다(클론은 v9fs 가 아니므로 제자리 체인으로 간다). 종료 코드가 0 이 아니면 그 코드로 끝난다.
    5. 진행 상황은 `[wiki] pre-push:` 접두사로 stderr 에 한 줄씩(클론 위치, 검사 커밋).
  - `scripts/__tests__/prePushSandbox.test.ts`: `tmpGitVault` 도우미로 원본 저장소를 만들고, 임시 `tmpdir` 을 주입해 (a) stdin 파싱(삭제 push 제외·중복 제거·형식 오류), (b) 처음 클론·재사용 시 fetch 만, (c) 클론 작업 트리가 push 커밋 내용과 같고 원본의 미커밋 변경이 섞이지 않음, (d) 클론의 `.husky/pre-push` 종료 코드 전달을 검사한다. 훅 실행은 테스트용 `.husky/pre-push` 를 원본 저장소 커밋에 넣어 대체한다.
  - `gitHooks.contract.test.ts`: PATH 에 `stat`(v9fs 출력)·`node`(호출 기록) 가짜를 두고 v9fs 일 때 `node scripts/prePushSandbox.ts` 만 불리고 pnpm 게이트가 불리지 않음, `stat` 이 다른 값이면 제자리 체인이 도는지 단언한다.
- **MIRROR**: CLI_SCRIPT, TEST_STRUCTURE.
- **IMPORTS**: `node:child_process`(`spawnSync`/`execFileSync`), `node:crypto`(`createHash`), `node:fs`, `node:os`(`tmpdir`), `node:path`, `node:url`. git 실행은 `scripts/lib/git.ts` 의 기존 러너를 재사용할 수 있으면 쓴다(`sonarjs/no-os-command-from-path` 예외는 `scripts/lib/git.ts` 에만 있다. 새 파일에서 `git`·`sh` 를 직접 띄우면 이 규칙에 걸리므로 기존 러너를 쓰거나, 규칙 예외가 필요하면 멈춰 보고한다).
- **GOTCHA**:
  - `/workspace` 는 소유자(uid 0)와 실행 사용자가 달라 `safe.directory` 없이 로컬 클론·fetch 가 거부될 수 있다. `*` 대신 원본 경로만 허용한다.
  - 클론의 `node_modules` 는 원본(컨테이너에선 named volume)을 링크한다. pnpm 11 `verifyDepsBeforeRun` 기본값(install) 때문에 push 커밋의 락파일이 설치 상태와 다르면 `pnpm run` 이 공유 `node_modules` 에 설치를 시도할 수 있다. 제자리 실행과 같은 동작이며, 측정 중 발생하면 보고한다.
  - 클론에서는 작업 트리의 미커밋 변경이 아니라 push 대상 커밋을 검사한다. 제자리 실행과 다르다는 점을 README 에 적는다.
  - 처음 클론은 `.git`(약 209MB)을 v9fs 에서 읽어 시간이 걸린다(미측정). Task 5 에서 처음·재사용 시간을 잰다.
  - 동시에 두 push 가 같은 클론을 쓰는 경우는 다루지 않는다(잠금 없음). 기록만 한다.
  - 테스트는 Linux `tmpdir`(overlayfs)에서 돌므로 v9fs 분기 자체는 가짜 `stat` 으로만 단언한다. 실제 v9fs 경로는 Task 5 에서 `/workspace` 로 확인한다.
- **VALIDATE**: Linux 복사본에서 `prePushSandbox.test.ts`, `hooks.prePush.test.ts`, `gitHooks.contract.test.ts`. `/workspace` 에서 로컬 bare 원격으로 실제 push(Task 5).

### Task 4: CI 를 sas-memo 형식으로

- **ACTION**: `verify` job 의 단계에 이름을 붙이고 Lint·Typecheck 를 더한다.
- **IMPLEMENT**:
  - 단계 순서와 이름(기존 SHA 고정·주석·`with` 는 유지):
    1. `Checkout`(actions/checkout, `fetch-depth: 0`)
    2. `Setup pnpm`
    3. `Setup Node.js`
    4. `Install dependencies` — `pnpm install --frozen-lockfile`
    5. `Format check (prettier)` — `pnpm run format:check`
    6. `Lint` — `pnpm run lint`
    7. `Typecheck` — `pnpm run typecheck`
    8. `Test + coverage` — `pnpm run test:coverage`
    9. `Build` — `pnpm run build`
    10. `Verify prod artifact pair`(기존)
    11. `Store prod artifact pair`(기존)
  - 단계 주석은 sas-memo 처럼 그 단계가 왜 거기 있는지 한두 줄로 적는다(예: Lint 는 타입 인식 설정, 캐시 없음).
  - `ciPipeline.contract.test.ts`: `- run:` 줄 추출을 「`- name:` 과 그 단계의 `run:`」 쌍 추출로 바꿔 위 1~9 의 이름·명령 순서를 정확 일치로 단언한다. 기존 SHA 고정·권한·HUSKY·concurrency·fetch-depth 단언은 유지하고, `uses:` 가 `- name:` 아래 줄로 내려가도 SHA 단언이 그대로 잡는지 확인한다(`lines.filter(line => line.startsWith('uses:'))` 가 이미 포함). fetch-depth 정규식은 `uses:` 다음 `with:` 를 전제하므로 단계 모양이 바뀌면 함께 맞춘다.
- **MIRROR**: CI_STEP.
- **GOTCHA**:
  - action 은 40자 SHA + `# vX.Y.Z` 주석 고정을 유지한다(sas-memo 의 태그 고정은 따르지 않음).
  - `timeout-minutes: 20` 은 유지한다(추가 단계는 Linux 러너에서 tsc 약 5초, 타입 인식 lint 약 30초).
  - README 「CI」 절의 단계 설명과 `ci.yml` 주석을 함께 맞춘다.
- **VALIDATE**: `ciPipeline.contract.test.ts`(Linux 복사본, 수동 하네스 설정으로 이 파일만). 새 의존성은 추가하지 않는다. 실제 GitHub 실행은 PR 때 확인(이 phase 에서는 GitHub 로 push 하지 않는다).

### Task 5: 고의 위반으로 게이트 동작 확인(커밋하지 않는 검증)

- **ACTION**: 세션 스크래치패드의 임시 클론과 로컬 bare 원격에서 각 게이트가 실제로 막는지 확인하고 시간을 잰다. 결과는 이 plan 의 「구현 결과」 에 적는다.
- **IMPLEMENT**:
  - pre-commit: (a) ESLint 자동 수정 가능한 위반(예: `consistent-type-imports`) → 고쳐져 커밋된다, (b) 고칠 수 없는 위반(예: `unicorn/filename-case` 위반 파일명, `@typescript-eslint/no-unused-vars`) → 커밋이 막힌다, (c) Prettier 형식 위반 `.md`·`.json` → 정리돼 커밋된다, (d) 문서만 커밋 → 통과. 커밋 소요 시간을 스테이징 1·3·10파일로 재고, Phase 1 가설(커밋 단계 3초 이하, 10파일 5.4초)을 크게 넘기면 해당 단계를 푸시로 옮길지 보고한다. `git commit <경로>`(임시 인덱스)로 커밋할 때 lint-staged 동작도 확인한다.
  - pre-push(Linux 디스크): 타입 오류, 타입 인식 규칙 위반(`no-floating-promises`), 형식 위반(`--no-verify` 로 커밋해 둔 것), 실패 테스트가 각각 해당 게이트에서 멈추고 뒤 게이트가 불리지 않는다. 정상 커밋은 통과한다. 소요 시간을 잰다.
  - pre-push(`/workspace`, v9fs): 실제 `/workspace` 에서 스크래치패드의 로컬 bare 원격으로 push 해 임시 클론 경로로 가는지, 처음·두 번째 소요 시간, 통과 여부를 잰다. `git push <bare 경로> HEAD:refs/heads/p5-probe` 처럼 경로를 직접 줘 `/workspace` 의 원격 설정을 바꾸지 않는다. GitHub 로 push 하지 않는다.
- **GOTCHA**: 고의 위반 파일은 임시 클론에서만 만든다. `/workspace` 작업 트리에는 남기지 않는다. 훅 우회(`--no-verify`)는 형식 위반을 원격 검사용으로 심을 때 임시 클론에서만 쓴다. `import-x/no-unresolved` 를 커밋 단계가 막는다고 적은 테스트 주석 3곳(`scripts/__tests__/build.payloads.test.ts:26-28`, `scripts/__tests__/build.vault.test.ts:35`, `scripts/lib/__tests__/ignore.test.ts:7`)이 배선 뒤 사실인지 확인하고, 다르면 주석을 고친다. `harness/wiki-documents/__tests__/testSelection.contract.test.ts` 가 수정 없이 통과하는지 확인한다.
- **VALIDATE**: 각 사례의 기대 결과와 실제 결과 표.

### Task 6: README

- **ACTION**: 「git 훅과 CI」 절과 저장소 구조 설명을 바꾼다.
- **IMPLEMENT**: 단계 표(pre-commit·pre-push·CI)를 새 게이트로, 설치 문단에 lint-staged, push 직전 훅 문단에 게이트 순서와 v9fs 임시 클론(미커밋 변경은 검사하지 않음, 클론 위치, 처음 비용), CI 번호 목록을 새 단계로 바꾼다. 19·51·59행 근처의 `.husky/`·`scripts/` 설명에 `prePushSandbox.ts` 를 더한다. 869행 근처의 "아직 git 훅·CI 게이트에는 연결하지 않았다" 를 고친다. lint-staged 자동 복원이 실패하면 `git stash list` 의 "lint-staged automatic backup" 에서 복구한다는 안내를 커밋 훅 설명에 적는다.
- **VALIDATE**: `pnpm run format:check`(Linux 복사본), 문서 링크 앵커 유지.

### Task 7: 개발 중 test 도 v9fs 에서는 임시 사본에서(사용자 결정 2026-11-14 추가)

- **ACTION**: `pnpm test`·`pnpm run test:harness` 를 저장소가 v9fs 위일 때 작업 트리(미커밋 변경 포함)를 Linux 임시 사본에 한 번 옮겨 그 실행 전체가 공유하도록 돌린다. v9fs 가 아니면 지금처럼 제자리에서 돈다.
- **IMPLEMENT**:
  - `scripts/lib/sandbox.ts`(공용): `isSlowMount(dir): boolean` — `fs.statfsSync(dir).type === 0x01021997`(Linux `V9FS_MAGIC`, `/workspace` 실측값과 같음). 판단이 안 되면(오류) false. 임시 위치 이름 규칙(`<prefix>-<저장소 절대 경로 슬러그>`), `node_modules` 링크 도우미. `scripts/prePushSandbox.ts` 의 `sandboxDir`·링크도 이 모듈을 쓴다(공개 인터페이스는 RED 커밋 그대로).
  - `scripts/testSandbox.ts`: CLI `node scripts/testSandbox.ts <명령> [인자…]`. export `main({ repo?, argv, env, tmpRoot?, slowMount?, isSlow?, log?, run? }): number`(동기, 종료 코드 반환. `env` 는 필수이고 CLI 진입 가드만 `process.env` 를 읽어 넘긴다).
    1. 느린 마운트가 아니면 `<명령> [인자…]` 를 `repo` 에서 그대로 실행하고 종료 코드를 돌려준다.
    2. 느리면 `<tmpRoot>/sas-wiki-test-<hash>` 에 작업 트리를 맞춘다: 없으면 `clone --no-checkout`, `fetch <repo> HEAD` → `reset --hard FETCH_HEAD` → `clean -fdx -e node_modules` → 원본의 `git diff --cached --binary` 를 `apply --index`, `git diff --binary` 를 `apply` → `ls-files -o --exclude-standard -z` 의 파일 복사 → `node_modules` 링크. 원본 인덱스·작업 트리·미추적 파일 상태가 사본에 그대로 나타난다(커밋하지 않는다).
    3. 사본에서 명령을 실행한다(stdio 상속). 인자는 그대로 넘긴다.
    4. 로그는 `[wiki] test: ` 로 시작해 stderr 에 한 줄씩(사본 위치, 동기화 시간).
  - `package.json`: `"test": "node scripts/testSandbox.ts vitest run"`, `"test:harness": "node scripts/testSandbox.ts vitest run --config vitest.harness.config.ts --passWithNoTests=false"`. `test:coverage` 는 바꾸지 않는다(CI 단계, 커버리지 보고서는 저장소 `logs/coverage/` 에 남아야 한다).
  - `harness/test-utils/vitestProbe.ts` 의 `commandArgs`: 앞머리 `node scripts/testSandbox.ts` 를 허용하고 벗겨 낸 뒤 기존 검사(직접 `vitest run`, 셸 기호 금지)를 한다. 다른 앞머리는 지금처럼 오류.
  - 테스트: `scripts/__tests__/testSandbox.test.ts`(신규) — 느리지 않으면 제자리 실행·종료 코드 전달, 느리면(주입 `slowMount: true`) 사본에 스테이징·미스테이징·미추적·삭제 변경이 그대로 반영되고 무시 파일은 빠짐, 재사용 시 이전 실행 잔여물 제거, `node_modules` 링크, 명령 종료 코드 전달, 로그 접두사. `scripts/lib/__tests__/sandbox.test.ts`(신규) — `isSlowMount` 가 overlayfs·tmpfs 에서 false. `gitHooks.contract`(또는 testSelection.contract)에 `test`·`test:harness` 정확값 단언, `commandArgs` 의 앞머리 허용·거부 단언.
- **MIRROR**: CLI_SCRIPT, TEST_STRUCTURE, Task 3 의 클론 재사용 방식.
- **GOTCHA**:
  - pre-push 의 `pnpm run test` 는 v9fs 에서는 이미 push 임시 클론(overlayfs) 안에서 돌므로 이 래퍼가 제자리로 간다. 이중 복사가 없다.
  - 사용자가 `/workspace/...` 절대 경로 인자를 주면 사본이 아니라 원본 파일을 가리킨다. 상대 경로를 쓰도록 README 에 적는다.
  - 사본에서 바뀐 파일은 원본으로 돌아오지 않는다. 이 저장소에는 스냅숏 테스트가 없다(`toMatchSnapshot` 등 0건). 테스트는 실제 저장소에 쓰지 않는다(`retargetVault`).
  - 동기화 자체가 v9fs 를 읽는다(`git diff`·미추적 파일 복사, 처음 클론은 `.git` 전체). Task 5 에서 처음·재사용 시간을 잰다.
  - `vitest` 를 PATH 이름으로 띄우면 `sonarjs/no-os-command-from-path` 에 걸릴 수 있다. `scripts/lib/git.ts` 처럼 규칙 예외가 필요하면 멈춰 보고한다(eslint.config.ts 는 사용자 적용).
- **VALIDATE**: Linux 복사본에서 `testSandbox.test.ts`, `sandbox.test.ts`, `prePushSandbox.test.ts`, `testSelection.contract.test.ts`, `gitHooks.contract.test.ts`. `/workspace` 에서 `pnpm test` 를 실제로 돌려 사본 경로로 가는지, 시간, 통과 여부(Task 5 에 더함).

---

## Testing Strategy

### Unit / Contract Tests

| Test                                        | Input                                 | Expected Output                                                              | Edge Case?         |
| ------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- | ------------------ |
| gitHooks.contract: pre-commit 명령          | `.husky/pre-commit`                   | `['node scripts/checkDocIds.ts','pnpm exec lint-staged --concurrent false']` |                    |
| gitHooks.contract: scripts·lint-staged 고정 | package.json                          | Task 1 값과 정확 일치, 작업은 `pnpm run <script>` 만                         | 부수 stage 방지    |
| gitHooks.contract: pre-push 순서            | 가짜 pnpm 전부 0                      | `run typecheck → run lint → run format:check → run test`                     |                    |
| gitHooks.contract: fail-fast                | 게이트 k 실패                         | 추적이 k 까지, 종료 코드 ≠ 0, 안내 문구                                      | 각 게이트          |
| gitHooks.contract: v9fs 분기                | 가짜 `stat` = v9fs / overlayfs / 실패 | v9fs 만 `node scripts/prePushSandbox.ts` 호출                                | 판단 불가 → 제자리 |
| hooks.prePush                               | fixture vault 실제 가드               | 기존 단언 유지, 앞 3게이트 통과                                              |                    |
| prePushSandbox: stdin 파싱                  | 정상·삭제·중복·빈 입력·형식 오류      | sha 목록 / 0 종료 / 오류                                                     | 삭제 push          |
| prePushSandbox: 클론 동기화                 | 처음·재사용                           | 처음 clone, 다음엔 fetch, 내용 = push 커밋                                   | 미커밋 변경 배제   |
| prePushSandbox: 종료 코드                   | 클론 훅 0 / 1                         | 그대로 전달                                                                  |                    |
| ciPipeline.contract                         | ci.yml                                | 이름·명령 순서 정확 일치, SHA·권한·HUSKY 유지                                |                    |

### Edge Cases Checklist

- [ ] 스테이징 파일 없음·문서만 커밋(lint-staged 0 종료)
- [ ] ESLint 무시 대상 파일이 스테이징됨(`--no-warn-ignored`)
- [ ] Prettier 가 모르는 확장자(`--ignore-unknown`)
- [ ] 부분 스테이징(stash 백업·복원)
- [ ] 삭제 push, 여러 ref push
- [ ] v9fs 판단 실패(`stat` 없음)
- [ ] 클론 디렉터리가 이미 있고 다른 커밋 상태
- [ ] `git commit <경로>`(임시 인덱스)에서 lint-staged 동작

---

## Validation Commands

`/workspace` 는 Windows 마운트라 전체 검증은 Linux 복사본(세션 스크래치패드의 `p4/fv.sh`)에서 돈다.

### Static Analysis

```bash
pnpm run typecheck
pnpm run lint
pnpm exec eslint --config eslint.untyped.config.ts --max-warnings=0 .
pnpm run format:check
```

EXPECT: 모두 0

### Related Tests

```bash
pnpm exec vitest run scripts/__tests__/hooks.prePush.test.ts scripts/__tests__/prePushSandbox.test.ts
pnpm exec vitest run --config vitest.harness.config.ts harness/wiki-documents/__tests__/gitHooks.contract.test.ts harness/wiki-documents/__tests__/ciPipeline.contract.test.ts
```

EXPECT: 통과

### Full Suite(phase 마지막 감사의 회귀)

```bash
pnpm run test
pnpm run test:harness
```

EXPECT: scripts 1,336건 이상, harness 285건 이상 통과. 뮤테이션은 돌리지 않는다(PR 직전까지 보류).

### Manual Validation

- [ ] Task 5 표가 모두 기대대로
- [ ] `/workspace` 실제 push(로컬 bare 원격)가 임시 클론 경로로 통과하고 시간이 기록됨

---

## Acceptance Criteria

- [ ] 커밋 훅이 스테이징 파일에 비타입 ESLint·Prettier 를 적용하고 고칠 수 없는 위반을 막는다
- [ ] 푸시 훅이 typecheck → lint → format:check → test 순으로 돌고 첫 실패에서 멈춘다
- [ ] v9fs 위 push 가 임시 클론에서 검사되고 시간 초과 없이 끝난다
- [ ] CI 가 sas-memo 형식의 이름 붙인 단계로 format → lint → typecheck → test:coverage → build 를 돈다
- [ ] 계약 테스트가 위 구성을 정확 일치로 고정한다
- [ ] tsc·타입 인식·비타입 린트 0, 테스트 전량 통과
- [ ] README 가 새 게이트를 설명한다

## Completion Checklist

- [ ] 훅 모양이 sas-devc 와 같다(차이: 실패 안내 블록, v9fs 분기, 문서 id 검사 — 사유를 주석에 적음)
- [ ] CI 순서·이름이 sas-memo 와 같다(차이: SHA 고정 유지, 범위 밖 단계 없음)
- [ ] 새 의존성 없음
- [ ] 주석이 plan·research 를 참조하지 않는다
- [ ] `eslint.config.ts`·`eslint.untyped.config.ts` 미수정

## Risks

| Risk                                                                             | Likelihood | Impact | Mitigation                                                |
| -------------------------------------------------------------------------------- | ---------- | ------ | --------------------------------------------------------- |
| 임시 클론의 처음 동기화가 v9fs 에서 오래 걸림                                    | M          | M      | Task 5 에서 측정, 결과에 따라 문서 안내                   |
| `safe.directory` 때문에 로컬 클론 거부                                           | M          | H      | 원본 경로만 `-c safe.directory` 로 허용                   |
| pnpm 자동 설치가 훅 안에서 공유 `node_modules` 를 바꿈                           | L          | M      | 락파일이 같으면 일어나지 않음. 발생 시 보고, U5 는 다음에 |
| Windows 호스트 `stat -f` 출력이 v9fs 로 오판                                     | L          | M      | 정확히 `v9fs` 일 때만 분기. 호스트 확인은 Phase 6         |
| 새 파일 `scripts/prePushSandbox.ts` 가 `sonarjs/no-os-command-from-path` 에 걸림 | M          | L      | `scripts/lib/git.ts` 러너 재사용, 안 되면 멈춰 보고       |
| GitHub 주석(problem matcher) 표시 미확인                                         | M          | L      | PR 때 확인                                                |

## Notes

- 사용자 결정(2026-11-14): 훅은 sas-devc 가 모범답안, CI 는 sas-memo 가 모범답안. 느린 푸시는 "임시 폴더에서 검사"로 풀고, 판단은 별도 설정 없이 기본값으로 한다 → 저장소 폴더의 파일시스템 종류(`stat -f -c %T`)가 `v9fs` 일 때.
- 실측(2026-11-14): `/workspace` 전체 테스트 538파일·1,336건 약 410초, 3건 실패(`cli.contract` 자식 프로세스 `ETIMEDOUT`, `summary.exclusionLeak` LX3 시간 초과 추정, `deadValues.guard` SC1 git index 읽기 실패). 같은 커밋의 Linux 복사본은 tsc 0·린트 0·테스트 1,336건 통과, 테스트 25초, 동기화 포함 전체 1분 18초. `/workspace` 는 `9p`(`aname=drvfs`, `C:\`), `stat -f -c %T` = `v9fs`, `/tmp` = `overlayfs`. `REMOTE_CONTAINERS=true`, `/.dockerenv` 도 있지만 디스크 속도가 아니라 컨테이너 여부만 알려 주므로 쓰지 않는다.
- 리서치 요약(research.md):
  - lint-staged 설정은 `package.json` 키(sas-devc·README 기본형). 코드는 `eslint --fix → prettier --write → eslint 재검사`, 나머지는 Prettier, glob 은 겹치지 않게, `--concurrent false`.
  - 17.6.0 은 작업이 고친 tracked 파일을 모두 stage 한다 → 작업은 넘겨받은 파일만 다룬다.
  - `--max-warnings=0`·`--no-warn-ignored`(lint-staged README 권장 조합), `--quiet` 금지.
  - 비타입 설정은 `--config eslint.untyped.config.ts`, jiti 2.7.0 으로 로드(ESLint 10 네이티브 TS 설정은 unstable).
  - tsc 는 TS 6 에서 파일 인자 시 TS5112 → lint-staged 에 넣지 않는다.
  - 타입 인식 lint 에 `--cache` 금지(ESLint·typescript-eslint 문서).
  - husky 9 는 `sh -e`·`node_modules/.bin` PATH 보강. 게이트는 `pnpm run` 으로 불러 테스트의 가짜 `pnpm` 이 가로챌 수 있게 한다. `a && b` 는 `set -e` 에서 중간 실패를 무시하므로 체인 전체를 `{ } || { }` 로 감싼다.
  - pnpm 11 `verifyDepsBeforeRun` 기본 install → 훅 안 자동 설치 가능(리서치 중 실제 발생, 추적 파일 변화 없음, 재검증에서 tsc·lint·test 정상).
  - setup-node v7.0.0 이 `tsc`·`eslint-stylish` matcher 를 등록 → 새 action 불필요.
  - 반드시 같이 고칠 테스트: `hooks.prePush.test.ts` 가짜 `pnpm`.
  - research 의 순서 권장 A/B(U2)는 사용자 결정으로 대체됐다: 훅은 sas-devc 순서, CI 는 sas-memo 순서. U1(package.json 키)·U3·U4(재검사 둠)는 sas-devc 를 따른다.
  - 미결로 넘긴 것: U5 `verifyDepsBeforeRun`(pnpm·Node 통일 때), U7 `build:dev`, U8 Windows 호스트 안내(Phase 6 Windows 검증 때).
  - scripts 는 sas-devc 이름(`typecheck`·`lint`·`lint:fix`·`lint:staged`·`lint:staged:check`·`format:staged`)을 쓴다. lint-staged glob 은 경로 한정 없이 basename 으로 받고 제외는 도구별 ignore 가 맡는다. lint-staged 명령은 셸을 거치지 않는다. 스테이징 파일이 없으면 0 으로 끝난다. lint-staged 17.6.0 은 Node 22.22.1·Git 2.32 이상이 필요하다. `format:staged` 는 `--ignore-unknown` 을 붙여, Prettier 가 모르는 확장자가 스테이징돼도 오류 없이 넘긴다.
  - lint-staged 자동 복원이 실패하면 `git stash list` 의 백업으로 복구한다. 초기 커밋이 없는 임시 저장소에서는 백업이 생략될 수 있다(테스트에서 실제 lint-staged 를 돌릴 때만 해당).
  - research 가 권한 게이트별 `|| {}` 블록(C2)은 사용자 결정(훅은 sas-devc)에 따라 sas-devc `&&` 체인을 한 블록으로 감싸는 방식으로 대체했다. 어느 게이트가 막았는지는 안내 문구가 아니라 앞서 출력된 도구 출력으로 구분한다.
  - 게이트는 fail-closed 다. `node_modules` 가 없을 때 건너뛰는 자체 가드는 만들지 않고, 생략은 husky 공식 수단(`HUSKY=0`, `--no-verify`)에 맡긴다. husky 9.1.7 패키지 자체는 deprecated 가 아니다(옛 훅 머리줄만 deprecated, 이 저장소 훅에는 없음).
  - 커밋 단계를 비타입으로 둔 것은 이 저장소의 비용 선택이다(공식 권장 아님). tsc 는 `--incremental`·`--ignoreConfig` 를 쓰지 않는다(약 5초 단계라 증분 캐시 파일 관리를 피한다).
  - PRD·toolchain 5절의 "훅은 로컬 바이너리를 직접 호출" 과 "tsc 증분은 로컬 푸시에서만" 은 각각 `pnpm run` 호출(테스트의 가짜 `pnpm` 이 가로챌 수 있게, sas-devc 동일)과 증분 미사용으로 대체한다. phase 완료 때 toolchain 5절을 함께 고친다.
  - typescript-eslint 8.72.0 의 TypeScript peer 범위는 `<6.1.0` 이다. TS 6.1 로 올릴 때 함께 올린다.
  - 후속 과제: 타입 인식 lint 30~34초 대 tsc 5초 차이의 원인 진단(`TIMING=1`).
- 전제: harness 보호 해제 상태다(`harness/wiki-documents/__tests__` 의 계약 테스트 2개를 고친다). 보호 복구 뒤 게이트 재확인은 Phase 6 에서 한다.
- PRD Phase 5 Success signal 의 고의 위반 중 원장 없는 억제·시크릿 패턴은 다음 PRD 몫이다(PRD 「범위 변경(2026-11-13)」). 이름 위반은 `unicorn/filename-case` 가 비타입 설정에도 켜져 있어 커밋 단계에서 확인한다.

## 구현 결과

- **커밋**: `ee699ec`(plan) 뒤 `b511e36`(RED Task 1~4)·`b2570fb`(plan Task 7 추가)·`37501c3`(RED Task 7)·`1b038cd`(GREEN)·`bcf8e8f`(fix: 실제 push 검증 결함)·`894c662`(REFACTOR + phase 감사 수정).
- **게이트**: pre-commit = `checkDocIds` → `lint-staged --concurrent false`(비타입 ESLint --fix → Prettier → 재검사, 나머지 파일 Prettier). pre-push = git env 해제 → typecheck → lint → format:check → test(sas-devc 순서). CI = 이름 붙인 단계 Format check → Lint → Typecheck → Test + coverage → Build → prod 쌍 검증(sas-memo 순서, SHA 고정 유지).
- **v9fs 임시 사본**: pre-push 는 저장소가 v9fs 면 push 대상 커밋을 `/tmp/sas-wiki-push-<슬러그>` 클론에서 같은 훅으로 검사한다. `pnpm test`·`test:harness` 는 `node scripts/testSandbox.ts` 래퍼가 작업 트리(인덱스·미커밋·미추적)를 `/tmp/sas-wiki-test-<슬러그>` 에 맞춰 돈다. 공용 `scripts/lib/sandbox.ts`: statfs 판정, 슬러그 이름, node_modules 링크, 저장소 지정 git 환경 제거와 `pnpm_config_verify_deps_before_run=false`, `safe.directory`(작업 트리와 git 디렉터리), 재사용 경로 검증(링크·원본 포함·최상위·git 디렉터리·공통 git 디렉터리), pid 잠금(link 로 원자 게시, 죽은 pid 만 회수).
- **실측(Task 5, 2026-11-15)**: 커밋 훅은 자동 수정(`let`→`const`, 공백)·문서 서식 정리 뒤 통과, 미사용 변수·이름 위반은 차단, 1·3·10파일 각 약 5초, 경로 지정 커밋 통과. 푸시 훅(Linux 임시 클론)은 타입 오류 tsc(4초)·타입 인식 린트 eslint(45초)·서식 prettier(50초)·실패 테스트 test(74초)에서 각각 멈추고 정상 커밋은 74초에 통과. `/workspace`(v9fs) `pnpm test` 는 50초(동기화 25초), 재사용 29초(동기화 4.6초)로 1,425건 통과(Phase 5 전 약 410초·3건 시간 초과). `/workspace` 실제 push(로컬 bare 원격)는 임시 클론 경로로 네 게이트 통과, 재사용 약 80초.
- **실제 push 검증이 찾은 GREEN 결함**: 링크된 node_modules 위의 `pnpm run` 이 pnpm 11 `verifyDepsBeforeRun` 으로 원본 modules 삭제를 시도(TTY 없으면 실패), 로컬 clone 의 소유자 검사가 `<repo>/.git` 기준, 새 모듈의 `node:crypto` 가 기존 가드(deadValues MD3)에 걸림, `ciArtifacts.contract` 가 옛 CI 모양을 찾음. 관련 테스트만 돌린 GREEN 과 mini 감사로는 드러나지 않았다.
- **감사**: GREEN 뒤 mini 감사 1차 High 1·Medium 5·Low 2 → 재감사 4회 뒤 CLEAN. phase 마지막은 full(훅·CI 같은 저장소 전반 도구 설정과 프로세스·잠금 모듈을 함께 바꿔서). 1차 High 1(재사용 경로 검증)·Medium 2·Low 2 → 재감사 2회와 대조군 수정 뒤 해소, 추가 3항목 모두 미발견. 회귀(Linux 복사본): test 1,441건·test:harness 307건 통과, tsc·타입 인식·비타입 린트·prettier 0.
- **남긴 한계**: 슬러그 충돌(`/a-b` 와 `/a/b`), 잠금은 래퍼 pid 만 봄(래퍼만 강제 종료되면 자식 확인 뒤 재실행), 잠금 복원의 3중 경쟁, 서브모듈 작업 트리 미반영, 검사 커밋 락파일이 달라도 원본 의존성 사용, 검사 뒤 경로 교체 경쟁(TOCTOU)은 협조하는 래퍼 사이만 막음. 사본 위치는 `os.tmpdir()` 에 남아 재사용된다.
- **미검증**: Windows 호스트(Git Bash `stat -f` 출력, 훅 시간, lint-staged), GitHub CI 실제 실행과 problem matcher 주석 표시, 뮤테이션(PR 직전까지 보류).
