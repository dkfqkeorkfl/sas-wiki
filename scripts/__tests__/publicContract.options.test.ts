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
  UNKNOWN_OPTION,
  baselineArgs,
  cleanupContractVault,
  createSampleContext,
  invalidSamples,
  runEndpoint,
  seedContractVault,
  validSamples,
} from '../test-utils/contractVault.ts'
import { assertObjectRecord } from '../test-utils/payloadBuilders.ts'
import {
  endpointOf,
  exitCodeFor,
  loadPublicContract,
  requirePublicContract,
} from '../test-utils/contractFile.ts'

import type { ContractVault, SampleContext } from '../test-utils/contractVault.ts'

/**
 * CLI 가 형식을 검사해 틀린 값을 거절하는 값 종류. 이 종류의 옵션은 틀린 표본이 하나 이상 있어야
 * 거절 시험이 빈 반복으로 통과하지 않는다. 경로·문서 id 는 CLI 가 형식을 보지 않는다.
 */
const VALIDATED_KINDS: ReadonlySet<string> = new Set(['cursor', 'env', 'integer'])

let fixture: ContractVault | undefined
let context: SampleContext

beforeAll(async () => {
  fixture = seedContractVault()
  context = await createSampleContext(fixture, loadPublicContract().contract?.envs.values ?? [])
})

afterAll(() => {
  cleanupContractVault(fixture)
})

/** 계약이 성공·호출 오류에 매긴 종료 코드. */
function exitCodes() {
  const contract = requirePublicContract()
  return { success: exitCodeFor(contract, 'success'), usage: exitCodeFor(contract, 'usage') }
}

/** 기대와 다른 실행을 모아 한 번에 보여 준다. 실패 목록이 비어 있어야 통과다. */
interface Mismatch {
  args: readonly string[]
  exitCode: number
  stderr: string
}

describe('선언한 옵션', () => {
  it.each(ENDPOINT_NAMES)('%s 는 선언한 옵션을 정상 값과 함께 받는다', async (name) => {
    const endpoint = endpointOf(requirePublicContract(), name)
    const baseline = baselineArgs(name, endpoint, context)
    const { success } = exitCodes()
    const mismatches: Mismatch[] = []
    const samples = endpoint.options.map((option) => ({
      option,
      values: validSamples(name, option, context),
    }))

    // 표본이 빠진 옵션은 시험되지 않은 채 통과하므로 옵션마다 정상 표본이 있는지 먼저 본다.
    expect(
      samples.filter(({ values }) => values.length === 0).map(({ option }) => option.name),
    ).toEqual([])
    for (const { option, values } of samples) {
      for (const sample of values) {
        const args = [...baseline, option.name, sample]
        const run = await runEndpoint(name, args)
        if (run.exitCode !== success)
          mismatches.push({ args, exitCode: run.exitCode, stderr: run.stderr })
      }
    }

    expect(mismatches).toEqual([])
  })

  it.each(ENDPOINT_NAMES)(
    '%s 는 값 검사를 하는 옵션의 틀린 값을 호출 오류로 거절한다',
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
      const baseline = baselineArgs(name, endpoint, context)
      const { usage } = exitCodes()
      const mismatches: Mismatch[] = []
      const samples = endpoint.options.map((option) => ({ option, values: invalidSamples(option) }))

      // 값을 검사하는 종류인데 틀린 표본이 없으면 거절 시험이 빈 반복으로 통과한다.
      expect(
        samples
          .filter(({ option, values }) => VALIDATED_KINDS.has(option.value) && values.length === 0)
          .map(({ option }) => option.name),
      ).toEqual([])
      for (const { option, values } of samples) {
        for (const sample of values) {
          const args = [...baseline, `${option.name}=${sample}`]
          const run = await runEndpoint(name, args)
          if (run.exitCode !== usage || run.stdout !== '') {
            mismatches.push({ args, exitCode: run.exitCode, stderr: run.stderr })
          }
        }
      }

      expect(mismatches).toEqual([])
    },
  )

  it.each(ENDPOINT_NAMES)('%s 는 필수 옵션과 시험 vault 지정만으로 성공한다', async (name) => {
    const endpoint = endpointOf(requirePublicContract(), name)

    const run = await runEndpoint(name, baselineArgs(name, endpoint, context))

    expect(run.exitCode, run.stderr).toBe(exitCodes().success)
  })

  it.each(ENDPOINT_NAMES)(
    '%s 는 필수 옵션이 빠지면 그 옵션 이름을 알리며 호출 오류로 끝낸다',
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
      const baseline = baselineArgs(name, endpoint, context)
      const required = endpoint.options.filter((candidate) => candidate.required)
      const { usage } = exitCodes()

      for (const option of required) {
        const position = baseline.indexOf(option.name)
        const args = baseline.filter((_, index) => index !== position && index !== position + 1)
        const run = await runEndpoint(name, args)

        expect(run.exitCode, option.name).toBe(usage)
        expect(run.stdout).toBe('')
        expect(run.stderr).toContain(option.name)
      }
    },
  )
})

describe('선언하지 않은 옵션', () => {
  it.each(ENDPOINT_NAMES)(
    '%s 는 다른 엔드포인트의 옵션과 모르는 옵션을 호출 오류로 거절한다',
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
      const own = new Set(endpoint.options.map((option) => option.name))
      const foreign = Object.values(requirePublicContract().endpoints)
        .flatMap((other) => other.options.map((option) => option.name))
        .filter((option) => !own.has(option))
      const baseline = baselineArgs(name, endpoint, context)
      const { usage } = exitCodes()
      const mismatches: Mismatch[] = []

      for (const option of [...new Set(foreign), UNKNOWN_OPTION]) {
        const args = [...baseline, option, 'x']
        const run = await runEndpoint(name, args)
        if (run.exitCode !== usage || run.stdout !== '' || !run.stderr.includes(option)) {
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
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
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
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
      const { acceptsDoubleDash } = requirePublicContract().invocation
      const { success, usage } = exitCodes()

      const run = await runEndpoint(name, ['--', ...baselineArgs(name, endpoint, context)])

      expect(run.exitCode, run.stderr).toBe(acceptsDoubleDash ? success : usage)
    },
  )
})
