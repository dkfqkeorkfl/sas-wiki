// @vitest-environment node
//
// CLI 진입 공용 도우미(`scripts/lib/cliEntry.ts`)의 계약.
//
// 엔드포인트 파일은 "순수 함수 export + 얇은 CLI 가드" 이중 모드다. 가드는 세 가지만 한다.
//   1. 직접 실행 판정 — `node scripts/<이름>.ts` 로 띄웠을 때만 `main` 을 부른다. 부모 저장소의
//      개발 서버가 띄우는 `scripts/<이름>.mjs` 껍데기는 같은 모듈을 import 한 뒤 `main` 을 스스로
//      부르므로, 그 경로에서 가드가 참이 되면 `main` 이 두 번 돈다.
//   2. 진입 실행 — `main` 이 던지면 메시지를 stderr 에 쓰고 exit 1(기능 실행 실패)로 끝낸다.
//      `main` 이 정상 반환하면 종료 코드를 건드리지 않는다. `main` 이 호출 오류로 세운 exit 2 가
//      그대로 나가야 하기 때문이다.
//   3. 호출 인자 해석 — 해석기가 던지면(`node:util` `parseArgs` 의 strict 오류, 직접 짠 해석기의
//      알 수 없는 인자 오류) 메시지를 stderr 에 쓰고 exit 2(호출 오류)로 가른다. 정상이면 해석한
//      값을 돌려준다.
//
// 관측 층: 1 은 순수 함수라 직접 부른다. 2·3 은 종료 코드와 stderr 가 계약이라 두 층에서 본다.
//   실제 프로세스 층은 임시 디렉터리에 도우미를 쓰는 작은 진입 파일을 만들어 `node` 로 띄운다.
//   같은 프로세스 층은 뮤테이션 도구가 자식 프로세스 안의 실행을 보지 못하므로 같은 계약을
//   테스트 프로세스 안에서 다시 본다. 이 층은 가로챈 출력과 `process.exitCode` 를 실행마다
//   되돌리는 `runCliInProcess` 로 작업자 프로세스의 종료 코드를 남기지 않는다.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { runCliInProcess } from '#scripts/test-utils/inProcessCli'
import { cleanup } from '#scripts/test-utils/tmpGitVault'
import { isDirectRun, parseCliInvocation, runCliEntry } from '../cliEntry.ts'

/** 종료 코드 — 사용법 오류 = 2, 기능 실행 실패 = 1 (README 「종료 코드」). */
const EXIT_OK = 0
const EXIT_FAILURE = 1
const EXIT_USAGE = 2

const HELPER_URL = pathToFileURL(path.resolve(import.meta.dirname, '..', 'cliEntry.ts')).href

/** argv[0] 자리. 판정은 argv[1] 만 본다. */
const NODE = process.execPath

describe('isDirectRun — 직접 실행 판정', () => {
  const scriptPath = path.join(tmpdir(), 'sas-wiki-entry', 'scripts', 'feeds.ts')
  const moduleUrl = pathToFileURL(scriptPath).href

  it('실행 파일 경로가 모듈 URL 과 같으면 참이다', () => {
    expect(isDirectRun(moduleUrl, [NODE, scriptPath, '--count', '5'])).toBe(true)
  })

  it('공백·한글이 든 경로도 URL 인코딩 차이 없이 같은 파일로 판정한다', () => {
    const spacedPath = path.join(tmpdir(), '위키 진입 #1', 'scripts', 'wiki.ts')

    expect(isDirectRun(pathToFileURL(spacedPath).href, [NODE, spacedPath])).toBe(true)
  })

  it.each([
    ['같은 모듈을 import 하는 .mjs 껍데기', path.join(path.dirname(scriptPath), 'feeds.mjs')],
    ['다른 디렉터리의 같은 이름 파일', path.join(tmpdir(), 'other-repo', 'scripts', 'feeds.ts')],
    ['같은 디렉터리의 다른 진입 파일', path.join(path.dirname(scriptPath), 'summary.ts')],
  ])('실행 파일이 다른 경로면 거짓이다: %s', (_label, entryPath) => {
    expect(isDirectRun(moduleUrl, [NODE, entryPath])).toBe(false)
  })

  it('실행 파일 경로가 없으면(node -e·REPL) 거짓이다', () => {
    expect(isDirectRun(moduleUrl, [NODE])).toBe(false)
  })
})

/**
 * 도우미를 쓰는 진입 파일. 엔드포인트 파일과 같은 모양으로 마지막 줄의 가드만 둔다.
 * 동작은 환경 변수 `CLI_ENTRY_FIXTURE` 로 고른다. 지정하지 않으면 `--file` 하나를 받는
 * `parseArgs`(strict) 해석기로 인자를 읽고 그 값을 stdout 에 JSON 한 줄로 쓴다.
 */
