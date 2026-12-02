# P7 마무리 — 구현 리서치

기준: 브랜치 `feat/common-harness-adoption`, HEAD `3166d9d`(미커밋 변경 1건 `harness/common-hooks/config/protectedPaths.json`), 공용 하네스 `sas-devc` gitlink `6977d52`(이전 `c0a6e91`). 실측은 스크래치패드의 Linux 클론 `W=/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p7/inst`(HEAD `2c40711` + 6977d52 설치본 스테이징, 서브모듈 채움)와 그 사본에서 했다. `/workspace` 에서는 원본을 바꾸지 않는 읽기·크기 진단·copy run 동기화(목적지는 스크래치패드)만 했다. 뮤테이션·push·GitHub 쓰기는 하지 않았다.

표기: **[사실]** 원문·실측 확인, **[추론]** 사실에서 이끈 판단, **[권고]** 의견, **[거버넌스]** `sas-governance-guide` 의 판정, **[충돌]** 위임 결과끼리 판단이 갈린 지점. 근거의 파일 경로는 따로 적지 않으면 저장소 루트 기준이고, `U/` 는 상류 `sas-devc/harness/common-ts/`(6977d52) 를 뜻한다.

방법: 공용 하네스 관례와의 통일 판단은 거버넌스 가이드, copy run 실측과 Windows 판정은 빌드·테스트 인프라 페르소나(Sonnet), 상류 커밋·이슈 대조는 Codex(Sol, high — GitHub MCP 로 열린 8건·닫힌 72건 조회), 저장소 후속 항목·전역 훅·Windows 기록 사실 조사는 Codex(Luna, high) 가 맡았고, 보호 경로 파일은 Read 로 직접 확인했다. Context7 은 월 한도 초과로 쓰지 못해 Node 문서는 Exa 열람, libuv 는 원본 소스로 대신했다.

---

## 0. 요약

| 장  | 핵심 권고                                                                                                                                                                                                                                                                                                                                                                 | 신뢰도                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1   | `test`·`test:harness`·`test:coverage` 를 `common-ts copy run` 으로 감싸고 `testSandbox.ts` 와 그 테스트를 지운다. 실측으로 모든 테스트가 통과했다. 다만 도구 이름(`-- vitest`)과 node 직접 실행(`-- node node_modules/vitest/vitest.mjs`) 중 하나를 고르는 것은 사용자 결정이다(Windows 호스트 대 공용 인자 검사).                                                        | 높음(대체 가능성), 중간(Windows 형태) |
| 2   | **[충돌]** 거버넌스는 sas-devc 방식(분기 삭제, 7게이트 제자리, 테스트만 copy run)을 권한다. Codex·실측 페르소나는 push 대상 커밋 검사 때문에 `prePushSandbox.ts` 유지를 권한다. 2026-11-14 사용자 결정을 바꾸는 사안이므로 v9fs 정적 게이트 시간을 측정한 뒤 사용자가 정한다. 어느 안이든 `test:coverage` 를 copy run 으로 감싸면 잔여 제약 2(이중 판별 부재)는 사라진다. | 중간                                  |
| 3   | 상류 후보 22건 가운데 고쳐진 것은 없다(부분 2건). 중복은 #72(P3a 와 관련, 닫힘)·#6(P5d 와 겹침, 닫힘·계획 없음)이다. 실제 결함을 재현한 13건부터 하나씩 올린다.                                                                                                                                                                                                           | 높음                                  |
| 4   | 6977d52 로 자동 적용된 것은 금지 표지의 확장자 무관 스캔·승인 실패 진단·import-equals 수정이다. README 의 「sas-devc #76」 문장을 고쳐야 한다. 선택 채택으로는 restricted-messages `additionalFile`·citations(`docs/memory` 만)를 권하고, 테스트 프로젝트 소유 검사·explicit-rules 확장은 보류한다.                                                                       | 중상                                  |
| 5   | `harness/` 보호 복구는 이번 phase 의 `harness/` 편집과 검증이 모두 끝난 **마지막**에 사용자가 직접 `git restore` 한다. 복구 뒤에는 클론 경로까지 포함해 `harness/` 를 가리키는 Bash 명령이 모두 막힌다. 전역 커밋 품질 훅은 strict 프로필에서만 등록되고, 문서 커밋은 형식 경고만 낸다.                                                                                   | 높음                                  |
| 6   | 이번 phase 에서 처리: SUBJECTS 복제 정리(작음), 임시 문서 참조 주석 정리(작음~중간, 선별). 보류: `@sourceScan` 태그(이 저장소가 공용 source-scan 검사를 돌리지 않아 붙여도 효과가 없음), `.mjs` 껍데기(부모 이전 미확인).                                                                                                                                                 | 중상                                  |

---

## 1. testSandbox → `common-ts copy run` 대체

### 1.1 동작 차이 [사실]

| 항목                       | `scripts/testSandbox.ts`(현행)                                                                                       | `common-ts copy run`                                                                                                                | 근거                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 사본 구성                  | 임시 클론에 HEAD fetch → `reset --hard` → 스테이징 패치 `apply --index` → 미스테이징 패치 `apply` → 미추적 파일 복사 | 작업 트리를 Git 목록(추적 + 무시되지 않은 미추적)으로 증분 복사. `.git` 전체를 복사한다                                             | `scripts/testSandbox.ts:101-132`, `harness/common-ts/docs/checks/copy.md` 「What the copy contains」 |
| 인덱스(스테이징)           | 패치로 재구성                                                                                                        | `.git` 째 복사라 인덱스가 그대로 간다. 실측: 스테이징 149파일의 `git status --short` 해시와 `diff --cached --stat` 가 원본과 같았다 | 실측(`exp/t1/worktree`)                                                                              |
| 서브모듈                   | 작업 트리를 비우고 `SAS_WIKI_SOURCE_REPO` 로 원본 경로를 넘긴다                                                      | 재귀 복사. 사본의 `sas-devc/.git` 은 `../.git/modules/sas-devc` 를 가리키고 `git submodule status` 는 초기화 상태다                 | `scripts/testSandbox.ts:173`, 실측(`exp/sizeprobe2`), 상류 50ff2ab·e8a0cd4                           |
| 서브모듈 안 미커밋 변경    | 반영하지 않음                                                                                                        | 반영(저장소별 인덱스·ignore 규칙)                                                                                                   | `copy.md`                                                                                            |
| node_modules               | 원본 링크 공유                                                                                                       | 복사하지 않고 `--prepare` 로 사본에 설치. 원본 store 경로를 `pnpm_config_store_dir` 로 넘긴다                                       | `scripts/lib/sandbox.ts:229`, `copy.md` 「Environment of the tool」                                  |
| 잠금                       | PID 잠금, 다른 실행이 쓰는 중이면 즉시 실패                                                                          | 목적지 잠금, 다른 실행이 끝날 때까지 기다리고 stderr 로 알린다. 죽은 PID 는 회수                                                    | `copy.md` 「Safety rules」                                                                           |
| Git 환경변수               | 사본 환경에서 제거                                                                                                   | `git rev-parse --local-env-vars` 목록 제거                                                                                          | `U/cli/copyEnvironmentExecution.ts:85-101`                                                           |
| PATH                       | bin 을 node 로 직접 실행(Windows `.cmd` 회피)                                                                        | PATH 맨 앞에 사본 `node_modules/.bin`. 원본을 가리키는 PATH·NODE_PATH 항목은 사본으로 옮긴다                                        | `scripts/testSandbox.ts:35-76`, `U/cli/copyEnvironmentExecution.ts:149-162`                          |
| 출력·보고서                | 사본 경로가 그대로 나옴. `test:coverage` 는 래퍼 없이 제자리 실행                                                    | `--map-paths` 로 콘솔의 사본 경로를 원본 경로로 바꾸고, `--collect` 로 보고서를 원본에 되돌린다                                     | `copy.md` 「Options」                                                                                |
| 판별                       | `isSlowMount`(statfs `0x01021997`), 판별 실패 시 제자리                                                              | `--mode auto` 가 같은 값으로 판별하고 실패하면 제자리. 제자리면 목적지도 만들지 않는다                                              | `scripts/lib/sandbox.ts:23-32`, `U/core/pure/copyOptions.ts:205-211`, 실측                           |
| 임시 위치도 v9fs 인지 검사 | 있음(실패)                                                                                                           | 없음. 지금 `/tmp` 는 overlayfs 라 영향 없음                                                                                         | `scripts/testSandbox.ts:155-157`, [거버넌스]                                                         |
| 사본 이름                  | 원본 경로 슬러그로 나눔                                                                                              | `--dest` 고정. 다른 원본이 같은 목적지를 쓰면 `copy-destination/foreign` 로 exit 2(실측)                                            | `scripts/lib/sandbox.ts:34-41`, `copy.md`                                                            |

