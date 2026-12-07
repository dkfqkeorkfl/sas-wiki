// 공개 계약 파일(`scripts/contract.json`)을 읽어 형식을 확인한 값으로 돌려준다.
//
// 상류 저장소는 이 파일을 읽거나 손으로 베낀 값과 대조한다. 그래서 형식은 느슨하게 받지 않는다:
// 키 집합은 정확히 맞아야 하고(빠진 키·남는 키 모두 실패), 열거값은 정해진 낱말만 받는다. 사람용
// 설명 필드가 끼어들면 남는 키로 실패한다 — 설명은 README 가 맡는다.
//
// 이 파일은 형식만 본다. 값이 실제 코드와 같은지는 `scripts/__tests__/publicContract.*.test.ts` 가
// CLI 를 실행해 확인한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const CONTRACT_REL_PATH = 'scripts/contract.json'

/** 계약 안의 경로 틀에서 엔드포인트 이름과 환경을 대신하는 자리 표시. */
export const NAME_PLACEHOLDER = '<name>'
export const ENV_PLACEHOLDER = '<env>'

const OPTION_VALUE_KINDS = ['path', 'env', 'integer', 'cursor', 'docId'] as const
const INVOCATION_STATUSES = ['current', 'planned'] as const
export const EXIT_MEANINGS = ['success', 'failure', 'usage'] as const

type OptionValueKind = (typeof OPTION_VALUE_KINDS)[number]
type InvocationStatus = (typeof INVOCATION_STATUSES)[number]
export type ExitMeaning = (typeof EXIT_MEANINGS)[number]

export interface ContractOption {
  default?: string
  max?: number
  min?: number
  name: string
  required: boolean
  value: OptionValueKind
}

export interface ContractEndpoint {
  entry: string
  options: ContractOption[]
  packageScript: string
  stdout: string | null
}

interface ContractModule {
  entry: string
  exports: string[]
}

interface InvocationForm {
  command: string
  status: InvocationStatus
}

export interface PublicContract {
  contractVersion: number
  endpoints: Record<string, ContractEndpoint>
  envs: { default: string; values: string[] }
  exitCodes: Record<string, ExitMeaning>
  invocation: { acceptsDoubleDash: boolean; forms: InvocationForm[] }
  modules: Record<string, ContractModule>
  paths: { artifacts: Record<string, string>; ignoreFeeds: string; wiki: string }
  schemas: string[]
}

type LoadResult = { contract: PublicContract; error: null } | { contract: null; error: string }

/** 저장소의 계약 파일을 읽는다. 없거나 형식이 틀리면 던지지 않고 사유를 돌려준다. */
export function loadPublicContract(repoRoot = REPO_ROOT): LoadResult {
  let text: string
  try {
    text = readFileSync(path.join(repoRoot, CONTRACT_REL_PATH), 'utf8')
  } catch (error: unknown) {
    return { contract: null, error: `${CONTRACT_REL_PATH} 를 읽지 못했다: ${messageOf(error)}` }
  }
  try {
    return { contract: parsePublicContract(JSON.parse(text)), error: null }
  } catch (error: unknown) {
    return { contract: null, error: `${CONTRACT_REL_PATH} 형식 오류: ${messageOf(error)}` }
  }
}

/** 계약 파일을 읽지 못하면 사유를 담아 던진다. 케이스 본문에서 계약 값을 꺼낼 때 쓴다. */
export function requirePublicContract(): PublicContract {
  const loaded = loadPublicContract()
  if (loaded.contract === null) throw new Error(loaded.error)
  return loaded.contract
}

/** 계약에서 엔드포인트를 꺼낸다. 없으면 이름을 담아 던진다. */
export function endpointOf(contract: PublicContract, name: string): ContractEndpoint {
  const endpoint = contract.endpoints[name]
  if (endpoint === undefined) throw new Error(`계약에 엔드포인트 ${name} 가 없다`)
  return endpoint
}

