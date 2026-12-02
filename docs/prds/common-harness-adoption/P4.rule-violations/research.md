# P4 공용 규칙 위반 해소 — 구현 리서치

기준: 브랜치 `feat/common-harness-adoption`, HEAD `1d4933b`, 공용 하네스 `@sas/eslint-plugin-common-ts` `c0a6e91`(설치본 `harness/common-ts`, sas-devc main 도 같은 커밋). 측정은 `/tmp` 아래 Linux 클론(Node 24, pnpm 12.16.1)에서 했다. 표기: **[사실]** 실측·원문 확인, **[추론]** 사실에서 이끈 판단, **[의견]** 권고.

## 1. 요약

### 핵심 사실

- 임시 off 블록을 뺀 실측은 351건/104파일이다: `no-reference-patterns` 213(19파일, 모두 `scripts/__tests__`), `test-filename-kind` 98(warn), `vitest/valid-title` 36(9파일), `test-filename` 3, `vitest-fake-lifecycle` 1. 공용 check 는 case-ids 16, filename-tokens 98, test-targets 4.
- 별칭·먼 상대 import·Vitest 자동 복원 설정·직접 `process.env` 쓰기는 **이미 끝났다**(위반 0, 설정 `true`, 대입 0줄). 남은 일은 주석·제목, 테스트 이름, 사례 ID, `mockRestore` 1건, misplaced 1건, prettier-ignore 정책이다(3장).
- 테스트 이름 101개 중 68개는 같은 폴더에 같은 이름 소스가 있다. 주제를 target 에 합치는 개명은 이 소유 연결을 조용히 지운다(5.1). sas-devc 는 `target = 소유 모듈, kind = 반복되는 범주` 다.
- case-ids 16개 중 같은 계약은 `R3`·`AN1` 둘, 나머지 14개는 번호만 겹친 다른 계약이다(6장).
- prettier-ignore 215줄을 지우고 서식을 적용하면 61파일 +917/−224, `legacySweep` 3건만 실패하고, 그 상수를 한 줄 객체로 재구성하면 1,449·308 모두 통과한다(8.2).

### 핵심 권고

- U1 은 (d1)(소유 모듈 + 범주 kind, project kind 5~6종), 비용을 줄이려면 (b). U8 은 `seam` 삭제. U14 는 금지.
- 주석·제목은 "지금 동작과 이유" 로 다시 쓰고, 제목 머리 ID·콜론은 유지한다(다른 테스트가 접두로 블록을 찾는다).
- 순서는 수명 주기 → 주석·제목 → 사례 ID → prettier → kind 등록 → 개명 → 원장 → 임시 블록 삭제. `eslint.config.ts` 사용자 적용은 마지막 1회로 줄인다. blame 무시 목록에는 서식 커밋과 개명+참조 갱신 커밋만 넣는다.

## 2. 현재 위반 실측

### 2.1 방법 [사실]

```bash
B=/tmp/claude-1000/-workspace/<세션>/scratchpad/p4
git -c safe.directory='*' clone -q /workspace $B/c && cd $B/c
CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir <스토어>
# eslint.measure.config.ts: 기본 설정을 import 해 name 이 'sas-wiki/adoption-pending-' 로 시작하는 블록을 filter
pnpm exec eslint --config eslint.measure.config.ts --ignore-pattern eslint.measure.config.ts . -f json -o $B/measure.json  # 1분 27초
```

공용 check 는 이전 phase 의 검증 명령과 같은 인자로 돌렸다(`case-ids`, `test-targets`). 원자료: 스크래치패드 `measure.json`·`viol.txt`(위반 줄 목록)·`kinds.txt`(98파일)·`refs.txt`(파일명 참조)·`pi.txt`(prettier-ignore 목록).

### 2.2 규칙별 [사실]

212파일 중 104파일, 351건. 공용 조각을 처음 연결할 때의 측정과 같다.

| 규칙                              | 건수 | 파일 | 비고                                                                                                                                                                                       |
| --------------------------------- | ---- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `common-ts/no-reference-patterns` | 213  | 19   | 공용 `work-history-reference` 118, `numeric-source-reference` 8, 프로젝트 `norm-letter-reference` 49, `tdd-section-reference` 34, `temporary-doc-name`·`temporary-doc-word`(같은 메시지) 4 |
| `common-ts/test-filename-kind`    | 98   | 98   | warn. `<대상>.<주제>.test.ts` 의 주제가 등록되지 않은 kind                                                                                                                                 |
| `vitest/valid-title`              | 36   | 9    | 제목이 주석 패턴에 걸림(대부분 `RED`·`🔴RED(flip)`·`P5 Task 1`·`v3 P2`·`규범 X`)                                                                                                           |
| `common-ts/test-filename`         | 3    | 3    | kind 2개: `derive.render.seam`, `cursor.cli.contract`, `documentIntegrity.schema.contract`                                                                                                 |
| `common-ts/vitest-fake-lifecycle` | 1    | 1    | `scripts/__tests__/cli.entrypoints.test.ts:52` `spy.mockRestore()`                                                                                                                         |

### 2.3 주석·제목 위반의 파일별 분포 [사실]

WH=작업 이력, NUM=파일:줄, NORM=`규범 X`, TDD=`tdd §`, TMP=임시 문서 이름·낱말(`plan.md` 류·`PRD`, 두 패턴이 같은 메시지), TITLE=`valid-title`. 모두 `scripts/__tests__/`.

| 파일                            | WH  | NUM | NORM | TDD | TMP | TITLE |
| ------------------------------- | --- | --- | ---- | --- | --- | ----- |
| `deadValues.guard.test.ts`      | 23  | 0   | 22   | 11  | 0   | 6     |
| `cursor.cli.contract.test.ts`   | 14  | 3   | 10   | 7   | 4   | 4     |
| `cli.contract.test.ts`          | 27  | 0   | 1    | 1   | 0   | 4     |
| `cli.envEnum.test.ts`           | 8   | 1   | 3    | 2   | 0   | 0     |
| `build.artifactPaths.test.ts`   | 5   | 0   | 4    | 3   | 0   | 0     |
| `build.ignoreMediation.test.ts` | 10  | 0   | 0    | 1   | 0   | 2     |
| `build.chain.test.ts`           | 3   | 0   | 4    | 1   | 0   | 2     |
| `build.summaryOutput.test.ts`   | 5   | 0   | 1    | 1   | 0   | 2     |
| `build.vault.test.ts`           | 5   | 2   | 0    | 1   | 0   | 0     |
| `build.vaultRoot.test.ts`       | 1   | 1   | 3    | 2   | 0   | 0     |
| `build.envFilter.test.ts`       | 5   | 0   | 0    | 0   | 0   | 8     |
| `build.ignoreFeeds.test.ts`     | 3   | 0   | 0    | 1   | 0   | 0     |
| `build.feedSurvival.test.ts`    | 1   | 0   | 0    | 2   | 0   | 5     |
| `build.contract.test.ts`        | 1   | 0   | 1    | 0   | 0   | 3     |
| `build.payloads.test.ts`        | 2   | 1   | 0    | 0   | 0   | 0     |
| `build.uuidv7.test.ts`          | 2   | 0   | 0    | 0   | 0   | 0     |
| `cli.entrypoints.test.ts`       | 2   | 0   | 0    | 0   | 0   | 0     |
| `build.conventionScope.test.ts` | 0   | 0   | 0    | 1   | 0   | 0     |
| `build.frontmatterId.test.ts`   | 1   | 0   | 0    | 0   | 0   | 0     |

한 줄에 여러 패턴이 걸리면 패턴마다 센다. 서로 다른 위반 줄은 212줄이다.

### 2.4 공용 check [사실]

| check             | 결과                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `case-ids`        | violation 16(`common-ts/ledger/missing`). 겹치는 파일 쌍은 6장                                                                                                                                    |
| `filename-tokens` | violation 98(ESLint `test-filename-kind` 와 같은 집합)                                                                                                                                            |
| `test-targets`    | violation 4: `multipleKinds` 3(2.2 의 test-filename 3건과 같은 파일), `misplaced` 1(`scripts/__tests__/generator.multiWriter.test.ts`, 같은 이름 소스 `scripts/lib/generator.ts`). `checked: 147` |

## 3. 범위 항목별 사실 확인 — 남은 일이 있는가

| 항목                                 | 현재 상태 [사실]                                                                                                                                                                                                                | 남은 일 [추론]                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `#scripts/*`·`#harness/*` 별칭       | `package.json` `imports` 에 두 별칭이 있다(값에 `.ts`). `#scripts/`·`#harness/` import 159줄. 두 단계 이상 위로 가는 상대 import(`../../`) 0줄. `relative-near-import`·`no-far-relative-import`·`prefer-package-imports` 위반 0 | 없음. 과거 치환 커밋 `fda9ebc` 로 끝났다                                                                                   |
| Vitest 수명 주기 설정                | `vitest.config.ts` 에 `clearMocks`·`restoreMocks`·`unstubEnvs`·`unstubGlobals` 가 모두 `true`. `vitest.harness.config.ts` 는 이를 펼쳐 상속                                                                                     | 없음. 공용 `vitest-fake-lifecycle` 문서가 요구하는 세 플래그(`restoreMocks`·`unstubEnvs`·`unstubGlobals` true)를 이미 만족 |
| 직접 `process.env` 쓰기              | 대입·`delete`·`Object.assign(process.env, …)` 0줄. 읽기와 `{ ...process.env }` 복사만 있다. `vi.stubEnv`·`vi.spyOn` 은 12파일                                                                                                   | 없음(과거 커밋 `f81c8f8`)                                                                                                  |
| Vitest 수명 주기 규칙 위반           | 1건(`cli.entrypoints` 의 `mockRestore`)                                                                                                                                                                                         | 7장                                                                                                                        |
| 주석·제목                            | 2.2·2.3                                                                                                                                                                                                                         | 4장                                                                                                                        |
| 사례 ID                              | 16개                                                                                                                                                                                                                            | 6장                                                                                                                        |
| prettier-ignore                      | 215줄/61파일                                                                                                                                                                                                                    | 8장(정책 결정)                                                                                                             |
| test-targets                         | 4건                                                                                                                                                                                                                             | 5장(이름)·7장(misplaced)                                                                                                   |
| 기계 치환과 `.git-blame-ignore-revs` | 현재 목록 5커밋. 이름·서식·자동 수정 커밋이 들어 있다(`39c2043` 은 개명+확장자 변경)                                                                                                                                            | 9장                                                                                                                        |

