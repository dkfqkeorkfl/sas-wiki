import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { findLefthook } from '../test-utils/lefthookBin.ts'
import { cleanup, commit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { isPlainObject } from '../lib/schemaValidator.ts'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(import.meta.url)
const vitestPackage = require.resolve('vitest/package.json')
const vitestManifest: unknown = JSON.parse(readFileSync(vitestPackage, 'utf8'))
// package.json 의 bin 은 문자열(실행 파일 하나)이거나 이름별 객체다.
const vitestBinField = isPlainObject(vitestManifest) ? vitestManifest.bin : undefined
const vitestBin = isPlainObject(vitestBinField) ? vitestBinField.vitest : vitestBinField
if (typeof vitestBin !== 'string' || vitestBin === '') {
  throw new TypeError('vitest: package.json 의 bin.vitest 진입점이 없습니다.')
}
const vitest = path.resolve(path.dirname(vitestPackage), vitestBin)
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`

/** push 를 막는 정적 게이트. 모두 테스트 게이트보다 먼저 돈다. 적은 순서는 단언하지 않는다. */
const STATIC_GATES = [
  'run typecheck',
  'run lint:strict',
  'run format:check',
  'run knip',
  'run dup:report',
  'run secretlint',
]
const TEST_GATE = 'run test:strict'
const GATES = [...STATIC_GATES, TEST_GATE]
/** 게이트마다 호출 목록에 몇 번 나왔는지 센다. */
const gateCounts = (calls: readonly string[]) =>
  Object.fromEntries(GATES.map((gate) => [gate, calls.filter((call) => call === gate).length]))
const EACH_GATE_ONCE = Object.fromEntries(GATES.map((gate) => [gate, 1]))

function installFixtureHook(vault: string, bin: string) {
  for (const dir of ['scripts/lib', 'scripts/schema', 'harness/wiki-documents']) {
    cpSync(path.join(repo, dir), path.join(vault, dir), {
      recursive: true,
      filter: (source) => !source.includes('__tests__'),
    })
  }
  const guard = 'harness/enforce/__tests__/wikiDocuments.guard.test.ts'
  const fixtureGuard = path.join(vault, guard)
  mkdirSync(path.dirname(fixtureGuard), { recursive: true })
  copyFileSync(path.join(repo, guard), fixtureGuard)
  copyFileSync(path.join(repo, 'package.json'), path.join(vault, 'package.json'))
  symlinkSync(path.join(repo, 'node_modules'), path.join(vault, 'node_modules'), 'dir')
  writeFileSync(path.join(vault, '.gitignore'), 'node_modules\nlogs\n')
  const config = path.join(vault, 'fixture.config.ts')
  writeFileSync(
    config,
    `export default { test: { include: ['${guard}'], env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }, testTimeout: 60000 } }`,
  )
  // 실제 훅이 test:strict 앞에 부르는 정적 게이트는 이 테스트의 관심(문서 집행)이 아니므로 통과시키고,
  // pnpm run test:strict 는 fixture 의 실제 가드로 한정해 전체 suite 재귀를 막는다. 그 밖의 호출은 2 로
  // 막는다. WIKI_FAIL_GATE 와 인자가 같은 호출은 1 로 끝나 그 게이트의 실패를 흉내 낸다. 받은 인자는 호출
  // 확인을 위해 trace 에 남긴다.
  const pnpm = path.join(bin, 'pnpm')
  const trace = path.join(bin, 'trace')
  writeFileSync(
    pnpm,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${quote(trace)}\n[ "$*" != "$WIKI_FAIL_GATE" ] || exit 1\ncase "$*" in\n  ${STATIC_GATES.map((gate) => quote(gate)).join(' | ')}) exit 0 ;;\n  ${quote(TEST_GATE)}) exec ${quote(process.execPath)} ${quote(vitest)} run --root ${quote(vault)} --config ${quote(config)} --maxWorkers=1 ;;\n  *) exit 2 ;;\nesac\n`,
  )
  chmodSync(pnpm, 0o755)
  // 실제 Lefthook 설정과 pre-push 스크립트를 복사해 fixture 저장소에 훅으로 설치한다.
  copyFileSync(path.join(repo, 'lefthook.yml'), path.join(vault, 'lefthook.yml'))
  cpSync(path.join(repo, '.lefthook'), path.join(vault, '.lefthook'), { recursive: true })
  return { trace }
}

// 부모 프로세스의 Git 저장소 환경 변수를 물려받지 않게 한다.
const withoutGitEnvironment = () =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))

/**
 * 픽스처 훅을 `lefthook install` 로 설치하고 push 함수를 돌려준다. push 는 한 번의 결과와 그동안 훅이 부른 pnpm 인자 목록을
 * 낸다. `failGate` 와 인자가 같은 pnpm 호출은 1 로 끝난다.
 */
