#!/usr/bin/env node
// 느린 9p 마운트에서는 미커밋 변경까지 임시 사본에 맞춰 테스트한다.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { isGitFailure, makeGitRunner } from './lib/git.ts'
import {
  commandStatus,
  isSlowMount,
  linkNodeModules,
  lockSandbox,
  safeDirectoryArgs,
  sandboxEnv,
  sandboxPath,
} from './lib/sandbox.ts'
import { isPlainObject } from './lib/schemaValidator.ts'

import type { RunGitText } from './lib/git.ts'

interface Options {
  env: NodeJS.ProcessEnv
  repo?: string
  argv: readonly string[]
  tmpRoot?: string
  isSlow?: (dir: string) => boolean
  slowMount?: boolean
  log?: (line: string) => void
  run?: (command: string, args: readonly string[], cwd: string, env?: NodeJS.ProcessEnv) => number
}

/** 패키지 bin 을 Node 로 직접 실행해 Windows 의 .cmd 셸에 의존하지 않는다. */
function dependencyBin(command: string, cwd: string): string | undefined {
  const manifestFile = path.join(cwd, 'package.json')
  const manifest: unknown = existsSync(manifestFile)
    ? JSON.parse(readFileSync(manifestFile, 'utf8'))
    : {}
  const declared =
    isPlainObject(manifest) &&
    [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies].some(
      (dependencies) => isPlainObject(dependencies) && Object.hasOwn(dependencies, command),
    )
  const packageDir = path.join(cwd, 'node_modules', command)
  const packageFile = path.join(packageDir, 'package.json')
  if (!existsSync(packageFile)) {
    if (declared) throw new Error(`${command}: 의존성 패키지가 ${packageDir} 에 없습니다.`)
    return undefined
  }
  const pkg: unknown = JSON.parse(readFileSync(packageFile, 'utf8'))
  const bin = isPlainObject(pkg) ? pkg.bin : undefined
  const entry = isPlainObject(bin) ? bin[command.split('/').at(-1) ?? command] : bin
  if (typeof entry !== 'string' || entry === '') {
    throw new Error(`${command}: package.json 의 bin 진입점이 없습니다.`)
  }
  const file = path.resolve(packageDir, entry)
  if (!existsSync(file)) throw new Error(`${command}: bin 파일 ${file} 이 없습니다.`)
  return file
}

function runCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  log: (line: string) => void,
): number {
  const bin = dependencyBin(command, cwd)
  const result =
    bin === undefined
      ? spawnSync(command, args, { cwd, env, stdio: 'inherit' })
      : spawnSync(process.execPath, [bin, ...args], { cwd, env, stdio: 'inherit' })
  return commandStatus(command, result, log)
}

/** 사용자 diff 설정이 적용할 패치의 형식을 바꾸지 못하게 고정한다. */
function readPatch(runGit: RunGitText, cached: boolean): string {
  try {
    return runGit([
      '-c',
      'diff.noprefix=false',
      '-c',
      'diff.mnemonicPrefix=false',
      '-c',
      'diff.submodule=short',
      'diff',
      ...(cached ? ['--cached'] : []),
      '--binary',
      '--submodule=short',
      '--ignore-submodules=none',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--src-prefix=a/',
      '--dst-prefix=b/',
    ])
  } catch (error) {
    if (
      isGitFailure(error) &&
      (error.code === 'ENOBUFS' || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
    ) {
      throw new Error('패치 크기가 Git 러너의 출력 제한(64 MiB)을 넘었습니다.', { cause: error })
    }
    throw error
  }
}

/** isSlow 로 임시 위치가 느리다고 판정되면 사본을 만들지 않고 실패한다. */
export function main({
  env,
  repo = process.cwd(),
  argv,
  tmpRoot = tmpdir(),
  isSlow = isSlowMount,
  slowMount = isSlow(repo),
  log = (line) => process.stderr.write(`${line}\n`),
  run,
}: Options): number {
  const report = (message: string) => {
    for (const line of message.split(/\r?\n/u)) log(`[wiki] test: ${line}`)
  }
  const [command, ...args] = argv
  if (command === undefined) {
    report('실행할 명령이 필요합니다.')
    return 1
  }
  const execute = (cwd: string, commandEnv: NodeJS.ProcessEnv) =>
    run ? run(command, args, cwd, commandEnv) : runCommand(command, args, cwd, commandEnv, report)
  try {
    if (!slowMount) return execute(repo, env)
    if (isSlow(tmpRoot)) {
      throw new Error(`임시 위치 ${tmpRoot} 도 느린 v9fs 마운트여서 검사할 수 없습니다.`)
    }
    const started = Date.now()
    const dir = sandboxPath('sas-wiki-test', repo, tmpRoot)
    const release = lockSandbox(dir)
    try {
      report(`임시 사본 ${dir}`)
      const sourceGit = makeGitRunner(repo, { env })
      const safeDirectory = safeDirectoryArgs(repo, sourceGit)
      const source: RunGitText = (gitArgs) => sourceGit([...safeDirectory, ...gitArgs])
      const copyEnv = sandboxEnv(source, env)
      if (!existsSync(dir)) {
        makeGitRunner(repo, { env: copyEnv })([
          ...safeDirectory,
          'clone',
          '--quiet',
          '--no-checkout',
          repo,
          dir,
        ])
      }
      const git = makeGitRunner(dir, { env: copyEnv })
      git([...safeDirectory, 'fetch', '--quiet', repo, 'HEAD'])
      git(['reset', '--hard', 'FETCH_HEAD'])
      git(['clean', '-fdxq', '-e', 'node_modules'])
      const staged = readPatch(source, true)
      if (staged !== '') git(['apply', '--index'], { input: staged })
      const unstaged = readPatch(source, false)
      if (unstaged !== '') git(['apply'], { input: unstaged })
      const untracked = source(['ls-files', '-o', '--exclude-standard', '-z'])
      for (const file of untracked.split('\0')) {
        if (file === '') continue
        const target = path.join(dir, file)
        mkdirSync(path.dirname(target), { recursive: true })
        cpSync(path.join(repo, file), target, { verbatimSymlinks: true })
      }
      linkNodeModules(repo, dir)
      report(`동기화 ${String(Date.now() - started)}ms`)
      return execute(dir, copyEnv)
    } finally {
      release()
    }
  } catch (error) {
    report(`${command}: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main({ argv: process.argv.slice(2), env: process.env })
}