### 1.2 크기 [사실]

- `/workspace` 에서 `node_modules/.bin/common-ts copy sync --dest <스크래치패드> --max-size N` 은 크기 검사를 목적지 생성 전에 한다(`copy.md` 「Safety rules」). 진단은 초과 여부만 알려 준다. 46,000,000 은 `copy-source/size` 로 실패하고 48,000,000 은 통과했다. 실제 사본 `du -sb` 는 46,728,650 바이트다.
- 구성: 루트 파일 약 8.2MB(912개) + sas-devc 작업 트리 약 7.1MB(779개) + `.git` 약 31.5MB(`.git/modules` 6.2MB 포함).
- 1 GiB 기본 한도의 약 4.4% 다. `node_modules`(원본 약 1.02GB)는 gitignore 대상이라 대상이 아니다. `.git` 이 커지는 만큼만 늘어난다. 측정 방법은 위 `--max-size` 이분 탐색이나 `git count-objects -vH` + `git ls-files -z | xargs -0 du -cb` 다.

### 1.3 실측 [사실]

`W` 를 원본으로 `--mode copy`, 목적지는 스크래치패드 `p7r/exp/` 아래다.

| 실험                                                   | 결과                                                                                               | 시간                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `scripts`+`harness-enforce`, 첫 실행(동기화+설치 포함) | 133파일·1,679테스트 통과                                                                           | 총 1분 59.7초(vitest 93.5초)                |
| 같은 명령 재실행(prepare 건너뜀)                       | 통과                                                                                               | 총 1분 31.8초(오버헤드 약 3.5초)            |
| 기준선: `W` 에서 vitest 직접 실행                      | 통과                                                                                               | 1분 20.5초                                  |
| `harness-self`(`test:harness` 해당)                    | 37파일·323테스트 통과. `sasDevcManifest.guard` 가 `SAS_WIKI_SOURCE_REPO` 없이 통과                 | 총 13.4초                                   |
| 실제 `/workspace`(v9fs) 원본 → `harness-self`          | 37·323 통과                                                                                        | 첫 실행 44.5초(vitest 10.4초)               |
| 실제 `/workspace` 원본 → `scripts`+`harness-enforce`   | 133·1,679 통과                                                                                     | 1분 42.6초(증분 동기화 포함)                |
| `--collect "logs/coverage/**"` + `--coverage`          | exit 0, 커버리지 하한 통과(문장 91.59%, 분기 85.88%, 함수 94.94%, 줄 93%), `logs/coverage` 로 회수 | 1분 38.5초                                  |
| `/workspace` → `copy sync` 단독                        | 첫 27.2초, 증분 15.7~61.8초                                                                        | 측정 중 load average 24~30 이라 분산이 크다 |

- prepare: `pnpm install --offline --frozen-lockfile` 은 503개 resolve, 다운로드 0, 약 1초였다. `--ignore-scripts` 가 없으면 `prepare: husky` 가 사본에 `.husky/_` 를 만들지만 실패하지 않고 원본은 바뀌지 않는다. 사본에서는 커밋하지 않으므로 `--ignore-scripts` 가 더 안전하고 sas-devc 와도 같다(`sas-devc/package.json:43-50`).
- store 는 `/workspace/node_modules/.pnpm-store/v11`(ext 볼륨)이고 사본은 `/tmp`(overlay)라 하드링크가 아니라 복사된다. 사본 하나에 약 505MB 를 쓴다.
- 회수한 `coverage-summary.json` 의 키 32개는 사본 절대 경로다(`lcov.info` 의 `SF:` 는 상대 경로). 이 저장소에 그 JSON 을 읽는 코드는 없다(`copy.md` 「Constraints」 가 이미 밝힌 한계).
- `logs/` 는 `.gitignore:2` 대상이고 추적 파일이 없어 `--collect` 의 전제를 만족한다.
- `--also "harness/*/dist/**"` 는 필요 없다. `harness/common-ts/dist` 는 `.gitignore` 의 `!harness/common-ts/dist/` 로 추적된다.

### 1.4 Windows `.cmd` 위험

