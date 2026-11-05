// 소스 텍스트를 구문으로 읽는 도우미. **판정하지 않는다** — 사실만 뽑고 단언은 호출한 테스트가 한다.
//
// 왜 정규식이 아닌가: 소스에 타입 표기가 붙으면 텍스트 추출기는 조용히 다른 것을 읽는다. 런타임 값
//   앞에 `type Shape = { options: … }` 나 같은 문자열의 유니온이 오면 그 타입을 값으로 읽고, 호출에
//   `<Doc>` 이 붙으면 호출을 놓친다. 부재 단언이 그 위에 서 있으면 "없다" 와 "못 봤다" 가 갈리지 않는다.
//
// 찾지 못한 것과 정적으로 풀 수 없는 것은 빈 값이나 일부 값으로 접지 않고 던진다. 그런 값은 부재 단언을
//   공허하게 만들기 때문이다.
import ts from 'typescript'

export interface CallableArity {
  calls: number[]
  parameters: number[]
}

type StaticConfigProperty = (ts.PropertyAssignment | ts.ShorthandPropertyAssignment) & {
  name: Exclude<ts.PropertyName, ts.ComputedPropertyName>
}

interface StaticConfig extends ts.ObjectLiteralExpression {
  properties: ts.NodeArray<StaticConfigProperty>
}

const parse = (source: string) =>
  ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true)

/** 구문 트리 전체에서 조건에 맞는 노드를 소스 순서대로 모은다. */
function collectNodes<T extends ts.Node>(source: string, matches: (node: ts.Node) => node is T) {
  const found: T[] = []
  const visit = (node: ts.Node): void => {
    if (matches(node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(parse(source))
  return found
}

/** `as`·`satisfies`·`!`·괄호를 벗긴 값 식. 타입 표기가 붙어도 같은 값을 보기 위해서다. */
function unwrapValue(node: ts.Node) {
  let current = node
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression
  }
  return current
}

function isNamed(node: ts.Node, name: string) {
  const value = unwrapValue(node)
  return ts.isIdentifier(value) && value.text === name
}

const isCallTo = (node: ts.Node, name: string) =>
  ts.isCallExpression(node) && isNamed(node.expression, name)

const INDIRECT_CALL_METHODS = new Set(['apply', 'bind', 'call'])

/** `name.call(…)` 처럼 함수 객체의 메서드를 거치는 호출. 첫 인자가 `this` 라 인자 수가 어긋난다. */
function isIndirectCallTo(node: ts.Node, name: string) {
  if (!ts.isCallExpression(node)) return false
  const callee = unwrapValue(node.expression)
  return (
    ts.isPropertyAccessExpression(callee) &&
    INDIRECT_CALL_METHODS.has(callee.name.text) &&
    isNamed(callee.expression, name)
  )
}

function propertyKey(property: ts.ObjectLiteralElementLike) {
  if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name)) {
    return property.name.text
  }
  throw new Error(`정적으로 읽을 수 없는 속성이다: ${property.getText()}`)
}

/** spread·계산된 키·접근자는 어떤 키든 덮어쓸 수 있어, 있으면 `options` 를 확정할 수 없다. */
function assertStaticConfig(config: ts.ObjectLiteralExpression): asserts config is StaticConfig {
  for (const property of config.properties) {
    const named = ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)
    if (!named || ts.isComputedPropertyName(property.name)) {
      throw new Error(`parseArgs 설정 객체를 정적으로 읽을 수 없다: ${property.getText()}`)
    }
  }
}

/**
 * 소스의 `parseArgs(...)` 호출 인자에서 `options` 키를 뽑는다. 호출은 정확히 하나여야 한다.
 *
 * @param source 소스 텍스트
 * @returns 소스에 적힌 순서의 옵션 키
 * @throws 호출이 하나가 아니거나, 인자·`options` 가 객체 리터럴이 아니거나, 정적으로 풀 수 없는
 *   멤버(spread 등)가 설정 객체나 `options` 에 있으면 던진다
 */
export function parseArgsOptionKeys(source: string): string[] {
  const calls = collectNodes(source, ts.isCallExpression).filter((node) =>
    isCallTo(node, 'parseArgs'),
  )
  if (calls.length !== 1)
    throw new Error(`parseArgs 호출이 ${String(calls.length)}개다(1개여야 한다)`)

  const [call] = calls
  const [argument] = call?.arguments ?? []
  const config = argument === undefined ? undefined : unwrapValue(argument)
  if (config === undefined || !ts.isObjectLiteralExpression(config)) {
    throw new Error('parseArgs 인자가 객체 리터럴이 아니다')
  }
  assertStaticConfig(config)
  const matches = config.properties.filter((property) => property.name.text === 'options')
  if (matches.length !== 1) {
    throw new Error(`parseArgs 의 options 가 ${String(matches.length)}개다(1개여야 한다)`)
  }
  const [options] = matches
  const value =
    options !== undefined && ts.isPropertyAssignment(options)
      ? unwrapValue(options.initializer)
      : undefined
  if (value === undefined || !ts.isObjectLiteralExpression(value)) {
    throw new Error('parseArgs 의 options 가 객체 리터럴이 아니다')
  }
  return value.properties.map((property) => propertyKey(property))
}

