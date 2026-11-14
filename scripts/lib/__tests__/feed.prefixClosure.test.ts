// 파싱·생성·피드의 실제 기능 결과를 확인한다.
import { readFileSync, readdirSync } from 'node:fs'

import path from 'node:path'

import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseCommitForFeed } from '../feed.ts'
import type { FeedParseStats } from '../feed.ts'

interface SubjectPrefixSite {
  file: string
  form: 'regex' | 'startsWith'
  line: number
  token: string | undefined
}

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** sas-wiki 리포 루트 — `scripts/lib/__tests__` 의 세 단계 위. cwd 무관. */
const REPO_ROOT = path.resolve(HERE, '..', '..', '..')

/**
 * ★★ **이 파일에서 원시 레거시 토큰을 담는 유일한 줄이 바로 아래다** — 예외 E8 의 표적
 * (`scripts/__tests__/legacy-sweep.test.mjs` 의 레지스트리).
 *
 * 접두사 **무관성**을 증명하려면 옛 접두사를 **입력으로** 쓸 수밖에 없다 — 그것이 이 파일의 주제다.
 * E1 과 같은 형태로 한 줄에 가두고 나머지는 전부 여기서 파생시킨다.
 */
const SUBJECTS = { chore: 'chore: 제목', feed: 'feed: 제목', legacy: 'cwiki: 제목' }

/** 커밋 subject 접두사를 심사하는 **소스 형태 2종**. 리터럴이다(프로덕션에서 유도하지 않는다). */
const PREFIX_REGEX_RE = /\/\^\(?([A-Z|]+)\)?:/i

const PREFIX_STARTSWITH_RE = /startsWith\('([A-Za-z|]+):'\)/

/**
 * 프로덕션 소스 전수(`scripts/**\/*.mjs` − `__tests__`) — 경로 → 원문.
 *
 * ★ 프로덕션을 **import 하지 않고 텍스트로 읽는다**(§7.5 트립와이어 층). import 하면 "코드가 스스로를
 *   설명" 하는 자기참조가 되어, 코드와 기대가 **함께 틀린** 상태를 통과시킨다.
 */
function productionSources() {
  const sources = new Map<string, string>()
  for (const dir of ['scripts', 'scripts/lib']) {
    const names = readdirSync(path.join(REPO_ROOT, dir))
    for (const name of names) {
      if (!/\.(?:mjs|ts)$/u.test(name)) continue
      const rel = `${dir}/${name}`
      sources.set(rel, readFileSync(path.join(REPO_ROOT, rel), 'utf8'))
    }
  }
  return sources
}

/**
 * "커밋 subject 를 접두사로 심사하는 지점" 전수.
 *
 * 판정 조건 2개를 **동시에** 만족해야 한다:
 *   ① 그 줄이 `subject` 를 다룬다(상수명 `*SUBJECT*` 포함)
 *   ② 접두사 모양 리터럴(`/^word:` 또는 `startsWith('word:')`)을 담는다
 *
 * ①이 없으면 `extractTrailers` 의 `/^[A-Za-z][A-Za-z-]*:\s*.+$/`(커밋 **본문 트레일러** 파서)와
 * `parse.mjs` 의 각주 파서까지 걸려 폐쇄 주장이 거짓양성으로 무너진다 — 실측으로 확인한 경계다.
 */
function subjectPrefixSites(sources: ReadonlyMap<string, string>) {
  const sites: SubjectPrefixSite[] = []
  for (const [file, source] of sources) {
    for (const [index, text] of source.split('\n').entries()) {
      if (!/subject/i.test(text)) continue
      const asRegex = PREFIX_REGEX_RE.exec(text)
      if (asRegex) sites.push({ file, form: 'regex', line: index + 1, token: asRegex[1] })
      const asStartsWith = PREFIX_STARTSWITH_RE.exec(text)
      if (asStartsWith) sites.push({ file, form: 'startsWith', line: index + 1, token: asStartsWith[1] }) // prettier-ignore
    }
  }
  return sites
}

/** `FEED_SUBJECT_RE` 의 정규식 리터럴을 **소스 텍스트에서** 회수한다(못 찾으면 null). */
function feedSubjectLiteral(source: string) {
  const line = source.split('\n').find((text) => text.includes('FEED_SUBJECT_RE ='))
  const match = line?.match(/=\s*\/(.+)\/([a-z]*)\s*$/)
  if (match === undefined || match === null) return null
  const [, sourceLiteral = '', flags = ''] = match
  return { flags, source: sourceLiteral }
}

/** 부작용 관측용 sink — `parseCommitForFeed` 가 건드리는 두 배열만 담는다. */
const statsSink: () => FeedParseStats = () => ({ unpublishedFeedCommits: [], warnings: [] })

