// @vitest-environment node
//
// CI 워크플로 배선 — PR·main push·수동 실행에서 검사와 산출물 생성의 전제가 지켜지는가.
//
//   · 모든 잡은 설치 전에 이벤트의 커밋과 전체 Git 이력을 받는다. static 은 변경 전 커밋과 비교하고,
//     test 와 verify 는 문서 ID 판별(git blame)과 피드 생성에 이력을 쓴다.
//   · 서드파티 action 은 전체 커밋 SHA 로 고정한다(태그는 옮겨질 수 있다).
//   · CI 는 git 훅 설치를 끄는 환경 변수를 두지 않는다(Lefthook 은 설치되지만 CI 는 커밋·push 하지 않는다).
//   · static 과 test 는 병렬로 돈다. 단계마다 이름이 있고 설치는 잡마다, 검사·테스트·빌드는 전체에서 한 번씩 돈다.
//   · static 은 훅을 건너뛴 커밋까지 잡도록 설치 직후에 시크릿을 검사한다.
//     마지막 단계에서 PR·push 의 변경을 스테이징해 공용 표지 검사에 넘긴다. 수동 실행에서는 이 단계만 건너뛴다.
//   · 필수 상태 검사 verify 는 두 잡의 결과를 항상 확인하며, 둘 다 성공해야 빌드와 산출물 저장으로 이어진다.
//   · 조건은 표지 검사, verify 실행, 산출물 저장에만 쓰며, 실패를 무시하는 단계나 잡은 없다.
//   · PR 은 새 push 가 오면 이전 실행을 취소하고, main push 는 서로 취소하지 않는다.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { resolveInside } from '#harness/test-utils/workspaceFiles'
import { isPlainObject } from '#scripts/lib/schemaValidator'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const workflow = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
const lines = workflow.split('\n').map((line) => line.trim())

const parsedWorkflow: unknown = parse(workflow)
const parsedJobs: Record<string, unknown> =
  isPlainObject(parsedWorkflow) && isPlainObject(parsedWorkflow.jobs) ? parsedWorkflow.jobs : {}

type Step = Record<string, unknown>

function stepsOf(job: unknown): Step[] {
  const list = isPlainObject(job) ? job.steps : undefined
  return Array.isArray(list) ? list.filter((step) => isPlainObject(step)) : []
}

const jobs = Object.values(parsedJobs).filter((job) => isPlainObject(job))
const steps = jobs.flatMap((job) => stepsOf(job))
const staticSteps = stepsOf(parsedJobs.static)
const markerScan = staticSteps.find((step) => step.name === 'Secretlint inline suppression markers')
const verifyJob = isPlainObject(parsedJobs.verify) ? parsedJobs.verify : {}
const verifySteps = stepsOf(verifyJob)

function textOf(step: Step | undefined, key: string) {
  const value = step?.[key]
  return typeof value === 'string' ? value : undefined
}

const checkouts = steps.filter((step) => textOf(step, 'uses')?.startsWith('actions/checkout@'))

/** 작업자 수 상한으로 받아들이는 값: 양의 안전 정수이거나 그 십진 표기 문자열. 불리언·`0b10` 같은 진법 표기는 거부한다. */
function isWorkerLimit(value: unknown) {
  const count = typeof value === 'string' && /^[1-9]\d*$/u.test(value) ? Number(value) : value
  return typeof count === 'number' && Number.isSafeInteger(count) && count > 0
}

const INSTALL = 'pnpm install --frozen-lockfile'
const SECRET_SCAN = 'pnpm run secretlint'
const MARKER_SCAN = 'secretlint:inline-suppression:staged'
const STATIC_CHECKS = [
  'pnpm run format:check',
  'pnpm run lint:strict',
  'pnpm run knip',
  'pnpm run jscpd',
  'pnpm run typecheck',
]
const TEST = 'pnpm run test:ci'
const BUILD = 'pnpm run build'
const requiredRuns = [
  { job: 'static', commands: [SECRET_SCAN, ...STATIC_CHECKS] },
  { job: 'test', commands: [TEST] },
  { job: 'verify', commands: [BUILD] },
]
const jobResults = ['success', 'failure', 'cancelled', 'skipped']
const resultPairs = jobResults.flatMap((staticResult) =>
  jobResults.map((testResult) => ({ staticResult, testResult })),
)