- 린트 대상 밖에도 작업 이력 주석이 있다 [사실]: `vitest.config.ts` 의 coverage 주석(`P4 에서 실제로 발생했다`, `P3 실측 후 락인`). 공용 주석 조각의 `files` 가 `{scripts,harness}/**/*.ts` 라 루트 설정 파일은 검사하지 않는다. 이번 위반 해소 범위 밖이며, 고치려면 설정 파일 보호 여부를 먼저 확인해야 한다 [추론].
- `vitest.config.ts` 의 `documentGuardTests` 주석 "복수 종류의 뒤쪽 접미도 허용한다"는 kind 하나 문법과 맞지 않는 서술이다 [추론]. 패턴 자체는 다음 단계(수집 연결) 몫이고, 주석만 고치는 것은 가벼운 부수 수정 후보다.
- 패턴에 걸리지 않는 임시 문서 인용도 남아 있다 [사실]: 예 `generator.multiWriter.test.ts` 머리의 `plan NOT Building`, `§8 표`. 규칙 위반이 아니므로 이번 해소 목표에 넣지 않는다 [의견]. 같은 문장을 고치게 되면 함께 정리한다.

## 4. 주석·제목 재작성 기준과 샘플

### 4.1 규칙이 막는 것 [사실]

| 패턴(출처)                                | 정규식 요지                                                                    | 공용 메시지                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `work-history-reference`(공용)            | `phase/step/task` + 숫자, 단독 `P/W/T` + 숫자, 대문자 `RED`·`GREEN`·`REFACTOR` | Describe the lasting behavior instead of implementation history.     |
| `numeric-source-reference`(공용)          | `.ts:120`·`.md:3-9` 같은 파일:줄                                               | Use a durable named declaration or heading reference.                |
| `temporary-doc-reference`(공용)           | `docs/prds/`·`docs/memory/`                                                    | Reference maintained public documentation …                          |
| `temporary-doc-name`·`temporary-doc-word` | `plan.md`·`research.md`·`prd.md`, 단어 `PRD`                                   | 끝나면 보관되는 임시 문서를 가리키지 말고 배경을 주석에 적는다.      |
| `tdd-section-reference`                   | `tdd §`                                                                        | 저장소에 없는 문서의 절을 가리키지 말고 지금 동작과 이유를 적는다.   |
| `norm-letter-reference`                   | `규범 X`(대문자 한 글자)                                                       | 저장소에 없는 문서의 번호를 가리키지 말고 지금 동작과 이유를 적는다. |

- 규칙은 실제 주석만 본다. 문자열·정규식·템플릿·JSX 텍스트는 대상이 아니다(`docs/rules/no-reference-patterns.md`). 테스트 제목은 `vitest/valid-title` 의 `mustNotMatch` 로 같은 패턴(+ `%p`)을 본다.
- 공용 `work-history-reference` 는 `display-p3` 처럼 하이픈·점으로 붙은 토큰과 URL 호스트를 건너뛴다. `P4 AR1` 의 `P4` 는 걸리고 `AR1` 은 걸리지 않는다.

### 4.2 재작성 기준 [의견]

1. **지금 동작과 이유만 남긴다.** 작업 단계·커밋 시점("RED 시점에", "GREEN 후", "P5 Task 10")은 지운다. 그 문장이 담던 *이유*가 아직 참이면 현재형으로 다시 쓰고, 이유가 사라졌으면 문장을 지운다.
2. **낡은 상태 표지를 지운다.** 제목·주석의 `🔴RED`·`(RED)`·`🔴RED(flip)`·`미구현`·`오늘 exit 0` 은 지금 통과하는 테스트에 대해 거짓이다. 지우고, 그 표지가 설명하던 "무엇을 막는가"가 제목에 없으면 그 말을 넣는다.
3. **저장소 밖 문서의 절·번호(`tdd §3.12`, `규범 M`, `다이제스트 §2-D`)는 그 절이 말하던 규칙을 한 문장으로 옮긴다.** 같은 규칙이 여러 파일에 반복되면 테스트 도우미나 파일 머리 주석 한 곳에 두고 나머지는 생략한다.
4. **파일:줄 대신 선언 이름을 쓴다.** `scripts/lib/gitWalk.ts:80` → `gitWalk.ts 의 walkCursorPage`(실제 선언 이름 확인).
5. **다른 테스트를 가리킬 때는 저장소 안 경로 + 케이스 ID 를 허용한다**(예: `` `scripts/__tests__/build.artifactPaths.test.ts` 의 PL12 ``). 저장소 안의 유지되는 이름이라 패턴에 걸리지 않는다. 단 U1 로 개명하면 함께 고쳐야 하므로 경로 대신 케이스 ID 와 계약 이름만 쓰는 편이 오래간다.
6. **제목 머리의 케이스 ID 와 콜론은 유지한다.** `case-ids` 검사의 단위이고, `legacySweep`·`legacyExtension.guard` 가 `it('CN1:`·`it('MD2:` 같은 접두로 블록을 찾는다(9.1). 수집기는 맨 앞 ID 만 세므로 꼬리 괄호의 `(CQ1·CQ2 · …)` 는 추적 대상이 아니다 [사실: `repository-checks.md`]. `KY2(=LZ3)` 처럼 별칭이 둘인 제목은 ID 하나로 정한다.
   - **`P`·`W`·`T` + 숫자 ID 는 쓰지 못한다.** 공용 work-history 패턴에 걸린다. 현재 `cli.contract.test.ts:330` 의 `T3 — package.json 사람용 스크립트` 가 이 경우라 ID 를 바꿔야 한다(새 접두는 저장소에서 쓰지 않는 것으로 고르고 `rg` 로 확인) [사실: valid-title 위반 목록].
7. **결정 ID·원장 번호(`D47`, `원장 ⑬⑭`, `CX-6B`, `F-17`, `OQ-P2-5`)와 이모지 표식(`🟢`·`🟩pair`)** 의 상당수는 패턴에 걸리지 않는다. 같은 문장을 고치게 될 때 뜻으로 풀고, 그 밖에는 이번 범위에서 손대지 않는다. 따라서 lint 0 이 이런 표지의 완전 정리를 보장하지는 않는다 [추론]. `원장\s*[①-⑳]`·`\bOQ-`·`\bCX-[0-9]` 같은 프로젝트 패턴을 더할지는 측정 뒤 사용자 결정(10장 U-추가)이다.
8. 의미 보존 확인: 바꾼 문장이 원문의 단언 범위를 늘리거나 줄이지 않는지, 제목 변경 전후 `vitest list` 건수가 같은지(1,449 / 308) 본다.

### 4.3 샘플과 바꿀 예시 [사실: 원문, 의견: 예시]

