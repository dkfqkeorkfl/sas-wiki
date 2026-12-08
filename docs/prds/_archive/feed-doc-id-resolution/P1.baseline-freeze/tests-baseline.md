# Task 8: 변경 전 테스트 상태 (사본, 기준 커밋 f7387b9)

## 실행

- 위치: Linux 사본 `clone/` (설치: `pnpm install --offline --frozen-lockfile --ignore-scripts` 성공)
- 명령: `pnpm exec vitest run --project scripts <파일 38개>` (목록은 `tests-files.txt`, 재현 스크립트는 `proto/runtests.sh`, 원본 출력은 `tests-run.log`)
- 파일 선택 규칙: `scripts/__tests__/*.test.ts` 와 `scripts/lib/__tests__/*.test.ts` 중 이름에 `feed`·`exampleVault`·`vaultEnvParity`·`vaultVisibility`·`readme`·`suppress`·`ignore`·`gitWalk`·`cursor` 가 든 것. plan Task 7 목록의 파일(`feedPathReuse.invariant`, `gitWalk.invariant`, `exampleVault.build`, `feedSurvival*`, `feedLifecycle.invariant`, `feedDraftLeakage.visibility`, `feedVisibility.visibility`, `feedReferenceScope.invariant`, `feeds.flow`, `vaultEnvParity.visibility`, `vaultVisibility.visibility`, `readme.*.source-scan`, `feedSuppression*`, `feeds.suppression`, `summary.suppression`)을 모두 포함한다.

## 결과 (관측)

| 항목       | 값                   |
| ---------- | -------------------- |
| Test Files | **38 passed (38)**   |
| Tests      | **317 passed (317)** |
| 실패       | 없음                 |
| 소요       | 약 13초(벽시계 14초) |
| exit       | 0                    |

## 미검증

- `harness-enforce`(문서 집행 테스트) 프로젝트: **미검증** — 지시에 따라 실행하지 않았다(실행 명령에 `harness` 가 들어가 보호 훅에 막힐 수 있고, 사본에는 서브모듈 `sas-devc` 가 비어 있다). P2 에서 사용자 실행 또는 CI 결과를 근거로 삼는다.
- 전체 `pnpm run test`·`test:strict`·뮤테이션: 실행하지 않음(훅·CI 게이트의 몫).
- 이 목록 밖의 `scripts/` 테스트: 실행하지 않음.
