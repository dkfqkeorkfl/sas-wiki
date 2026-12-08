# Plan: P5 README·스키마·계약 정합 (검증기 `minItems`·피드 스키마·README 의 남은 서술)

## Summary

P4 로 `feeds` 는 읽은 문서 id 를 판정 없이 싣고 `env` 를 모른다. 코드·스키마·`contract.json`·빌드·CI 는 P4 에서 먼저 맞췄다(D29). 이 phase 는 남은 정합을 끝낸다: ① 검증기 `schemaValidator.ts` 가 `minItems` 를 검증하게 하고 `feeds.schema.json` 의 `docs` 에 `minItems: 1` 을 넣어 "카드에는 항상 문서가 1개 이상"을 스키마로 보장한다(D13, R15). ② 스키마 설명에 `docs[].id` 는 summary 에 없을 수 있다는 점과 `docRef.id` 형식의 관계를 적는다. ③ README 의 남은 서술(계약 버전의 상시 규칙과 gitlink 기준점 조건, 옛 feeds 파일 처리, `docs[].id` 의미, D35 문서 삭제 최소화 원칙·메인 줄기 직접 커밋 규칙·삭제·재생성의 한계)을 쓴다. ④ `contract.json`·리포트 스키마 enum·README 커서 예시가 현재 동작과 맞는지 확인한다.

## User Story

As a 이 저장소의 피드 소비자(sas-webfront 개발 서버·미래 실서버)와 유지보수자, I want README·스키마·`contract.json` 이 `feeds` 의 실제 동작과 어긋나지 않고 0건 피드 같은 위반을 strict 검증이 잡아 주기를, so that 문서를 믿고 소비자를 만들 수 있고, 파이프라인 버그가 조용히 산출물에 흘러들지 않는다.

## Problem → Solution

- 현재(P4 직후): `schemaValidator.ts` 는 `minItems` 를 모르는 키워드로 무시한다(타입 `JsonSchema` 에 선언도 없다). 그래서 `feeds.schema.json` 에 넣어도 `docs: []` 를 아무도 막지 못한다. README 의 「계약 버전의 의미」는 "지금 값은 1이다"만 말하고, 첫 태그 전에는 올리지 않는다는 상시 규칙, gitlink 기준점 조건, 옛 feeds 파일(`env` 포함, 같은 `schemaVersion`)을 `readArtifact` 가 `expect.env` 없이 fresh 로 읽는다는 점을 적지 않았다. 「문서 id」 절에는 "문서는 되도록 지우지 않는다"는 원칙과 "id 정정은 메인 줄기에서 직접 커밋한다" 규칙이 없고, 정정 2번이 사이드 브랜치에서 위험하다는 점도 없다. feeds `docs[].id` 설명은 "경로가 아니다"만 있고 summary 에 없을 수 있다는 의미 변화가 빠졌다.
- 변경 후: 검증기가 `minItems` 를 검증하고 feeds 스키마의 `docs` 가 `minItems: 1` 이다. 스키마가 쓰는 키워드를 검증기가 모두 처리하는지 가드 테스트가 확인한다(R15). README 가 위 서술을 모두 갖추고 코드 대조 테스트가 이를 고정한다.

## Metadata

- **Complexity**: Medium — 코드 변경은 검증기 한 함수와 스키마 한 줄이고, 나머지는 README·스키마 설명과 그것을 고정하는 테스트다
- **Source PRD**: `docs/prds/feed-doc-id-resolution/prd.md`
- **PRD Phase**: 5. README·스키마·계약 정합
- **Estimated Files**: 제품 수정 2(`scripts/lib/schemaValidator.ts`, `scripts/schema/feeds.schema.json`) + 문서 1(`README.md`) + 테스트 수정 약 4·신규 약 1 + PRD 문서 4(`prd.md`·`contract.md`·`decisions.md`·이 plan)

---

## UX Design

### Before

```text
스키마 검증   docs: []  → 통과(minItems 무시)
README        "지금 값은 1이다" 만. 삭제·정정 운영 규칙 없음. docs[].id = "경로가 아니다" 만
```

### After

```text
스키마 검증   docs: []  → "minItems 위반(>= 1 필요)" 오류. 문서 집행 테스트와 CI 의 prod 산출물 쌍 확인이 잡는다(생성 시점에는 검증이 없다)
README        계약 버전 상시 규칙 + gitlink 조건 + 옛 feeds 파일 처리, 문서 삭제 최소화,
              id 정정은 메인 줄기 직접 커밋, docs[].id 는 summary 에 없을 수 있다
```

### Interaction Changes

| Touchpoint                       | Before                    | After                                                         | Notes                                          |
| -------------------------------- | ------------------------- | ------------------------------------------------------------- | ---------------------------------------------- |
| `validateItem(feedsPage)`        | `docs: []` 통과           | `…docs: minItems 위반(>= 1 필요)`                             | 0건 드랍(D21)이 새도 strict 검증이 잡는다      |
| 새 키워드를 스키마에 추가        | 검증기가 조용히 무시      | 가드 테스트가 지원 목록 밖 키워드를 실패시킨다                | 무시되는 키워드가 보호처럼 보이는 일을 막는다  |
| 소비자가 README 를 읽을 때       | 삭제·재생성·정정의 한계 X | 한계와 운영 규칙이 한곳에 있다                                | D35·D36                                        |
| 옛 feeds 파일(`env` 포함)이 남음 | README 에 언급 없음       | "지우고 다시 빌드한다"가 gitlink 기준점 조건과 함께 적혀 있다 | `readArtifact` 는 `schemaVersion` 만 본다(D13) |

---

## Mandatory Reading