| #   | 위치                                      | 원문(요지)                                                                                                     | 바꿀 예시                                                                                                                                                                                                                  |
| --- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `build.artifactPaths.test.ts:3`           | `// P5 · Task 10 — 배관 (F-17·F-29 · 경로 형태 고정) — tdd §3.12 (PL9~PL12)`                                   | `// 아티팩트 경로의 정확한 형태를 고정한다(PL9~PL12).`                                                                                                                                                                     |
| 2   | `build.artifactPaths.test.ts:5`           | `이 파일이 경로의 정확 형태를 고정하는 유일한 자리다(P4 AR1↔㉖ 선례).`                                         | `이 파일만 경로를 리터럴로 고정한다. 다른 테스트가 같은 리터럴을 다시 고정하면 이름을 바꿀 때 두 곳이 따로 논다.`                                                                                                          |
| 3   | `build.chain.test.ts:106`(제목)           | `describe('빌드 체인 선언 (BD1·BD2 · 🔴RED 미구현)'`                                                           | `describe('빌드 체인 선언 (BD1·BD2)'`                                                                                                                                                                                      |
| 4   | `build.envFilter.test.ts:142`(제목)       | `it('prod: draft:true 플래그 문서(secretFlag)는 제외된다 (RED)'`                                               | `it('prod: draft:true 플래그 문서(secretFlag)는 제외된다'`                                                                                                                                                                 |
| 5   | `build.envFilter.test.ts:202`(제목)       | `… 1970 epoch 다 (빈 산출물 경로 회귀 락 — P5 Task 1 · 1인자로 축소)`                                          | `… 1970 epoch 다 (빈 산출물 경로)`                                                                                                                                                                                         |
| 6   | `cli.contract.test.ts:309`(제목)          | `describe('C6 — 기본 vault 는 cwd 무관(import.meta.url 파생) (RED 단계 회귀 가드)'`                            | `describe('C6 — 기본 vault 는 cwd 와 무관하다(import.meta.url 에서 유도)'`                                                                                                                                                 |
| 7   | `cli.contract.test.ts:11~16`              | `RED/green 지도 (저작 시점) … RED 단계에서 실패했던 케이스: C1 · C4a · C6 · V1 · T3 / 사유: 당시 main()…`      | 블록 삭제. 남길 사실이 있으면 "C1·C4a·C6 는 기본 vault 와 stdout 순수성을, C2·C3 는 대조군을 확인한다" 처럼 지금 역할만                                                                                                    |
| 8   | `cli.entrypoints.test.ts:3`               | `// P5 REFACTOR — 3 엔드포인트 CLI(summary/feeds/wiki) 얇은 셸 smoke (구 wiki-serve.smoke → 3파일 분리 반영).` | `// summary·feeds·wiki 세 CLI 진입점이 main 을 호출해 JSON 을 내는지 얇게 확인한다.`                                                                                                                                       |
| 9   | `build.vault.test.ts:34~37`               | `RED 시점에 이 모듈은 존재하지 않는다. 정적 import 로 적으면 … coverage 계측(vitest.config.ts:20)은 …`         | 이유가 지금도 참인지 먼저 확인한다. 모듈이 있으면 이유가 사라졌으므로 "동적 import 로 연다" 를 정적 import 로 바꿀지는 별도 판단(범위 밖 후보), 주석은 `coverage 설정(vitest.config.ts 의 coverage.include)` 처럼 이름으로 |
| 10  | `cli.envEnum.test.ts:21`                  | `// 규범 A: 에러 문구를 리터럴로 박지 않는다. 대신 2자 상호 비교(EV5)로 …`                                     | `// 에러 문구를 리터럴로 적지 않는다. feeds·summary 두 CLI 의 오류 문구를 서로 비교(EV5)해 같은지 본다 — …`                                                                                                                |
| 11  | `cli.envEnum.test.ts:57`                  | `` `GIT_CONFIG_*` 주입은 `scripts/__tests__/cli.contract.test.ts:52-89` 관례다 ``                              | `` `GIT_CONFIG_*` 주입은 `cli.contract.test.ts` 의 `runCli` 와 같은 방식이다 ``                                                                                                                                            |
| 12  | `deadValues.guard.test.ts:338`            | `// ★ 규범 M — required 만 지우면 검증이 오류 0건으로 조용히 통과한다(다이제스트 §2-D 실측).`                  | `// ★ required 만 지우면 additionalProperties 가 남아 있어도 검증이 오류 없이 통과한다. 그래서 이 케이스는 최종 상태의 거부 능력을 본다.`                                                                                  |
| 13  | `deadValues.guard.test.ts:309`(제목)      | `SC1: 발행 스키마 3종이 전부 additionalProperties: false 다 (🔴RED(flip) v3 P2 · 4 → 3)`                       | `SC1: 발행 스키마 3종이 전부 additionalProperties: false 다`                                                                                                                                                               |
| 14  | `deadValues.guard.test.ts:20~26`          | `RED 사유: · SC1 — pin(오늘도 green) · SC2·SC3·SC4 — 🔴RED. 오늘 스키마가 …`                                   | 블록 삭제 또는 "SC1 은 스키마 엄격성, SC2~SC4 는 되살린 필드 거부, KY 는 키 집합, MD 는 지운 모듈의 부재를 확인한다" 같은 지금의 지도로                                                                                    |
| 15  | `cursor.cli.contract.test.ts:90`          | ``/** `--count` 값 검증 대상 9종. plan·PRD 의 4종으로는 부족하다(tdd §2.5-④ `parseInt` 실측). */``             | ``/** `--count` 값 검증 대상 9종. `Number.parseInt` 는 `1.9`·`5e2`·`' 7'` 을 다른 수로 받아들이므로 4종(`abc`·`0`·`-5`·누락)으로는 부족하다. */``                                                                          |
| 16  | `cursor.cli.contract.test.ts:399`         | `` `String(n) !== raw` 대조가 유일한 방어층이다(`plugin.ts:243` 이 이미 그 형태다). ``                         | 가리키는 선언이 지금 있는지 확인한다. 없으면 괄호를 지운다. 있으면 `` `<파일> 의 <함수 이름>` 과 같은 형태다 ``                                                                                                            |
| 17  | `build.vault.test.ts:429`                 | ``소비자 `sameGeneration`(`src/api/news.ts:118`)이 … (P2 확정)``                                               | ``소비자(웹 프론트의 `sameGeneration`)가 …`` — 다른 저장소 파일:줄은 선언 이름만                                                                                                                                           |
| 18  | `build.ignoreMediation.test.ts:105`(제목) | `describe('RED-A 우회불가(Complete Mediation) — …'`                                                            | `describe('우회 불가(Complete Mediation) — …'`. `RED-A`·`RED-B` 가 case ID 로 쓰이면 `CM1`·`CM2` 같은 ID 로                                                                                                                |

- 18번처럼 `RED-A` 는 work-history 패턴의 대문자 `RED` 에 걸린다. 케이스를 가르는 표지였다면 ID 를 새로 정한다 [추론].
- 9·16 처럼 주석이 가리키는 대상이 지금도 있는지 확인이 필요한 줄은 재작성 커밋에서 하나씩 확인한다. 주석이 설명하던 코드 형태가 이유를 잃었으면, 코드를 바꿀지는 이번 범위 밖 후속 후보로 남긴다 [의견].

## 5. 테스트 이름(U1·U8)

### 5.1 공용 문법과 현재 이름 [사실]

- 공용 문법: `name[.role][.kind][.source-scan].test.<ext>`, kind 는 **하나**, 등록된 테스트 범주여야 한다(`docs/rules/test-filename-kind.md`, `docs/repository-checks.md`). kind 는 대상 매핑이나 뮤테이션 선택을 바꾸지 않는다. `test-filename-kind` 문서는 등록 경고를 원치 않으면 뒤 블록에서 `off` 하라고 적는다.
- 공용 기본 test kind 15종: `contract`·`guard`·`errors`·`options`·`messages`·`forms`·`integration`·`security`·`migration`·`build`·`invariant`·`render`·`flow`·`i18n`·`a11y`. 프로젝트 표에는 `seam`(test)·`helpers`(name)와 restricted 패턴이 있다.
- 현재 테스트 147개 중 98개가 `<대상>.<주제>.test.ts` 형태라 주제가 kind 자리에 읽힌다. 주제어 92종, 둘 이상 파일이 같은 주제를 쓰는 것은 `conventionScope`·`conventions`·`exclusion`·`payloads`·`frontmatterId`(각 2), `grandfathering`(같은 대상의 일반·source-scan 쌍)뿐이다.
- 대상 쪽으로 보면 묶음이 있다: `build`(15)·`documentIntegrity`(11+1)·`git`(9)·`summary`(7)·`documentState`(6)·`feeds`(6)·`documentInvariants`(5)·`serving`(4)·`render`(4)·`cli`(3)·`gitWalk`(3)·`derive`(3+1) 등.
- 개명 대상 101개(98 + kind 2개 3) 중 **68개는 부모 폴더에 같은 이름 소스가 있다**(예: `git.staged` ↔ `scripts/lib/git.ts`, `documentState.idHistory` ↔ `harness/wiki-documents/documentState.ts`). 33개는 없다: `build.*`(15), `cli.*`(3), `serving.*`(4), `readme.*`(2), `hooks.prePush`, `repo.guidance`, `toolchain.preconditions`, `summarySchema.strict`, `atomicGit.silentFailure`, `schema.docIdFormat`, `cursor.cli.contract`, `generator.multiWriter`(소스가 `scripts/lib` 에 있음).
- `test-targets` 는 kind 를 떼고 target stem 으로 같은 이름 소스를 찾는다. 같은 이름 소스가 없으면 통과한다("A test with no matching source passes") [사실: `docs/repository-checks.md`]. 따라서 주제를 target 에 합치면(`git.staged` → `gitStaged`) 68개의 소유 연결이 **조용히 사라진다** — 위반은 아니지만 잘못 놓인 테스트를 잡던 검사가 그 파일들에 대해 더 이상 아무것도 하지 않는다 [추론].
- sas-devc main 의 소비 예(`src/harness/filename-tokens.project.json`): `naming`·`paths`·`comments`·`vitest`·`suppression`·`stryker`·`citations`·`declarations`·`repository`·`copy` 를 "기능 묶음" test kind 로 등록한다. 테스트 이름은 `config.naming`·`index.naming`·`config.paths`·`moduleSpecifiers.paths`·`naming.forms`·`grants.invariant`·`suppressionInvocations.{errors,forms,integration,messages,options,security}` 처럼 **target = 같은 폴더의 실제 소스 모듈, kind = 여러 target 에 반복되는 범주**다. `copyOptions`·`copyPaths`·`grantHistory`·`importValidation` 같은 camelCase target 도 하위 주제를 합친 이름이 아니라 실제 모듈이다(설치본 `dist/core/pure/copyOptions.d.ts` 등). 소스가 없는 주제 이름(`portableScope`·`pureBoundary`·`strykerProfiles`)은 저장소 단위 폴더 `src/harness/__tests__` 에서만 쓴다(`harness/common-ts/{core/pure,eslint}/__tests__`, `src/harness/__tests__` 목록).

### 5.2 개명의 딸린 영향 [사실]

