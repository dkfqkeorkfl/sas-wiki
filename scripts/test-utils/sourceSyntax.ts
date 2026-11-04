// 소스 텍스트를 구문으로 읽는 도우미. **판정하지 않는다** — 사실만 뽑고 단언은 호출한 테스트가 한다.
//
// 왜 정규식이 아닌가: 소스에 타입 표기가 붙으면 텍스트 추출기는 조용히 다른 것을 읽는다. 런타임 값
//   앞에 `type Shape = { options: … }` 나 같은 문자열의 유니온이 오면 그 타입을 값으로 읽고, 호출에
//   `<Doc>` 이 붙으면 호출을 놓친다. 부재 단언이 그 위에 서 있으면 "없다" 와 "못 봤다" 가 갈리지 않는다.
//
// 찾지 못한 것은 빈 값으로 접지 않고 던진다. 빈 값은 부재 단언을 공허하게 만들기 때문이다.
import ts from 'typescript'

const parse = (source) => ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true)

/** 구문 트리 전체에서 조건에 맞는 노드를 소스 순서대로 모은다. */
function collectNodes(source, matches) {
  const found = []
  const visit = (node) => {
    if (matches(node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(parse(source))
  return found
}

/** `as`·`satisfies`·괄호를 벗긴 값 식. 타입 표기가 붙어도 같은 값을 보기 위해서다. */
function unwrapValue(node) {
  let current = node
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression
  }
  return current
}

const isCallTo = (node, name) =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name

function propertyKey(property) {
  if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name)) {
    return property.name.text
  }
  throw new Error(`정적으로 읽을 수 없는 속성이다: ${property.getText()}`)
}

/**
 * 소스의 `parseArgs(...)` 호출 인자에서 `options` 키를 뽑는다. 호출은 정확히 하나여야 한다.
 *
 * @param {string} source 소스 텍스트
 * @returns {string[]} 소스에 적힌 순서의 옵션 키
 * @throws 호출이 하나가 아니거나 인자·`options` 가 객체 리터럴이 아니면 던진다
 */
export function parseArgsOptionKeys(source) {
  const calls = collectNodes(source, (node) => isCallTo(node, 'parseArgs'))
  if (calls.length !== 1) throw new Error(`parseArgs 호출이 ${calls.length}개다(1개여야 한다)`)

  const [argument] = calls[0].arguments
  const config = argument === undefined ? undefined : unwrapValue(argument)
  if (config === undefined || !ts.isObjectLiteralExpression(config)) {
    throw new Error('parseArgs 인자가 객체 리터럴이 아니다')
  }
  const options = config.properties.find(
    (property) => ts.isPropertyAssignment(property) && property.name.getText() === 'options',
  )
  const value = options === undefined ? undefined : unwrapValue(options.initializer)
  if (value === undefined || !ts.isObjectLiteralExpression(value)) {
    throw new Error('parseArgs 의 options 가 객체 리터럴이 아니다')
  }
  return value.properties.map((property) => propertyKey(property))
}

/**
 * 값 선언 `name` 의 초기화식에 적힌 문자열 배열을 뽑는다. 같은 문자열의 타입 선언은 보지 않는다.
 *
 * @param {string} source 소스 텍스트
 * @param {string} name 선언 이름
 * @returns {string[]} 초기화식에 적힌 순서의 문자열
 * @throws 선언이 하나가 아니거나 초기화식이 문자열 리터럴 배열이 아니면 던진다
 */
export function constStringArray(source, name) {
  const declarations = collectNodes(
    source,
    (node) =>
      ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name,
  )
  if (declarations.length !== 1) {
    throw new Error(`${name} 값 선언이 ${declarations.length}개다(1개여야 한다)`)
  }
  const { initializer } = declarations[0]
  const value = initializer === undefined ? undefined : unwrapValue(initializer)
  if (value === undefined || !ts.isArrayLiteralExpression(value)) {
    throw new Error(`${name} 의 초기화식이 배열 리터럴이 아니다`)
  }
  return value.elements.map((element) => {
    if (ts.isStringLiteralLike(element)) return element.text
    throw new Error(`${name} 의 원소가 문자열 리터럴이 아니다: ${element.getText()}`)
  })
}

/**
 * 함수 `name` 의 선언과 호출을 갈라 인자 노드 수를 센다. 본문 없는 오버로드 시그니처는 세지 않는다.
 *
 * @param {string} source 소스 텍스트
 * @param {string} name 함수 이름
 * @returns {{ calls: number[], parameters: number[] }} 호출별 인자 수 · 구현 선언별 매개변수 수
 */
export function callableArity(source, name) {
  const declarations = collectNodes(
    source,
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name && node.body !== undefined,
  )
  const calls = collectNodes(source, (node) => isCallTo(node, name))
  return {
    calls: calls.map((call) => call.arguments.length),
    parameters: declarations.map((declaration) => declaration.parameters.length),
  }
}