- [사실] copy 는 도구와 prepare 명령을 `shell: false` 로 띄우고(`U/cli/copyProcessExecution.ts:103,118-127`), 제자리 모드도 같은 함수를 쓴다(`U/cli/copyExecution.ts:229-230`). Windows 호스트 저장소는 v9fs 가 아니므로 auto 는 제자리를 고른다.
- [사실, 출처 1] Node 공식 문서: Windows 의 `.bat`·`.cmd` 는 터미널 없이 실행할 수 없다(<https://nodejs.org/api/child_process.html#spawning-bat-and-cmd-files-on-windows>). 셸 없이 넘기면 `EINVAL` 이다(CVE-2024-27980, <https://nodejs.org/en/blog/vulnerability/april-2024-security-releases-2>).
- [사실, 출처 2] libuv `src/win/process.c` 의 `search_path` 는 확장자 없는 이름에 `.com`·`.exe` 만 붙여 찾고 `PATHEXT` 를 쓰지 않는다. pnpm 은 Windows 에서 bin 을 `.cmd`·`.ps1` shim 으로 만든다(<https://github.com/pnpm/cmd-shim>).
- [추론] 그래서 Windows 호스트에서 `-- vitest run` 은 `spawn vitest ENOENT`(exit 2)로 실패한다. `vitest.cmd` 를 적으면 `EINVAL` 이다. Windows 에서 실행해 확인하지는 않았다(**host-only 미검증**). prepare 는 제자리 모드에서 돌지 않으므로 문제가 되지 않는다.
- [사실] Linux 에서는 `-- vitest` 가 사본의 `node_modules/.bin/vitest` 로 해석된다. 제자리 모드에서 호출자 PATH 에 `.bin` 이 없으면 Linux 에서도 ENOENT 다. `pnpm run` 안에서는 PATH 에 들어가 있다.
- [사실] 회피책 `-- node node_modules/vitest/vitest.mjs run ...` 은 Linux copy 모드에서 통과했다.
- **[충돌] 회피책을 쓸지**
  - 실측 페르소나: node 직접 실행을 쓰면 Windows 에서도 돈다. 현행 testSandbox 와 같은 이유다. 상류 이슈는 플랫폼 전용이라 대상이 아니다.
  - 거버넌스: 정당한 예외가 아니다. 공용 `collectSuppressionInvocations` 는 `common-ts copy run … -- vitest` 를 풀어 vitest(test·coverage)로 인식하지만(`U/core/collect/suppressionCopy.ts:11-21`, `U/core/collect/suppressionInvocations.ts:24-33,240-245`), 첫 단어가 `node` 이고 마지막 조각이 `vitest.mjs` 인 형태는 인식하지 못해 0건이 된다(`suppressionInvocations.ts:60-70,127-148`, 코드 대조 [추론]). 이 저장소 인자 가드는 0건을 실패로 본다. sas-devc 형태(`-- vitest`)를 유지하고, 실측으로 Windows 실패가 확인되면 OS 공통 결함으로 상류에 올리며, 그때까지 Windows 호스트 테스트는 「알려진 제한·미검증」으로 둔다.
  - 정리: 지금 이 저장소의 인자 가드(`harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts:67-95`)는 vitest 게이트를 아예 갖고 있지 않다. 현행 `node scripts/testSandbox.ts` 형태가 지원되지 않는 래퍼이기 때문으로 보인다([거버넌스] 추론). 따라서 두 형태의 차이는 이렇다. node 형태는 Windows 를 지키고 vitest 게이트를 공용 검사 밖에 두는 현 상태를 유지한다. 도구 이름 형태는 Windows 를 잃고 vitest·coverage 게이트를 공용 검사 안으로 넣는다.

### 1.5 대안 비교

| 안                                                            | 얻는 것                                                                                                                                                            | 잃는 것                                                                     |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| **A1. copy run + `-- vitest`(sas-devc 형태)** [거버넌스 권장] | 실행기가 하나로 줄어든다. 테스트 게이트를 공용 인자 검사로 집행(E1)한다. coverage 도 v9fs 판별을 받는다. 서브모듈 우회가 사라진다. 저장소 코드 약 1,100행이 빠진다 | Windows 호스트의 `pnpm test`·pre-push 테스트 게이트(추론, 상류 수정 전까지) |
| A2. copy run + `-- node node_modules/vitest/vitest.mjs`       | A1 의 실행기 통일·coverage 판별·서브모듈 우회 제거. Windows 유지                                                                                                   | 테스트 게이트가 공용 인자 검사 밖에 남는다. sas-devc 형태와 다르다          |
| B. testSandbox 유지                                           | 변경이 없다                                                                                                                                                        | 혼용이 계속된다. coverage 판별이 없다. 서브모듈 우회가 남는다               |

대체하지 말아야 할 결정적 근거는 찾지 못했다. 대가는 첫 동기화 시간(v9fs 에서 13~~62초, 현행 testSandbox 는 `W` 에서 0.3~~0.7초)과 사본당 약 505MB 의 설치 용량이다.

### 1.6 권고와 근거

- [권고] A1 또는 A2 로 대체한다. 실측 4종(1.3)이 대체 가능성을 보였고, 거버넌스·Codex·실측 페르소나 셋 다 대체를 권했다. 공용 하네스 우선 원칙(사용자 메모 sas-devc-harness-priority)과도 맞다.
- [권고] A1 과 A2 사이는 사용자 결정이다. 판단 재료는 두 가지다. 첫째, Windows 호스트에서 테스트를 돌릴 일이 실제로 있는가. 사용자 메모 windows-verification-last 는 호스트 검증을 마지막에 몰아 하기로 했다. 둘째, 테스트 게이트의 인자 약화(`|| true`, `--coverage.enabled=false` 등)를 공용 검사로 막을 가치가 있는가.
- [권고, 거버넌스 R1~R6] 유지 규칙
  - R1. 테스트 계열 스크립트는 `common-ts copy run --dest <절대> --prepare "pnpm install --offline --frozen-lockfile --ignore-scripts" --prepare-when pnpm-lock.yaml [--collect …] [--map-paths] -- <도구> …` 한 형태로 쓴다.
  - R2. `--mode` 는 적지 않는다(auto 만 쓴다).
  - R3. vitest 세 스크립트는 `--dest /tmp/sas-wiki/test` 를 함께 쓰고, `test:mutation` 은 쓴다면 `/tmp/sas-wiki/mutation` 을 쓴다. sas-devc 의 `/tmp/sas-devc/{test,mutation}` 와 같은 구조다.
  - R4. `--collect` 대상은 `vitest.config.ts` 의 `coverage.reportsDirectory`(`logs/coverage`)와 같아야 한다.
  - R5. 저장소 안에서 v9fs 를 따로 판별하지 않는다.
  - R6. 훅·CI 는 `pnpm run <스크립트>` 로만 부른다.
- [권고] `test:mutation` 을 같은 형태로 바꾸는 것은 [거버넌스] 확장 제안이다. 이번 phase 에 넣을지는 사용자 확인이 필요하다. 형태만 바꾸고 실행은 하지 않는다(뮤테이션은 PR 직전에만 돌린다는 사용자 메모).
- [권고] `--prepare-when` 에 `package.json`·`pnpm-workspace.yaml` 을 더할지는 미시험이다. sas-devc 는 `pnpm-lock.yaml` 하나만 쓴다.

### 1.7 대체 시 바뀌는 곳 [사실, 실측 사본에서 일부 시험]

| 파일                                                                                 | 변경                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json:21,22,26`                                                              | `test`·`test:coverage`·`test:harness` 를 R1 형태로 바꾼다. coverage 에는 `--collect "logs/coverage/**"` 를 붙인다                                                                                                                                                                                     |
| `scripts/testSandbox.ts`, `scripts/__tests__/testSandbox.test.ts`                    | 지운다. 사본에서 지운 뒤 knip 통과를 확인했다                                                                                                                                                                                                                                                         |
| `scripts/lib/sandbox.ts`, `scripts/lib/__tests__/sandbox.test.ts`                    | 결정 2 에서 B 를 고르면 그대로 둔다. 모든 export(`isSlowMount`·`sandboxPath`·`lockSandbox`·`prepareSandbox`·`linkNodeModules`·`commandStatus`·`sandboxReporter`)를 `prePushSandbox.ts` 가 쓴다. `prepareSandbox` 의 반환값 `source` 만 쓰지 않게 되는데, 줄일지는 선택이다. A 를 고르면 통째로 지운다 |
| `harness/wiki-documents/__tests__/sasDevcManifest.guard.test.ts:82`                  | `process.env.SAS_WIKI_SOURCE_REPO ?? repoRoot` 를 `repoRoot` 로 바꾼다                                                                                                                                                                                                                                |
| `harness/wiki-documents/__tests__/testSelection.contract.test.ts:82,196-212,214-240` | `isWrapped`, 「래퍼를 거치고 coverage 는 직접 계측」 단언과 changeDetector 사유, `commandArgs` 사례 표를 새 형태로 바꾼다. 사본에서 package.json 만 바꾸자 20개 중 8개가 「직접 Vitest run 명령이어야 합니다」로 실패했다                                                                             |
| `harness/test-utils/vitestProbe.ts:53-75`                                            | `commandArgs` 가 `common-ts copy run <옵션> -- vitest run …`(또는 A2 형태)를 풀게 하고, `--prepare` 의 따옴표 안 문자열이 `/[;&                                                                                                                                                                       | $`]/` 검사에 걸리지 않게 `--` 뒤만 검사한다. 옛 `node scripts/testSandbox.ts` 앞머리는 거부 사례로 둔다 |
| `eslint.config.ts:425`                                                               | env-boundary 예외에서 `scripts/testSandbox.ts` 를 지운다(`:424` 의 `prePushSandbox.ts` 는 결정 2 를 따른다)                                                                                                                                                                                           |
| `README.md:53,886-890`                                                               | 구조 목록과 「개발」 절의 임시 사본 단락을 copy run 설명(서브모듈 포함, `--dest` 고정, 사본 설치, 첫 동기화 비용, 목적지 공유 제약)으로 바꾼다                                                                                                                                                        |
| `docs/memory/follow-ups/pre-push-sandbox-copy-run.md:19,28`, `docs/memory/INDEX.md`  | 결정 2 에 맞춰 갱신하거나 닫는다(`sas-memory-manager` 몫)                                                                                                                                                                                                                                             |
| 바꾸지 않음                                                                          | `.github/workflows/ci.yml`(CI 는 제자리로 돈다), `vitest.config.ts`, `knip.config.ts`                                                                                                                                                                                                                 |

### 1.8 plan 작업 단위 제안

1. **[사용자 확인]** A1(`-- vitest`)과 A2(`-- node …/vitest.mjs`) 중 선택, `--dest` 값, `test:mutation` 포함 여부를 정한다.
2. `package.json` 세 스크립트를 바꾸고 `testSandbox.ts`·테스트를 지운다. `eslint.config.ts:425` 를 고친다. `eslint.config.ts` 는 설정 보호 대상이면 사용자가 적용한다.
3. `harness/` 의 계약·도우미 3파일(`testSelection.contract`·`vitestProbe`·`sasDevcManifest.guard`)을 고친다. **5.1 의 보호 복구 전에 한다.**
4. A1 이면 E1 을 넣는다. `suppressionTools.guard.source-scan.test.ts` 게이트 표에 `test`(vitest·test), `test:coverage`(vitest·coverage, 필수 인자 `--coverage`), `test:harness` 를 추가한다(sas-devc 집행 예 `sas-devc/src/harness/__tests__/suppressionTools.guard.source-scan.test.ts:63-71,100-126`).
5. [거버넌스 E3] testSelection 에 관계 단언을 넣는다. `--mode` 가 없을 것, 세 스크립트의 `--dest` 가 같을 것, collect 앞부분이 `reportsDirectory` 와 같을 것.
6. README·메모를 갱신한다.
7. 검증: Linux 클론에서 `pnpm test`·`pnpm run test:harness`·`pnpm run test:coverage`(`--mode` 없이 실행하면 제자리)와 copy 강제 실행 1회. 실제 `/workspace` 에서 `pnpm test` 를 돌려 사본 경로가 쓰이는지 확인하는 것은 사용자 확인 뒤에 한다.

### 1.9 남는 불확실성

- Windows 실패는 문서·소스 근거의 추론이다(host-only 미검증).
- 오프라인 prepare 는 원본 store 가 락파일의 모든 패키지를 이미 가진다는 전제다. 의존성을 바꾼 뒤 원본에서 `pnpm install` 을 하지 않으면 prepare 가 exit 2 로 끝난다(미시험).
- v9fs 증분 동기화 시간은 부하에 따라 15~62초로 흔들렸다.

---

## 2. prePushSandbox

### 2.1 사실

- [사실] `.husky/pre-push` 는 `stat -f -c %T .` 결과가 `v9fs` 면 `node scripts/prePushSandbox.ts` 로 push 대상 커밋마다 임시 클론에서 `/bin/sh -e .husky/pre-push` 를 다시 돌리고, 아니면 제자리에서 7게이트를 돈다(`.husky/pre-push`, `scripts/prePushSandbox.ts:50-99`).
- [사실] sas-devc 의 `.husky/pre-push` 는 v9fs 분기 없이 8게이트를 제자리에서 돌고, 테스트 게이트(`test:strict`)만 copy run 으로 감싼다(`sas-devc/.husky/pre-push`, `sas-devc/package.json:50`).
- [사실] 상류 설계는 「push 대상 커밋을 클론해 검사하는 방식」과 「원본에 남는 정적 검사의 사본 실행」을 범위 밖으로 둔다(`sas-devc/docs/memory/copy/copy-design.md:54-58`).
- [사실] Git 문서는 pre-push 로 push 를 막을 수 있다고만 하고 검사 대상은 정하지 않는다(<https://git-scm.com/docs/githooks#_pre_push>). husky 문서는 훅에서 스크립트 명령을 그대로 돌리는 형태를 기본으로 든다(<https://typicode.github.io/husky/get-started.html>).
- [사실] 사용자 결정(2026-11-14, 메모 gate-role-models): 「훅은 sas-devc 를 모범으로, v9fs 위 push 는 push 대상 커밋을 Linux 임시 클론에서 검사」. 후속 메모(2026-11-18)는 #65 해결 뒤 copy run 통일을 검토하라고 한다. 상류 #65 는 닫혔다(Codex 가 GitHub MCP 로 확인).
- [사실] Linux 클론 기준 pre-push 합계는 약 2분 40초이고, 대부분 `lint:strict`·`test:coverage` 다(README 「push 직전 훅」). v9fs 위 정적 게이트 6개의 제자리 시간은 **측정한 적이 없다**. 사용자 메모 verify-in-linux-clone 은 /workspace 의 I/O 가 약 30배 느리다고 적었다.

### 2.2 대안 비교 **[충돌]**

| 안                                                                                                                                | 지지                             | 얻는 것                                                                                                                                                            | 잃는 것                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. sas-devc 방식**: 분기·`prePushSandbox.ts`·`lib/sandbox.ts` 삭제, 7게이트 제자리, `test:coverage` 만 copy run                 | 거버넌스                         | 훅이 sas-devc 와 같아진다. 저장소 전용 실행기가 0개다. 잔여 제약 1·2 가 모두 사라진다. 약 850행이 빠진다(`prePushSandbox.ts` 99, 테스트 488, `lib/sandbox.ts` 261) | ① push 한 커밋이 아니라 작업 트리를 검사한다. 미커밋 변경이 있거나 다른 ref 를 push 하면 결과가 다를 수 있고, CI 가 백스톱이다. ② v9fs 위 정적 게이트 6개가 느려진다(미측정). 시간 제한은 없어 실패가 아니라 대기 시간 문제다(추론) |
| **B. 커밋 검사 유지**: `prePushSandbox.ts` 를 두고 `test:coverage` 만 copy run 으로 감싼다(클론 안에서는 auto 가 제자리를 고른다) | Codex(Sol)·실측 페르소나         | push 대상 커밋을 정확히 검사한다. 정적 게이트도 Linux 에서 돈다                                                                                                    | 저장소 전용 실행기가 남는다. 상류가 범위 밖으로 둔 기능을 혼자 유지한다                                                                                                                                                             |
| C. 게이트 체인 전체를 `copy run -- /bin/sh -e <스크립트>` 로                                                                      | 없음(거버넌스가 비권장으로 제시) | 공용 도구만 쓰고 빠르다(추론)                                                                                                                                      | 상류가 범위 밖으로 둔 쓰임새다. 공용 수집기가 셸 안의 게이트를 보지 못한다. 커밋 정확성도 없다                                                                                                                                      |

거버넌스의 예외 판정: 커밋 검사는 정당한 예외의 세 조건을 모두 충족하지 못한다.

- 표준이 없는가: 아니다. sas-devc 훅이 모범이고, 커밋 단위 정확성은 CI(`fetch-depth: 0`, 같은 커밋 검증·빌드)가 맡는다.
- 근거가 확실한가: 아니다. 원래 이유는 v9fs 테스트 시간 초과였고, 그것은 copy run 이 해결한다.
- 범위가 작은가: 아니다. 실행기·테스트·훅 분기·계약 테스트가 걸려 있다.

Codex·실측 페르소나는 이와 달리 「작업 트리 기준인 copy run 은 의미가 다른 검사라 커밋 기준 검사를 대체하지 못한다」를 근거로 유지를 권했다. 도메인 판정이 갈리므로 메인은 어느 쪽도 확정하지 않는다.

### 2.3 잔여 제약 2건의 정리

| 제약                                                      | A 에서                                                                                                                                                    | B 에서                                                                                                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. v9fs 인데 셸 `stat` 판별이 실패하면 제자리 체인으로 감 | 셸 판별이 사라진다. 남는 판별은 copy 의 Node `statfs` 하나이고, 실패해도 결과는 맞고 느려질 뿐이다. 실제 모드는 copy 결과의 `data.mode` 로 확인할 수 있다 | 셸 판별은 남는다. 다만 제자리 체인의 `test:coverage` 가 copy run 의 Node 판별을 따로 받으므로, 셸 판별만 실패하면 정적 게이트만 느려지고 테스트는 사본에서 돈다(추론) |
| 2. `test:coverage` 에 두 번째 v9fs 판별이 없음            | 해소(R1·R4)                                                                                                                                               | 해소. `test:coverage` 를 copy run 으로 감싸는 것은 1장 결정이므로 2장과 무관하게 해결된다                                                                             |

### 2.4 권고

- [권고] 2장은 **사용자 결정 사안**으로 plan 에 올린다. 앞선 사용자 결정(2026-11-14)을 바꾸는 사안이고 도메인 판정이 갈렸기 때문이다.
- 판단 재료로 v9fs 위 정적 게이트 6개(`typecheck`·`lint:strict`·`format:check`·`knip`·`jscpd`·`secretlint`)의 제자리 시간을 측정할 것을 제안한다. `/workspace` 에서 원본을 바꾸지 않는 명령이지만 실행 검증이므로 사용자 확인 뒤에 한다.
- [의견, 메인] 측정 결과가 수 분 이내면 A 가 공용 하네스 우선 원칙에 더 맞다. 크게 느리면 B 를 유지하되, 그 이유(v9fs 정적 게이트 비용)를 README 와 메모에 적고, 실측값과 함께 상류 검토 요청 이슈로 올릴지 정한다(거버넌스 §4-2 조건부 후보).
- 어느 안이든 1장에서 `test:coverage` 를 copy run 으로 감싸는 것은 같다. 그러면 후속 메모의 trigger(#65)는 충족되므로 메모를 닫거나 결정 내용으로 갱신한다.

### 2.5 plan 작업 단위 제안

1. **[사용자 확인]** v9fs 정적 게이트 시간 측정 허락 → 측정 → A 와 B 중 선택.
2. A 를 고르면 다음을 한다.
   - `.husky/pre-push` 의 2번 구역을 지운다.
   - `prePushSandbox.ts`·`lib/sandbox.ts`·각 테스트를 지운다.
   - `eslint.config.ts:424` 예외를 지운다.
   - `harness/wiki-documents/__tests__/gitHooks.contract.test.ts` 의 v9fs 위임 describe(288-325행)와 `SANDBOX` 상수(74행)를 지우고 「pre-push 본문의 호출 = 필수 게이트 집합, 각 1회, `node` 호출 0건」을 단언한다([거버넌스] E5).
   - README 「git 훅과 CI」 에 「push 직전 검사는 작업 트리를 본다, 커밋 정확성은 CI」를 적는다.
   - 사용자 메모 gate-role-models 를 갱신한다.
3. B 를 고르면 다음을 한다.
   - `prePushSandbox.ts` 는 그대로 둔다.
   - README 와 메모에 유지 이유를 적는다.
   - 후속 메모를 「검토 완료, 유지」로 닫는다.
4. (선택, [거버넌스] E4) `eslint.config.ts` 에 `no-restricted-imports` 로 `node:fs` 의 `statfs`·`statfsSync` import 를 금지한다(A 일 때 R5 집행). B 에서는 `lib/sandbox.ts` 를 예외로 두어야 하므로 실익이 작다.

---

## 3. 상류 이슈 후보 재판정 (6977d52 기준)

출처: 커밋 `1974c35`·`311717b`·`1ae9508` 본문의 「Phase 7 상류 후보」와 P3·P5 후보. Codex(Sol) 는 W 의 설치 패키지를 메모리 입력으로 호출해 재현했고, GitHub MCP 로 열린 8건·닫힌 72건의 제목과 관련 본문·종료 의견을 확인했다. `U/` 는 상류 `harness/common-ts/`.

### 3.1 판정표 [사실]

| ID  | 후보                                                                 | 상류 상태        | 근거                                                                                                                                                                                                                                                          | 기존 이슈                                                |
| --- | -------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| A01 | P3a rule-decisions 가 한 줄/여러 줄 객체 리터럴 차이를 불일치로 판정 | **부분**         | 940dd70 은 직접 배열·객체와 출력 소스 비교의 경계를 설명했으나 「공백 무시」 문장은 남았다. `canonicalPrinted` 는 TS 출력 문자열을 비교한다. 줄바꿈만 접은 입력이 불일치했다(`U/core/collect/ruleDecisions.ts:55-106`, `U/docs/repository-checks.md:305-313`) | #72 닫힘(키 순서 문서 수정으로 종료). 줄바꿈은 관련 후속 |
| A02 | P3b eslint-comments 이름 공간이 프리셋과 겹쳐 두 번 보고             | 미해결           | 공용 팩토리가 `eslint-comments` 에 플러그인을 등록한다. 프리셋과 합성하자 같은 `no-unlimited-disable` 이 두 ID 로 나왔다(`U/eslint/config.ts:129-149`). 이 저장소는 겹치는 5개를 끈다(`eslint.config.ts:462-477`)                                             | — (#37 은 블록 name 중복)                                |
| A03 | P5c 승인 파일 이름·첫 `$schema` 검사를 ESLint JSON 규칙으로          | 미해결           | fe72cc6 은 JSON 중복 멤버 진단만 보강했다(`U/core/collect/jsonDocument.ts:120-125`). 이 저장소는 Vitest 가드가 맡는다(`harness/enforce/__tests__/approvalFiles.guard.source-scan.test.ts:31-76`). 참고: <https://github.com/eslint/json>                      | —                                                        |
| A04 | P5d gitlink SHA 와 설치본 출처의 일치                                | 미해결           | 설치 패키지 버전은 `0.0.0` 이다. 230e372 는 설치본 밖 **경로**만 출력한다(`U/../install.sh:400-444`, `harness/common-ts/package.json:3`)                                                                                                                      | **#6 닫힘·계획 없음**(설치본 파일 목록·해시)과 겹친다    |
| A05 | 호출별 금지 인자 정책(`forbiddenArgv`)                               | 미해결           | 공개 정책은 `requiredArgv`·`requiredTargets` 만 받는다(`U/core/pure/suppressionInvocations.ts:11-18,92-135`)                                                                                                                                                  | —                                                        |
| A06 | 검사 없이 끝나는 옵션(도움말·버전·설정 출력)                         | 미해결           | ESLint `--help`, tsc `--showConfig` 가 통과했다(`:177-208,216-228`)                                                                                                                                                                                           | — (#32 열림은 common-ts 자체 도움말)                     |
| A07 | tsc 불리언 값·대소문자·별칭                                          | **부분**         | 분리된 `--noEmit false`, `--NOCHECK`, `--skipDefaultLibCheck` 가 통과했다(`:91,146-160`)                                                                                                                                                                      | —                                                        |
| A08 | secretlint 13 옵션(`--secretlintrc` 류·마스킹 해제 별칭)             | 미해결           | 공용 목록은 `--ignore-path`·`--rcfile` 뿐이다(`:97-112`)                                                                                                                                                                                                      | —                                                        |
| A09 | ESLint `--fix`·`--quiet`·`--no-config-lookup`                        | 미해결           | 세 옵션 모두 통과했다. 공용의 `--quiet` 는 Stylelint 항목이다                                                                                                                                                                                                 | —                                                        |
| A10 | jscpd `--update-baseline`                                            | 미해결           | 통과했다(`:124-129`)                                                                                                                                                                                                                                          | —                                                        |
| A11 | 빈 호출 수집 통과                                                    | 미해결           | `invocations: []` 가 통과했다(`:269-289`)                                                                                                                                                                                                                     | —                                                        |
| A12 | 확장자 없는 훅·YAML 호출 미수집                                      | 미해결           | `hook`·`ci.yml` 이 진단 없이 0건이었다(`U/core/collect/suppressionInvocations.ts:610-618`)                                                                                                                                                                    | — (#76 은 다른 수집기)                                   |
| A13 | Prettier 미지원                                                      | 미해결           | 분석기 목록에 없다(`:24-33`)                                                                                                                                                                                                                                  | —                                                        |
| A14 | `requiredArgv` 밖 ESLint `--rule` 일괄 거부                          | 미해결·정책 제안 | 강화용 `--rule` 도 거부한다(`U/core/pure/suppressionInvocations.ts:234-266`). 이 저장소는 필수 인자로 지정해 현 구성은 통과한다                                                                                                                               | —                                                        |
| A15 | secretlint 설정 모델(options·severity·preset 안 rules)               | 미해결           | `/rules/0/options/allows` 를 알 수 없는 설정으로 거부했다(`U/core/pure/suppressionSettings.ts:145-195,263-265`)                                                                                                                                               | —                                                        |
| A16 | 실효 제외 경로 수집이 ESLint·Stylelint 뿐                            | 미해결           | `U/docs/checks/suppression-tools.md:27-37`                                                                                                                                                                                                                    | —                                                        |
| A17 | `pathClass` 가 루트 `.` 를 표현하지 못함                             | 미해결           | `U/core/pure/grants.ts:224-231,402-407`. 이 저장소에서는 재현되지 않는다                                                                                                                                                                                      | —                                                        |
| A18 | 도구 기본값을 소비자가 채움                                          | 미해결·편의 제안 | `suppression-tools.md:29-35`                                                                                                                                                                                                                                  | —                                                        |
| A19 | knip `rules`·`ignoreIssues`·`include`·`exclude` 미지원               | 미해결           | `/rules/exports` 를 거부했다. `tags` 는 미실측                                                                                                                                                                                                                | —                                                        |
| A20 | jscpd `baseline`·`failOnNewClones`·`failOnEmpty`·`path` 미지원       | 미해결           | `/failOnEmpty` 를 거부했다                                                                                                                                                                                                                                    | —                                                        |
| A21 | `pathClass`·config 순서 민감                                         | 미해결·정책 제안 | `grants.ts:234-238`. 순서만 바꾼 재현은 미실행                                                                                                                                                                                                                | —                                                        |
| A22 | config·pathClass 기준 트리 증거 수집기 부재                          | 미해결           | `U/core/pure/grantHistory.ts:129-158`                                                                                                                                                                                                                         | —                                                        |

요청이 지목한 이슈 상태 [사실, GitHub MCP]: #65(copy run 서브모듈)·#67(citations `/` 링크)·#75(억제 차단 메시지 안내)·#76(금지 검사 확장자) 모두 **닫힘·완료**.

### 3.2 묶음과 등록 순서 [권고]

원칙은 하나의 이슈에 하나의 결함이나 제안을 담는 것이고, 등록 형식은 증상·원인·영향·제안·완료 조건이다. 22건을 모두 개별 이슈로 올린다. 재료(한 줄씩)는 Codex 결과에 있으며 본문 초안은 쓰지 않았다.

| 순위               | 묶음                                                                      | 이유                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 (재현된 결함)    | A02, A05, A06, A07, A08, A09, A10, A11, A12, A13, A15, A16, A19, A20, A22 | 공용 검사가 실제 약화를 통과시키거나, 공용 수집이 0건·이중 보고를 낸다. 이 저장소가 보강 규칙(temporary)으로 대신 막고 있으므로 상류가 고치면 보강을 지울 수 있다 |
| 2 (후속 이슈)      | A01                                                                       | #72 종료 의견을 인용해 「줄바꿈은 여전히 불일치」를 재현 표본과 함께 후속 이슈로 올린다                                                                           |
| 3 (정책·편의 제안) | A03, A14, A17, A18, A21                                                   | 현재 실패를 확인한 결함이 아니다. 우선순위를 낮춰 올리거나 보류한다                                                                                               |
| 보류               | A04                                                                       | #6 이 「계획 없음」으로 닫혔다. 구체적인 CI 사용 사례가 생길 때 #6 재논의로 처리한다(새 이슈 금지)                                                                |
| 제외               | Windows 호스트 검증, WSL·v9fs 전용 시간·분기 조정                         | 플랫폼 전용이다. v9fs 위 Codex 탐색 문제는 기존 #79(열림)에 연결된다                                                                                              |

**[충돌] copy run 의 셸 없는 실행(1.4)을 상류 후보로 올릴지**

- 실측 페르소나: 플랫폼 전용이라 대상이 아니다.
- 거버넌스: 증상을 특정 소비자가 아니라 OS 공통 문제로 적으면 기준에 맞는다. Windows 실측으로 실패를 확인한 뒤에만 올린다.
- [의견, 메인] 올린다면 제안을 플랫폼 중립으로 적어야 한다. 예: 「도구 명령을 셸 없이 PATH 로만 찾기 때문에 패키지 bin 이 실행 파일이 아닌 환경에서 문서 예시가 돌지 않는다. 패키지 bin 을 현재 node 로 띄우는 해석을 검토해 달라」. 등록 여부는 사용자 판단이다.

### 3.3 plan 작업 단위 제안

1. **[사용자 확인]** 등록 범위(순위 1 전체 / 일부)와 등록 시점. 이슈 게시는 사용자 승인 뒤에만 한다.
2. 각 이슈 본문 작성(증상·원인·영향·제안·완료 조건, 이 저장소의 보강 규칙 위치를 재현 근거로).
3. 이 저장소 보강 규칙의 `temporary(condition)` 에 이슈 번호를 연결한다(`harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts`·`suppressionSettings.guard.source-scan.test.ts`). **5.1 의 보호 복구 전에 한다.**

---

## 4. 6977d52 가 이 저장소에 요구하는 것

| 변경                                                | 커밋             | 영향                                                                                                                                                                                                   | 권고                                                                                                                                                                                                                                                                              | 근거                                                                                                                                                                                |
| --------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 금지 표지 확장자 무관 스캔                          | fff5d29, fe72cc6 | **자동**. `suppression:secretlint` 는 이미 `--include '**/*'`·`--forbidden-type secretlint` 를 쓰므로 `.sh`·`.toml`·확장자 없는 파일의 표지를 이제 잡는다(텍스트 API 로 세 표본 모두 `forbidden` 확인) | **README 갱신**. `README.md` 「git 훅과 CI」 의 「공용 수집기가 `.sh`·`.toml`·확장자 없는 파일을 건너뛰어 … 잡히지 않는다(sas-devc #76)」 문장을 지우거나 바꾼다. v9fs 위 「약 50초」는 새 수집 범위에서 다시 잰 값이 아니다                                                      | `U/docs/checks/suppression-grants-cli.md:17-49`, `U/core/collect/suppressionGit.ts:938-954`, `package.json:37-38`                                                                   |
| 승인 실패 진단                                      | 69da7cd          | 자동                                                                                                                                                                                                   | 이미 적용, 조치 없음                                                                                                                                                                                                                                                              | `U/core/pure/suppressionMessages.ts:3-23`, #75                                                                                                                                      |
| import-equals 바인딩                                | d748a23          | 자동                                                                                                                                                                                                   | 이미 적용, 조치 없음. 소유 TS 에 해당 형태 없음                                                                                                                                                                                                                                   | `U/eslint/bindings.ts:133-138`, #77                                                                                                                                                 |
| 금지 파일명 패턴 생략 기본값                        | d8d33fc          | 없음. 이 저장소는 명시적으로 넘긴다                                                                                                                                                                    | 조치 없음                                                                                                                                                                                                                                                                         | `eslint.config.ts:47-55`, #71                                                                                                                                                       |
| restricted-messages 프로젝트 확장(`additionalFile`) | 488d718, fe72cc6 | opt-in                                                                                                                                                                                                 | **채택 권고(Codex)**. 순수 추가 항목은 `eslint/no-restricted-properties` 하나다. 기존 `import-x` 별칭 고정이 공용의 제공자별 별칭 탐색으로 바뀌므로, 같은 규칙이 검사되는지 확인한 뒤 포함 관계 가드를 정리한다                                                                   | `U/docs/checks/restricted-messages.md:95-133`, `harness/enforce/restricted-messages.json:3-24`, `harness/enforce/__tests__/restrictedMessages.guard.source-scan.test.ts:41-70`, #74 |
| explicit-rules 프로젝트 확장                        | 488d718          | opt-in                                                                                                                                                                                                 | 보류. 프로젝트 추가 규칙이 없다                                                                                                                                                                                                                                                   | `U/docs/explicit-rules.md:26-71`                                                                                                                                                    |
| citations 위키 링크·루트 링크 진단                  | 36331cb, 99bf490 | opt-in                                                                                                                                                                                                 | **`docs/memory` 만 채택 권고**. 실제 문서에 실행해 `docs/memory` 0건, `wiki` 18건(`missing-heading` 9, `missing-path` 9)이었다. wiki 는 게시용 앵커 해석(`교차-투자·중복-관계`)과 공용의 제목 전체 대조(`교차 투자·중복 관계`)가 달라, 18건을 끊긴 링크로 볼 근거가 없어 보류한다 | `U/docs/checks/citations.md:36-38,78-83,95-137`, `scripts/lib/derive.ts:78-87`, #66·#67                                                                                             |
| 테스트 프로젝트 소유 검사                           | b6461bb          | opt-in                                                                                                                                                                                                 | 보류. 현재 위반은 미확인이다. 넣는다면 `vitest list --filesOnly --json` 결과를 쓰고 글롭을 다시 해석하지 않는다                                                                                                                                                                   | `U/docs/repository-checks.md:121-151`, `vitest.config.ts:4-30`, #68                                                                                                                 |
| copy 서브모듈                                       | 50ff2ab, e8a0cd4 | opt-in                                                                                                                                                                                                 | 1장에서 채택                                                                                                                                                                                                                                                                      | #65                                                                                                                                                                                 |
| 설치기 트리 안내·빌드 의존성 정리                   | 230e372, 6977d52 | 재설치 때 자동                                                                                                                                                                                         | 이미 사용했다(21493a9 에서 오래된 파일 19개 제거). 재설치하면 상류 체크아웃의 `node_modules` 가 지워진다는 점만 기억한다                                                                                                                                                          | `sas-devc/install.sh:190-266,400-469`, #80                                                                                                                                          |

plan 작업 단위 제안

1. README 의 #76 문장을 고친다(작음).
2. **[사용자 확인]** restricted-messages `additionalFile` 로 옮길지 정한다. 옮긴다면 `restricted-messages.json` 을 추가분만 담게 줄이고 가드를 고친다(`harness/` 편집이므로 5.1 전).
3. **[사용자 확인]** citations 를 `docs/memory` 에 걸지 정한다. 건다면 `harness/enforce/__tests__/` 에 집행 테스트를 하나 추가한다(5.1 전). wiki 18건은 후속 과제로 남긴다.

---

## 5. 마무리 절차

### 5.1 `harness/` 보호 복구

사실

- [사실, Read] 현재 작업 트리의 `harness/common-hooks/config/protectedPaths.json` 의 `entries` 는 `**/harness/common-hooks/**` 로 시작하고 `**/harness/**` 항목이 없다.
- [사실, Read] 상류 원본 `sas-devc/harness/common-hooks/config/protectedPaths.json:11-15` 의 첫 항목은 `{"path": "**/harness/**", "block": ["write", "bash"], "reason": "harness 폴더 잠금"}` 이다. git status 상 HEAD 와 다른 점은 이 항목 삭제뿐이다(미커밋 `M`).
- [사실] 이 파일은 `**/harness/common-hooks/**`(write·bash) 대상이다. 에이전트는 Bash 로 읽거나 쓸 수 없고(이번 조사에서 `git diff -- <이 파일>` 도 막혔다), 쓰기 도구로도 고칠 수 없다.
- [사실] 패턴은 `**/` 로 시작하므로 위치와 상관없이 `/harness/` 를 포함한 모든 경로에 걸린다(`pathRules` 2번째 문장). 복구 뒤에는 스크래치패드 클론의 `harness/...` 를 가리키는 Bash 명령도 막힌다(예: `git -C <클론> add harness/...`, `vitest run harness/...`). 경로를 명령에 적지 않는 `pnpm run test:harness` 같은 호출은 걸리지 않는다(추론, 훅은 명령 문자열의 경로를 본다).

권고 순서

1. 이번 phase 의 `harness/` 편집(1.8-3·4·5, 2.5-2, 3.3-3, 4-2·3, 6.4-1)과 그 검증·커밋을 **먼저 모두 끝낸다**.
2. 사용자가 직접 `git restore harness/common-hooks/config/protectedPaths.json` 를 실행한다. HEAD 와 같아지므로 커밋이 필요 없다.
3. 확인
   - 에이전트가 Read 로 파일 첫 항목이 `**/harness/**` 인지 본다.
   - `git status --short` 출력에 이 파일이 없는지 본다(경로를 인자로 주지 않는다).
   - 무해한 Bash 시험 하나(예: `ls harness/enforce`)가 「harness 폴더 잠금」으로 막히는지 본다.
4. 복구 뒤 `harness/` 를 고쳐야 하면 `blocked-edit-fallback` 스킬로 스크래치패드에 변경안을 만들어 사용자가 적용하게 한다. 검증은 `pnpm run <스크립트>` 처럼 경로를 적지 않는 호출로 한다. 선택한 테스트만 돌려야 하면 사용자에게 명령을 안내한다.

불확실성: 사용자가 보호를 해제한 원래 의도(이번 phase 의 harness 편집용인지)는 기록이 없다(추론). plan 에서 사용자에게 확인한다.

### 5.2 전역 ECC 훅 `pre:bash:commit-quality` 복구

사실 [Codex(Luna)]

- 구현: `~/.claude/scripts/hooks/pre-bash-commit-quality.js`. 디스패처는 **strict 프로필에서만** 이 훅을 등록한다(`~/.claude/scripts/hooks/bash-hook-dispatcher.js:43-45`).
- 디스패처는 훅마다 `isHookEnabled` 를 확인한다(`:135`). `ECC_DISABLED_HOOKS` 는 쉼표로 나누고 공백을 지운 뒤 소문자 ID 집합으로 읽는다(`~/.claude/scripts/lib/hook-flags.js:88-139`).
- 대상: `git commit` 이 든 Bash 입력. `--amend` 와 staged 파일 0건은 통과시킨다(`pre-bash-commit-quality.js:417-433`). 내용 검사는 staged `.js/.jsx/.ts/.tsx/.py/.go/.rs` 만 한다(`:28,55-57`).
- 검사 항목: `console.log`(경고), `debugger`(오류), 이슈 번호 없는 TODO/FIXME(정보), API 키·토큰 형태(오류), 사용 가능한 린터 실행(`:101-159,344-366`).
- `-m` 메시지는 conventional 형식·72자·첫 글자 대문자 금지·끝 마침표 금지를 본다. 모두 **경고**라 단독으로는 막지 않는다. 오류가 있으면 exit 2 로 막는다(`:174-225,497-505`).
- 입력은 stdin JSON 의 `tool_input.command` 이고, staged 내용은 현재 cwd 에서 `git diff --cached`·`git show :<경로>` 로 읽는다(`:28-47,412-419`).
- 사용자 메모 `commit-quality-hook-off.md` 는 공용 하네스 적용 전까지 꺼 두고, 되살린 뒤 문서 커밋과 `.ts` 커밋에서 확인하라고 적었다.

[추론] 이 저장소의 커밋에서 걸릴 수 있는 것

- 문서만 staged 한 커밋은 내용 검사 대상이 아니라 형식 경고만 낸다. `feed:` 는 conventional type 목록에 없어 경고가 나지만 막지는 않는다.
- `.ts` 커밋은 `debugger`·시크릿 형태·린터 오류가 있을 때만 막힌다. 린터 실행이 이 저장소의 타입 인식 ESLint 설정을 쓰는지는 미확인이다.
- 현재 사용자의 ECC 훅 프로필이 strict 인지는 settings 를 읽지 않아 **미확인**이다.

권고 절차

1. 사용자가 `ECC_DISABLED_HOOKS` 에서 `pre:bash:commit-quality` 를 빼고 Claude Code 를 다시 시작한다.
2. Linux 임시 클론(스크래치패드에 새로 만든다)에서 시험한다.
   - (a) `docs/` 파일 하나를 바꾸고 Claude 의 Bash 도구로 `git commit -m "docs: 커밋 품질 훅 확인"` 을 실행한다. 통과하는지, 경고가 무엇인지 본다.
   - (b) `scripts/` 의 `.ts` 파일 하나에 무해한 변경(주석 등)을 하고 같은 방식으로 커밋한다. 통과하는지 본다.
   - (c) 부정 대조로 `.ts` 에 `debugger;` 를 넣고 커밋이 막히는지 본다. 그 클론은 버린다.
   - 실제 경로(디스패처 → 훅)를 시험하려면 Claude 의 Bash 도구로 커밋해야 한다. 스크립트를 stdin JSON 으로 직접 부르면 `ECC_DISABLED_HOOKS` 처리를 거치지 않는다.
   - 경로 지정 커밋을 하는 이 저장소의 관례(사용자 메모 harness-next-prd)도 한 번 시험한다.
   - 클론의 커밋은 `/workspace` 에 반영하지 않는다.
3. 메모를 갱신하거나 닫는다(`sas-memory-manager` 몫).

### 5.3 Windows 호스트 검증 요청 목록

사용자 메모 windows-verification-last 에 따라 마지막에 한 번에 요청한다. 모두 **host-only 미검증**이다.

| #   | 항목                                              | 기대 / 확인할 것                                                                                                                                                                |
| --- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | `node -v`, `pnpm -v`                              | `engines.node >=24.15.0`, `packageManager` pnpm 12.16.1 과 일치                                                                                                                 |
| W2  | `pnpm install`                                    | `prepare: husky` 성공, `file:harness/common-ts` 해석                                                                                                                            |
| W3  | `stat -f -c %T .`(Git Bash)                       | `v9fs` 가 아님. 실패하거나 다른 값이어도 정상(제자리 경로). 결정 2 에서 A 를 고르면 항목 자체가 없어진다                                                                        |
| W4  | `pnpm run typecheck`, `pnpm run lint:strict` 시간 | 훅 대기 시간 판단 재료                                                                                                                                                          |
| W5  | `pnpm test`, `pnpm run test:harness`              | **copy run 대체 뒤 추가**: A1 이면 `spawn vitest ENOENT`·exit 2 로 실패할 것으로 예상(1.4). A2 면 통과해야 한다. stderr 의 `common-ts/copy` 결과 줄에서 mode 가 제자리인지 본다 |
| W6  | `pnpm run test:coverage`                          | **추가**: W5 와 같다. 제자리 모드라 `--collect` 를 하지 않고 보고서가 `logs/coverage` 에 직접 생기는지 본다                                                                     |
| W7  | `--dest /tmp/sas-wiki/test`                       | **추가**: 제자리 모드에서는 만들지 않아야 한다(추론, 미검증)                                                                                                                    |
| W8  | 훅 시간: pre-commit(문서 1건 커밋), pre-push      | 결정 2 의 형태대로                                                                                                                                                              |
| R1  | 알려진 위험 `GIT_CONFIG_GLOBAL=/dev/null`         | `scripts/__tests__/exampleVault.identity.test.ts:27-30`(격리로 safe.directory 설정이 사라질 수 있음), 관련 Windows 주석 `scripts/__tests__/cli.contract.test.ts:55`             |
| R2  | 알려진 위험 `sh` 로 훅을 띄우는 테스트            | `harness/wiki-documents/__tests__/gitHooks.contract.test.ts:182,217,370,389`(`spawnSync('sh', …)`) — Git Bash 의 `sh` 해석 여부                                                 |
| R3  | 알려진 위험 uuid                                  | `gitHooks.contract.test.ts:154-156`(devDependency 단언). 미설치 호스트에서 `checkDocIds` 가 실패할 수 있다                                                                      |

---

## 6. 저장소 후속 4건

| 항목                                                    | 사실                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 규모                               | 권고                                                                                                                                                                                                        |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) scripts 스캔 도우미에 `@sourceScan` 태그            | 공용 source-scan 검사는 태그가 붙은 함수를 직접 부르는 테스트에 `.source-scan` 이름을 요구한다(없으면 `missing-source-scan`, 반대면 `unneeded-source-scan`). 태그가 없으면 호출 그래프를 따라가지 않는다(`harness/common-ts/docs/checks/source-scan.md:3,67,102`). 정의 위치는 `scripts/test-utils/trackedScan.ts:382`(listTracked)·`:432`(scanTracked)와 `scripts/test-utils/sourceSyntax.ts:81,118,149`(export 3개)다. 문자열 참조는 39·27·5건이고 `*.source-scan.test.ts` 는 18개다. **이 저장소는 공용 source-scan 검사를 돌리지 않는다**. `harness/enforce` 에 해당 호출이 없고, 분류는 파일명 관례와 `vitest.config.mutation.ts:18` 의 뮤테이션 제외뿐이다 | 중간(검사 도입 + 태그 + 이름 대조) | **보류**. 태그만 붙이면 효과가 없다. 공용 source-scan 검사를 집행 테스트로 들일 때 한 단위로 처리하는 후속 과제로 남긴다                                                                                    |
| (b) 옛 주석의 임시 문서 참조                            | 키워드(`tdd`·`§`·`D<숫자>`) 매칭이 8파일 46행이다. `scripts/test-utils/driftedVault.ts:3,5,8`, `scripts/feeds.ts` 12행, `scripts/lib/generator.ts:109,110,112,141,183`, `scripts/test-utils/generatorRace.ts:72,262`, `scripts/__tests__/feeds.{contract,flow,suppression}.test.ts`, `summaryGenerator.build.test.ts`. `tdd` 직접 참조는 `driftedVault.ts:3`·`feeds.suppression.test.ts:19` 이다. D 번호 일부는 현행 계약·사례 식별자일 수 있다                                                                                                                                                                                                                  | 작음~중간                          | **처리**. 이번 phase 에서 `sas-refactoring-master`(e: 임시 문서를 가리키는 주석의 배경을 주석으로 옮김)에 맡긴다. 현행 식별자(`case-ids.json` 대상)와 임시 참조를 구분하는 것을 조건으로 건다               |
| (c) `documentInvariantsPrefix.commits` 의 SUBJECTS 복제 | 같은 `{ chore, feed, legacy }` 상수가 `harness/wiki-documents/__tests__/documentInvariantsPrefix.commits.test.ts:13` 과 이미 있는 `scripts/test-utils/feedSubjects.ts:14` 두 곳에 있다                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 작음(최대 2파일)                   | **처리**. 기존 `feedSubjects.ts` export 를 재사용하고 새 파일은 만들지 않는다. `harness/` 편집이므로 5.1 전에 한다. 새 import 경로가 import 경계 규칙(`#scripts/*`·far-relative)과 맞는지는 린트로 확인한다 |
| (d) `scripts/*.mjs` 껍데기 3개                          | 각 `.ts` 의 `main` 만 부른다(`scripts/summary.mjs:1`, `feeds.mjs:1`, `wiki.mjs:1`). README 는 부모 개발 서버가 이 경로를 쓰며 이전 뒤 지운다고 적었다(`README.md` 「부모가 쓰는 `.mjs` 진입점」). 부모 저장소는 이 환경에 없어 사용 여부를 **확인하지 못했다**. knip 은 entry 로 포함하고(`knip.config.ts:4,6,9`), ESLint 는 `disableTypeChecked` 만 적용한다(`eslint.config.ts:328`)                                                                                                                                                                                                                                                                            | 작음(조건 충족 시)                 | **유지**. 삭제 조건(부모 이전)이 확인되지 않았다. 사용자에게 부모 저장소 상태를 묻는 확인 항목으로만 둔다                                                                                                   |

plan 작업 단위 제안

1. (c) SUBJECTS 재사용(5.1 전).
2. (b) 주석 정리 위임. 대상 목록은 위 8파일이고 현행 식별자는 보존한다.
3. **[사용자 확인]** (d) 부모 저장소가 `.ts` 경로로 옮겼는지.
4. (a) 후속 과제로 기록(위치는 사용자와 정한다. PRD·plan 에만 두지 않는다).

---

## 7. 거버넌스 가이드 결론 요약

- **결정 1**: 통일 대상이다. `testSandbox.ts` 를 걷어내고 `test`·`test:coverage`·`test:harness`(확장 제안 `test:mutation`)를 sas-devc 처럼 `common-ts copy run` 으로 감싼다. 같은 역할의 실행기가 둘인 것은 혼용이다.
  - 근거: 공용 하네스 우선 원칙, sas-devc 실사용(`sas-devc/package.json:43-50`), #65 해소. 테스트 게이트를 공용 인자 검사(E1)로 집행할 수 있게 된다는 실익이 있다.
- **Windows 대비 node 직접 실행은 정당한 예외가 아니다**. 공용 수집기가 인식하지 못해 E1 과 호환되지 않는다. `-- vitest` 를 유지하고, 실측으로 실패가 확인되면 OS 공통 결함으로 상류에 올린다. 그동안은 「알려진 제한·미검증」으로 두는데, 이것은 사용자 확인 사항이다.
- **결정 2**: 통일 대상이다. sas-devc 방식(분기 삭제, 7게이트 제자리, 테스트만 copy run)으로 맞춘다. 커밋 검사 유지는 정당한 예외의 세 조건(표준 부재·근거 확실·범위 작음)을 충족하지 못한다. 커밋 정확성은 CI 가 맡는다. 잔여 제약 2건이 모두 사라진다. 다만 **2026-11-14 사용자 결정을 뒤집으므로 확정은 사용자 몫**이다.
- **강제 하네스**
  - E1 인자 가드에 테스트 게이트 추가
  - E2 testSelection 잠금을 실제 실행 기반 기능 테스트로 교체(수동)
  - E3 `--mode` 금지·`--dest` 공유·collect 와 보고서 폴더 일치의 관계 단언, `vitestProbe` 갱신
  - E4(선택) `statfs` import 금지
  - E5 pre-push 본문 = 필수 게이트 집합, `node` 호출 0건
  - E6 knip 으로 잔여 export 정리
- **상류 후보**: ① copy 의 셸 없는 실행(실측 확인 뒤) ② (조건부) v9fs 정적 게이트 비용 ③ (낮음) 고정 `--dest` 가 원본 하나만 받는 점.
- **사용자 확인 7건**: 결정 2 의 기존 결정 변경, 정적 게이트 측정, Windows 제한 수용, `test:mutation` 포함, 상류 등록, `--dest` 값, 메모 갱신 범위·시점.

---

## 8. 신뢰도·남은 불확실성·후속 과제

전제와 출처

- 대체 가능성(1장)은 Linux 와 실제 v9fs 원본에서 실측했다(실측 페르소나). Windows 판정은 Node 문서와 libuv 소스 두 출처에 근거한 추론이다.
- 상류 판정(3·4장)은 6977d52 코드·문서와 GitHub 이슈 조회에 근거한다(Codex Sol). 소비자 가드의 Vitest 파일은 다시 실행하지 않았다.
- 통일 판단(1·2·7장)은 거버넌스의 코드·문서 대조이고 직접 실행은 없었다.
- 5·6장의 사실은 Codex(Luna)의 파일:행 조사와 메인의 Read·git grep 이다.

신뢰도

- 1장 대체 가능성: 높음.
- 1장 Windows 형태 선택: 중간. 판정이 갈렸고 host-only 미검증이다.
- 2장: 중간. 판정이 갈렸고, 핵심 재료인 v9fs 정적 게이트 시간이 미측정이며, 앞선 사용자 결정과 충돌한다.
- 3·4장: 중상. 재현과 이슈 상태를 직접 확인했고, Git 스냅샷 통합 실행은 생략했다.
- 5장: 높음. 사용자 프로필(strict 여부)은 미확인이다.
- 6장: 중상. 부모 저장소는 미확인이다.

후속 과제(이번 phase 목적 밖)

- wiki 문서의 citations 18건 분류(게시 앵커 규칙과 공용 제목 대조의 차이).
- 공용 source-scan 검사 도입과 `@sourceScan` 태그를 한 단위로.
- 상류 이슈 본문 작성·게시(사용자 승인 뒤).
- 테스트 프로젝트 소유 검사(b6461bb) 채택 재검토.

루프: 0회. DoD 의 확인할 것 6항목과 거버넌스 결론이 모두 근거를 갖춰 충족됐다. 남은 판단 충돌 두 건(Windows 형태, 결정 2)은 추가 위임으로 풀 수 있는 사실 부족이 아니다. 앞선 사용자 결정·플랫폼 지원 범위에 관한 사용자 판단 사안이므로, 충돌을 함께 적고 신뢰도를 낮춰 종료했다.
