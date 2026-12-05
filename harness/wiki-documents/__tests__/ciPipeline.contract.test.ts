// @vitest-environment node
//
// CI 워크플로 배선 — PR 과 main push 에서 로컬과 같은 게이트가 돌고, 그 게이트가 믿는 전제가 지켜지는가.
//
//   · 전체 git 이력으로 체크아웃한다 — id 변경 판별(ID_TAMPERED, git blame)·피드는 이력을 읽고,
//     얕은 클론이면 문서 검사와 생성이 멈춘다(scripts/lib/gitWalk.ts assertHistoryIntegrity).
//   · 서드파티 action 은 전체 커밋 SHA 로 고정한다(태그는 옮겨질 수 있다).
//   · CI 는 커밋·push 하지 않으므로 git 훅을 설치하지 않는다(HUSKY=0).
//   · 단계마다 이름을 붙이고 각 검사 명령은 한 단계에서 한 번만 돈다. 시크릿 검사는 훅을 건너뛴 커밋까지
//     막는 백스톱이라 의존성 설치 바로 뒤에 두고, 정적 검사(포맷·lint:strict·knip·jscpd·타입)는 모두
//     테스트+커버리지보다 앞에 두어 빠른 검사가 먼저 실패를 알린다. 빌드는 테스트를 통과한 뒤에 돈다.
//   · 검사 단계는 조건(`if:`)으로 건너뛰거나 실패를 무시(`continue-on-error`)하지 않는다.
//   · PR 은 새 push 가 오면 이전 실행을 취소하고, main push 는 서로 취소하지 않는다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { isPlainObject } from '#scripts/lib/schemaValidator'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const workflow = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
const lines = workflow.split('\n').map((line) => line.trim())

interface Step {
  name: string | undefined
  run: string | undefined
  uses: string | undefined
  /** 단계 본문의 줄. 앞뒤 공백과 단계 시작의 `- ` 를 뗀 값이다. */
  lines: string[]
}

/**
 * `steps:` 아래 항목을 단계 하나씩 자른다. 단계는 `steps:` 보다 두 칸 깊은 `- ` 줄에서 시작하고 다음
 * 같은 깊이의 `- ` 줄 앞에서 끝난다. 각 키의 첫 값을 뽑는다(여러 줄 `run: |` 은 `|`).
 */
function stepsOf(text: string): Step[] {
  const raw = text.split('\n')
  const header = raw.findIndex((line) => line.trim() === 'steps:')
  const indent = ' '.repeat((raw[header]?.search(/\S/u) ?? 0) + 2)
  const stepLines = raw.slice(header + 1)
  const steps: string[][] = []
  for (const line of stepLines) {
    if (line.startsWith(`${indent}- `)) steps.push([line])
    else steps.at(-1)?.push(line)
  }
  return steps.map((step) => {
    const trimmed = step.map((line) => line.trim().replace(/^- /u, ''))
    const field = (key: string) =>
      trimmed.find((line) => line.startsWith(`${key}: `))?.slice(key.length + 2)
    return { name: field('name'), run: field('run'), uses: field('uses'), lines: trimmed }
  })
}

const parsedWorkflow: unknown = parse(workflow)
const parsedJobs: Record<string, unknown> =
  isPlainObject(parsedWorkflow) && isPlainObject(parsedWorkflow.jobs) ? parsedWorkflow.jobs : {}

// 파싱한 YAML 에서 verify 작업의 단계 목록. 줄 단위 `stepsOf` 와 달리 키 값의 타입까지 읽는다.
function parsedSteps(): Record<string, unknown>[] {
  const verify = parsedJobs.verify
  const list = isPlainObject(verify) ? verify.steps : undefined
  return Array.isArray(list) ? list.filter((step) => isPlainObject(step)) : []
}

const steps = stepsOf(workflow)
const runs = steps.map((step) => step.run)