function runMarkerScan({ missingBase = false, checkerExit = 0 } = {}) {
  const script = textOf(markerScan, 'run')
  if (!script) throw new Error('표지 검사 단계에 실행할 스크립트가 필요하다')

  const temporaryRoot = realpathSync(tmpdir())
  const fixture = mkdtempSync(path.join(temporaryRoot, 'wiki-ci-marker-'))
  try {
    const cwd = resolveInside(fixture, 'repo')
    mkdirSync(cwd)
    const env = {
      PATH: `${fixture}${path.delimiter}${process.env.PATH ?? '/usr/bin:/bin'}`,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    }
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=CI contract', '-c', 'user.email=ci@example.test', ...args],
        {
          cwd,
          env,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 10_000,
        },
      ).trim()

    git('init', '--quiet', '--template=')
    writeFileSync(path.join(cwd, 'modified.txt'), 'before\n')
    writeFileSync(path.join(cwd, 'unchanged.txt'), 'unchanged\n')
    git('add', 'modified.txt', 'unchanged.txt')
    git('commit', '--quiet', '-m', 'base')
    const base = git('rev-parse', 'HEAD')
    writeFileSync(path.join(cwd, 'modified.txt'), 'after\n')
    writeFileSync(path.join(cwd, 'added.txt'), 'new\n')
    git('add', 'modified.txt', 'added.txt')
    git('commit', '--quiet', '-m', 'change')

    const argsFile = path.join(fixture, 'args')
    const stagedFile = path.join(fixture, 'staged')
    writeFileSync(
      path.join(fixture, 'pnpm'),
      '#!/bin/sh\nset -eu\nprintf \'%s\\n\' "$@" >> "$MARKER_ARGS"\n' +
        'git diff --cached --name-only > "$MARKER_STAGED"\nexit "$MARKER_EXIT"\n',
      { mode: 0o755 },
    )

    // 워크플로가 HEAD 를 옮기므로 실행 직전에 직접 만든 임시 저장소인지 확인한다.
    if (realpathSync(cwd) !== cwd || git('rev-parse', '--show-toplevel') !== cwd) {
      throw new Error(`표지 검사 단계에 임시 저장소가 필요하다: ${cwd}`)
    }
    const result = spawnSync('bash', ['-e', '-c', script], {
      cwd,
      env: {
        ...env,
        BASE_COMMIT: missingBase ? 'no-such-base-commit' : base,
        MARKER_ARGS: argsFile,
        MARKER_STAGED: stagedFile,
        MARKER_EXIT: String(checkerExit),
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    })
    if (result.error) throw result.error
    if (result.status === null) {
      throw new Error(`표지 검사 단계가 중단됐다 (${result.signal ?? '종료 코드 없음'})`)
    }

    const readTrace = (file: string) =>
      existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : []
    return {
      status: result.status,
      stderr: result.stderr,
      args: readTrace(argsFile),
      staged: readTrace(stagedFile),
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true })
  }
}