/**
 * 값 선언 `name` 의 초기화식에 적힌 문자열 배열을 뽑는다. 같은 문자열의 타입 선언은 보지 않는다.
 *
 * @param source 소스 텍스트
 * @param name 선언 이름
 * @returns 초기화식에 적힌 순서의 문자열
 * @throws 선언이 하나가 아니거나 초기화식이 문자열 리터럴 배열이 아니면 던진다
 */
export function constStringArray(source: string, name: string): string[] {
  const declarations = collectNodes(source, ts.isVariableDeclaration).filter(
    (node) => ts.isIdentifier(node.name) && node.name.text === name,
  )
  if (declarations.length !== 1) {
    throw new Error(`${name} 값 선언이 ${String(declarations.length)}개다(1개여야 한다)`)
  }
  const [declaration] = declarations
  const initializer = declaration?.initializer
  const value = initializer === undefined ? undefined : unwrapValue(initializer)
  if (value === undefined || !ts.isArrayLiteralExpression(value)) {
    throw new Error(`${name} 의 초기화식이 배열 리터럴이 아니다`)
  }
  return value.elements.map((element) => {
    const literal = unwrapValue(element)
    if (ts.isStringLiteralLike(literal)) return literal.text
    throw new Error(`${name} 의 원소가 문자열 리터럴이 아니다: ${element.getText()}`)
  })
}

/** 실행 때의 인자 수. 전개 인자와 함수 객체 메서드 경유는 소스만으로 셀 수 없다. */
function argumentCount(call: ts.CallExpression, name: string) {
  if (isIndirectCallTo(call, name) || call.arguments.some((node) => ts.isSpreadElement(node))) {
    throw new Error(`${name} 의 인자 수를 정적으로 셀 수 없다: ${call.getText()}`)
  }
  return call.arguments.length
}

/** 타입 전용 `this` 매개변수는 실행 때 지워진다. */
const isThisParameter = (parameter: ts.ParameterDeclaration) =>
  ts.isIdentifier(parameter.name) && parameter.name.text === 'this'

function implementationDeclarations(source: string, name: string) {
  return collectNodes(source, ts.isFunctionDeclaration).filter(
    (node) => node.name?.text === name && node.body !== undefined,
  )
}

/**
 * 함수 `name` 의 선언과 호출을 갈라 인자 노드 수를 센다. 본문 없는 오버로드 시그니처는 세지 않는다.
 * 호출 대상의 타입 표기는 벗겨서 본다. 별칭이나 콜백으로 넘긴 참조는 호출로 잡히지 않는다.
 *
 * @param source 소스 텍스트
 * @param name 함수 이름
 * @returns 호출별 인자 수 · 구현 선언별 매개변수 수
 * @throws 전개 인자나 `call`·`apply`·`bind` 경유 호출이 있으면 던진다
 */
export function callableArity(source: string, name: string): CallableArity {
  const declarations = implementationDeclarations(source, name)
  const calls = collectNodes(source, ts.isCallExpression).filter(
    (node) => isCallTo(node, name) || isIndirectCallTo(node, name),
  )
  return {
    calls: calls.map((call) => argumentCount(call, name)),
    parameters: declarations.map(
      (declaration) => declaration.parameters.filter((node) => !isThisParameter(node)).length,
    ),
  }
}

/** 함수 구현의 단일 객체 구조분해 매개변수에서 입력 키를 읽는다. */
export function objectParameterKeys(source: string, name: string): string[] {
  const declarations = implementationDeclarations(source, name)
  if (declarations.length !== 1) {
    throw new Error(`${name} 구현 선언이 ${String(declarations.length)}개다(1개여야 한다)`)
  }
  const [declaration] = declarations
  const parameters = declaration?.parameters.filter((parameter) => !isThisParameter(parameter))
  const [parameter] = parameters ?? []
  if (
    parameters?.length !== 1 ||
    parameter === undefined ||
    !ts.isObjectBindingPattern(parameter.name)
  ) {
    throw new Error(`${name} 의 매개변수가 단일 객체 구조분해가 아니다`)
  }
  return parameter.name.elements.map((element) => {
    const key = element.propertyName ?? element.name
    if (
      element.dotDotDotToken !== undefined ||
      !(ts.isIdentifier(key) || ts.isStringLiteral(key))
    ) {
      throw new Error(`${name} 의 매개변수 키를 정적으로 읽을 수 없다: ${element.getText()}`)
    }
    return key.text
  })
}
