// @vitest-environment node
//
// 공용 주석 제거기의 감도 — `scanTracked({ stripComments: true })` 가 **코드는 남기고 주석만** 지우는가.
//
// 이 제거기가 틀리는 방향은 둘이다. 코드를 주석으로 오인하면 그 뒤의 금지 토큰을 놓치고(공허), 주석을
// 코드로 오인하면 역사 서술 주석이 거짓 위반으로 뜬다(오탐). 부재 가드가 이 위에 서 있으므로 두 방향을
// 모두 입력 사례로 문다. 각 사례는 임시 디렉터리의 파일로만 돌고 실 리포를 건드리지 않는다.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { scanTracked } from '../trackedScan.ts'
import { cleanup } from '../tmpGitVault.ts'

const FORBIDDEN = /FORBIDDEN/u

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

/** 파일 하나를 스캔해 금지 토큰이 걸린 줄 번호를 돌려준다. */
function forbiddenLines(fileName: string, lines: readonly string[]) {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'wiki-scan-'))
  tmps.push(repoRoot)
  writeFileSync(path.join(repoRoot, fileName), lines.join('\n'), 'utf8')

  const scan = scanTracked({
    files: [fileName],
    pattern: FORBIDDEN,
    repoRoot,
    stripComments: true,
  })

  // 앵커: 파일을 실제로 읽었고 줄 수가 그대로다. 줄이 사라지면 아래 줄 번호가 뜻을 잃는다.
  expect(scan.scannedFiles).toBe(1)
  expect(scan.scannedLines).toBe(lines.length)
  return scan.hits.map((hit) => hit.line)
}

describe('코드를 주석으로 오인하지 않는다 (공허 방향)', () => {
  it('CSTR1: 중첩 템플릿 타입 뒤의 코드가 지워지지 않는다', () => {
    // 보간식 안에서 백틱이 다시 열리면 따옴표만 세는 스캐너는 `/*` 를 코드로 읽고 EOF 까지 지운다.
    const lines = ['type Path = `a${`b/*c`}d`', "const afterType = 'FORBIDDEN'", '']

    expect(forbiddenLines('source.ts', lines)).toEqual([2])
  })

  it('CSTR2: 타입 선언 뒤의 금지 토큰이 잡힌다 (같은 입력의 뒤쪽 여러 줄)', () => {
    const lines = [
      'type Quote = `it${`s/*`}`',
      'export type Box<T> = { value: T }',
      'export const first = 1',
      "export const second = 'FORBIDDEN'",
      '',
    ]

    expect(forbiddenLines('source.ts', lines)).toEqual([4])
  })

  it('CSTR3: 문자열 안의 주석 모양은 주석이 아니다', () => {
    const lines = [
      "const url = 'https://example.com/FORBIDDEN'",
      "const glob = '/* FORBIDDEN */'",
      '',
    ]

    expect(forbiddenLines('source.ts', lines)).toEqual([1, 2])
  })

  it('CSTR4: 정규식 안의 슬래시 쌍은 줄 주석이 아니다', () => {
    const lines = [String.raw`const re = /a\/\//u; const label = "FORBIDDEN"`, '']

    expect(forbiddenLines('source.ts', lines)).toEqual([1])
  })

  it('CSTR5: 비TS 텍스트의 맨몸 URL 은 주석이 아니다', () => {
    const lines = ['링크: https://example.com/FORBIDDEN', '']

    expect(forbiddenLines('notes.md', lines)).toEqual([1])
  })

  it('CSTR13: 보간식 뒤 템플릿 꼬리의 슬래시 쌍은 줄 주석이 아니다', () => {
    // `}` 를 블록의 끝으로 읽으면 꼬리가 코드가 되어 `//` 부터 줄 끝까지 지워진다.
    const lines = ['const text = `a${1}//FORBIDDEN`', '']

    expect(forbiddenLines('source.ts', lines)).toEqual([1])
  })
})

describe('주석을 코드로 오인하지 않는다 (오탐 방향)', () => {
  it('CSTR6: 정규식 리터럴 안의 따옴표로 상태가 어긋나지 않는다', () => {
    const lines = [
      String.raw`const re = /\bmessage: '/u`,
      '// FORBIDDEN 은 역사 서술이다',
      'const ok = 1',
      '',
    ]

    expect(forbiddenLines('source.ts', lines)).toEqual([])
  })

  it('CSTR7: 닫는 괄호 뒤의 정규식 따옴표로 상태가 어긋나지 않는다', () => {
    // 직전 문자만 보는 판별은 `)` 뒤의 `/` 를 나눗셈으로 읽고, 그 뒤 따옴표를 문자열 시작으로 읽는다.
    const lines = ["if (ready) /'/u.test(text) // FORBIDDEN", 'const ok = 1', '']

    expect(forbiddenLines('source.ts', lines)).toEqual([])
  })

  it('CSTR8: 타입 단언 뒤의 나눗셈을 정규식으로 읽지 않는다', () => {
    // `>` 뒤의 `/` 를 정규식 시작으로 읽으면 뒤따르는 줄 주석의 첫 슬래시가 그 끝이 되어 주석이 남는다.
    const lines = [
      'const half = (size as Box<number>) / 2',
      'const ratio = size as Box<number> / 2 // FORBIDDEN',
      '',
    ]

    expect(forbiddenLines('source.ts', lines)).toEqual([])
  })

  it('CSTR9: 템플릿 보간식 안의 주석을 지운다', () => {
    const lines = ['const text = `a${/* FORBIDDEN */ 1}b`', '']

    expect(forbiddenLines('source.ts', lines)).toEqual([])
  })

  it('CSTR14: 보간식이 있는 템플릿이 끝난 뒤의 주석을 지운다', () => {
    // 템플릿의 끝을 놓치면 닫는 백틱이 새 템플릿을 열어 뒤따르는 주석까지 문자열로 삼킨다.
    const lines = ['const text = `a${1}b`', '// FORBIDDEN 은 역사 서술이다', '']

    expect(forbiddenLines('source.ts', lines)).toEqual([])
  })
})

describe('줄 번호를 지킨다 (H9)', () => {
  it('CSTR10: 블록 주석은 개행을 남기고 공백으로 덮는다', () => {
    const lines = ['/* 첫 줄', ' * FORBIDDEN', ' */', "const code = 'FORBIDDEN'", '']

    expect(forbiddenLines('source.ts', lines)).toEqual([4])
  })

  it('CSTR11: 미종료 블록 주석은 EOF 까지 지운다', () => {
    const lines = ['const ok = 1', '/* 닫지 않았다', 'FORBIDDEN', '']

    expect(forbiddenLines('source.ts', lines)).toEqual([])
  })

  it('CSTR12: 비TS 텍스트의 블록 주석 모양도 같은 규칙이다', () => {
    const lines = ['/* 첫 줄', 'FORBIDDEN', '*/', '본문 FORBIDDEN', '']

    expect(forbiddenLines('notes.md', lines)).toEqual([4])
  })
})