describe('CI 워크플로', () => {
  it('PR·main push·수동 실행에서 돈다', () => {
    expect(workflow).toMatch(/^\s{2}pull_request:/mu)
    expect(workflow).toMatch(/^\s{2}push:\n\s{4}branches: \[main\]/mu)
    const triggers = isPlainObject(parsedWorkflow) ? parsedWorkflow.on : undefined
    expect(triggers).toHaveProperty('workflow_dispatch')
  })

  it.each(Object.keys(parsedJobs))('%s 는 설치 전 이벤트의 커밋을 한 번 체크아웃한다', (job) => {
    const jobSteps = stepsOf(parsedJobs[job])
    const jobCheckouts = jobSteps.filter((step) => checkouts.includes(step))
    const checkoutIndex = jobSteps.findIndex((step) => checkouts.includes(step))
    const installIndex = jobSteps.findIndex((step) => step.run === INSTALL)
    const checkout = jobSteps[checkoutIndex]
    const inputs = isPlainObject(checkout?.with) ? checkout.with : {}

    expect(jobCheckouts).toHaveLength(1)
    expect(checkoutIndex).toBeLessThan(installIndex)
    expect(inputs).not.toHaveProperty('ref')
    expect(inputs).not.toHaveProperty('repository')
  })

  it.each(['static', 'test', 'verify'])('%s 는 전체 이력으로 체크아웃한다', (job) => {
    const jobCheckouts = stepsOf(parsedJobs[job]).filter((step) => checkouts.includes(step))

    expect(jobCheckouts.length).toBeGreaterThan(0)
    for (const checkout of jobCheckouts) {
      const inputs = isPlainObject(checkout.with) ? checkout.with : {}
      expect(inputs['fetch-depth']).toBe(0)
    }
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

  it('git 훅 설치를 끄는 환경 변수를 두지 않는다', () => {
    // Lefthook 설치 스크립트는 CI 에서도 돌아 훅을 등록하지만 CI 는 커밋·push 하지 않으므로 훅이 실행되지 않는다.
    // 훅을 끄는 환경 변수(LEFTHOOK=0)를 두면 설치 확인 설정(assert_lefthook_installed)의 의도를 흐린다.
    expect(workflow).not.toMatch(/\b(?:HUSKY|LEFTHOOK)\b/u)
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
    expect(steps.filter((step) => textOf(step, 'name') === undefined)).toEqual([])
  })

  it('표지 검사·verify 실행·산출물 저장에만 조건이 있고 실패를 무시하지 않는다', () => {
    // 이름·명령 순서만 보면 `if: false`·`continue-on-error: true` 를 붙여 검사를 끈 변경도 통과한다.
    //   키가 단계의 첫 줄(`- if:`)이나 job 수준에 와도 잡도록 목록 기호를 떼고 파일 전체를 본다.
    const keys = lines.map((line) => line.replace(/^- /u, ''))
    const store = verifySteps.find((step) => step.name === 'Store prod artifact pair')

    expect(keys.filter((line) => line.startsWith('continue-on-error:'))).toEqual([])
    expect([...jobs, ...steps].some((entry) => 'continue-on-error' in entry)).toBe(false)
    expect(keys.filter((line) => line.startsWith('if:'))).toHaveLength(3)
    expect(jobs.filter((job) => 'if' in job)).toEqual([verifyJob])
    const conditionalSteps = steps.filter((step) => 'if' in step)
    expect(conditionalSteps).toHaveLength(2)
    expect(conditionalSteps).toEqual(expect.arrayContaining([store, markerScan]))
  })

  it('표지 검사는 static 의 마지막 단계다', () => {
    expect(markerScan).toBeDefined()
    expect(staticSteps.at(-1)).toBe(markerScan)
  })

  it(
    '표지 검사는 수동 실행에서만 건너뛰고 PR·push 별 변경 전 커밋을 선택한다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 실행 조건이나 비교 기준이 바뀌면 PR·push 에 포함된 억제 표지를 놓칠 수 있고, 수동 실행에서는 기준 커밋을 받지 못한 채 실패할 수 있다. 실제 이벤트와 식 평가 결과는 GitHub Actions 에서만 제공하므로 로컬 셸 시험으로 두 식의 동작을 확인할 수 없다.',
    }),
    () => {
      const env = isPlainObject(markerScan?.env) ? markerScan.env : {}
      expect(markerScan?.if).toBe("github.event_name != 'workflow_dispatch'")
      expect(env.BASE_COMMIT).toBe(
        "${{ github.event_name == 'pull_request' && 'HEAD^1' || github.event.before }}",
      )
    },
  )

  it('기준 커밋 이후 추가·수정된 파일을 스테이징해 공용 표지 검사에 넘긴다', () => {
    const result = runMarkerScan()

    expect(result.status, result.stderr).toBe(0)
    expect(result.args).toEqual(['run', MARKER_SCAN])
    expect(result.staged).toEqual(['added.txt', 'modified.txt'])
  })

  it('공용 표지 검사 명령이 실패하면 단계도 실패한다', () => {
    const checkerExit = 19
    const result = runMarkerScan({ checkerExit })

    expect(result.args).toEqual(['run', MARKER_SCAN])
    expect(result.status, result.stderr).toBe(checkerExit)
  })

  it('기준 커밋이 없으면 공용 표지 검사를 부르기 전에 실패한다', () => {
    const result = runMarkerScan({ missingBase: true })

    expect(result.status, result.stderr).not.toBe(0)
    expect(result.args).toEqual([])
  })

  it.each(requiredRuns)('$job 에서 설치와 필수 명령을 순서대로 실행한다', ({ job, commands }) => {
    const required = [INSTALL, ...commands]
    const runs = stepsOf(parsedJobs[job]).map((step) => textOf(step, 'run') ?? '')

    // 검사는 실패가 그대로 단계 실패가 되는 한 줄 run 이어야 한다.
    expect(runs.filter((run) => required.includes(run))).toEqual(required)
  })

  it('설치는 잡마다 한 번, 검사·테스트·빌드는 워크플로 전체에서 한 번만 실행한다', () => {
    const commands = steps.flatMap((step) => textOf(step, 'run')?.split('\n') ?? [])

    expect(commands.filter((line) => line.trim() === INSTALL)).toHaveLength(jobs.length)
    expect(commands.filter((line) => line.trim() === `pnpm run ${MARKER_SCAN}`)).toHaveLength(1)
    for (const { commands: required } of requiredRuns) {
      for (const run of required) {
        expect(
          commands.filter((line) => line.trim() === run),
          run,
        ).toHaveLength(1)
      }
    }
  })

  it('Vitest 작업자 수 상한은 테스트 단계의 env 에만 있고 양의 정수다', () => {
    // 값 자체는 러너 사양에 따라 바뀔 수 있어 고정하지 않는다(권장값은 공용 텍스트 요구 조건 검사가 본다).
    //   확인하는 것은 자리다 — 작업 전체 env 에 두면 다른 단계까지 영향을 받고, `test:ci` 스크립트에 넣으면
    //   로컬 실행까지 제한된다.
    const holders = steps
      .filter((step) => isPlainObject(step.env) && 'VITEST_MAX_WORKERS' in step.env)
      .map((step) => step.run)
    const testEnv = stepsOf(parsedJobs.test).find((step) => step.run === TEST)?.env
    const limit = isPlainObject(testEnv) ? testEnv.VITEST_MAX_WORKERS : undefined

    expect(holders).toEqual([TEST])
    expect(isWorkerLimit(limit)).toBe(true)
    expect(jobs.some((job) => isPlainObject(job.env) && 'VITEST_MAX_WORKERS' in job.env)).toBe(
      false,
    )
    expect(
      isPlainObject(parsedWorkflow) &&
        isPlainObject(parsedWorkflow.env) &&
        'VITEST_MAX_WORKERS' in parsedWorkflow.env,
    ).toBe(false)
  })

  it.each([2, 16, '2', '16'])('작업자 수 상한으로 %j 를 받아들인다', (value) => {
    expect(isWorkerLimit(value)).toBe(true)
  })

  it.each([
    true,
    false,
    0,
    -1,
    1.5,
    '0b10',
    '0x2',
    '1e1',
    '02',
    ' 2',
    '2 ',
    '2.5',
    '',
    '0',
    '-1',
    '9007199254740993',
    null,
    undefined,
    [2],
  ])(
    '작업자 수 상한으로 %j 는 거부한다 — 숫자 변환은 받아들이지만 Vitest 는 다르게 읽는다',
    (value) => {
      expect(isWorkerLimit(value)).toBe(false)
    },
  )

  it(
    '체크아웃은 이후 단계에 Git 인증을 넘기지 않는다(persist-credentials: false)',
    changeDetectorTest({
      reason:
        '필수(근거가 분명한 보안 설정): actions/checkout 의 persist-credentials 입력은 기본이 켜져 있어 체크아웃이 설정한 Git 인증이 이후 단계의 git 명령에도 그대로 쓰인다. 이 워크플로의 후속 단계는 원격에 쓰지 않으므로 인증을 넘기지 않으려고 끈다. 값은 러너에서만 효력이 있어 기능 테스트를 병행할 수 없다.',
    }),
    () => {
      expect(checkouts.length).toBeGreaterThan(0)
      for (const checkout of checkouts) {
        const inputs = isPlainObject(checkout.with) ? checkout.with : {}
        expect(inputs['persist-credentials']).toBe(false)
      }
    },
  )

  it('시크릿 검사는 의존성 설치 바로 다음 단계다', () => {
    const runs = stepsOf(parsedJobs.static).map((step) => textOf(step, 'run'))
    const install = runs.indexOf(INSTALL)

    expect(install).toBeGreaterThanOrEqual(0)
    expect(runs[install + 1]).toBe(SECRET_SCAN)
  })

  it('static 과 test 는 의존 잡 없이 병렬로 실행하고 verify 는 둘 다 기다린다', () => {
    for (const id of ['static', 'test']) {
      const job = parsedJobs[id]
      expect(
        isPlainObject(job) &&
          (job.needs === undefined || (Array.isArray(job.needs) && job.needs.length === 0)),
      ).toBe(true)
    }
    const needs = verifyJob.needs
    expect(needs).toHaveLength(2)
    expect(needs).toEqual(expect.arrayContaining(['static', 'test']))
  })

  it(
    '필수 상태 검사 verify 는 이름을 유지하고 선행 잡이 실패해도 실행한다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): verify 는 main 의 필수 상태 검사로 거는 이름이라 달라지면 그 규칙이 결과를 찾지 못한다. always() 가 아니면 선행 잡이 실패했을 때 verify 가 건너뜀이 되고, GitHub 는 건너뛴 필수 검사를 통과로 취급해 실패한 변경이 머지될 수 있다. 두 동작은 GitHub 에서만 일어나 기능 테스트를 병행할 수 없다.',
    }),
    () => {
      const checkName = 'name' in verifyJob ? verifyJob.name : 'verify'
      expect(checkName).toBe('verify')
      expect(verifyJob.if).toBe('${{ always() }}')
    },
  )

  it.each(resultPairs)(
    'verify 첫 단계는 static=$staticResult, test=$testResult 를 확인한다',
    ({ staticResult, testResult }) => {
      const step = verifySteps[0]
      const script = textOf(step, 'run')
      if (!script || !isPlainObject(step?.env)) {
        throw new Error('verify 첫 단계에 결과 확인 명령이 필요하다')
      }

      // GitHub Actions 가 단계 환경에 넘기는 needs 결과를 시험 입력으로 바꿔 실제 셸 명령을 실행한다.
      const results = new Map([
        ['${{ needs.static.result }}', staticResult],
        ['${{ needs.test.result }}', testResult],
      ])
      const env = Object.fromEntries(
        Object.entries(step.env).map(([key, value]) => [
          key,
          typeof value === 'string' ? (results.get(value) ?? value) : undefined,
        ]),
      )
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
        timeout: 10_000,
      })

      expect(result.error).toBeUndefined()
      expect(result.signal).toBeNull()
      expect(result.status === 0, result.stderr).toBe(
        staticResult === 'success' && testResult === 'success',
      )
    },
  )
})