| Priority       | File                                                                                                                                               | Lines                                       | Why                                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| P0 (critical)  | `scripts/lib/schemaValidator.ts`                                                                                                                   | 1-26, 190-215, 325-350                      | `JsonSchema` 타입, 키워드 디스패치(`validateAgainstSchema`), `validateMinLength`·`validateItems` 의 모양 |
| P0 (critical)  | `scripts/schema/feeds.schema.json`                                                                                                                 | 전체                                        | `docs` 배열, `docRef.id` 의 UUIDv7 패턴, 설명 문구                                                       |
| P0 (critical)  | `README.md`                                                                                                                                        | 148-200, 400-420, 500-510, 610-640, 700-730 | 문서 id·정정 방법·계약 버전·feeds `docs[]` 표·예제 데이터 규칙                                           |
| P0 (critical)  | `docs/prds/feed-doc-id-resolution/decisions.md`                                                                                                    | D10·D13·D35·D36                             | `minItems` 결정, 상시 규칙·gitlink 조건, 삭제 최소화 원칙, P5 로 넘어온 항목                             |
| P1 (important) | `scripts/lib/__tests__/schemaValidator.test.ts`                                                                                                    | 전체                                        | 키워드별 `describe`·`it` 구성                                                                            |
| P1 (important) | `scripts/__tests__/readme.contract.source-scan.test.ts`, `readme.invariant.source-scan.test.ts`, `readmePayloadShape.contract.source-scan.test.ts` | 전체                                        | README↔코드 대조 앵커(제목·표 마커·예시 JSON)가 어떤 문구에 걸려 있는지                                  |
| P1 (important) | `harness/wiki-documents/__tests__/documentGuidance.contract.test.ts`                                                                               | 전체                                        | README 의 하네스 대조(불변식 번호·사유 코드·통계 키)                                                     |
| P1 (important) | `scripts/lib/artifact.ts`                                                                                                                          | `readArtifact`                              | `expect.env` 를 생략한 feeds 가 `schemaVersion` 만 본다는 사실                                           |
| P2 (reference) | `scripts/contract.json`, `scripts/schema/wiki-validation-report.schema.json`                                                                       | 전체                                        | P4 에서 이미 맞춘 것을 확인만 한다                                                                       |

## External Documentation

| Topic                          | Source                                                  | Key Takeaway                                                                                                                               |
| ------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| JSON Schema 2020-12 `minItems` | JSON Schema Validation 2020-12 §6.4.2 (json-schema.org) | 배열 길이가 값 **이상**이어야 한다. 값은 음이 아닌 정수이고 배열이 아닌 인스턴스에는 적용되지 않는다(통과). 검증기 구현이 이 규칙을 따른다 |

(신규 외부 의존·버전 호환 판단이 없다. 위 한 줄은 표준 키워드의 정의 확인이다.)

---

## Patterns to Mirror

### 검증기 키워드 추가 (`validateMinLength` 를 그대로 따른다)

```ts
// SOURCE: scripts/lib/schemaValidator.ts (validateMinLength, 조사 시점 325-335)
function validateMinLength(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (
    typeof data === 'string' &&
    schema.minLength !== undefined &&
    data.length < schema.minLength
  ) {
    errors.push(`${fieldPath}: minLength 위반(>= ${String(schema.minLength)} 필요)`)
  }
}
```

새 `validateMinItems` 는 같은 모양이다. 대상이 배열일 때만 보고, 메시지는 `minItems 위반(>= N 필요)`. `JsonSchema` 인터페이스에 `minItems?: number | undefined` 를 `minLength` 옆에 선언하고, `validateAgainstSchema` 의 키워드 호출 목록에서 `validateMinLength` 곁에 추가한다.

### 스키마 키워드 선언 (`feeds.schema.json`)

```json
// SOURCE: scripts/schema/feeds.schema.json (feedItem.properties.docs)
"docs": { "type": "array", "items": { "$ref": "#/definitions/docRef" } }
```

→ `"minItems": 1` 과 `description` 을 추가한다(아래 Task 3).

### 검증기 테스트 구성

```ts
// SOURCE: scripts/lib/__tests__/schemaValidator.test.ts (파일 구성, 조사 시점 21·101·150 줄 근처)
describe('validateItem — additionalProperties: false (strict 쓰기)', () => {
  it('잉여 키를 에러로 보고한다(키 이름과 경로를 메시지에 담는다)', () => { … })
})
```

키워드마다 `describe('validateItem — <키워드>', …)` 하나, 통과·위반·비대상 타입 케이스를 둔다. 테스트 제목에 PRD 사례 ID(R15 등)를 쓰지 않는다(`case-ids.json` 충돌 방지, P4 교훈).

### README↔코드 대조 테스트 (P2·P4 에서 확인된 유형)

README 문구를 읽는 테스트는 제목·표 마커·예시 JSON 에 앵커를 건다(`readme.contract.source-scan`, `readme.invariant.source-scan`, `readmePayloadShape`, 하네스 `documentGuidance.contract`). 서술을 추가할 때는 앵커 제목을 바꾸지 않고 본문에 더하며, 새 서술이 코드와 직접 대조 가능하면(예: "`docs` 는 `minItems: 1`") 같은 파일에 대조 케이스를 더한다. 단순 운영 규칙 서술(D35)은 코드 대조가 불가능하므로 테스트로 고정하지 않는다.

---

## Files to Change

### 제품 코드

| File                               | Action | Justification                                                                                           |
| ---------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| `scripts/lib/schemaValidator.ts`   | UPDATE | `minItems` 선언과 `validateMinItems`. 지원 키워드 목록을 가드 테스트가 읽을 수 있게 한다(Task 1.3 결정) |
| `scripts/schema/feeds.schema.json` | UPDATE | `feedItem.docs` 에 `minItems: 1`, `docs`·`docRef.id` 설명 보강                                          |

### 문서

| File                                                           | Action | Justification                             |
| -------------------------------------------------------------- | ------ | ----------------------------------------- |
| `README.md`                                                    | UPDATE | Task 5 의 서술 목록                       |
| `docs/prds/feed-doc-id-resolution/{prd,contract,decisions}.md` | UPDATE | P5 결과, 새 결정이 있으면 D37 이후만 추가 |

### 테스트 (Task 1 이 현재 줄·케이스로 확정)

