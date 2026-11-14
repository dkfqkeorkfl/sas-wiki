import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { isPlainObject } from '#scripts/lib/schemaValidator'

import type { SpawnSyncReturns } from 'node:child_process'

export interface VitestResult extends Omit<SpawnSyncReturns<string>, 'output'> {
  output: string
}

export interface ProbeContext {
  root: string
  write: (file: string, source: string) => void
  copy: (file: string, target?: string) => void
  run: (args?: readonly string[]) => VitestResult
}

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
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

/** 테스트 위반과 실행 오류·시간 초과를 구분한다. 모든 자식 실행은 유한하다. */
export function runVitest(args: readonly string[], cwd = repoRoot): VitestResult {
  const result = spawnSync(process.execPath, [vitest, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    maxBuffer: 4 * 1024 * 1024,
    timeout: 30_000,
  })
  if (result.error || result.signal || result.status === null) {
    throw new Error(
      `Vitest 실행 실패: ${result.error?.message ?? String(result.signal)}\n${result.stderr}`,
    )
  }
  return { ...result, output: `${result.stdout}\n${result.stderr}` }
}

/** package에 실제 연결한 Vitest 명령을 shell 없이 재현한다. */
export function commandArgs(name: string, scripts?: Readonly<Record<string, unknown>>): string[] {
  const pkg: unknown = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const available = scripts ?? (isPlainObject(pkg) && isPlainObject(pkg.scripts) ? pkg.scripts : {})
  const command = available[name]
  if (typeof command !== 'string') {
    throw new TypeError(`${name}: 직접 Vitest run 명령이어야 합니다.`)
  }
  const parts = command.split(/\s+/u)
  const wrapped = parts[0] === 'node' && parts[1] === 'scripts/testSandbox.ts'
  const [binary, action, ...args] = wrapped ? parts.slice(2) : parts
  if (binary !== 'vitest' || action !== 'run' || args.some((arg) => /[;&|$`]/u.test(arg))) {
    throw new Error(`${name}: 직접 Vitest run 명령이어야 합니다.`)
  }
  const config = args.indexOf('--config')
  if (config !== -1) {
    const configFile = args[config + 1]
    if (configFile === undefined || configFile === '' || configFile.startsWith('--')) {
      throw new Error(`${name}: 직접 Vitest run 명령이어야 합니다.`)
    }
    args[config + 1] = path.resolve(repoRoot, configFile)
  }
  return args
}

/** 복사한 파일의 별칭이 풀리도록 임시 프로젝트에 저장소의 imports 표를 넣는다. */
function probeManifest(): string {
  const pkg: unknown = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const imports = isPlainObject(pkg) ? pkg.imports : undefined
  return `${JSON.stringify({ type: 'module', imports })}\n`
}

/** 두 회귀 모듈이 공유하는 임시 프로젝트 수명·설치된 러너 연결. */
export function withProbe<T>(callback: (context: ProbeContext) => T): T {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-harness-'))
  const write = (file: string, source: string) => {
    const target = path.join(root, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, source)
  }
  try {
    symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir')
    write('package.json', probeManifest())
    write(
      'vitest.config.ts',
      `export default { test: {
        include: ['harness/**/*.test.ts'], passWithNoTests: false,
        env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
      } }\n`,
    )
    return callback({
      root,
      write,
      copy(file: string, target = file) {
        write(target, readFileSync(path.join(repoRoot, file), 'utf8'))
      },
      run(args = ['run']) {
        return runVitest([...args, '--maxWorkers=1', '--reporter=verbose', '--silent=false'], root)
      },
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
