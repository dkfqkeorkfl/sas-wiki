// @vitest-environment node
//
// 공개 계약 파일(`scripts/contract.json`)이 선언한 옵션을 엔드포인트 CLI 가 실제로 그렇게 받는지 확인한다.
//
// 상류 개발 서버는 계약의 옵션 목록을 보고 인자를 만든다. 그래서 선언한 옵션은 받아야 하고, 선언하지
// 않은 옵션은 호출 오류(종료 코드 2)로 거절해야 하며, 필수·기본값·값 검사도 선언과 같아야 한다.
// 옵션 표본은 계약의 값 종류에서 만든다(`scripts/test-utils/contractVault.ts`). CLI 는 같은 프로세스에서
// 하나씩 차례로 실행한다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  ENDPOINT_NAMES,
  baselineArgs,
  firstPageCursor,
  invalidSamples,
  runEndpoint,
  seedContractVault,
  validSamples,
} from '../test-utils/contractVault.ts'
import { assertObjectRecord } from '../test-utils/payloadBuilders.ts'
import { loadPublicContract, requirePublicContract } from '../test-utils/publicContract.ts'
import { cleanup } from '../test-utils/tmpGitVault.ts'

import type { ContractVault, EndpointName, SampleContext } from '../test-utils/contractVault.ts'

const CALL_ERROR = 2
const UNKNOWN_OPTION = '--undeclared-option'

let fixture: ContractVault
let context: SampleContext

beforeAll(async () => {
  fixture = seedContractVault()
  context = {
    ...fixture,
    cursor: await firstPageCursor(fixture.vault),
    envs: loadPublicContract().contract?.envs.values ?? [],
  }
})

afterAll(() => {
  cleanup(fixture.vault, fixture.outDir)
})

function endpointFor(name: EndpointName) {
  const endpoint = requirePublicContract().endpoints[name]
  if (endpoint === undefined) throw new Error(`계약에 엔드포인트 ${name} 가 없다`)
  return { endpoint, name }
}

/** 기대와 다른 실행을 모아 한 번에 보여 준다. 실패 목록이 비어 있어야 통과다. */
interface Mismatch {
  args: readonly string[]
  exitCode: number
  stderr: string
}

describe('선언한 옵션', () => {
  it.each(ENDPOINT_NAMES)('%s 는 선언한 옵션을 정상 값과 함께 받는다', async (endpointName) => {
    const { endpoint, name } = endpointFor(endpointName)
    const baseline = baselineArgs(name, endpoint, context)
    const mismatches: Mismatch[] = []
    let runs = 0

    for (const option of endpoint.options) {
      for (const sample of validSamples(name, option, context)) {
        const args = [...baseline, option.name, sample]
        const run = await runEndpoint(name, args)
        runs += 1
        if (run.exitCode !== 0)
          mismatches.push({ args, exitCode: run.exitCode, stderr: run.stderr })
      }
    }

    expect(runs).toBeGreaterThanOrEqual(endpoint.options.length)
    expect(mismatches).toEqual([])
  })

  it.each(ENDPOINT_NAMES)(
    '%s 는 값 검사를 하는 옵션의 틀린 값을 호출 오류로 거절한다',
    async (endpointName) => {
      const { endpoint, name } = endpointFor(endpointName)
      const baseline = baselineArgs(name, endpoint, context)
      const mismatches: Mismatch[] = []

      for (const option of endpoint.options) {
        for (const sample of invalidSamples(option)) {
          const args = [...baseline, `${option.name}=${sample}`]
          const run = await runEndpoint(name, args)
          if (run.exitCode !== CALL_ERROR || run.stdout !== '') {
            mismatches.push({ args, exitCode: run.exitCode, stderr: run.stderr })
          }
        }
      }

      expect(mismatches).toEqual([])
    },
  )

  it.each(ENDPOINT_NAMES)(
    '%s 는 필수 옵션과 시험 vault 지정만으로 성공한다',
    async (endpointName) => {
      const { endpoint, name } = endpointFor(endpointName)

      const run = await runEndpoint(name, baselineArgs(name, endpoint, context))

      expect(run.exitCode, run.stderr).toBe(0)
    },
  )

  it.each(ENDPOINT_NAMES)(
    '%s 는 필수 옵션이 빠지면 그 옵션 이름을 알리며 호출 오류로 끝낸다',
    async (endpointName) => {
      const { endpoint, name } = endpointFor(endpointName)
      const baseline = baselineArgs(name, endpoint, context)
      const required = endpoint.options.filter((candidate) => candidate.required)

      for (const option of required) {
        const position = baseline.indexOf(option.name)
        const args = baseline.filter((_, index) => index !== position && index !== position + 1)
        const run = await runEndpoint(name, args)

        expect(run.exitCode, option.name).toBe(CALL_ERROR)
        expect(run.stdout).toBe('')
        expect(run.stderr).toContain(option.name)
      }
    },
  )
})