const ENTRY_SOURCE = `import { parseArgs } from 'node:util'
import { isDirectRun, parseCliInvocation, runCliEntry } from ${JSON.stringify(HELPER_URL)}

export async function main(): Promise<void> {
  const behavior = process.env.CLI_ENTRY_FIXTURE
  if (behavior === 'reject-error') {
    await Promise.resolve()
    throw new Error('보고서를 쓰지 못했습니다: /srv/wiki/logs/report.json')
  }
  if (behavior === 'reject-value') {
    await Promise.resolve()
    throw '문자열로 던진 실패'
  }
  if (behavior === 'custom-parser') {
    const options = parseCliInvocation(() => {
      throw new Error('알 수 없는 인자: --')
    })
    if (options === undefined) return
    console.log('해석기가 던졌는데 계속 진행했습니다')
    return
  }
  const values = parseCliInvocation(
    () =>
      parseArgs({
        allowPositionals: false,
        args: process.argv.slice(2),
        options: { file: { type: 'string' } },
      }).values,
  )
  if (values === undefined) return
  console.log(JSON.stringify(values))
}

if (isDirectRun(import.meta.url)) await runCliEntry(main)
`

/** 부모 저장소가 쓰는 껍데기와 같은 모양 — 진입 모듈을 import 하고 `main` 을 직접 부른다. */
const SHELL_SOURCE = `import { main } from './entry.mts'

await main()
`

let fixtureDir: string
let entryFile: string
let shellFile: string

beforeAll(() => {
  fixtureDir = mkdtempSync(path.join(tmpdir(), 'cli-entry-'))
  entryFile = path.join(fixtureDir, 'entry.mts')
  shellFile = path.join(fixtureDir, 'shell.mjs')
  writeFileSync(entryFile, ENTRY_SOURCE)
  writeFileSync(shellFile, SHELL_SOURCE)
})

afterAll(() => {
  cleanup(fixtureDir)
})

/** 사실만 캔다 — 종료 코드·stdout·stderr. 단언은 각 테스트가 한다. */
function runNode(file: string, args: readonly string[], behavior?: string) {
  const env = { ...process.env }
  delete env.CLI_ENTRY_FIXTURE
  if (behavior !== undefined) env.CLI_ENTRY_FIXTURE = behavior
  const result = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', env })
  return { status: result.status, stderr: result.stderr, stdout: result.stdout }
}

describe('runCliEntry — 진입 실행', () => {
  it.each([['/srv/wiki/company/삼성전자.md'], ['상대 경로 문서.md']])(
    'main 이 성공하면 exit 0 이고 stdout 에 main 의 출력만 남는다(--file %s)',
    (file) => {
      const result = runNode(entryFile, ['--file', file])

      expect(result.status).toBe(EXIT_OK)
      expect(result.stdout).toBe(`${JSON.stringify({ file })}\n`)
      expect(result.stderr).toBe('')
    },
  )

  it('main 이 Error 로 거부되면 그 메시지만 stderr 에 쓰고 exit 1 이다', () => {
    const result = runNode(entryFile, [], 'reject-error')

    expect(result.status).toBe(EXIT_FAILURE)
    expect(result.stdout).toBe('')
    // 스택이나 런타임의 미처리 거부 안내가 섞이지 않고 메시지 한 줄만 남는다.
    expect(result.stderr.trim()).toBe('보고서를 쓰지 못했습니다: /srv/wiki/logs/report.json')
  })

  it('main 이 Error 가 아닌 값으로 거부되면 그 값을 문자열로 stderr 에 쓰고 exit 1 이다', () => {
    const result = runNode(entryFile, [], 'reject-value')

    expect(result.status).toBe(EXIT_FAILURE)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe('문자열로 던진 실패')
  })

  it('.mjs 껍데기로 띄우면 가드가 main 을 다시 부르지 않아 출력이 한 번만 나온다', () => {
    const result = runNode(shellFile, ['--file', 'a.md'])

    expect(result.status).toBe(EXIT_OK)
    expect(result.stdout).toBe(`${JSON.stringify({ file: 'a.md' })}\n`)
  })
})

describe('parseCliInvocation — 호출 인자 해석', () => {
  it.each([
    ['알 수 없는 옵션', ['--bogus'], '--bogus'],
    ['허용하지 않은 위치 인자', ['--file', 'a.md', 'extra'], 'extra'],
    ['값이 빠진 문자열 옵션', ['--file'], '--file'],
  ])(
    '호출 오류는 stderr 에 그 인자를 지목하고 stdout 은 비운 채 exit 2 이다: %s',
    (_label, args, culprit) => {
      const result = runNode(entryFile, args)

      expect(result.status).toBe(EXIT_USAGE)
      expect(result.stdout).toBe('')
      expect(result.stderr).toContain(culprit)
    },
  )

  it('직접 짠 해석기가 던져도 같은 호출 오류로 메시지만 stderr 에 쓰고 exit 2 이다', () => {
    const result = runNode(entryFile, [], 'custom-parser')

    expect(result.status).toBe(EXIT_USAGE)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe('알 수 없는 인자: --')
  })
})