| File                                                                            | Action        | Justification                                                                                |
| ------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------- |
| `scripts/lib/__tests__/schemaValidator.test.ts`                                 | UPDATE        | `minItems` 위반·통과·비배열·0 값 케이스                                                      |
| `scripts/lib/__tests__/schema.test.ts` 또는 신규 `schemaKeywords.guard.test.ts` | UPDATE/CREATE | 스키마가 쓰는 키워드 ⊂ 검증기 지원 키워드(R15). 파일명은 `대상.종류.test.ts` 규칙            |
| `scripts/__tests__/readme.contract.source-scan.test.ts` 등                      | UPDATE        | 새 서술 중 코드와 직접 대조되는 것(`minItems`, 상시 규칙의 `schemaVersion` 1)만              |
| feeds 샘플의 `docs: []` (Task 1.1 이 분류)                                      | UPDATE        | feeds 항목 샘플이면 1건 이상으로 고친다. summary 의 `docs: []` 는 무관하므로 건드리지 않는다 |

## NOT Building

- `schemaVersion` 올리기·마이그레이션(D13: 첫 태그 전에는 올리지 않는다).
- `readArtifact` 가 옛 feeds 파일을 stale 로 거르게 하는 구현(D36: README 조건으로만 다룬다. 번호를 올리지 않으므로 env 키를 이유로 거르는 로직을 새로 넣지 않는다).
- `docRef.id` 패턴을 UUIDv7 밖으로 넓히기(Task 4 결정: 유지).
- 일반 JSON Schema 지원 확장(`maxItems`·`minProperties` 등). 이 저장소 스키마가 쓰지 않는 키워드는 더하지 않는다.
- `docs/memory` 갱신(메모리 관리자 몫, 결과 증류와 함께).
- 커밋 0개 저장소·`HEAD` 다중 조회·도달 불가 커서(D36 의 변경 전부터 있던 동작).
- P6 소비자 전달 사항(draft 피드의 제목·본문이 prod 산출물에 담김, `generatedAt` 의미, 옛 id 재사용 시 과거 피드 이어짐)과 D36 의 구현 정리 후보(`parseVault` 의 피드 전량 수집, 억제 경로 해석 중복, 결정 번호 주석)는 P5 범위 밖이다.

---

## Step-by-Step Tasks

### Task 1: 조사 확정 (코드 변경 없음, 결과는 이 plan 의 Notes 에 반영)

- **ACTION**: 아래를 읽고 Notes 의 「Task 1 결과」에 채운다. 조사는 `rtk rg` 로 폴더를 좁혀 수행한다(하네스 광역 검색이 보호 훅에 막힐 수 있다).
- **IMPLEMENT**:
  1. **feeds 샘플의 `docs: []`**: `payloads.test.ts:69`·`payloadBuilders.ts:417`·`deadValues.guard.test.ts:233,260`·`readme.contract.source-scan.test.ts:100`·`ignore.test.ts:35`·`artifact.test.ts:72`·`artifact.errors.test.ts:435` 중 어느 것이 **feeds 항목**의 `docs` 이고 어느 것이 **summary** 의 `docs` 인지 분류한다. `minItems: 1` 이후 feeds 스키마 검증을 거치는 feeds 샘플의 `docs: []` 는 실패하므로 목록을 확정한다(`ignore.test` 처럼 스키마를 거치지 않는 것은 제외). **확정(조사 완료)**: 수정 대상은 `readme.contract.source-scan.test.ts:100` 한 줄뿐이다.
  2. **README↔코드 결속 테스트**: README 의 어떤 문구·제목·표를 어떤 테스트가 읽는지 표로 만든다. Task 5 가 건드릴 절(「문서 id」「계약 버전의 의미」「피드」`docs[]` 표 「id 를 고쳐야 할 때」「예제 데이터 규칙」)마다 걸린 앵커를 적는다. 새 앵커가 필요한지, 기존 앵커를 깨는지 판정한다.
  3. **검증기 지원 키워드 vs 스키마 사용 키워드**: `scripts/schema/*.json` 6개가 쓰는 키워드를 전수 목록으로 만들고(주석성 키워드 `$schema`·`$id`·`title`·`description`·`definitions`·`$defs` 구분), `schemaValidator.ts` 가 실제 처리하는 키워드와 비교한다. 가드 테스트가 지원 목록을 어떻게 얻을지 정한다 — (가) 검증기가 지원 목록을 export 해 테스트와 공유, (나) 테스트가 키워드마다 위반 샘플을 만들어 오류가 나는지 행동으로 확인. 기본은 (나)이고, 키워드별 위반 샘플 작성이 과하면 (가)를 쓰되 `knip` 이 export 를 미사용으로 보고하지 않는지 확인한다.
  4. **계약·스키마·빌드·CI 확인 (P4 에서 끝난 것 — 확인만)**: ⓐ `contract.json` feeds `options` 에 `--env` 가 없고 summary 에 있는지, `paths.artifacts.feeds` 가 `cache/feeds.<env>.json` 인지, `endpoints.feeds.stdout` 이 `feeds.schema.json` 인지. ⓑ `feeds.schema.json` 의 봉투·`feedItem` 에 `env` 키가 없고 `additionalProperties: false` 가 유지되는지. ⓒ 리포트 스키마 `reasonCode` enum 이 6종이고 `DELETED_ID_REUSE` 가 없는지. ⓓ `package.json` 빌드 스크립트의 feeds 호출에 `--env` 가 없는지, `.github/workflows/ci.yml` 의 feeds 호출과 `readArtifact` 의 env 검사가 summary 에만 있는지. ⓔ `artifact.ts` 의 `feedsArtifactPath`·`cliEnv.ts` 주석·`contract.json` 해당 줄에 feeds env 잔재가 없는지. ⓕ `ci.yml` 의 `Verify prod artifact pair` 의 `node --input-type=module` 블록을 로컬(사본)에서 그대로 실행해 통과하는지(CI 변경은 push 뒤에야 검증되므로 사전 확인).
  5. **README 현재 서술 대조**: ⓐ 「feeds 반환값」의 커서 페이징 예시(1·2페이지 id, `nextCursor`)를 `node scripts/feeds.ts --count 2`·`--after` 를 실제로 실행해 대조한다. ⓑ `schemaVersion` 서술, ⓒ 「문서 id」 절의 삭제·재생성 문단, ⓓ 「id 를 고쳐야 할 때」 정정 2번, ⓔ 「피드 — 커밋 하나가 뉴스 하나다」의 id 해석 문단과 「피드의 문서 참조 규칙」·「예제 데이터 규칙」에 옛 생존 규칙(draft·삭제 판정) 서술이 남지 않았는지. ⓕ README 전체에 feeds `--env`·응답 `env` 서술이 없는지(summary 의 `--env`·dev/prod 서술은 남아야 한다). ⓖ 「불변식 5종」·「문서 검사」의 검사 출력·통계 줄과 사유 코드 표(6종)가 P2·P4 이후 하네스와 맞는지, README 에 `DELETED_ID_REUSE`·`prunedFeeds`·`unresolvedPaths`·`invalidExcludedRefs` 가 0건인지. **맞지 않는 것**과 **빠진 것**을 구분해 Task 5 의 목록으로 확정한다. 아울러 stdout 이 스키마 검증을 거치는지 `--out` 만 거치는지 코드(`feeds.ts`·`artifact.ts`)로 확인한다.
  6. **임시 저장소 복사 목록·git 등록**: `scripts/__tests__/prePushHook.integration.test.ts` 가 `scripts/lib`·`scripts/schema` 를 재귀 복사하는지(새 소스 파일이 없으므로 목록 변경 없음 예상), 새 테스트 파일을 만들면 `git add` 로 등록해야 `repositoryChecks` 개수 대조가 맞는다는 점(P2 교훈)을 확인한다. **확정**: 재귀 복사라 목록 변경 없음.
  7. **`harness/enforce/*.json` 정책**이 `minItems`·README 새 서술에 요구 조건을 거는지(P4 에서는 0건).