| 영향 받는 곳                     | 내용                                                                                                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Vitest 수집                      | `vitest.config.ts` 는 `scripts/**/*.test.ts` 와 `harness/wiki-documents/__tests__/*.guard{,.*}.test.ts`, `vitest.harness.config.ts` 는 하네스 `*.test.ts` 에서 guard 를 뺀다. 98개 중 guard 는 없어 수집 집합이 바뀌지 않는다. `.contract`(scripts 자동, 하네스 수동)도 개명 뒤 유지 |
| `testSelection.contract.test.ts` | 이름 규칙 `/\.guard(?:\.                                                                                                                                                                                                                                                             | $)/` 와 예시 경로만 쓴다. 개별 파일명 없음 |
| 코드 문자열(14줄)                | `legacySweep.test.ts` 레지스트리 `path` 5 + `readLines` 1, `feeds.envLeak.test.ts` `NEW_TEST_FILES` 6, `legacyExtension.guard.test.ts` `path` 1, `deadValues.guard.test.ts` `toContain` 1                                                                                            |
| 주석(약 68줄)                    | 다른 테스트 파일을 경로·파일명으로 가리키는 주석. `scripts/lib/cliEnv.ts`·`scripts/lib/newDocId.ts`·`scripts/lib/docId.ts`·`scripts/lib/artifact.ts`·`scripts/summary.ts` 같은 제품 파일 주석도 포함                                                                                 |
| `eslint.config.ts`               | 임시 블록의 파일 목록(27줄). 9번 커밋에서 블록째 지운다                                                                                                                                                                                                                              |
| README·AGENTS                    | 개별 테스트 파일명 참조 없음(`.guard`·`.contract` 수집 규칙 설명만)                                                                                                                                                                                                                  |
| case-ids 원장                    | `files` 는 정확한 경로. 개명 뒤 등록                                                                                                                                                                                                                                                 |
| git 이력                         | `git log --follow`·blame 은 개명을 따라간다(9.3)                                                                                                                                                                                                                                     |

### 5.3 선택지 비교

| 안                                                        | 변경량                                                                   | 장점                                                                                 | 단점                                                                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) 주제 92종을 project kind 로 등록                      | 토큰 표 92항목, 개명 3                                                   | 개명 최소, 등록 검사가 켜진다                                                        | kind 가 일회성 주제 목록이 된다. 공용 문서("One optional test category")·sas-devc(10개 kind 모두 여러 target 에 반복)와 뜻이 다르다. 새 테스트마다 표 수정 |
| (b) `test-filename-kind` off(영구 블록 + rule-decisions)  | 개명 3(문법 error 는 어느 안이든 고쳐야 한다), 설정 블록 1               | 가장 싸다. 공용 문서가 허용하는 방식. 소유 연결 유지(target 이 그대로)               | kind 자리에 범주와 주제가 섞인 채 남는다. 등록 검사가 사라진다. sas-devc 는 이 규칙을 켜 둔다                                                              |
| (c) 주제를 camelCase target 에 합쳐 개명                  | 개명 101, 표 수정 없음                                                   | 기계적. 공용 문법을 따른다                                                           | 소스가 있는 68개의 소유 연결이 이름에서 사라지고 `test-targets` 도 그 파일들을 더는 보지 않는다(5.1). 공용 kind 를 쓰지 않는다                             |
| **(d1) target = 소유 모듈, kind = 범주(거버넌스 정리안)** | 개명 101, project kind 5(+1) 등록, `seam` 삭제, 선택적 합치기·이동 수 개 | sas-devc 의 `owner.kind` 와 같다. 소유 연결과 범주를 함께 지킨다. 수집 규칙과 맞는다 | 파일마다 kind 판단이 필요하다(결정 부담). 변경량이 가장 크다                                                                                               |

### 5.4 (d1) 규칙 초안 [의견: 거버넌스 판정]

- **R1 문법**: `target[.kind][.source-scan].test.ts`. 주제 슬롯은 없다. role 은 `helpers` 만.
- **R2 target**: 부모 폴더의 모듈 하나를 다루면 그 모듈 stem. 저장소·파이프라인 단위(CLI 체인, README, 훅, 툴체인, 실 vault 빌드)는 주제 명사(기존 `ciPipeline`·`gitHooks`·`legacySweep`·`deadValues` 와 같은 방식). 새 stem 이 다른 폴더의 소스 이름과 같으면 그 소스 옆 `__tests__` 로 옮긴다(아니면 `misplaced`). 예: `build.feedSurvival` → `feedSurvival.*` 는 `scripts/__tests__` 에 두면 misplaced 다.
- **R3 kind**: 공용 15종 중 뜻이 분명한 것을 먼저 쓰고, 없으면 붙이지 않는다. project kind 는 서로 다른 target 2개 이상에 반복되고 공용과 뜻이 겹치지 않을 때만 등록한다.
- **R4 충돌**: 같은 owner·kind 로 둘 이상이 모이면 `owner+Topic` target(예: `gitStaged`)으로 나눈다. 합치기는 같은 주제이고 작을 때만(예: `documentState.missingId` 24줄). 큰 모듈 테스트를 합치면 800줄 상한을 넘고, 합친 쪽 줄의 blame 이 기본 `git blame` 에서 이어지지 않는다.
- **R5**: `harness/wiki-documents/__tests__` 의 `guard` 는 실제 문서 가드에만 쓴다. `vitest.config.ts` 의 `documentGuardTests`(`*.guard{,.*}.test.ts`)가 자동 집행 대상을 정하므로 kind 를 바꾸면 수집이 바뀐다 [사실].

공용 kind `build` 의 뜻("빌드·패키징·배포 산출물")과 이 저장소의 `build.*` [추론: 거버넌스]:

- 맞는다: 산출물의 경로·체인·봉투·쓰기 순서·세대를 보는 파일 — `build.artifactPaths`, `build.chain`, `build.summaryOutput`, `build.payloads`, `build.vault`, `summary.artifact`, `summary.artifactSet`, `generator.multiWriter`, `artifact.feeds`.
- 맞지 않는다: test-utils `parsePayloads`(`scripts/test-utils/vaultPayloads.ts`)로 도메인 규칙을 보는 파일 — `build.envFilter`, `build.envParity`, `build.feedSurvival`, `build.frontmatterId`, `build.conventions`. 도메인 kind 로 옮긴다. `documentReport.files` 도 `build` 가 아니다(보고서는 테스트가 만든다).

project kind 후보 [의견: 거버넌스]:

| kind                  | 설명 초안                                                          | 해당 파일(현재 이름)                                                                                                                                                                            | 수  |
| --------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| `identity`            | 문서 id 의 형식·유일성·불변성을 확인한다.                          | build.frontmatterId, build.uuidv7, derive.frontmatterId, derive.uniqueFrontmatterId, documentState.idHistory, documentState.idHistoryBoundaries, documentState.missingId, git.frontmatterChange | 8   |
| `visibility`          | dev·prod 에서 draft 문서가 보이고 빠지는 동작을 확인한다.          | build.envFilter, build.envParity, feeds.envLeak, documentIntegrity.draftSchema, wikiDocSchema.draft, documentState.draftIdCollision                                                             | 6   |
| `commits`             | 커밋 규약(feed 접두사·추가와 삭제 동시 금지·적용 범위)을 확인한다. | documentIntegrity.conventions, build.conventionScope, documentInvariants.commits, documentInvariants.prefix, feed.prefixClosure(+ documentIntegrity.conventionScope)                            | 5~6 |
| `suppression`         | 억제 목록(ignore-feeds)의 적용과 독립성을 확인한다.                | build.ignoreFeeds, build.ignoreMediation, feeds.ignoreSlice, documentIntegrity.ignore, summary.suppressionIndependence                                                                          | 5   |
| `exclusion`           | 검증으로 제외된 문서가 산출물에서 빠지고 전파되는지 확인한다.      | documentIntegrity.exclusion, serving.exclusion, summary.exclusionLeak, documentState.projection                                                                                                 | 4   |
| `survival`(보류 가능) | 참조 소실 사유별 피드 생존·드랍을 확인한다.                        | build.feedSurvival, gitWalk.survivalReason                                                                                                                                                      | 2   |

- 등록하지 않는 것: `cli`(공용 options·errors·contract), `artifact`(공용 build), `cursor`(target 이 feeds 하나), `serving`(4파일 뜻이 서로 다름), `readme`(target 으로 둔다), `payloads`·`history`(일반 명사).
- 공용·프로젝트 restricted 패턴과 겹치는 후보는 없다 [사실: 거버넌스 대조]. 이 저장소의 `generator.multiWriter` 와 `atomic.concurrency` 가 공유하는 "동시 쓰기" 범주는 `build` 로 흡수하는 안이 위 표의 판정이다.

새 이름 예시(거버넌스 초안, "중간"은 판단 확신이 중간) [의견]:

| 폴더                               | 현재 → 새 이름                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/__tests__`            | derive.render.seam → `derive.render` · render.sanitize → `render.security` · render.slugLockstep → `render.invariant` · render.markdown → `render.contract` · render.wikilink → `wikilinkPlugin.contract`(중간) · git.specialPaths → `git.forms` · git.failureGuards → `git.errors` · git.optionTermination → `gitOptionTermination.security` · git.recordFraming → `gitRecordFraming.security` · git.staged → `gitStaged` · git.frontmatterChange → `gitFrontmatterChange.identity`(중간) · parseVault.generatedAt → `parseVault.invariant` · parseVault.wire → `parseVault.contract` · gitWalk.survivalReason → `gitWalk.survival` · feedSurvival.invalidExcluded → `feedSurvival.invariant` · cliEnv.envEnumError → `cliEnv.messages` · atomicGit.silentFailure → `atomicGit.errors` · artifact.feeds → `artifact.build` · schema.docIdFormat → `docId.contract`(중간) · wikiDocSchema.draft → `wikiDocSchema.visibility` |
| `harness/wiki-documents/__tests__` | documentIntegrity.schema.contract → `documentIntegrity.contract` · documentIntegrity.conventions → `documentIntegrity.commits` · documentIntegrity.ignore → `documentIntegrity.suppression` · documentIntegrity.draftSchema → `documentIntegrity.visibility` · documentIntegrity.failClosed → `documentIntegrity.errors` · documentInvariants.grandfathering(.source-scan) → `documentInvariants.migration(.source-scan)` · documentState.projection → `documentState.exclusion` · documentState.idHistory(+ idHistoryBoundaries·missingId 합치기 가능) → `documentState.identity`                                                                                                                                                                                                                                                                                                                                           |
| `scripts/__tests__`                | build.summaryOutput → `summary.build` · summary.cliExit → `summary.errors` · summary.suppressionIndependence → `summary.suppression` · feeds.ignoreSlice → `feeds.suppression` · feeds.envLeak → `feeds.visibility` · cursor.cli.contract → `feeds.options`(feeds.countEnvValidation 과 충돌, 합치면 713줄 → 아니면 `feedsCount.options`) · feeds.cursorPaging → `feeds.flow`(중간) · wiki.fileArg → `wiki.options` · build.artifactPaths → `artifactPaths.build` · build.chain → `packageScripts.build`(중간) · generator.multiWriter → `concurrentWriters.build`(misplaced 해소) · build.vault → `exampleVault.build` · build.uuidv7 → `exampleVault.identity` · build.vaultRoot → `vaultRoot.migration` · cli.legacyEntrypoints → `cli.migration` · cli.envEnum → `cli.options` · hooks.prePush → `prePushHook.integration`(중간)                                                                                         |

- 위 43건 밖의 약 60개는 같은 규칙으로 구현 단계에서 정한다. 표는 import 와 describe 제목만 보고 만든 초안이다 [사실: 거버넌스 보고].
- 소유를 더 엄격히 맞추려면 도메인 규칙을 보는 `scripts/__tests__` 파일을 owner 옆으로 옮길 수 있다(예: build.envFilter → `scripts/lib/__tests__/parseVault.visibility`). import 경로 변경이 따른다.
- `generator.multiWriter`(7.2): (d1) 에서는 `concurrentWriters.build` 로 제자리 개명(대상이 CLI 여러 개인 파이프라인 단위라는 R2 근거)이 거버넌스안이고, 7.2 의 a 안(lib 로 이동)은 소유 연결을 남기는 대안이다.

### 5.5 U8 `seam` [사실·의견]

- 유일한 사용처 `derive.render.seam` 은 어느 안이든 개명해야 한다(test-filename error). 개명하면 `seam` 은 쓰지 않는 등록이 된다.
- (c)·(d1): `seam` 삭제(표 1줄). `seam` 은 범주가 아니라 시험 기법을 가리키는 말이라 R3 기준에도 맞지 않는다. restricted 로 바꿀 필요는 없다(작업 이력 낱말이 아니다).
- (a): `derive.seam` 으로 남길 수 있다. (b): 상관없다(`derive.render.test.ts` 로 개명하면 공용 `render` kind).
- `helpers`(role)는 어느 안이든 유지한다.

### 5.6 변경량 요약 [사실·추론]

| 안   | git mv                 | 토큰 표                     | 참조 갱신                                | 원장·설정                                             |
| ---- | ---------------------- | --------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| (a)  | 3                      | +92(kind), `seam` 유지 가능 | 3파일 분                                 | 임시 블록 삭제                                        |
| (b)  | 3                      | 변경 없음 또는 `seam` 삭제  | 3파일 분                                 | test-kinds 를 영구 off 블록으로 교체 + rule-decisions |
| (c)  | 101                    | `seam` 삭제                 | 코드 14줄 + 주석 약 68줄 + case-ids 원장 | 임시 블록 삭제                                        |
| (d1) | 101(+선택 이동·합치기) | +5~6 kind, `seam` 삭제      | (c) 와 같음                              | 임시 블록 삭제                                        |

## 6. case-ids 판단표

판정 근거는 두 파일의 제목과 본문을 직접 읽은 결과다(조사 위임: 테스트 엔지니어 관점, Codex Sol high). 원장 형식은 공용 문서 `docs/repository-checks.md` 「Static case ID ownership」: `{ id, files(2개 이상, 정확한 집합), reason(한 줄) }`, 같은 파일 안 반복은 허용, 쓰지 않는 원장 항목은 실패.

| ID      | 파일 A                                                                     | 파일 B                                                             | 같은 계약인가 [사실 근거]                                                                                             | 판정 [의견]                                              |
| ------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| FP1     | `documentIntegrity.conventionScope` — 위키 밖 문서 재작성(A+D)은 위반 아님 | `readme.payloadShape` — 봉투 예시 top-level 키 == feeds 스키마     | 다르다. A 는 커밋 검사 범위, B 는 README 예시와 스키마 대조                                                           | 개명: A 계열 `FP1~FP5` → `WCV1~WCV5`                     |
| FP3     | 같은 A — `chore:` 커밋이 위키 문서 1 + 위키 밖 `.md` 추가                  | 같은 B — `docs[0]` 키 == `docRef`                                  | 다르다                                                                                                                | 위와 같음                                                |
| FP4     | 같은 A — 합법 커밋 병합은 위반 아님                                        | 같은 B — `docs[]` 설명표 키 == `docRef`                            | 다르다                                                                                                                | 위와 같음                                                |
| V1      | `documentState.idHistoryBoundaries` — 불변 게이트 경계                     | `feeds.ignoreSlice` — 창 안 억제 시 응답이 아티팩트와 같음         | 다르다                                                                                                                | 개명: A `V1` → `WIH1`(describe 1개)                      |
| R3      | `documentState.missingId` — frontmatter id 없으면 실패                     | `build.frontmatterId` — frontmatter UUIDv7 id 가 산출물로 흐름     | 같다. 둘 다 "문서 id 의 출처는 frontmatter 뿐"을 검사 경로와 생성 경로에서 확인                                       | 원장 등록                                                |
| AN1     | `build.contract` — docs 참조 키가 정확히 `["id"]`                          | `readme.payloadShape` — feeds 구간에 `anchor`·`anchorText` 0건     | 같다(공통 불변식: 피드 문서 참조에 앵커 필드가 없다). README 쪽 주석이 `build.contract` 의 `AN1·AN2` 를 직접 가리킨다 | 원장 등록                                                |
| SC1~SC3 | `deadValues.guard` — 발행 스키마 엄격성·되살린 필드 거부                   | `scripts/test-utils/__tests__/trackedScan` — 주석 제거 스캐너      | 다르다                                                                                                                | 개명: B 계열 `SC1~SC14` → `CSTR1~CSTR14`(중간 번호 보존) |
| LX1~LX3 | `legacyExtension.guard` — 옛 확장자 참조·예외                              | `summary.exclusionLeak` — 전량 draft vault 의 prod 누출            | 다르다                                                                                                                | 개명: B 계열 `LX1~LX3` → `FDL1~FDL3`                     |
| OT1~OT4 | `summary.cliExit` — `--out`·알 수 없는 인자                                | `scripts/lib/__tests__/git.optionTermination` — `--end-of-options` | 다르다                                                                                                                | 개명: B 계열 `OT0~OT4` → `GOPT0~GOPT4`                   |

원장 초안(2항목) [의견]:

```json
{
  "$schema": "../common-ts/dist/schemas/case-ids.schema.json",
  "items": [
    {
      "id": "AN1",
      "files": [
        "scripts/__tests__/build.contract.test.ts",
        "scripts/__tests__/readme.payloadShape.test.ts"
      ],
      "reason": "피드 문서 참조에 anchor·anchorText 가 없다는 계약을 실제 산출물과 README 의 피드 설명에서 확인한다."
    },
    {
      "id": "R3",
      "files": [
        "harness/wiki-documents/__tests__/documentState.missingId.test.ts",
        "scripts/__tests__/build.frontmatterId.test.ts"
      ],
      "reason": "문서 id 는 frontmatter 에서만 가져온다는 계약을 문서 검사(누락 거부)와 생성(그대로 전달) 양쪽에서 확인한다."
    }
  ]
}
```

- `files` 는 정확한 경로 집합이다 [사실]. U1 로 파일을 개명하면 원장 경로도 같은 커밋에서 바꿔야 한다 → 원장 등록은 개명 **뒤**에 한다 [추론].
- 새 접두어 `WCV`·`WIH`·`CSTR`·`FDL`·`GOPT` 의 숫자 ID 는 저장소에서 0건이다 [사실: 위임 조사의 `rg`]. 이름은 예시이며 사용자가 바꿔도 된다 [의견].
- 개명 시 함께 바꿀 문자열 [사실]: `FP4` 를 인용한 주석(`git.docPredicates` 의 `PR6c`, `feeds.envLeak`, `documentState.projection`, `gitWalk.survivalReason`, `scripts/test-utils/driftedVault.ts`), `SC1·PT2` 를 인용한 `artifact.feeds` 주석(이것은 `deadValues.guard` 쪽이라 바꾸지 않는다), `LX2`·`LX3` 실행 시간 주석(`feeds.envLeak`), `git.optionTermination` 의 임시 디렉터리 접두어 `wiki-ot3-`(선택).
- 개명 후 교차 파일 중복은 `R3`·`AN1` 만 남는다(위임 조사가 메모리에서 계열 개명을 적용해 재집계) [사실]. 실제 CLI 통과는 적용 뒤 확인한다.
- 제목 머리 ID 사용 규모 [사실]: 검사 대상 147파일 중 75파일, 접두어 78종.
- 판단 원칙 [의견: 거버넌스]: 원장은 **공유를 승인하는 곳**이지 충돌을 승인하는 곳이 아니다. 같은 계약을 다른 층(모듈 함수와 CLI, 헤르메틱과 실 vault)에서 확인하면 등록하고, 서로 다른 작업에서 따로 매긴 번호가 겹친 것이면 한쪽을 그 owner 의 접두로 바꾼다. 원장 등록을 피하려고 파일을 합치지 않는다. 새 ID 에 `P`·`W`·`T`+숫자를 쓰지 않는다(4.2-6).

## 7. vitest-fake-lifecycle·test-targets

### 7.1 `cli.entrypoints` 의 `mockRestore` [사실]

```ts
async function run(main, argv) {
  const chunks = []
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(chunk)
    return true
  })
  try {
    await main(argv)
  } finally {
    spy.mockRestore()
  }
  return chunks.join('')
}
```

- 공용 규칙 문서(`docs/rules/vitest-fake-lifecycle.md`)는 자동 복원(`restoreMocks`) 아래에서 개별 `mockRestore` 를 보고하고, 테스트 중간에 원래 구현으로 돌아가려면 `mockReset()` 이나 `withImplementation(impl, callback)` 을 쓰라고 한다. 둘 다 이 규칙이 허용한다.
- Vitest 공식 문서(`vitest.dev/api/mock`): `mockReset` 은 `vi.spyOn` 스파이를 설치된 채로 원래 구현으로 되돌린다. `withImplementation` 은 비동기 콜백을 받고, `await` 하면 그 뒤 원래 구현을 쓴다. `restoreMocks` 는 매 테스트 전에 `vi.restoreAllMocks()` 를 불러 `vi.spyOn` 스파이를 원래대로 돌린다(`vitest.dev/config/restoremocks`).

선택지 [의견]:

| 안                               | 코드                                                                                                     | 장점                                                              | 단점                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A. `withImplementation`(권고)    | `const spy = vi.spyOn(process.stdout, 'write'); await spy.withImplementation(capture, () => main(argv))` | 캡처 범위가 코드 구조로 드러난다. 예외에도 원래 구현으로 돌아간다 | 한 테스트에서 `run` 을 여러 번 부를 때의 `spyOn` 재호출을 확인해야 한다 |
| B. `finally { spy.mockReset() }` | 한 줄 교체                                                                                               | 변경 최소                                                         | 스파이가 테스트 끝까지 남는다(자동 복원이 정리)                         |

- 실측 [사실]: 스크래치패드의 독립 프로브(Vitest 5.0.5, 이 저장소와 같은 `clearMocks`·`restoreMocks`·`unstubEnvs`·`unstubGlobals` true)에서 A·B 모두 한 테스트 안 두 번 연속 캡처가 통과했고, 다음 테스트 시작 시 `process.stdout.write` 는 스파이가 아니었다(자동 복원). Vitest 공식 `vi` API 문서는 이미 스파이인 메서드에 `vi.spyOn` 을 다시 거는 경우를 명시하지 않으므로 이 판단은 실측에 기댄다.
- 이 파일은 주석 2건(`P5 REFACTOR …`)도 위반이므로 한 커밋에서 같이 고친다.

### 7.2 `test-targets` misplaced: `generator.multiWriter` [사실]

- 공용 규칙: 테스트는 `__tests__` 바로 아래, 기대 소스는 그 부모 폴더. 기대 소스가 없는데 같은 stem 소스가 다른 곳에 있으면 `misplaced`. 기대 소스가 아예 없으면 통과(`docs/repository-checks.md` 「Test target ownership」).
- 이 테스트는 `test-utils/generatorRace.ts` 로 `summary.ts`·`feeds.ts` 자식 프로세스를 동시에 띄워 같은 아티팩트를 여러 writer 가 쓸 때 찢어진 세트가 없는지 본다. `scripts/lib/generator.ts` 는 summary 생성기(`runSummaryGenerator`)다.

| 안                                                                                    | 결과                                                                           | 평가 [의견]                                                                                  |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| a. `scripts/lib/__tests__/` 로 옮기고 이름은 U1 결과를 따른다(예: `generator.<kind>`) | 소유 판정이 `lib/generator.ts` 에 붙는다. import 경로 3줄과 참조 주석 2곳 수정 | 권고. 생성기의 동시성 계약이라는 뜻과 맞다                                                   |
| b. 제자리에서 target 을 바꾼다(예: `artifactWriters.test.ts`, 같은 이름 소스 없음)    | 검사는 통과(대상 없는 테스트는 통과)                                           | 검사를 피하려는 개명으로 보일 수 있다. 다루는 대상이 CLI 여러 개라는 근거를 이름에 담을 때만 |
| c. `test-targets` exclude                                                             | 통과                                                                           | 비권고. 예외 근거가 약하다                                                                   |

### 7.3 test-filename 3건 [사실]

| 파일                                                                         | 위반                          | 처리                                                                                                              |
| ---------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/__tests__/derive.render.seam.test.ts`                           | kind 2개(`render`·`seam`)     | U1·U8 결과에 따라 `derive.render.test.ts`(공용 kind `render`) 또는 `deriveRender.seam.test.ts`                    |
| `scripts/__tests__/cursor.cli.contract.test.ts`                              | kind 2개(`cli`·`contract`)    | `cursorCli.contract.test.ts` 등. 같은 이름 소스 `cursor.ts` 는 없다                                               |
| `harness/wiki-documents/__tests__/documentIntegrity.schema.contract.test.ts` | kind 2개(`schema`·`contract`) | `documentIntegritySchema.contract.test.ts` 등. 하네스 폴더의 `.contract` 는 수동 회귀(`test:harness`) 수집 그대로 |