const commit = (subject: string) => ({
  authorDate: '2026-01-01T00:00:00Z',
  body: '',
  hash: 'c0ffee00fs02',
  subject,
})

describe('접두사 술어 폐쇄 — 프로덕션에서 subject 접두사를 심사하는 곳 (FS1 pin · CX-6D)', () => {
  it('FS1: subject 접두사 심사 지점이 `feed.ts` 의 `feed:` 뿐이다', () => {
    // ★ 이것이 픽스처 치환의 **1차 근거**다. 접두사를 읽는 곳이 하나뿐이고 그 하나가 `feed:` 만
    //   본다면, 옛 접두사를 다른 값으로 바꿔도 프로덕션의 판정이 달라질 표면이 없다.
    // ★ 실측(N8): 폐쇄 = 2 지점(정규식 1 + `startsWith` 1) · 둘 다 `scripts/lib/feed.mjs` · 둘 다 `feed`.
    //   정규식만 세면 `startsWith` 판정이 빠진다 — 여기서는
    //   `feed.ts` 의 `startsWith('feed:')`(미발행 feed 커밋 검출)까지 세어 폐쇄를 더 넓게 잡는다.
    const sites = subjectPrefixSites(productionSources())

    expect(sites.map(({ file, form, token }) => ({ file, form, token }))).toEqual([
      { file: 'scripts/lib/feed.ts', form: 'regex', token: 'feed' },
      { file: 'scripts/lib/feed.ts', form: 'startsWith', token: 'feed' },
    ])

    // 소스 리터럴을 회수해 독립적인 입력·캡처 기대와 대조한다.
    const source = productionSources().get('scripts/lib/feed.ts')
    if (source === undefined) throw new Error('피드 소스가 없다')
    const literal = feedSubjectLiteral(source)
    if (literal === null) throw new Error('피드 제목 정규식이 없다')

    // 접두사 스캔과 실제 일치·캡처를 함께 확인한다. 제목 뒤 공백도 캡처에 남아야 한다.
    const recovered = new RegExp(literal.source, literal.flags)
    expect(recovered.exec(SUBJECTS.feed)?.[1]).toBe('제목')
    expect(recovered.exec('feed:   제목  ')?.[1]).toBe('제목  ')
    expect(recovered.exec('feed:   ')?.[1]).toBe(' ')
    expect(recovered.exec('feed: \t')?.[1]).toBe('\t')
    expect(recovered.exec('feed: ')).toBeNull()
    expect(recovered.exec('feed:제목')).toBeNull()
    expect(recovered.exec('Feed: 제목')).toBeNull()
    expect(recovered.exec('\nfeed: 제목')).toBeNull()
    expect(recovered.exec(SUBJECTS.chore)).toBeNull()
    expect(recovered.exec(SUBJECTS.legacy)).toBeNull()

    for (const separator of ['\n', '\r', '\u{2028}', '\u{2029}']) {
      expect(recovered.exec(`feed: ${separator}제목`)?.[1]).toBe('제목')
      expect(recovered.exec(`feed: 제목${separator}다음`)).toBeNull()
      expect(recovered.exec(`feed: 제목${separator}`)).toBeNull()
      expect(recovered.exec(`feed:${' '.repeat(4096)}${separator}`)).toBeNull()
    }

    // 공백뿐인 제목은 일치 후 trim 단계에서 제외되므로 정규식 실패 통계에는 들어가지 않는다.
    const stats = statsSink()
    expect(parseCommitForFeed(commit('feed:   '), stats)).toBeNull()
    expect(stats).toEqual({ unpublishedFeedCommits: [], warnings: [] })
  })
})

describe('행동 무해성 — 옛 접두사와 임의 접두사가 구분되지 않는다 (FS2 pin · CX-6D)', () => {
  it('FS2: `parseCommitForFeed` 의 반환과 부작용이 두 접두사에서 동일하다', () => {
    // ★ 치환의 안전성을 **단위층에서** 증명한다 — A/B 골든마스터보다 강하고 싸다.
    //   (강하다: 마스킹 없이 전량 비교한다 · 싸다: 산출물을 만들지 않는다.)
    const legacyStats = statsSink()
    const choreStats = statsSink()

    const legacyResult = parseCommitForFeed(commit(SUBJECTS.legacy), legacyStats)
    const choreResult = parseCommitForFeed(commit(SUBJECTS.chore), choreStats)

    // 앵커 먼저: `feed:` 는 **non-null** 을 낸다 — 함수가 늘 null 을 내는 것을 배제한다.
    expect(parseCommitForFeed(commit(SUBJECTS.feed), statsSink())).not.toBeNull()

    expect(legacyResult).toBeNull()
    expect(choreResult).toBeNull()
    expect(legacyStats).toEqual(choreStats)
    expect(legacyStats).toEqual({ unpublishedFeedCommits: [], warnings: [] })
  })
})
