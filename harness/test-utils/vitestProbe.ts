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

export interface ShellWord {
  text: string
  /** 한 글자라도 따옴표 안이거나 역슬래시로 이스케이프돼 왔으면 참이다. 그런 `--` 는 구분자가 아니다. */
  quoted: boolean
}

/** sh 의 단어 하나: 작은따옴표 조각, 큰따옴표 조각, 역슬래시 이스케이프, 따옴표·공백이 아닌 글자의 연속. */
const SHELL_WORD = /(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s'"\\])+/gu
/** 단어 안의 조각. 순서대로 작은따옴표 안, 큰따옴표 안, 이스케이프된 글자, 맨 글자다. */
const SHELL_PIECE = /'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|([^'"\\]+)/gu

/** 따옴표를 벗긴다. 큰따옴표 안에서는 POSIX sh 처럼 \ " $ ` 앞의 역슬래시만 이스케이프다. */
function unquoteWord(word: string): string {
  return word
    .matchAll(SHELL_PIECE)
    .map(([, single, double, escaped, plain]) =>
      double === undefined
        ? (single ?? escaped ?? plain ?? '')
        : double.replaceAll(/\\([\\"$`])/gu, '$1'),
    )
    .toArray()
    .join('')
}

/**
 * package.json 스크립트 한 줄을 sh 처럼 단어로 나눈다. 단어 중간의 따옴표와 역슬래시 이스케이프도 푼다.
 * 단어로 덮이지 않는 글자(닫히지 않은 따옴표, 끝에 남은 역슬래시)가 있으면 undefined 로 알린다.
 */
export function shellWords(command: string): ShellWord[] | undefined {
  if (command.replaceAll(SHELL_WORD, '').trim() !== '') return undefined
  return (command.match(SHELL_WORD) ?? []).map((word) => ({
    text: unquoteWord(word),
    quoted: /['"\\]/u.test(word),
  }))
}

export interface ScriptStage {
  words: string[]
  copied: boolean
}

export interface ReplicaCommand {
  destination: string
  command: string
}

function isReplicaSync(words: readonly string[]): boolean {
  return words.slice(0, 3).join(' ') === 'common-ts replica sync'
}

/** 사본 실행기의 --run 값을 읽는다. 셸 연결은 명시적인 sh -c 안에서만 허용한다. */
export function replicaCommand(command: string): ReplicaCommand | undefined {
  const words = shellWords(command)?.map(({ text }) => text)
  if (words === undefined || !isReplicaSync(words)) return undefined
  const run = words.indexOf('--run')
  const destinationIndex = words.indexOf('--dest')
  const destination = words[destinationIndex + 1]
  const nested = words[run + 1]
  if (
    nested === undefined ||
    run < 3 ||
    destinationIndex < 3 ||
    !destination?.startsWith('/') ||
    run + 2 !== words.length
  ) {
    throw new Error('사본 실행기에 --dest 와 마지막 --run 명령이 필요하다.')
  }
  const shell = shellWords(nested)?.map(({ text }) => text)
  if (shell?.length !== 3 || shell[0] !== 'sh' || shell[1] !== '-c' || shell[2] === undefined) {
    throw new Error('사본 명령은 sh -c 로 실행해야 한다.')
  }
  return { destination, command: shell[2] }
}

const UNSUPPORTED_SHELL_SYNTAX = /[;&|<>(){}\r\n]/u

function checkedShellWords(command: string): ShellWord[] {
  const words = shellWords(command)
  const unquoted = command.replaceAll(/'[^']*'|"(?:\\.|[^"\\])*"|\\./gu, '').replaceAll('&&', '')
  if (UNSUPPORTED_SHELL_SYNTAX.test(unquoted)) throw new Error('셸 문법이 실패를 바꿀 수 있다.')
  if (words === undefined || /[`$]/u.test(command)) throw new Error('셸 문법을 해석할 수 없다.')
  return words
}

function commandGroups(words: readonly ShellWord[]): string[][] {
  const groups: string[][] = [[]]
  for (const word of words) {
    if (!word.quoted && word.text === '&&') {
      groups.push([])
    } else {
      if (!word.quoted && UNSUPPORTED_SHELL_SYNTAX.test(word.text))
        throw new Error('셸 문법이 실패를 바꿀 수 있다.')
      groups.at(-1)?.push(word.text)
    }
  }
  if (groups.some((group) => group.length === 0)) throw new Error('빈 명령 단계다.')
  return groups
}

function directStage(words: string[]): ScriptStage {
  return {
    words: words[0] === 'pnpm' && words[1] === 'exec' ? words.slice(2) : words,
    copied: false,
  }
}

function readReplicaTools(command: string): ScriptStage[] {
  const nested = commandStages(command)
  const [install, ...tools] = nested
  if (
    install?.words.join(' ') !== 'pnpm install --offline --frozen-lockfile --ignore-scripts' ||
    tools.length === 0 ||
    nested.some((stage) => stage.copied)
  ) {
    throw new Error('사본은 오프라인 설치 성공 뒤 도구를 실행해야 한다.')
  }
  return tools
}

function validateReportRecovery(groups: readonly (readonly string[])[], destination: string): void {
  if (groups.length === 0) return
  const report = groups[0]?.[2]
  if (
    report === undefined ||
    !/^logs\/[\w-]+$/u.test(report) ||
    groups.length !== 3 ||
    groups[0]?.join(' ') !== `rm -rf ${report}` ||
    groups[1]?.join(' ') !== 'mkdir -p logs' ||
    groups[2]?.join(' ') !== `cp -R ${destination}/${report} ${report}`
  ) {
    throw new Error('사본 보고서는 성공 뒤 같은 폴더로 회수해야 한다.')
  }
}

function replicaStages(
  words: readonly string[],
  reportGroups: readonly (readonly string[])[],
): ScriptStage[] {
  // 각 단어를 다시 인용해 --run 안쪽의 연결을 같은 인자에 묶어 둔다.
  const encoded = words.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' ')
  const replica = replicaCommand(encoded)
  if (replica === undefined) throw new Error('사본 실행기 명령이 없다.')
  const tools = readReplicaTools(replica.command)
  validateReportRecovery(reportGroups, replica.destination)
  return tools.map((stage) => ({ ...stage, copied: true }))
}

/** 따옴표 밖의 && 로만 연결한다. 실패를 삼킬 수 있는 나머지 셸 문법은 거부한다. */
export function commandStages(command: string): ScriptStage[] {
  const groups = commandGroups(checkedShellWords(command))
  const replicaIndex = groups.findIndex((group) => isReplicaSync(group))
  const replicaGroup = groups[replicaIndex]
  if (replicaGroup === undefined) return groups.map((group) => directStage(group))

  const beforeReplica = groups.slice(0, replicaIndex).map((group) => directStage(group))
  const reportGroups = groups.slice(replicaIndex + 1)
  return [...beforeReplica, ...replicaStages(replicaGroup, reportGroups)]
}

/** :ci 별칭을 풀어 실제 도구 선택을 읽는다. 순환 참조는 실패한다. */
export function scriptToolStages(
  name: string,
  scripts: Readonly<Record<string, unknown>>,
  seen: readonly string[] = [],
): ScriptStage[] {
  const command = scripts[name]
  if (typeof command !== 'string' || seen.includes(name))
    throw new Error(`${name}: 스크립트가 없거나 순환한다.`)
  return commandStages(command).flatMap((stage) => {
    if (stage.words[0] !== 'pnpm' || stage.words[1] !== 'run') return [stage]
    const target = stage.words[2]
    if (target === undefined || stage.words.length !== 3)
      throw new Error('별칭은 pnpm run <스크립트> 하나여야 한다.')
    return scriptToolStages(target, scripts, [...seen, name]).map((nested) => ({
      ...nested,
      copied: stage.copied || nested.copied,
    }))
  })
}

/** package 에 실제 연결한 모든 Vitest 실행의 인자를 읽는다. */
export function commandArgumentSets(
  name: string,
  scripts?: Readonly<Record<string, unknown>>,
): string[][] {
  const pkg: unknown = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const available = scripts ?? (isPlainObject(pkg) && isPlainObject(pkg.scripts) ? pkg.scripts : {})
  const invalidCommand = `${name}: 직접 Vitest run 명령이어야 합니다.`
  let stages: ScriptStage[]
  try {
    stages = scriptToolStages(name, available)
  } catch {
    throw new Error(invalidCommand)
  }
  if (stages.some(({ words }) => words[0] !== 'vitest' || words[1] !== 'run'))
    throw new Error(invalidCommand)
  return stages.map(({ words }) => {
    const args = words.slice(2)
    const config = args.indexOf('--config')
    if (config !== -1) {
      const file = args[config + 1]
      if (file === undefined || file === '' || file.startsWith('--'))
        throw new Error(invalidCommand)
      args[config + 1] = path.resolve(repoRoot, file)
    }
    return args
  })
}

/** 커버리지 등 첫 실행의 설정을 확인할 때 쓴다. 전체 수집은 commandArgumentSets 를 쓴다. */
export function commandArgs(name: string, scripts?: Readonly<Record<string, unknown>>): string[] {
  return commandArgumentSets(name, scripts)[0] ?? []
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
        return runVitest(
          [...args, '--no-file-parallelism', '--reporter=verbose', '--silent=false'],
          root,
        )
      },
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
