// POSIX 셸 단어 인용 — 테스트가 PATH 앞에 끼우는 `git` 래퍼 스크립트에 경로를 박을 때 쓴다.
//
// JSON 인코딩은 셸 인용이 아니다: 큰따옴표 안에서도 `$()`·백틱·`$변수` 는 확장된다. 작은따옴표 안은
// 어떤 문자도 확장되지 않으므로 값을 `'…'` 로 감싸고 내부의 `'` 만 `'\''`(인용 닫기·이스케이프한 `'`·
// 인용 열기)로 바꾼다.
// vitest.config.ts 는 `scripts/**/*.test.ts` 를 수집하므로 test-utils 의 일반 `.ts` 는 수집하지 않는다.

export function shellSingleQuote(value: string): string {
  const escaped = value.replaceAll("'", String.raw`'\''`)
  return `'${escaped}'`
}