- **MIRROR**: P4 plan Task 1 의 조사 방식과 결과 표 형식.
- **GOTCHA**: `docs: []` 샘플이 summary 인지 feeds 인지 이름이 같아 헷갈린다. 스키마 검증을 실제로 거치는지로 판정한다.
- **VALIDATE**: 결과 표가 Notes 에 있고, 이후 Task 의 파일 목록이 줄·케이스 단위로 확정됐다.

### Task 2: RED — 검증기·스키마·가드 테스트를 먼저 쓴다

- **ACTION**: `sas-tdd-implement --red`. Task 1 의 결과로 아래 테스트를 새 규칙에 맞춰 쓴다. 프로덕션 코드는 건드리지 않는다.
- **IMPLEMENT**:
  1. `schemaValidator.test.ts`: `minItems` — 길이 미달 배열은 위반(메시지에 `minItems`), 길이 이상은 통과, **배열이 아닌 값에는 적용하지 않는다**(문자열·객체는 통과), `minItems: 0` 은 항상 통과, 중첩된 `$ref` 배열(`#/definitions/…`)에도 적용된다. 키워드 자체가 처리되는지를 보는 행동 테스트라 값을 다시 적는 잠금이 아니다.
  2. feeds 스키마 계약: `validateItem` 으로 `docs: []` 인 feeds 페이지(`payloadBuilders` 로 만든 유효 샘플에서 한 항목의 `docs` 만 비움)가 `minItems` 위반 하나만으로 실패한다. 유효 샘플은 통과한다. (스키마 파일에 `minItems: 1` 이 적혀 있는지를 읽는 잠금이 아니라 **검증 결과**를 본다.)
  3. R15 가드: 스키마 6개가 쓰는 키워드가 검증기가 처리하는 키워드 안에 든다. 지원되지 않는 키워드를 스키마에 더하면 실패해야 한다(음성 대조군: 지원 목록 밖의 가짜 키워드를 넣은 임시 스키마가 실패하는지).
  4. README 대조(코드와 직접 대조되는 것만): README 의 feeds `docs` 서술이 "1개 이상"이고, 계약 버전 절이 값 `1` 과 상시 규칙 문구를 갖는다. 기존 앵커 테스트(`readme.contract`·`readmePayloadShape`)가 문구 추가로 깨지지 않는지 확인한다.
- **MIRROR**: 「검증기 테스트 구성」·「README↔코드 대조 테스트」. 새 테스트 제목에 `R15`·`D13` 같은 사례 ID 를 쓰지 않는다.
- **IMPORTS**: `import { validateItem, loadSchema } from '#scripts/lib/schemaValidator.ts'` (가까운 import 는 상대경로, 먼 import 는 `#scripts` 별칭).
- **GOTCHA**: RED 실패 사유는 모두 **미구현**(`minItems` 무시, 스키마에 아직 `minItems` 없음)이어야 한다. 변경 전부터 통과하는 회귀 테스트(키워드 지원 가드의 기존 키워드 부분, 음성 대조군)는 인계 사항에 따로 표시한다. 새 테스트 파일은 `git add` 로 등록한다(호출 측). 환경변수 `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace` 를 export 한다.
- **VALIDATE**: 새 테스트가 의도한 이유로만 실패한다(미구현).

### Task 3: GREEN — 검증기와 스키마