function fixturePush(vault: string, remote: string, bin: string) {
  const { trace } = installFixtureHook(vault, bin)
  const lefthook = findLefthook()
  const environment = {
    ...withoutGitEnvironment(),
    PATH: [bin, path.dirname(lefthook), process.env.PATH].join(path.delimiter),
  }
  const installed = spawnSync(lefthook, ['install'], {
    cwd: vault,
    encoding: 'utf8',
    timeout: 30_000,
    env: environment,
  })
  expect(installed.status, installed.stdout + installed.stderr).toBe(0)
  // 이 시험은 pre-push 만 본다. fixture 저장소의 커밋 도우미가 commit 훅을 부르지 않게 pre-push 외의 훅은 지운다.
  for (const hook of ['pre-commit', 'commit-msg']) {
    rmSync(path.join(vault, '.git', 'hooks', hook), { force: true })
  }
  return (failGate = '') => {
    rmSync(trace, { force: true })
    const result = spawnSync('git', ['push', '-q', remote, 'HEAD:main'], {
      cwd: vault,
      encoding: 'utf8',
      timeout: 180_000,
      killSignal: 'SIGKILL',
      env: { ...environment, WIKI_FAIL_GATE: failGate },
    })
    const calls = existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n') : []
    return { ...result, calls }
  }
}

function writeFixtureDoc(vault: string, name: string, id: string) {
  const file = writeDoc(vault, name, { id })
  // 이 fixture는 파일명 제목을 사용하는 실제 작성 규칙도 지킨다.
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^title:.*\n/m, ''))
}

describe('실제 pre-push의 문서 집행', () => {
  it('중복 ID는 원격 변경을 막고 정상 문서는 push할 수 있다', () => {
    const vault = initVault()
    const remote = mkdtempSync(path.join(tmpdir(), 'wiki-push-remote-'))
    const bin = mkdtempSync(path.join(tmpdir(), 'wiki-push-bin-'))
    try {
      git(remote, ['init', '-q', '--bare'])
      const push = fixturePush(vault, remote, bin)
      const firstId = '0192a000-0000-7000-8000-0000000000aa'
      writeFixtureDoc(vault, 'concept/문서', firstId)
      const firstHead = commit(vault, 'chore: 문서 생성')
      const first = push()
      expect(first.error).toBeUndefined()
      expect(first.status, first.stderr).toBe(0)
      expect(gateCounts(first.calls)).toEqual(EACH_GATE_ONCE)
      expect(git(remote, ['rev-parse', 'main'])).toBe(firstHead)

      writeFixtureDoc(vault, 'concept/복사', firstId)
      commit(vault, 'chore: 문서 복사')
      const blocked = push()
      expect(blocked.error).toBeUndefined()
      expect(blocked.status).not.toBe(0)
      expect(`${blocked.stdout}${blocked.stderr}`).toContain('DUPLICATE_ID')
      expect(blocked.calls.at(-1)).toBe(TEST_GATE)
      expect(gateCounts(blocked.calls)).toEqual(EACH_GATE_ONCE)
      expect(git(remote, ['rev-parse', 'main'])).toBe(firstHead)

      git(vault, ['reset', '-q', '--soft', 'HEAD~1'])
      writeFixtureDoc(vault, 'concept/복사', '0192b000-0000-7000-8000-0000000000bb')
      const repairedHead = commit(vault, 'chore: 새 ID의 복사 문서')
      const repaired = push()
      expect(repaired.error).toBeUndefined()
      expect(repaired.status, repaired.stderr).toBe(0)
      expect(git(remote, ['rev-parse', 'main'])).toBe(repairedHead)
    } finally {
      cleanup(vault, remote, bin)
    }
  }, 180_000)
})

describe('실제 pre-push의 게이트 실패 차단', () => {
  it.each(STATIC_GATES)(
    '정적 게이트 %s 가 실패하면 그 게이트에서 멈춰 test:strict 를 부르지 않고 push 를 막는다',
    (gate) => {
      const vault = initVault()
      const remote = mkdtempSync(path.join(tmpdir(), 'wiki-push-remote-'))
      const bin = mkdtempSync(path.join(tmpdir(), 'wiki-push-bin-'))
      try {
        git(remote, ['init', '-q', '--bare'])
        const push = fixturePush(vault, remote, bin)
        writeFixtureDoc(vault, 'concept/문서', '0192a000-0000-7000-8000-0000000000aa')
        commit(vault, 'chore: 문서 생성')

        const failed = push(gate)

        expect(failed.error).toBeUndefined()
        expect(failed.status).not.toBe(0)
        expect(failed.calls.at(-1)).toBe(gate)
        expect(failed.calls.filter((call) => call === gate)).toHaveLength(1)
        expect(failed.calls).not.toContain(TEST_GATE)
        expect(git(remote, ['for-each-ref', '--format=%(refname)'])).toBe('')
      } finally {
        cleanup(vault, remote, bin)
      }
    },
    60_000,
  )
})
