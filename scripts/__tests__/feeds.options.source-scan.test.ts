// @vitest-environment node
//
// 필수 count 계약 중 프로덕션 소스를 직접 읽는 잔재 검사(CQ3·CQ5)다.
// 침묵 폴백 상수와 `--from`/`--to` 인자가 소스에 남지 않았는지 추적 파일 스캔과 `parseArgs` 옵션 구조로 본다.
// 프로세스 경계를 관측하는 나머지 계약은 `feeds.options.test.ts` 에 있다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseArgsOptionKeys } from '../test-utils/sourceSyntax.ts'
import { listTracked, scanTracked } from '../test-utils/trackedScan.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPTS_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(SCRIPTS_DIR, '..')

function productionSources() {
  const { files } = listTracked(REPO_ROOT)
  return files.filter(
    (rel) =>
      rel.startsWith('scripts/') &&
      rel.endsWith('.ts') &&
      !rel.includes('__tests__/') &&
      !rel.startsWith('scripts/test-utils/'),
  )
}

function feedsOptionKeys() {
  return parseArgsOptionKeys(readFileSync(path.join(SCRIPTS_DIR, 'feeds.ts'), 'utf8')).toSorted()
}

describe('침묵 폴백 소멸 · argv 잔재 0 (CQ3·CQ4·CQ5)', () => {
  it('CQ3: `DEFAULT_FEED_LIMIT` 이 프로덕션에서 **0건**이다 (침묵 폴백 소멸)', () => {
    const files = productionSources()
    expect(files.length, '스캔 대상이 비었다').toBeGreaterThan(0) // 앵커 ①

    // ★ 앵커 ②: 같은 스캐너가 **살아 있는** 상수는 실제로 관측한다(스캐너 사망 배제).
    const alive = scanTracked({ files, pattern: /SCHEMA_VERSION/u, repoRoot: REPO_ROOT })
    expect(alive.hits.length, 'SCHEMA_VERSION 앵커').toBeGreaterThan(0)

    const dead = scanTracked({ files, pattern: /DEFAULT_FEED_LIMIT/u, repoRoot: REPO_ROOT })
    expect(dead.hits.map((hit) => `${hit.path}:${String(hit.line)}`)).toEqual([])
  })

  it('CQ5: 프로덕션 argv 층에 `--from`/`--to` 가 **0건**이다', () => {
    // 맨단어 from/to 는 import 문에도 나타나므로 옵션 형태와 window 파라미터 접근만 스캔한다.
    const files = [...productionSources(), 'package.json']
    expect(files.length).toBeGreaterThan(1) // 앵커 ①

    // ★ 앵커 ②: 같은 스캐너가 `--env`·`--count` 는 **실재**로 관측한다(부재 단언의 실재 축).
    const alive = scanTracked({ files, pattern: /--env|--count/u, repoRoot: REPO_ROOT })
    expect(alive.hits.length, '--env/--count 앵커').toBeGreaterThan(0)

    const dead = scanTracked({
      files,
      pattern: /--from|--to\b|window\.(from|to)\b|params\.(from|to)\b/u,
      repoRoot: REPO_ROOT,
    })
    expect(
      dead.hits.map((hit) => `${hit.path}:${String(hit.line)} ${hit.text}`.slice(0, 120)),
    ).toEqual([])

    // ★ 둘째 축 — **인자 선언 자체**를 본다. 텍스트 스캔은 `from: { type: 'string' }` 같은 선언을
    //   구조적으로 못 본다(맨단어 금지 규칙의 대가). `parseArgs` 옵션 키는 소스 구조로 읽는다.
    const options = feedsOptionKeys()
    expect(options, '앵커: parseArgs 옵션을 읽지 못했다').toContain('count')
    expect(options, '`--from` 선언이 남아 있다').not.toContain('from')
    expect(options, '`--to` 선언이 남아 있다').not.toContain('to')
  })
})