- **ACTION**: `sas-tdd-implement --green`. 테스트를 통과시키는 최소 변경.
- **IMPLEMENT**:
  1. `schemaValidator.ts`: `JsonSchema` 에 `minItems?: number | undefined` 선언, `validateMinItems` 구현(대상이 배열일 때만), `validateAgainstSchema` 의 키워드 호출에 추가. R15 가드가 (가) 방식이면 지원 목록을 한 곳에서 노출한다.
  2. `feeds.schema.json`: `feedItem.properties.docs` 에 `"minItems": 1`. `docs` 에 설명 추가("이 커밋이 읽은 문서 id. 1개 이상. 문서 id 가 하나도 없으면 피드를 싣지 않는다"). `docRef.id` 설명에 "읽은 id 그대로이며 **summary 에 없을 수 있다**(draft·삭제 문서) — 존재 여부는 summary 와 대조해 정한다"를 넣는다.
  3. Task 1.1 이 확정한 feeds 샘플의 `docs: []` 를 1건 이상으로 고친다(테스트 지원 `payloadBuilders.ts` 포함). 단언을 지우거나 약화하지 않는다.
- **MIRROR**: `validateMinLength`.
- **GOTCHA**: 생성 시점(stdout·`--out`)에는 스키마 검증이 없다. 검증은 문서 집행 테스트(전체 피드)와 CI `Verify prod artifact pair` 블록에서만 돈다. `minItems` 를 검증기가 처리하지 않던 때 통과하던 산출물이 있는지 확인한다 — 이 저장소 이력의 feeds 4건은 `docs` 길이가 [1,1,2,1] 이라 통과해야 한다(0건 피드는 resolver 에서 드랍). 설명 문구 변경이 README·`contract.json`·테스트와 결속돼 있지 않은지 Task 1 결과로 본다.
- **VALIDATE**: Task 2 의 테스트 통과, 임시 사본에서 `build` 로 만든 feeds 파일을 `validateItem` 으로 직접 검사해 통과(또는 `ci.yml` 블록 실행), `pnpm run typecheck`·해당 파일 eslint·prettier.

### Task 4: `docRef.id` UUIDv7 패턴과 non-UUIDv7 id 의 관계 (결정)

- **ACTION**: 패턴을 **유지**하고 이유를 스키마 설명·README 에 적는다. 코드 변경 없음.
- **IMPLEMENT**: 문서 id 형식 게이트(커밋 훅·문서 집행 테스트)가 UUIDv7 을 보장하므로 정상 vault 에서는 non-UUIDv7 id 가 피드에 실리지 않는다. 훅을 건너뛴 문서가 형식이 틀린 id 를 가진 채 피드 커밋에 들어가면 문서 집행 테스트의 전체 피드 검증과 CI 의 prod 산출물 쌍 확인이 실패한다(D10 의 의도: 파이프라인 버그를 조용히 흘리지 않는다). `docRef.id` 패턴은 `docId.contract.test` 가 문서 id 패턴과 일치를 강제하므로 유지하고 `description` 만 바꾼다. 패턴을 넓히면 이 실패 신호를 잃는다. README 의 문서 id 절에 "형식이 틀린 id 는 문서 집행 테스트와 CI 가 실패시킨다"는 한 줄을 넣는다(Task 5). (피드의 id 읽기가 형식 검사를 하지 않는다는 점은 Task 2 에서 시나리오로 확인한다.)
- **GOTCHA**: 생성 시점(stdout·`--out`)에는 스키마 검증이 없다(Task 1 에서 확인). README 문구는 "생성 시점에는 검증하지 않고, 문서 집행 테스트(전체 피드)와 CI 의 prod 산출물 쌍 확인이 strict 로 검증한다"로 쓴다.
- **VALIDATE**: 설명 문구와 README 가 같은 내용을 말한다.

### Task 5: README — 남은 서술

- **ACTION**: Task 1.5 가 확정한 "빠진 것·맞지 않는 것"만 쓴다. 서술 후보(Task 1 이 실제 부재를 확인한 것만 채택):
  1. 「계약 버전의 의미」: 상시 규칙 "첫 태그(배포 기준점) 전에는 올리지 않는다", gitlink 조건("소비자가 이 저장소를 gitlink 로 고정한 커밋을 배포 기준점으로 본다면 번호를 올린다 — 버전 불일치 = 통째 실패 장치와 맞다"), 옛 feeds 파일 처리("같은 `schemaVersion` 의 옛 feeds 파일(`env` 포함)은 `readArtifact` 가 번호만 보고 fresh 로 읽으므로 지우고 다시 빌드한다. CI 의 prod 산출물 쌍 확인(strict 스키마)이 `env` 가 남은 파일을 실패시킨다").
  2. feeds 반환값 `docs[]` 표의 `id` 설명: "문서 id. **경로가 아니다** — 문서가 이동해도 안 깨진다. 읽은 id 그대로라 **summary 에 없을 수 있다**(draft·삭제)", `docs` 는 1개 이상(`minItems`).
  3. 「문서 id」 절: "문서는 되도록 지우지 않는다 — 내리고 싶으면 `status: disable`, 옮기려면 `git mv`"(D35 ①). 삭제·재생성의 한계(새 문서는 `id:` 줄을 비울 때만 새 id 를 받고, 옛 id 를 다시 쓰면 소비자 매칭이 과거 피드를 새 문서에 붙인다 — D35 보강), 형식이 틀린 id 는 `--out` 빌드가 실패한다(Task 4).
  4. 「id 를 고쳐야 할 때」: "id 정정은 **메인 줄기에서 직접 커밋한다**(사이드 브랜치에서 하면 id 읽기의 사이드 브랜치 한계가 겹친다)". 정정 2번 문단에 같은 제약을 붙인다.
  5. 커서 페이징 예시·「피드의 문서 참조 규칙」·「예제 데이터 규칙」은 Task 1.5 에서 코드와 맞으면 건드리지 않는다.
- **MIRROR**: README 의 기존 문체(「~다」체, 표·경고 인용 방식). 서술 하나가 코드와 직접 대조되면 Task 2 의 README 대조 케이스로 고정한다.
- **GOTCHA**: README 를 읽는 테스트의 앵커 제목(「불변식 5종」「문서 검사」「피드의 문서 참조 규칙」 등)을 바꾸지 않는다. 문서를 고친 뒤 `pnpm exec prettier --check README.md`. 하네스 `documentGuidance.contract` 가 README 의 사유 코드·통계 키를 읽으므로 그 구간은 건드리지 않는다.
- **VALIDATE**: README 대조 테스트(`scripts/__tests__/readme*.source-scan.test.ts`, 하네스 `documentGuidance.contract`) 통과, 서술이 코드와 어긋나지 않는다(커서 예시는 실제 실행과 대조).