/** 계약이 그 뜻에 매긴 종료 코드. 뜻이 없거나 둘 이상이면 던진다. */
export function exitCodeFor(contract: PublicContract, meaning: ExitMeaning): number {
  const codes = Object.entries(contract.exitCodes)
    .filter(([, candidate]) => candidate === meaning)
    .map(([code]) => Number(code))
  const [code] = codes
  if (code === undefined || codes.length > 1) {
    throw new Error(`계약의 종료 코드에서 ${meaning} 를 하나로 찾지 못했다: ${codes.join(', ')}`)
  }
  return code
}

/** 형식을 확인한 계약 값을 돌려준다. 어긋나면 어느 위치가 틀렸는지 담아 던진다. */
export function parsePublicContract(raw: unknown): PublicContract {
  const root = readRecord(raw, '$', [
    'contractVersion',
    'endpoints',
    'envs',
    'exitCodes',
    'invocation',
    'modules',
    'paths',
    'schemas',
  ])
  return {
    contractVersion: readPositiveInteger(root.contractVersion, '$.contractVersion'),
    endpoints: readEndpoints(root.endpoints),
    envs: readEnvs(root.envs),
    exitCodes: readExitCodes(root.exitCodes),
    invocation: readInvocation(root.invocation),
    modules: readModules(root.modules),
    paths: readPaths(root.paths),
    schemas: readStringArray(root.schemas, '$.schemas'),
  }
}

function readEndpoints(value: unknown): Record<string, ContractEndpoint> {
  const record = readOpenRecord(value, '$.endpoints')
  const entries = Object.entries(record).map(([name, endpoint]) => {
    const at = `$.endpoints.${name}`
    const fields = readRecord(endpoint, at, ['entry', 'options', 'packageScript', 'stdout'])
    const result: ContractEndpoint = {
      entry: readString(fields.entry, `${at}.entry`),
      options: readArray(fields.options, `${at}.options`).map((option, index) =>
        readOption(option, `${at}.options[${String(index)}]`),
      ),
      packageScript: readString(fields.packageScript, `${at}.packageScript`),
      stdout: fields.stdout === null ? null : readString(fields.stdout, `${at}.stdout`),
    }
    return [name, result] as const
  })
  if (entries.length === 0) throw new TypeError('$.endpoints: 엔드포인트가 하나 이상 필요하다')
  return Object.fromEntries(entries)
}

function readOption(value: unknown, at: string): ContractOption {
  const fields = readRecord(value, at, ['name', 'required', 'value'], ['default', 'max', 'min'])
  const option: ContractOption = {
    name: readString(fields.name, `${at}.name`),
    required: readBoolean(fields.required, `${at}.required`),
    value: readEnum(fields.value, `${at}.value`, OPTION_VALUE_KINDS),
  }
  if (!option.name.startsWith('--')) throw new TypeError(`${at}.name: '--' 로 시작해야 한다`)
  if ('default' in fields) option.default = readString(fields.default, `${at}.default`)
  if ('min' in fields) option.min = readPositiveInteger(fields.min, `${at}.min`)
  if ('max' in fields) option.max = readPositiveInteger(fields.max, `${at}.max`)
  return option
}

function readEnvs(value: unknown) {
  const fields = readRecord(value, '$.envs', ['default', 'values'])
  const values = readStringArray(fields.values, '$.envs.values')
  const fallback = readString(fields.default, '$.envs.default')
  if (!values.includes(fallback)) {
    throw new TypeError(`$.envs.default: values 에 없는 값이다: ${fallback}`)
  }
  return { default: fallback, values }
}

function readExitCodes(value: unknown): Record<string, ExitMeaning> {
  const record = readOpenRecord(value, '$.exitCodes')
  return Object.fromEntries(
    Object.entries(record).map(([code, meaning]) => {
      if (!/^(?:0|[1-9]\d*)$/u.test(code)) {
        throw new TypeError(`$.exitCodes: 키는 종료 코드 숫자여야 한다: ${code}`)
      }
      return [code, readEnum(meaning, `$.exitCodes.${code}`, EXIT_MEANINGS)] as const
    }),
  )
}

