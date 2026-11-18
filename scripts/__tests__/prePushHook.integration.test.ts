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

function installFixtureHook(vault: string, bin: string) {
  for (const dir of ['scripts/lib', 'scripts/schema']) {
    cpSync(path.join(repo, dir), path.join(vault, dir), {
      recursive: true,
      filter: (source) => !source.includes('__tests__'),
    })
  }
  const domain = 'harness/wiki-documents'
  mkdirSync(path.join(vault, domain), { recursive: true })
  for (const name of [
    'documentRules.ts',
    'documentState.ts',
    'documentInvariants.ts',
    'documentIntegrity.ts',
    'documentReport.ts',
  ]) {
    copyFileSync(path.join(repo, domain, name), path.join(vault, domain, name))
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
  // 실제 훅이 test 앞에 부르는 타입·린트·포맷 게이트는 이 테스트의 관심(문서 집행)이 아니므로 통과시키고,
  // pnpm run test 는 fixture 의 실제 가드로 한정해 전체 suite 재귀를 막는다. 그 밖의 호출은 2 로 막는다.
  // 받은 인자는 호출 순서 확인을 위해 trace 에 남긴다.
  const pnpm = path.join(bin, 'pnpm')
  const trace = path.join(bin, 'trace')
  writeFileSync(
    pnpm,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${quote(trace)}\ncase "$*" in\n  'run typecheck' | 'run lint' | 'run format:check') exit 0 ;;\n  'run test') exec ${quote(process.execPath)} ${quote(vitest)} run --root ${quote(vault)} --config ${quote(config)} --maxWorkers=1 ;;\n  *) exit 2 ;;\nesac\n`,
  )
  chmodSync(pnpm, 0o755)
  const hooks = path.join(vault, 'fixture-hooks')
  mkdirSync(hooks)
  copyFileSync(path.join(repo, '.husky/pre-push'), path.join(hooks, 'pre-push'))
  chmodSync(path.join(hooks, 'pre-push'), 0o755)
  return { hooks, trace }
}

const GATES = ['run typecheck', 'run lint', 'run format:check', 'run test']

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
      const { hooks, trace } = installFixtureHook(vault, bin)
      /** push 한 번의 결과와, 그동안 훅이 부른 pnpm 인자 목록. */
      const push = () => {
        rmSync(trace, { force: true })
        const result = spawnSync(
          'git',
          ['-c', `core.hooksPath=${hooks}`, 'push', '-q', remote, 'HEAD:main'],
          {
            cwd: vault,
            encoding: 'utf8',
            timeout: 180_000,
            killSignal: 'SIGKILL',
            env: { ...process.env, PATH: `${bin}${path.delimiter}${String(process.env.PATH)}` },
          },
        )
        const calls = existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n') : []
        return { ...result, calls }
      }
      const firstId = '0192a000-0000-7000-8000-0000000000aa'
      writeFixtureDoc(vault, 'concept/문서', firstId)
      const firstHead = commit(vault, 'chore: 문서 생성')
      const first = push()
      expect(first.error).toBeUndefined()
      expect(first.status, first.stderr).toBe(0)
      expect(first.calls).toEqual(GATES)
      expect(git(remote, ['rev-parse', 'main'])).toBe(firstHead)

      writeFixtureDoc(vault, 'concept/복사', firstId)
      commit(vault, 'chore: 문서 복사')
      const blocked = push()
      expect(blocked.error).toBeUndefined()
      expect(blocked.status).not.toBe(0)
      expect(`${blocked.stdout}${blocked.stderr}`).toContain('DUPLICATE_ID')
      expect(blocked.calls).toEqual(GATES)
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