### Task 6: `contract.json`·리포트 스키마 확인 (변경 없음 기대)

- **ACTION**: Task 1.4 ⓐ~ⓕ 의 확인 결과를 정합 테스트(`publicContract.contract`·`ciArtifacts.contract` 등)가 이미 고정하는지 본다. 어긋남이 있으면 최소 수정한다.
- **VALIDATE**: `contract.json` feeds `--env` 부재·summary `--env` 존재, 스키마에 feeds `env` 부재, 리포트 enum 6종, 빌드 스크립트·`ci.yml` 블록이 코드와 같다.

### Task 7: 검증·PRD 반영

- **ACTION**: 정적 검사와 전체 회귀, PRD·contract·decisions 갱신.
- **IMPLEMENT**: `pnpm run typecheck`·`lint:strict`·`knip`·`dup:report`·`pnpm exec prettier --check .`, `pnpm run test`·`test:harness`. PRD Phase 5 결과, `contract.md` §9 P5 행, 새 결정이 있으면 `decisions.md` 에 D37 이후로만 추가(D13·D35·D36 는 이미 있다).
- **VALIDATE**: 모든 명령 통과, PRD↔plan 일관성.

---

## Testing Strategy

### Unit / Integration Tests

| Test                       | Input                                  | Expected Output                    | Edge Case? |
| -------------------------- | -------------------------------------- | ---------------------------------- | ---------- |
| `minItems` 위반            | `minItems: 1` 스키마, `[]`             | 오류(메시지에 `minItems`)          | 예         |
| `minItems` 통과            | 같은 스키마, 1건 이상                  | 오류 없음                          |            |
| 비배열에는 적용 안 함      | `minItems: 1`, 문자열·객체             | 오류 없음(다른 키워드 오류는 별개) | 예         |
| `minItems: 0`              | `[]`                                   | 통과                               | 예         |
| `$ref` 배열                | `#/definitions` 안의 배열              | 동일하게 적용                      | 예         |
| feeds 페이지 `docs: []`    | 유효 샘플에서 한 항목의 `docs` 만 비움 | `minItems` 위반 하나               | 예         |
| 현재 이력의 feeds 아티팩트 | 임시 사본 `build` 결과                 | `validateItem` 통과                |            |
| 스키마 키워드 지원 가드    | 스키마 6개의 키워드                    | 모두 검증기가 처리                 |            |
| 가드 음성 대조군           | 지원 밖 키워드를 넣은 임시 스키마      | 가드가 실패                        | 예         |
| README 대조                | README 와 스키마·`contract.json`       | 서술과 코드가 일치                 |            |

### Edge Cases Checklist

- [ ] `minItems` 값이 0 또는 키워드 없음
- [ ] `docs` 가 배열이 아닌 값(타입 위반)일 때 `type` 오류만 보고되고 `minItems` 오류가 겹치지 않는다
- [ ] summary 의 `docs: []` 는 영향이 없다(별도 스키마)
- [ ] 생성 시점에는 검증이 없고 문서 집행 테스트·CI 가 검증한다는 점이 README(`:413`·`:808` 의 "strict 로 검증한다")에 정확히 적힌다
- [ ] README 앵커 제목을 바꾸지 않았다

---

## Validation Commands

### Static Analysis

```bash
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace
pnpm run typecheck
pnpm run lint:strict
pnpm run knip
pnpm run dup:report
pnpm exec prettier --check .
```

EXPECT: 모두 통과(미사용 export·미사용 파일 0).

### Unit Tests (영향 범위)

```bash
pnpm exec vitest run --project scripts scripts/lib/__tests__/schemaValidator.test.ts scripts/lib/__tests__/schema.test.ts scripts/__tests__
pnpm exec vitest run --project harness-self harness/wiki-documents/__tests__/documentGuidance.contract.test.ts
```

EXPECT: 통과.

### Full Test Suite (phase 마지막 감사의 회귀)

```bash
pnpm run test
pnpm run test:harness
```

EXPECT: 회귀 없음. 뮤테이션은 PR 직전에만 돌린다(메모리 방침).

### Manual Validation

- [ ] `node scripts/feeds.ts --count 2` 와 `--after <nextCursor>` 결과가 README 커서 예시와 같다
- [ ] 임시 사본에서 `pnpm run build` 로 만든 feeds 아티팩트가 스키마를 통과한다(`validateItem` 또는 `ci.yml` 블록 실행)
- [ ] README 의 새 서술이 decisions.md D13·D35·D36 과 어긋나지 않는다

---

## Acceptance Criteria

- [ ] 수용 기준 R6·R15 가 테스트로 고정되어 통과한다(PRD Phase 5 Success signal). 기준별 고정 위치:

| 기준 | 내용                                                                                  | 고정하는 Task·테스트                                                  |
| ---- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| R6   | README 의 해당 절, `feeds.schema.json`, `contract.json` 이 새 동작과 일치한다         | Task 2.4·5·6, README 대조 테스트와 `publicContract.contract`          |
| R15  | 검증기가 `minItems` 위반(`docs: []`)을 거부하고, 스키마가 쓰는 키워드를 모두 처리한다 | Task 2.1~2.3 (`schemaValidator.test`, feeds 스키마 계약, 키워드 가드) |

- [ ] README 서술(상시 규칙·gitlink 조건·옛 feeds 파일·`docs[].id`·D35 원칙·메인 줄기 규칙)이 코드·결정과 어긋나지 않는다
- [ ] 전체 단위·통합·하네스 테스트와 정적 검사가 통과한다

## Completion Checklist