## 8. prettier-ignore(U14)

### 8.1 현재 사용처 [사실]

- 215줄/61파일(`docs/`·`harness/common-ts` 제외). 테스트(`__tests__`) 204, test-utils 7, 제품 4.
- 형태: 줄 끝 꼬리 주석 196줄(`foo(…) // prettier-ignore`), 단독 줄 19줄(`// prettier-ignore` 다음 줄에 주석·문장). 단독 줄은 `cursor.cli.contract`·`feeds.cursorPaging`(각 6), `feedCursor`(4), `summary.artifactSet`·`build.payloads`·`generatorRace`(각 1).
- 많이 쓰는 파일: `readme.payloadShape`(25), `feeds.docAxis`(20), `feedCursor`(18), `cursor.cli.contract`(14), `deadValues.guard`(10), `feeds.cursorPaging`(8), `summary.artifactSet`·`build.feedSurvival`(각 7).
- 제품 4곳: `harness/wiki-documents/documentInvariants.ts:128`(긴 실패 메시지 템플릿), `scripts/checkDocIds.ts:147`, `scripts/lib/feed.ts:138`(반환 객체 한 줄), `scripts/lib/generator.ts:165`.
- 이유 [추론]: 대부분 긴 한 줄(호출·객체·단언 메시지)을 printWidth 100 에서 접히지 않게 두려는 것이다. 이유 주석은 없다. 예외적으로 `legacySweep.test.ts:77`(`LEGACY_PREFIX_FACTS` 배열)은 "표적 이름을 한 줄에 가둔다"는 구조적 이유가 바로 위 주석에 있다. 레지스트리가 그 한 줄을 술어로 면제한다.
- 도입 이력: `prettier-ignore` 를 더하거나 뺀 커밋 72개, 처음은 `7311437`(2026-07-17).

### 8.2 지우면 어떻게 되는가 — 실측 [사실]

클론의 별도 worktree 에서 196+19줄의 표지를 모두 지우고 `prettier --write`(3.9.6)를 61파일에 돌렸다.

| 항목                                           | 결과                                                                                                                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| diff                                           | 61파일 +917/−224(표지 삭제 215줄 포함). 큰 파일: `feeds.docAxis` 134, `readme.payloadShape` 121, `deadValues.guard` 75, `feedCursor` 71, `cursor.cli.contract` 57                      |
| lint(현재 설정, 61파일)                        | 0건                                                                                                                                                                                    |
| `vitest run`(기본 설정)                        | 1,449 중 **3건 실패**, 모두 `legacySweep.test.ts`(LS2·LS3·LS4). `LEGACY_PREFIX_FACTS` 배열이 여러 줄로 접혀 레지스트리의 한 줄 술어가 면제하지 못한다(78·79줄이 예외 밖 위반으로 잡힘) |
| `vitest run --config vitest.harness.config.ts` | 308 통과                                                                                                                                                                               |

- 꼬리 주석 196줄을 지웠을 때 서식이 바뀐 것으로 보아, Prettier 3.9.6 은 같은 줄 꼬리의 `// prettier-ignore` 도 그 문장을 건너뛰는 표지로 처리한다 [추론: 실측].
- `legacySweep` 한 곳은 표지 없이도 표적 이름을 한 줄에 두는 형태로 바꿀 수 있다 [사실: 실측]. 같은 worktree 에서 상수를 `Object.entries({ <접두사>: <커밋 수>, … }).map(([prefix, commits]) => ({ commits, prefix }))` 형태(두 접두사 이름은 레거시 스윕 예외 레지스트리가 등록한 그 줄에만 둔다) 로 바꾸고 `prettier --write` 하면, 두 접두사가 상수 이름과 같은 첫 줄에 남고(뒤의 화살표 본문만 접힘) `legacySweep.test.ts` 11건이 모두 통과했다. 소비 코드(`for (const { prefix } of LEGACY_PREFIX_FACTS)` 등)는 그대로다. 이 재구성을 더한 상태에서 `vitest run` 전체가 **1,449 통과**했다(하네스 308 은 앞 실측에서 통과).
- 공용 하네스: `no-unapproved-suppressions` 문서가 "Prettier ignore comments do not enter the grant census" 라고 적는다 → 승인표(grants) 대상이 아니다. 공용 기본 주석 패턴 3개에도 없다. 프로젝트 패턴(`comment-restrictions.project.json`)에 넣으면 주석으로 강제할 수 있다(`no-reference-patterns` 는 실제 주석만 본다) [사실: 공용 문서].

### 8.3 공식 문서·소스 [사실]

