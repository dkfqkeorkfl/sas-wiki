// 제거한 값의 판정 토큰 — deadValues 가드 공용. **`expect` 금지**.
//
// 스키마 겹(부활 페이로드 거부)과 텍스트 겹(추적 파일 잔재 스캔)이 같은 토큰 목록을 쓴다. 텍스트 겹은
// `deadValues.guard.source-scan.test.ts` 로 나뉘어 있어 목록을 한 곳에 두고 두 파일이 가져다 쓴다.
//
// 판정 토큰을 리터럴로 적으면 스캐너가 자기 자신을 검출한다. 조각을 런타임에 이어 붙여
// 자기 파일 제외 없이 검사한다. 소스의 inputs 와 Fingerprint 는 따로 있고 완성 토큰은 런타임에만 있다.
// 주석에도 판정 토큰 리터럴을 적지 않는다.
//
// 접두사 없는 맨단어는 대소문자와 무관하게 판정 토큰이 아니다. 동시성 용어까지 잡으면 오탐이다.
// 표지 상수는 접두사 계열로 이름을, 값 3종으로 값을 이미 검사하므로 맨단어 검사는 중복이며 과잉이다.

/**
 * 스펙 본문이 이름으로 꺼내 쓰는 항목의 조각들. 아래 `TOKEN_PARTS` 가 같은 배열을 참조하므로 조각을
 * 두 곳에 적지 않는다.
 *
 * 키 이름에도 판정 토큰을 적지 않는다. 조각 배열의 키까지 스캔하므로 표지 계열은 STAMP 로 부른다.
 */
const NAMED_TOKEN_PARTS = {
  CORRELATION_FIELD: ['inputs', 'Fingerprint'],
  SUMMARY_STAMP_VALUE: ['sas-wiki/', 'sum', 'mary'],
}

/** 이어 붙이기 전 조각들. **토큰 전체 목록은 이 배열뿐이다**(스펙 본문에 토큰을 다시 적지 않는다). */
const TOKEN_PARTS = [
  NAMED_TOKEN_PARTS.CORRELATION_FIELD, // 0
  ['compute', 'Inputs', 'Fingerprint'], // 1
  ['ARTIFACT_', 'PRO', 'DUCER'], //      2
  ['FEEDS_ARTIFACT_', 'PRO', 'DUCER'], // 3
  ['REPORT_', 'PRO', 'DUCER'], //        4
  ['FEEDS_', 'PRO', 'DUCER'], //         5
  NAMED_TOKEN_PARTS.SUMMARY_STAMP_VALUE, // 6
  ['sas-wiki/', 'fee', 'ds'], //         7
  ['sas-wiki/', 'rep', 'ort'], //        8
  ['pro', 'ducer-mismatch'], //          9
]

/** 판정 토큰 10종(런타임 조립). 순서는 위 배열 그대로이고, 진단 메시지에도 이 순서로 찍힌다. */
export const DEAD_VALUE_TOKENS = TOKEN_PARTS.map((parts) => parts.join(''))

/** 이름으로 꺼내 쓰는 통로 — 스펙 본문이 값을 리터럴로 적지 않아도 되게 한다. */
export const TOKEN = Object.fromEntries(
  Object.entries(NAMED_TOKEN_PARTS).map(([name, parts]) => [name, parts.join('')]),
)