describe('runCliInProcess — 출력 캡처 복원', () => {
  it.each([
    ['자체 속성', true],
    ['상속 속성', false],
  ] as const)(
    'stdout.write 가 %s 이면 실행 실패 뒤에도 속성 정의와 함수 참조를 복원한다',
    async (_label, ownWrite) => {
      const stream = process.stdout
      const originalDescriptor = Object.getOwnPropertyDescriptor(stream, 'write')
      const originalWrite: unknown = Reflect.get(stream, 'write')
      const failure = new Error('실행 실패')

      try {
        if (ownWrite) {
          Object.defineProperty(stream, 'write', {
            configurable: true,
            enumerable: true,
            value: originalWrite,
            writable: false,
          })
        } else {
          Reflect.deleteProperty(stream, 'write')
        }
        expect(Object.hasOwn(stream, 'write')).toBe(ownWrite)
        const descriptor = Object.getOwnPropertyDescriptor(stream, 'write')
        const write: unknown = Reflect.get(stream, 'write')

        await expect(runCliInProcess(() => Promise.reject(failure))).rejects.toBe(failure)

        const restoredWrite: unknown = Reflect.get(stream, 'write')
        expect(Object.getOwnPropertyDescriptor(stream, 'write')).toEqual(descriptor)
        expect(restoredWrite).toBe(write)
      } finally {
        if (originalDescriptor === undefined) {
          Reflect.deleteProperty(stream, 'write')
        } else {
          Object.defineProperty(stream, 'write', originalDescriptor)
        }
      }
    },
  )
})

describe('runCliEntry — 같은 프로세스에서 본 진입 실행', () => {
  it('main 이 Error 로 거부되면 그 메시지를 stderr 에 쓰고 종료 코드 1 을 세운다', async () => {
    const result = await runCliInProcess(() =>
      runCliEntry(() =>
        Promise.reject(new Error('보고서를 쓰지 못했습니다: /srv/wiki/logs/report.json')),
      ),
    )

    expect(result).toEqual({
      exitCode: EXIT_FAILURE,
      stderr: '보고서를 쓰지 못했습니다: /srv/wiki/logs/report.json\n',
      stdout: '',
    })
  })

  it('main 이 Error 가 아닌 값으로 거부되면 그 값을 문자열로 stderr 에 쓰고 종료 코드 1 을 세운다', async () => {
    const reason: unknown = '문자열로 던진 실패'

    const result = await runCliInProcess(() =>
      runCliEntry(async () => {
        await Promise.resolve()
        throw reason
      }),
    )

    expect(result).toEqual({ exitCode: EXIT_FAILURE, stderr: '문자열로 던진 실패\n', stdout: '' })
  })

  it('main 이 정상 반환하면 main 이 세운 종료 코드를 그대로 두고 stderr 에 아무것도 쓰지 않는다', async () => {
    const result = await runCliInProcess(() =>
      runCliEntry(() => {
        process.exitCode = EXIT_USAGE
        return Promise.resolve()
      }),
    )

    expect(result).toEqual({ exitCode: EXIT_USAGE, stderr: '', stdout: '' })
  })

  it('main 이 종료 코드를 세우지 않고 정상 반환하면 종료 코드도 세우지 않는다', async () => {
    const result = await runCliInProcess(() => runCliEntry(() => Promise.resolve()))

    expect(result.exitCode).toBeUndefined()
    expect(result.stderr).toBe('')
  })
})

describe('parseCliInvocation — 같은 프로세스에서 본 호출 인자 해석', () => {
  it('해석기가 던지면 메시지를 stderr 에 쓰고 종료 코드 2 를 세운 뒤 undefined 를 돌려준다', async () => {
    let parsed: unknown = 'not-called'

    const result = await runCliInProcess(() => {
      parsed = parseCliInvocation<string>(() => {
        throw new Error('알 수 없는 인자: --bogus')
      })
      return Promise.resolve()
    })

    expect(parsed).toBeUndefined()
    expect(result).toEqual({
      exitCode: EXIT_USAGE,
      stderr: '알 수 없는 인자: --bogus\n',
      stdout: '',
    })
  })

  it('해석기가 Error 가 아닌 값을 던져도 그 값을 문자열로 stderr 에 쓰고 종료 코드 2 를 세운다', async () => {
    const reason: unknown = '잘못된 인자 값'

    const result = await runCliInProcess(() => {
      parseCliInvocation<string>(() => {
        throw reason
      })
      return Promise.resolve()
    })

    expect(result).toEqual({ exitCode: EXIT_USAGE, stderr: '잘못된 인자 값\n', stdout: '' })
  })

  it('해석이 성공하면 그 값을 돌려주고 종료 코드와 stderr 를 건드리지 않는다', async () => {
    let parsed: unknown

    const result = await runCliInProcess(() => {
      parsed = parseCliInvocation(() => ({ file: 'a.md' }))
      return Promise.resolve()
    })

    expect(parsed).toEqual({ file: 'a.md' })
    expect(result).toEqual({ exitCode: undefined, stderr: '', stdout: '' })
  })
})