const INSTALL = 'pnpm install --frozen-lockfile'
const SECRET_SCAN = 'pnpm run secretlint'
/** 테스트보다 먼저 도는 정적 검사. 적은 순서는 단언하지 않는다. */
const STATIC_CHECKS = [
  'pnpm run format:check',
  'pnpm run lint:strict',
  'pnpm run knip',
  'pnpm run jscpd',
  'pnpm run typecheck',
]
const TEST = 'pnpm run test:ci'
const BUILD = 'pnpm run build'
const REQUIRED_RUNS = [INSTALL, SECRET_SCAN, ...STATIC_CHECKS, TEST, BUILD]

describe('CI 워크플로', () => {
  it('PR 과 main push 에서 돈다', () => {
    expect(workflow).toMatch(/^\s{2}pull_request:/mu)
    expect(workflow).toMatch(/^\s{2}push:\n\s{4}branches: \[main\]/mu)
  })

  it('전체 이력으로 체크아웃한다(Checkout 단계의 fetch-depth: 0)', () => {
    // 파일 어딘가에 있는 것만으로는 부족하다 — 다른 단계의 `with:` 에 있으면 checkout 은 얕게 받는다.
    const checkout = steps.find((step) => step.name === 'Checkout')
    const body = checkout?.lines ?? []

    expect(checkout?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}\b/u)
    expect(body.slice(body.indexOf('with:') + 1)).toContain('fetch-depth: 0')
    expect(body).toContain('with:')
  })

  it('모든 action 을 전체 커밋 SHA 로 고정한다', () => {
    const uses = lines.filter((line) => line.startsWith('- uses:') || line.startsWith('uses:'))

    expect(uses.length).toBeGreaterThan(0)
    for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40}(\s+#\s+v\d+\.\d+\.\d+)?$/u)
  })

  it('토큰 권한은 읽기 전용이다(job 단위로 넓히지 않는다)', () => {
    expect(workflow).toMatch(/^permissions:\n\s{2}contents: read$/mu)
    expect(workflow.match(/^\s*permissions:/gmu)).toHaveLength(1)
  })

  it('git 훅을 설치하지 않는다(HUSKY=0)', () => {
    expect(lines).toContain('HUSKY: 0')
  })

  it('PR 만 같은 그룹을 공유해 이전 실행을 취소한다 — main push 는 실행마다 자기 그룹이다', () => {
    // 한 그룹에서는 진행 중이 아닌 대기 실행이 새 실행에 밀려 취소된다(GitHub 문서 "Control the
    //   concurrency of workflows and jobs"). main push 가 그룹을 공유하면 연달은 push 사이의 실행이
    //   취소될 수 있어, push 는 실행 id 로 그룹을 나눈다.
    expect(lines).toContain(
      'group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}',
    )
    expect(lines).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}")
  })

  it('모든 단계에 이름이 있다(이름 없는 `- uses:`·`- run:` 단계가 없다)', () => {
    expect(steps.length).toBeGreaterThan(0)
    expect(lines.filter((line) => /^- (?:uses|run):/u.test(line))).toEqual([])
    expect(steps.filter((step) => step.name === undefined)).toEqual([])
  })

  it('검사 단계를 조건으로 건너뛰거나 실패를 무시하지 않는다 — 조건은 산출물 저장 단계에만 있다', () => {
    // 이름·명령 순서만 보면 `if: false`·`continue-on-error: true` 를 붙여 검사를 끈 변경도 통과한다.
    //   키가 단계의 첫 줄(`- if:`)이나 job 수준에 와도 잡도록 목록 기호를 떼고 파일 전체를 본다.
    const keys = lines.map((line) => line.replace(/^- /u, ''))

    expect(keys.filter((line) => line.startsWith('continue-on-error:'))).toEqual([])
    expect(keys.filter((line) => line.startsWith('if:'))).toHaveLength(1)
    expect(
      steps
        .filter((step) => step.lines.some((line) => line.startsWith('if:')))
        .map((step) => step.name),
    ).toEqual(['Store prod artifact pair'])
  })

  it('설치·시크릿 검사·정적 검사·테스트+커버리지·빌드 명령은 각각 정확히 한 단계의 run 이다', () => {
    // 여러 줄 `run: |` 안에 숨긴 명령은 세지 않는다. 검사는 실패가 그대로 단계 실패가 되는 한 줄 run 이어야 한다.
    const counts = Object.fromEntries(
      REQUIRED_RUNS.map((run) => [run, runs.filter((stepRun) => stepRun === run).length]),
    )

    expect(counts).toEqual(Object.fromEntries(REQUIRED_RUNS.map((run) => [run, 1])))
  })

  it('Vitest 작업자 수 상한은 테스트 단계의 env 에만 있고 양의 정수다', () => {
    // 값 자체는 러너 사양에 따라 바뀔 수 있어 고정하지 않는다(권장값은 공용 텍스트 요구 조건 검사가 본다).
    //   확인하는 것은 자리다 — 작업 전체 env 에 두면 다른 단계까지 영향을 받고, `test:ci` 스크립트에 넣으면
    //   로컬 실행까지 제한된다.
    const holders = parsedSteps()
      .filter((step) => isPlainObject(step.env) && 'VITEST_MAX_WORKERS' in step.env)
      .map((step) => step.run)
    const verify = isPlainObject(parsedJobs.verify) ? parsedJobs.verify : {}
    const testEnv = parsedSteps().find((step) => step.run === TEST)?.env
    const limit = isPlainObject(testEnv) ? Number(testEnv.VITEST_MAX_WORKERS) : NaN

    expect(holders).toEqual([TEST])
    expect(Number.isInteger(limit) && limit > 0).toBe(true)
    expect(isPlainObject(verify.env) && 'VITEST_MAX_WORKERS' in verify.env).toBe(false)
    expect(
      isPlainObject(parsedWorkflow) &&
        isPlainObject(parsedWorkflow.env) &&
        'VITEST_MAX_WORKERS' in parsedWorkflow.env,
    ).toBe(false)
  })

  it(
    '체크아웃은 자격 증명을 로컬 git 설정에 남기지 않는다(persist-credentials: false)',
    changeDetectorTest({
      reason:
        '필수(근거가 분명한 보안 설정): actions/checkout 의 persist-credentials 입력은 기본이 켜져 있어 토큰이 체크아웃한 작업 디렉터리의 git 설정에 남는다. 이후 단계가 그 디렉터리를 읽거나 산출물로 올리면 토큰이 새는 경로가 되므로 이 워크플로는 끈다. 값은 러너에서만 효력이 있어 기능 테스트를 병행할 수 없다.',
    }),
    () => {
      const checkout = parsedSteps().find((step) => step.name === 'Checkout')
      const inputs = isPlainObject(checkout?.with) ? checkout.with : {}

      expect(inputs['persist-credentials']).toBe(false)
    },
  )

  it('시크릿 검사는 의존성 설치 바로 다음 단계다', () => {
    const install = runs.indexOf(INSTALL)

    expect(install).toBeGreaterThanOrEqual(0)
    expect(runs[install + 1]).toBe(SECRET_SCAN)
  })

  it('정적 검사는 모두 테스트+커버리지보다 앞 단계에서 돈다', () => {
    const test = runs.indexOf(TEST)

    expect(test).toBeGreaterThanOrEqual(0)
    expect(STATIC_CHECKS.filter((check) => !runs.slice(0, test).includes(check))).toEqual([])
  })

  it('빌드는 테스트+커버리지 뒤 단계에서 돈다', () => {
    const test = runs.indexOf(TEST)

    expect(test).toBeGreaterThanOrEqual(0)
    expect(runs.indexOf(BUILD)).toBeGreaterThan(test)
  })
})