- Prettier 공식 문서(https://prettier.io/docs/ignore): JS 의 `// prettier-ignore` 는 "will exclude the next node in the abstract syntax tree from formatting". 같은 줄 꼬리 형태는 문서에 없다.
- Prettier 소스(`src/language-js/utilities/comments.js` 의 `CommentCheckFlags.PrettierIgnore`, `is-prettier-ignore-comment.js`): 무시 판정이 leading 주석을 요구하지 않고 `comment.value.trim() === "prettier-ignore"` 만 본다. 그래서 꼬리 주석도 붙은 노드를 무시한다 → 꼬리 형태(196줄)는 **문서화되지 않은 주석 부착 구현에 기대는 동작**이다(거버넌스가 3.9.6 stdin 으로도 확인).
- Prettier rationale(https://prettier.io/docs/rationale): 주석은 줄 끝보다 자기 줄에 둘 때 결과가 가장 좋다.
- 공용 하네스: prettier-ignore 는 승인표 집계 대상이 아니다(`no-unapproved-suppressions.md`). sas-devc 의 승인 설계 결정(`docs/memory/decisions/suppression-approval-design.md`)도 "주석 본문이 정확히 그 문자열이어야 동작해 사유를 붙일 수 없다"는 이유로 비대상으로 둔다.
- 저장소 지침(AGENTS.md 「검증 실행」): 억제 주석은 최후 수단이고 이유·영향을 기록한다. 현재 215줄에는 이유 주석이 없다.

### 8.4 선택지 [의견]

| 안             | 내용                                                                                                                 | 장점                                                                          | 단점                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **금지(권고)** | 215줄 제거·서식 적용(9.2-5), `legacySweep` 상수 재구성(8.2), `comment-restrictions.project.json` 에 패턴 추가(9.2-6) | 관리되지 않는 억제 경로가 사라진다. 문서화되지 않은 꼬리 형태 의존이 없어진다 | 61파일 +917/−224 의 서식 diff(blame 무시 목록으로 완화). 한 줄 표 형태 코드가 접힌다                  |
| 승인 대상      | 승인표처럼 사유·위치를 등록                                                                                          | 사유가 남는다                                                                 | 공용 수단이 없다(grants 비대상). 자체 검사기를 새로 만들어야 한다                                     |
| 허용(현행)     | 손대지 않음                                                                                                          | 변경 0                                                                        | 지침의 "억제는 최후 수단·이유 기록"과 맞지 않는다. 꼬리 형태가 Prettier 내부 구현 변경에 깨질 수 있다 |

금지 패턴 초안 [사실: 거버넌스 측정]:

```json
{
  "id": "prettier-ignore",
  "regex": "^(?://\\s*prettier-ignore\\s*|/\\*\\s*prettier-ignore\\s*\\*/)$",
  "message": "서식 예외 주석 대신 Prettier 출력을 따른다. 형태가 중요한 데이터는 구조로 표현한다."
}
```

- 규칙에 넘어가는 text 는 구분자를 포함한 주석 전체이고 플래그는 `gu` 고정이라(`dist/eslint/rules/no-reference-patterns.js`, `core/pure/commentPatterns.js`) `^`·`$` 가 주석 전체에 앵커된다. `// prettier-ignore`·`/*prettier-ignore*/`·여러 줄 블록은 잡고, `// prettier-ignore-start`·산문 속 언급·URL·`/** prettier-ignore */`(Prettier 도 무시하지 않음)는 잡지 않는다. 비캡처 그룹만 써서 제목 패턴 합성 제약(역참조·이름 캡처 금지)에도 걸리지 않는다.
- 이 패턴은 주석 조각 대상(`{scripts,harness}/**/*.ts`)만 본다. `.mjs` 껍데기와 Markdown 의 `<!-- prettier-ignore -->` 는 대상 밖이다(현재 사용처 0).
- 파일 단위 `.prettierignore`(wiki/, 리서치 원고, 깨진 픽스처)는 공식 문서가 권하는 방식이라 이 금지와 별개로 유지한다.
- 예외가 나중에 필요하면 인라인 disable 이 아니라 그 파일 하나의 설정 블록 + rule-decisions 기록으로 둔다 [의견: 거버넌스].

## 9. 작업 분할·순서·사용자 적용 최소화

### 9.1 전제 [사실]

- `eslint.config.ts` 는 설정 보호 대상이라 에이전트가 직접 고치지 못하고, 사용자가 클론에서 검증한 초안을 `!mv` 로 적용한다(이전 phase 4회).
- `rule-decisions check` 는 원장(`harness/enforce/rule-decisions.json`)과 설정의 리터럴 블록을 대조한다. 임시 블록을 지우면 원장 항목 5개도 **같은 커밋**에서 지워야 한다.
- ESLint flat config 의 `files` 목록에 없는 경로가 있어도 오류가 아니다. 개명한 파일은 옛 이름이 적힌 임시 블록에서 빠지므로, 그 파일의 위반은 개명 **전에** 고쳐 둬야 lint 가 깨지지 않는다 [추론].
- 임시 블록을 뺀 상태는 `eslint.measure.config.ts`(2.1)로 언제든 측정할 수 있다. 설정 파일을 고치지 않고 커밋마다 "블록 없이도 0" 을 확인할 수 있다 [사실: 이번 측정에 사용].
- `legacyExtension.guard.test.ts` 예외 레지스트리에 `eslint.config.ts` 의 `name: 'sas-wiki/legacy-shells'` 줄을 보는 술어가 있다 [사실]. 임시 블록 삭제는 이 줄을 건드리지 않는다.
- 경로 보호 [사실]: 커밋된 HEAD 의 `harness/common-hooks/config/protectedPaths.json` 에는 `**/harness/**` write·bash 잠금이 있다. `/workspace` 작업본에서는 사용자의 미커밋 변경으로 이 항목이 빠져 있다. 하네스 테스트 개명(`harness/wiki-documents/__tests__` 24+1개)과 `harness/enforce/*.json` 수정은 이 작업본 상태에 기댄다. 사용자가 잠금을 되돌리면 그 작업은 사용자 적용으로 바뀐다.
- 문자열로 다른 파일의 **줄·제목**을 찾는 테스트가 있다 [사실]: `legacySweep.test.ts` 의 `itBlockRange(…, 'CN1:')`·`'예제 커밋 17건이 '`, 레지스트리 경로 7개와 한 줄 술어, `legacyExtension.guard.test.ts` 의 `"it('MD2:"` 블록 탐지와 경로 6개. 제목 머리 ID 와 콜론, 해당 줄 형태를 유지해야 한다.

### 9.2 커밋 순서 초안 [의견]

| #   | 커밋                                                                                                          | 성격             | blame 무시  | 사용자 적용 |
| --- | ------------------------------------------------------------------------------------------------------------- | ---------------- | ----------- | ----------- |
| 0   | 기준선 측정(커밋 없음): lint·test 1,449·test:harness 308·build 산출물 해시                                    | —                | —           | —           |
| 1   | `cli.entrypoints`: `mockRestore` 교체 + 주석 2건                                                              | 테스트 수정      | 아니오      | 아니오      |
| 2   | 주석·제목 재작성 ① `deadValues.guard`·`cursor.cli.contract`(위반 154건)                                       | 의미 보존 재작성 | 아니오      | 아니오      |
| 3   | 주석·제목 재작성 ② `cli.*`·`build.*` 나머지 16파일                                                            | 의미 보존 재작성 | 아니오      | 아니오      |
| 4   | case-ids 개명(`WCV`·`WIH`·`CSTR`·`FDL`·`GOPT` 계열과 인용 주석)                                               | 제목 ID 변경     | 아니오      | 아니오      |
| 5   | prettier-ignore 처리(U14 가 금지·제거일 때): 표지 삭제 + `prettier --write` + `legacySweep` 한 줄 상수 재구성 | 기계 서식        | **예**      | 아니오      |
| 6   | prettier-ignore 금지 패턴 추가(`comment-restrictions.project.json`)                                           | 정책             | 아니오      | 아니오      |
| 7a  | project kind 등록(U1 (a)/(d1), `filename-tokens.project.json`)                                                | 정책             | 아니오      | 아니오      |
| 7b  | 테스트 개명(U1) + 참조 갱신 + `generator.multiWriter` 처리 + `T3` 등 남은 ID                                  | 개명             | **예**(9.3) | 아니오      |
| 8   | case-ids 원장 등록(`R3`·`AN1`, 개명 뒤 경로)                                                                  | 원장             | 아니오      | 아니오      |
| 9   | 임시 블록 5개 삭제(U1 (b) 면 test-kinds 를 영구 블록으로 교체) + rule-decisions 항목 정리 + (U8) `seam` 정리  | 설정             | 아니오      | **예(1회)** |
| 10  | 5·7b 커밋 SHA 를 `.git-blame-ignore-revs` 에 추가                                                             | 메타             | —           | 아니오      |

- 사용자 적용은 9번 한 번이다. 1~8 은 블록이 켜진 채라 각 커밋의 lint 가 통과하고, 측정 설정으로 "블록 없이 0" 을 커밋마다 확인한다.
- 대안: 2·3 뒤에 한 번, 9 에서 한 번(2회) 적용해 목록을 단계적으로 줄인다. 중간 회귀를 실제 설정으로 잡는 장점이 있으나 측정 설정이 같은 일을 하므로 이득이 작다.
- 5·6 은 U14 가 "허용"이면 없다. 7a 는 U1 이 (b)·(c) 면 없고, 7b 는 (a)·(b) 면 3개 개명만 남는다.
- 커밋마다 확인: 측정 설정 lint 에서 그 커밋이 다룬 파일의 위반 0, `vitest run` 1,449 / `test:harness` 308, 7b·9 뒤에는 공용 check 6종.
- 2·3 의 묶음은 위반 규모(2.3)와 파일 성격(가드·CLI 계약 / build 계열)으로 나눴다. 리뷰 단위를 더 줄이려면 3 을 `cli.*`(4파일)와 `build.*`(15파일)로 나눈다.

### 9.3 `.git-blame-ignore-revs` 기준 [사실·추론]

- git 공식 문서(`git-scm.com/docs/git-blame`): "The origin of lines is automatically followed across whole-file renames (currently there is no option to turn the rename-following off)." 순수 개명 커밋은 줄을 바꾸지 않으므로 blame 결과에 나타나지 않는다 → 목록에 넣을 필요가 없다 [추론]. `--ignore-rev` 는 "changes made by the revision" 을 건너뛰는 것이다.
- GitHub 문서(blame 보기의 ignore 커밋)도 "revisions are excluded if the commit introduced new lines or modified existing lines" 라고 적는다. 순수 rename 은 넣어도 효과가 없다.
- 개명 커밋은 다른 파일의 경로 문자열·주석(코드 리터럴 14줄 + 주석 약 68줄, 5.2)을 함께 고친다. 이 줄들은 기계 치환이라 그 커밋(7b)을 목록에 넣는다 [의견: 거버넌스]. 선례: 경로 참조 갱신 커밋 `a096bd0`, 개명 커밋 `39c2043` 이 목록에 있다.
- **개명과 참조 갱신은 같은 커밋에 둔다.** 순수 rename 만 먼저 커밋하면 `legacySweep`·`feeds.envLeak` 의 경로 리터럴 때문에 그 커밋의 test 가 깨진다(bisect 구멍) [추론].
- **개명과 prettier 서식 적용은 같은 커밋에 두지 않는다.** rename 감지 기본 유사도는 50%(`git-scm.com/docs/git-diff` 의 `-M`)라, 서식 diff 가 섞이면 작은 파일(예: `git.failureGuards` 21줄)의 rename 이 끊길 수 있다 [추론]. 파일을 합치는 경우도 rename 으로 남지 않으므로 목록으로 복원되지 않는다.
- prettier 서식 적용(5번)은 내용 변경 없는 기계 서식이라 목록 기준(파일 머리 주석: "이름·경로·서식만 바꾸거나 도구가 기계적으로 고친 커밋")에 맞는다.
- 주석·제목 재작성(2·3·4)은 의미를 다루는 변경이라 넣지 않는다.
- 같은 커밋 SHA 를 알아야 하므로 목록 추가는 별도 후속 커밋이다(기존 관행 `da9c07b`·`062c87b` 와 같다).

### 9.4 기계 치환 도구 [의견]

| 작업                 | 도구                                                                                                                                                           | 저장소에 둘지  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 개명                 | 옛 이름→새 이름 표(JSON)를 읽어 `git mv` 하고, 추적 파일에서 옛 경로·옛 파일명 문자열을 새 값으로 바꾸는 일회성 스크립트                                       | 아니오(`/tmp`) |
| prettier-ignore 제거 | `sed -E 's/[[:space:]]*\/\/ prettier-ignore$//'` + `prettier --write <대상 61파일>`(실측 그대로). 단독 줄 19개는 빈 줄이 남으므로 줄째 지우는 처리를 따로 한다 | 아니오         |
| 주석·제목            | 수작업(의미 판단). 위반 줄 목록은 측정 설정의 ESLint JSON 출력으로 뽑는다                                                                                      | 아니오         |
| 검증                 | 측정 설정 lint, `vitest list` 전후 건수 비교, 공용 check 6종                                                                                                   | 아니오         |

- 개명 스크립트는 경로 문자열 치환 범위를 따옴표로 끝나는 리터럴과 주석 속 경로로 한정하고, 치환 뒤 `rg` 로 옛 이름 잔존 0건을 확인한다 [의견]. 부분 문자열 충돌에 주의한다: `build.vault` 는 `build.vaultRoot` 의 앞부분, `cli.contract` 는 `cursor.cli.contract` 의 일부다 [사실: 참조 스캔에서 함께 걸림].

## 10. 사용자 결정 항목

### U1. 테스트 이름 주제 조각 98개(+ kind 2개 3)

- 배경: 공용 문법은 kind 하나만 받고, 그 kind 는 등록된 범주여야 한다. 지금 이름의 둘째 조각은 범주가 아니라 주제다(5.1). 문법 error 3건은 어느 안이든 개명해야 한다.
- 선택지(5.3): (a) 주제 92종 등록 / (b) 규칙 off / (c) 주제를 target 에 합쳐 개명 / (d1) target = 소유 모듈, kind = 범주(공용 15종 우선 + project kind 5~6종), 충돌은 `owner+Topic`.
- 권고: **(d1)**. sas-devc 와 같은 `owner.kind` 이고, (c) 와 달리 68개의 소유 연결을 지킨다. 비용(개명 101, 파일별 판단)이 부담되면 **(b)** 가 차선이다 — 이름은 그대로 두되 두 관행 공존을 rule-decisions 에 기록한다. (a)·(c) 는 비권고.
- 딸린 결정: project kind 이름·설명(5.4 표), 충돌 시 합치기 허용 여부, 도메인 테스트를 owner 폴더로 옮길지, `test-targets` 연결 때 `sourceInclude` 에 test-utils 를 넣을지(넣으면 test-utils stem 도 target 으로 못 쓴다).

### U8. `seam` 토큰

- 권고: (c)·(d1) 이면 삭제, (a) 면 유지 가능, (b) 면 무관(어느 경우든 `derive.render.seam` 은 개명). `helpers` 는 유지.

### U14. prettier-ignore

- 배경: 215줄, 이유 주석 없음, 196줄은 문서화되지 않은 꼬리 형태(8.1·8.3). 공용 승인표 대상이 아니다.
- 선택지: 금지 / 승인 대상 / 허용(8.4).
- 권고: **금지**. 제거·서식 적용(61파일 +917/−224, 실측 회귀 1,449·308 통과 — `legacySweep` 상수 재구성 포함)과 프로젝트 주석 패턴 추가.

### case-ids

- 권고: `R3`·`AN1` 원장 등록, 나머지 14개는 한쪽 계열 개명(6장). 새 접두어 이름(`WCV`·`WIH`·`CSTR`·`FDL`·`GOPT`)은 사용자가 바꿀 수 있다. `T3`(`cli.contract`)도 새 ID 가 필요하다.

### 그 밖의 확인

- `cli.entrypoints` 의 `mockRestore`: `withImplementation`(권고) / `mockReset` (7.1).
- `generator.multiWriter`: (d1) 의 `concurrentWriters.build` 제자리 개명 / `scripts/lib/__tests__` 로 이동(7.2).
- 사용자 적용 횟수: 마지막 1회(권고) / 중간 포함 2회(9.2).
- 추가 주석 패턴(`원장 ①`·`OQ-`·`CX-` 등 지금 패턴에 걸리지 않는 작업 표지)을 이번에 더할지: 측정 뒤 결정(권고: 이번 범위 밖, 후속 후보).
- 하네스 잠금(`**/harness/**`) 해제 상태를 이 단계 동안 유지할지(9.1).

## 11. 출처

공용 하네스(설치본 `harness/common-ts`, `c0a6e91`):

- `docs/rules/no-reference-patterns.md`, `docs/rules/test-filename-kind.md`, `docs/rules/vitest-fake-lifecycle.md`, `docs/rules/no-unapproved-suppressions.md`
- `docs/repository-checks.md`(Test target ownership, Filename tokens and kind registration, Static case ID ownership), `docs/configuration.md`(filename token tables)
- `docs/checks/suppression-grants.md`, `dist/schemas/comment-restrictions.json`, `dist/schemas/filename-tokens.json`, `dist/schemas/grants.schema.json`

sas-devc(GitHub `dkfqkeorkfl/sas-devc`, main = `c0a6e91`):

- `src/harness/filename-tokens.project.json`
- `src/harness/__tests__/`, `harness/common-ts/core/pure/__tests__/`, `harness/common-ts/eslint/__tests__/` 파일 목록

외부 공식 문서:

- Vitest Mocks API: https://vitest.dev/api/mock (`mockReset`, `mockRestore`, `withImplementation`)
- Vitest `restoreMocks`: https://vitest.dev/config/restoremocks
- Vitest `vi` API: https://vitest.dev/api/vi (`vi.restoreAllMocks`, `vi.unstubAllEnvs`)
- git-blame: https://git-scm.com/docs/git-blame (rename 추적, `--ignore-rev`, `blame.ignoreRevsFile`)
- git-diff `-M`(rename 유사도 기본 50%): https://git-scm.com/docs/git-diff
- GitHub blame 의 ignore 커밋: https://docs.github.com/en/repositories/working-with-files/using-files/viewing-and-understanding-files#ignore-commits-in-the-blame-view
- Prettier ignore: https://prettier.io/docs/ignore, rationale: https://prettier.io/docs/rationale
- Prettier 소스: https://github.com/prettier/prettier/blob/main/src/language-js/utilities/comments.js, https://github.com/prettier/prettier/blob/main/src/language-js/utilities/is-prettier-ignore-comment.js
- sas-devc `docs/memory/decisions/suppression-approval-design.md`(prettier-ignore 승인 비대상 근거)

저장소 실측(클론 `1d4933b`): `eslint.config.ts`, `eslint.untyped.config.ts`, `vitest.config.ts`, `vitest.harness.config.ts`, `package.json`, `.prettierrc.json`, `.git-blame-ignore-revs`, `harness/enforce/*.json`, 위반 파일 원문, 커밋 `fda9ebc`·`f81c8f8`·`7fe4b15`·`39c2043`·`da9c07b`·`062c87b`. 측정 원자료는 세션 스크래치패드(`measure.json`, `viol.txt`, `kinds.txt`, `refs.txt`, `pi.txt`, `pi-test.log`).

조사 위임: 사례 ID 판정(테스트 엔지니어 관점, Codex Sol high), 컨벤션 판정(sas-governance-guide).