describe('선언하지 않은 옵션', () => {
  it.each(ENDPOINT_NAMES)(
    '%s 는 다른 엔드포인트의 옵션과 모르는 옵션을 호출 오류로 거절한다',
    async (endpointName) => {
      const { endpoint, name } = endpointFor(endpointName)
      const own = new Set(endpoint.options.map((option) => option.name))
      const foreign = Object.values(requirePublicContract().endpoints)
        .flatMap((other) => other.options.map((option) => option.name))
        .filter((option) => !own.has(option))
      const baseline = baselineArgs(name, endpoint, context)
      const mismatches: Mismatch[] = []

      for (const option of [...new Set(foreign), UNKNOWN_OPTION]) {
        const args = [...baseline, option, 'x']
        const run = await runEndpoint(name, args)
        if (run.exitCode !== CALL_ERROR || run.stdout !== '' || !run.stderr.includes(option)) {
          mismatches.push({ args, exitCode: run.exitCode, stderr: run.stderr })
        }
      }

      expect(mismatches).toEqual([])
    },
  )
})

describe('기본값', () => {
  it('기본값을 선언한 환경 옵션은 계약의 기본 환경과 같다', () => {
    const contract = requirePublicContract()
    const envOptions = Object.values(contract.endpoints).flatMap((endpoint) =>
      endpoint.options.filter((option) => option.value === 'env'),
    )

    expect(envOptions.length).toBeGreaterThan(0)
    for (const option of envOptions) expect(option.default).toBe(contract.envs.default)
  })

  it.each(ENDPOINT_NAMES)(
    '%s 는 기본값을 선언한 옵션을 생략하면 그 값으로 응답한다',
    async (endpointName) => {
      const { endpoint, name } = endpointFor(endpointName)
      const defaulted = endpoint.options.filter((candidate) => candidate.default !== undefined)

      for (const option of defaulted) {
        // 응답 봉투가 환경을 싣고 있어 생략했을 때 어떤 값으로 계산했는지 응답에서 바로 보인다.
        if (option.value !== 'env') throw new Error(`${option.name}: 기본값을 관측할 방법이 없다`)
        const run = await runEndpoint(name, baselineArgs(name, endpoint, context))
        const payload: unknown = JSON.parse(run.stdout)
        assertObjectRecord(payload)

        expect(payload.env).toBe(option.default)
      }
    },
  )
})

describe("플래그 앞의 '--'", () => {
  it.each(ENDPOINT_NAMES)(
    "%s 는 계약이 '--' 를 받지 않는다고 하면 '--' 를 앞에 붙인 호출을 호출 오류로 끝낸다",
    async (endpointName) => {
      const { endpoint, name } = endpointFor(endpointName)
      const { acceptsDoubleDash } = requirePublicContract().invocation

      const run = await runEndpoint(name, ['--', ...baselineArgs(name, endpoint, context)])

      expect(run.exitCode, run.stderr).toBe(acceptsDoubleDash ? 0 : CALL_ERROR)
    },
  )
})