- [ ] 기존 패턴(검증기 키워드 함수·테스트 이름 규칙·README 문체)을 따른다
- [ ] 결속 테스트(README↔코드, 복사 목록, git 등록, 스키마·계약)를 확인했다
- [ ] 코드·주석에 plan·PRD 같은 임시 문서 참조가 없다
- [ ] 범위 밖 추가가 없다(`maxItems` 등 쓰지 않는 키워드를 더하지 않았다)

## Risks

| Risk                                                                | Likelihood | Impact | Mitigation                                                                                                                     |
| ------------------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| feeds 샘플의 `docs: []` 가 `minItems` 로 갑자기 실패한다            | 중         | 중     | Task 1.1 에서 feeds/summary 를 분류해 같은 커밋에서 고친다                                                                     |
| README 문구 추가가 코드와 대조하는 테스트 앵커를 깬다               | 중         | 중     | Task 1.2 에서 앵커 표를 만들고 앵커 제목을 바꾸지 않는다                                                                       |
| 키워드 가드가 검증기 내부 목록을 다시 적는 잠금 테스트가 된다       | 낮음       | 낮음   | 행동 기반(키워드별 위반 샘플)을 기본으로, export 공유는 `knip` 을 확인한 뒤에만                                                |
| 생성 시점에는 스키마 검증이 없어 `docs: []` 가 새도 생성기는 모른다 | 낮음       | 중     | 0건은 resolver 에서 이미 드랍(D21). 문서 집행 테스트·CI 가 새 `minItems` 로 잡는다. README 에 검증이 도는 지점을 정확히 적는다 |
| 설명 문구가 README·계약 문구와 어긋난다                             | 낮음       | 낮음   | Task 4·5 에서 같은 문장을 두 곳에 쓰고 대조한다                                                                                |

## Notes

- **SAS Research: 생략 — 신규 외부 의존·버전 호환성 판단이 없고, 기존에 확립된 내부 패턴(검증기 키워드 함수·JSON Schema 키워드 정의·README 서술)만 쓴다. 근거가 되는 조사(PRD `research.md` 의 `minItems` 무시 재현)는 PRD 단계에서 끝났다.**
- **Open Questions → Task 대응표**