function readInvocation(value: unknown) {
  const fields = readRecord(value, '$.invocation', ['acceptsDoubleDash', 'forms'])
  return {
    acceptsDoubleDash: readBoolean(fields.acceptsDoubleDash, '$.invocation.acceptsDoubleDash'),
    forms: readArray(fields.forms, '$.invocation.forms').map((form, index) => {
      const at = `$.invocation.forms[${String(index)}]`
      const formFields = readRecord(form, at, ['command', 'status'])
      return {
        command: readString(formFields.command, `${at}.command`),
        status: readEnum(formFields.status, `${at}.status`, INVOCATION_STATUSES),
      }
    }),
  }
}

function readModules(value: unknown): Record<string, ContractModule> {
  const record = readOpenRecord(value, '$.modules')
  return Object.fromEntries(
    Object.entries(record).map(([name, module]) => {
      const at = `$.modules.${name}`
      const fields = readRecord(module, at, ['entry', 'exports'])
      const exports = readStringArray(fields.exports, `${at}.exports`)
      if (exports.length === 0) throw new TypeError(`${at}.exports: 하나 이상 필요하다`)
      const result: ContractModule = { entry: readString(fields.entry, `${at}.entry`), exports }
      return [name, result] as const
    }),
  )
}

function readPaths(value: unknown) {
  const fields = readRecord(value, '$.paths', ['artifacts', 'ignoreFeeds', 'wiki'])
  const artifacts = readOpenRecord(fields.artifacts, '$.paths.artifacts')
  return {
    artifacts: Object.fromEntries(
      Object.entries(artifacts).map(
        ([name, template]) => [name, readString(template, `$.paths.artifacts.${name}`)] as const,
      ),
    ),
    ignoreFeeds: readString(fields.ignoreFeeds, '$.paths.ignoreFeeds'),
    wiki: readString(fields.wiki, '$.paths.wiki'),
  }
}

/** 키 집합이 `required` 를 모두 갖고 `required ∪ optional` 밖의 키가 없는 객체만 받는다. */
function readRecord(
  value: unknown,
  at: string,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  const record = readOpenRecord(value, at)
  const missing = required.filter((key) => !Object.hasOwn(record, key))
  if (missing.length > 0) throw new TypeError(`${at}: 빠진 키 ${missing.join(', ')}`)
  const allowed = new Set([...required, ...optional])
  const extra = Object.keys(record).filter((key) => !allowed.has(key))
  if (extra.length > 0) throw new TypeError(`${at}: 계약에 없는 키 ${extra.join(', ')}`)
  return record
}

function readOpenRecord(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${at}: 객체가 필요하다`)
  }
  return Object.fromEntries(Object.entries(value))
}

function readArray(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`${at}: 배열이 필요하다`)
  return value.map((entry: unknown) => entry)
}

function readStringArray(value: unknown, at: string): string[] {
  return readArray(value, at).map((entry, index) => readString(entry, `${at}[${String(index)}]`))
}

function readString(value: unknown, at: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${at}: 비어 있지 않은 문자열이 필요하다`)
  }
  return value
}

function readBoolean(value: unknown, at: string): boolean {
  if (typeof value !== 'boolean') throw new TypeError(`${at}: 불리언이 필요하다`)
  return value
}

function readPositiveInteger(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${at}: 1 이상의 정수가 필요하다`)
  }
  return value
}

function readEnum<T extends string>(value: unknown, at: string, allowed: readonly T[]): T {
  const match = allowed.find((candidate) => candidate === value)
  if (match === undefined) {
    throw new TypeError(`${at}: ${allowed.join('|')} 중 하나여야 한다: ${JSON.stringify(value)}`)
  }
  return match
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