| Open Question                                                                   | 결정·대응                                                                                                                                                  |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minItems` 를 검증기가 처리하는가, 스키마가 쓰는 키워드를 모두 처리하는가 (R15) | 처리하지 않는다(재현됨, D13). Task 2.1·2.3 RED, Task 3.1 GREEN                                                                                             |
| `docRef.id` 의 UUIDv7 패턴과 non-UUIDv7 id (D36 → P5)                           | **패턴 유지**. 형식 게이트가 UUIDv7 을 보장하고 틀린 id 는 문서 집행 테스트·CI 의 strict 검증이 실패시킨다(D10 의도). 설명·README 에 이유를 적는다. Task 4 |
| 옛 feeds 파일(`env` 포함)을 `readArtifact` 가 fresh 로 읽는 점 (D36 → P5)       | 번호를 올리지 않으므로(D13) 구현이 아니라 README 조건으로 다룬다. Task 5.1                                                                                 |
| README 의 D35 원칙·메인 줄기 규칙 (D35·D36 → P5)                                | Task 5.3·5.4. 코드 대조가 불가능한 운영 규칙이라 테스트로 고정하지 않는다                                                                                  |
| 리포트 스키마 enum·`contract.json`·커서 예시 정합                               | P4 에서 이미 맞춤. Task 1.4·1.5·6 에서 확인만 하고, 어긋나면 최소 수정                                                                                     |
| stdout 이 스키마 검증을 거치는가(README 문구 근거)                              | **확인 완료**: stdout·`--out` 모두 검증 없음. 문서 집행 테스트와 CI 블록만 검증. Task 4·5 의 문구에 쓴다                                                   |
| feeds 샘플의 `docs: []` 분류                                                    | Task 1.1 에서 feeds/summary 를 분류하고 Task 3.3 에서 고친다                                                                                               |
| 키워드 가드 방식 (가) export 공유 / (나) 행동 검사                              | Task 1.3 에서 결정하고 Task 2.3 에 쓴다                                                                                                                    |
| 분할 검토                                                                       | 나누지 않는다. 코드 변경이 검증기 한 함수·스키마 한 줄이라 분할 이득이 없다. 작업 단위는 검증기·스키마(Task 2·3)와 README(Task 5)                          |

- **P4 이후 코드 상태(검증한 사실)**: `scripts/lib/schemaValidator.ts` 의 `JsonSchema` 는 `minimum`·`minLength` 만 선언하고 `minItems` 는 선언도 처리도 없다. `feeds.schema.json` 의 `feedItem.docs` 는 `type: array`·`items` 만 가진다. `docRef.id` 는 UUIDv7 패턴이다. `contract.json` feeds 옵션에는 `--env` 가 없고 summary 에는 있다. 리포트 스키마의 `reasonCode` enum 은 6종(`DELETED_ID_REUSE` 없음)이다. README 의 커서 예시는 4건(`bd8bf74279b0`·`4eb6ee1c9d6b`·`eca3be1e87bd`·`fdabfe65a127`) 결과와 같은 값을 쓴다(Task 1.5 에서 재실행으로 재확인).
- **생성 시점 스키마 검증(확인 완료)**: `feeds.ts`·`generator.ts`·`payloads.ts` 에 `validateItem` 호출이 없고, 제품 코드에서 `validateItem` 을 쓰는 곳은 `ignore.ts` 뿐이다. feeds 스키마 검증은 문서 집행 테스트(`documentIntegrity.ts` `validatePayloads`, 200건 자르기 전 전체)와 CI `Verify prod artifact pair` 블록에서 돈다. D36 ① 의 "빌드가 크게 실패한다" 서술은 "문서 집행 테스트·CI 가 실패한다"가 정확하다(Task 7 에서 decisions 정정).

## Task 1 결과 (조사 확정)

| 항목                    | 확정 내용                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1 `docs: []` 샘플     | feeds 스키마 검증을 거치는 feeds 항목의 `docs: []` 는 `scripts/__tests__/readme.contract.source-scan.test.ts:100`(`envelope()`) 한 곳이다. 나머지(`payloadBuilders.ts:417`·`payloads.test.ts:69`·`artifact*.test.ts`·`deadValues.guard.test.ts` 는 summary, `ignore.test.ts:35` 는 스키마를 거치지 않음)는 수정하지 않는다                                        |
| 1.2 README 앵커         | 아래 「README 편집 제약」. 새 heading 불필요, 서술은 본문에 더한다                                                                                                                                                                                                                                                                                                |
| 1.3 키워드              | 스키마가 쓰는 비주석 키워드는 `minItems` 를 빼고 전부 검증기가 처리한다. 가드는 (나) 행동 검사: 스키마를 구조적으로 걸어 키워드를 모으고(속성 이름 `items` 오인 방지), 주석성 `{$schema,$id,title,description,default,definitions,$defs}` 를 뺀 뒤 키워드별 통과/위반 샘플이 있어야 하며, 미지원 키워드 음성 대조군을 둔다. 파일명 `schemaKeywords.guard.test.ts` |
| 1.4 계약·스키마·빌드·CI | ⓐ~ⓕ 모두 일치. CI `Verify prod artifact pair` 블록은 사본에서 그대로 실행해 통과                                                                                                                                                                                                                                                                                  |
| 1.5 README 대조         | 커서 예시 2페이지·`--count 200` 은 실제 실행과 일치. 1페이지(`--count 2`)는 이 브랜치 HEAD 에서 재현되지 않는다(`feed:` 커밋이 이력 깊숙이 있고 `count×2` 커밋만 훑음) — 예제 vault 상태 기준 값이며 어떤 테스트도 고정하지 않는다. 옛 생존 규칙·feeds `env` 서술은 README 에 없다                                                                                |
| 1.5 빠진 것             | 계약 버전 상시 규칙·gitlink 조건·옛 feeds 파일 처리, `docs[].id`·1개 이상, 문서 삭제 최소화 일반 원칙(현재 `:718` 에만 한 줄)·형식 틀린 id 의 실패 지점, 메인 줄기 직접 커밋 규칙. 모두 부재 확인                                                                                                                                                                 |
| 1.5 맞지 않는 것        | `:413`·`:808` 의 "응답은 strict 로 검증한다"는 주체·시점이 없다(생성 시점에는 검증하지 않음). `:249` 플래그표에 `--count` 상한 10000(`contract.json` 에 있음)이 없다                                                                                                                                                                                              |
| 1.6 복사 목록           | 경로는 `scripts/__tests__/prePushHook.integration.test.ts`. `scripts/lib`·`scripts/schema` 재귀 복사라 변경 없음. 새 테스트 파일은 `git add` 한다                                                                                                                                                                                                                 |
| 1.7 하네스 정책         | `harness/enforce/*.json` 에 `minItems`·README 새 서술에 거는 요구 조건 0건. `case-ids.json` 때문에 테스트 제목에 사례 ID 를 쓰지 않는다                                                                                                                                                                                                                           |

**README 편집 제약**: ① `summary-payload`·`feeds-payload` 마커 안에 `"schemaVersion"`·`"importance"` 를 담은 코드블록을 새로 넣지 않는다. ② 마커 안에 첫 칸이 백틱 식별자인 표 행을 더하지 않는다(`docs[]` 표는 `id` 행만). ③ README 에서 영문 낱말 `anchor` 를 쓰지 않는다. ④ 「계약 버전의 의미」에 `첫 소비자가 붙는 시점에` 를 쓰지 않는다. ⑤ 스키마 개수는 `N종` 으로 쓸 때 6. ⑥ `reason-codes` 마커 안에 백틱 대문자 토큰을 더하지 않는다.

**plan 보정**: Task 5 에 추가 — `:413`·`:808` 의 검증 주체·시점 정정, `:249` 의 `--count` 상한 10000 추가(LZ8 은 `필수` 만 요구하므로 안전), 커서 예시 1페이지는 "예제 vault 기준" 한 줄 덧붙임 또는 유지. 범위 밖(별도 가벼운 정리 커밋): `feed.test.ts:31-33`·`documentEnforcement.test.ts:53,56` 의 낡은 픽스처 키(`prunedFeeds`·`unresolvedPaths`·`invalidExcludedRefs`).

## 실행 결과 (Task 2~7)

- **RED(`072c9ad`)**: 4파일 7건 실패(모두 미구현)·292건 통과. **GREEN(`37bb4b5`)**: 검증기 `validateMinItems`, `feeds.schema.json` `docs` `minItems: 1`·설명, README 서술. GREEN mini 감사 7건(README·스키마 설명 정확성)을 같은 커밋에서 고쳤다.
- **REFACTOR(`fe5f87c`)**: 임시 잠금 테스트 제거(근거: 코드와 대조할 값이 없는 운영 규칙), README 대조 테스트의 중복 헬퍼 통합, 결정 번호·절 참조 주석 제거. 범위 밖 정리(`4b9adb5`): 테스트 픽스처에 남은 옛 통계 키 삭제.
- **phase 마지막 감사**: **mini** 선택(코드 변경이 검증기 한 함수·스키마 한 곳, 공용 구조·설정 변경 없음), `--regression unit-integration`. 결과 Medium 2·Low 5 — `$ref` 병치 가드 틈, `build` 가 prod 만 갱신하는 점(dev 는 `build-dev`), 사이드 브랜치 설명 정정, `nextCursor` 설명, 테스트 중복·상한 상수·빈 샘플 목록. 모두 `cc66b0b` 에서 고쳤다.
- **회귀**: `pnpm run test` 142파일 2010건, `test:harness` 59파일 841건, `typecheck`·`knip`·`dup:report`·`prettier` 통과.
- **plan 정정**: 스키마 검증 위치 전제를 바로잡았다(생성 시점 없음, 문서 집행·CI 가 검증). 결정은 decisions.md D37.
