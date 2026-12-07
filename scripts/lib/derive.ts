import { getFileCommitDates } from './git.ts'

import type { RunGitText } from './git.ts'
import type { HeadDocument } from './headState.ts'
import type { Frontmatter } from './parse.ts'
import type { SummaryDoc, SummaryTreeNode } from './payloads.ts'

type DerivableDocument = Pick<HeadDocument, 'body' | 'breadcrumb' | 'frontmatter' | 'relPath'>

interface TreeBuilderNode {
  children: Map<string, TreeBuilderNode>
  docs: string[]
  path: string
}

export interface DerivedVault {
  docs: SummaryDoc[]
  tags: Record<string, string[]>
  tree: SummaryTreeNode[]
}

/** excerpt 최대 길이(평문 기준). 초과하면 말줄임표 없이 자른다. */
const EXCERPT_MAX = 160
const EXCERPT_LINK_PART_MAX = 256
const ASCII_LETTER_START = /^[A-Z]/i

function scriptRank(text: string) {
  return ASCII_LETTER_START.test(text) ? 0 : 1
}

function compareLocale(a: string, b: string) {
  return scriptRank(a) - scriptRank(b) || a.localeCompare(b, 'ko')
}

function nodeName(path: string) {
  return path.split('/').at(-1) ?? path
}

/**
 * summary 데이터(문서·폴더 트리·태그)를 만든다.
 * disable 문서는 summary 에 스텁으로 실린다.
 *
 * 중복 id·path의 정책 감사는 하네스가 소유한다. 기능 경로는 환경별로 보이는 문서를 전달하며
 * 전체 감사를 수행하지 않는다. 하네스의 검사 경로에서는 감사한 제외 목록을 먼저 반영한다.
 * 운영 산출물에 사용할 입력의 유효성은 생성 전에 실행하는 문서 집행 테스트로 확인한다.
 */
export function derive(
  parsedDocs: readonly DerivableDocument[],
  runGit: RunGitText,
  { wikiPrefix }: { wikiPrefix: string },
): DerivedVault {
  const enriched = parsedDocs.map((parsed) => {
    const relFilePath = `${wikiPrefix}${parsed.relPath}.md`
    const dates = getFileCommitDates(runGit, relFilePath)
    if (!dates.hash) throw new Error(`생성 커밋을 찾을 수 없습니다: ${relFilePath}`)
    // id 는 frontmatter 에 저작된 UUIDv7 이다(불변). created/updated 는 여전히 git history 에서
    // 파생한다 — 정체성(id)과 이력 메타의 출처가 갈린다. dates.hash 는 생성 커밋 존재 확인용으로만 쓴다.
    return {
      ...parsed,
      created: dates.created,
      id: readString(parsed.frontmatter.id) ?? '',
      updated: dates.updated,
    }
  })

  const docs: SummaryDoc[] = []
  const tags = new Map<string, string[]>()

  for (const doc of enriched) {
    const status = readString(doc.frontmatter.status)
    const title = doc.relPath.split('/').at(-1) ?? ''
    if (status === 'disable') {
      // 스텁 4키로 비활성 문서를 가리키는 링크를 유지한다.
      docs.push({
        breadcrumb: doc.breadcrumb,
        id: doc.id,
        status: 'disable',
        title,
      })
      continue
    }

    const fields = readFrontmatter(doc.frontmatter)
    for (const tag of fields.tags) {
      let taggedDocs = tags.get(tag)
      if (taggedDocs === undefined) {
        taggedDocs = []
        tags.set(tag, taggedDocs)
      }
      taggedDocs.push(doc.id)
    }

    docs.push({
      aliases: fields.aliases,
      breadcrumb: doc.breadcrumb,
      created: doc.created,
      excerpt: deriveExcerpt(doc.body),
      id: doc.id,
      status,
      tags: fields.tags,
      title,
      type: fields.type,
      updated: doc.updated,
    })
  }

  return {
    docs,
    tags: Object.fromEntries([...tags].toSorted(([a], [b]) => compareLocale(a, b))),
    tree: buildTree(docs.filter((doc) => doc.status !== 'disable')),
  }
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : undefined
}

function isStringArray(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false
  const entries: readonly unknown[] = value
  for (const entry of entries) {
    if (typeof entry !== 'string') return false
  }
  return true
}

function readFrontmatter(frontmatter: Frontmatter) {
  return {
    aliases: isStringArray(frontmatter.aliases) ? frontmatter.aliases : [],
    tags: isStringArray(frontmatter.tags) ? frontmatter.tags : [],
    type: readString(frontmatter.type),
  }
}

/** 폴더 트리 — 노드 키는 누적 경로(`company/반도체`), 문서는 **id 배열**. 최상위가 배열이다. */
function buildTree(activeDocs: readonly Pick<SummaryDoc, 'id' | 'title' | 'breadcrumb'>[]) {
  const idToTitle = new Map(activeDocs.map((doc) => [doc.id, doc.title]))
  const byTitle = (a: string, b: string) =>
    compareLocale(idToTitle.get(a) ?? '', idToTitle.get(b) ?? '')
  const byPath = (a: Pick<SummaryTreeNode, 'path'>, b: Pick<SummaryTreeNode, 'path'>) =>
    scriptRank(nodeName(a.path)) - scriptRank(nodeName(b.path)) || compareLocale(a.path, b.path)

  const root: TreeBuilderNode = { children: new Map(), docs: [], path: '' }
  let hasRootDocs = false

  for (const doc of activeDocs) {
    const folders = doc.breadcrumb.slice(0, -1) // 마지막은 문서 슬러그다
    if (folders.length === 0) {
      root.docs.push(doc.id)
      hasRootDocs = true
      continue
    }
    let node = root
    let accumulator = ''
    for (const part of folders) {
      accumulator = accumulator ? `${accumulator}/${part}` : part
      let child = node.children.get(part)
      if (child === undefined) {
        child = { children: new Map(), docs: [], path: accumulator }
        node.children.set(part, child)
      }
      node = child
    }
    node.docs.push(doc.id)
  }

  function toArray(node: TreeBuilderNode): SummaryTreeNode {
    return {
      children: node.children
        .values()
        .map((child) => toArray(child))
        .toArray()
        .toSorted(byPath),
      docs: node.docs.toSorted(byTitle),
      path: node.path,
    }
  }

  const top = root.children
    .values()
    .map((child) => toArray(child))
    .toArray()
    .toSorted(byPath)
  return hasRootDocs ? [{ children: [], docs: root.docs.toSorted(byTitle), path: '' }, ...top] : top
}

/**
 * 본문 첫 문단 → **평문** 160자.
 *
 * `<`·`&` 는 평문 그대로 반환한다.
 * heading 라인은 건너뛴다(vault 문서는 `## 정의` 로 시작한다).
 */
function deriveExcerpt(body: string) {
  const block = []
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim()
    const isBreak = line === '' || /^#{1,6}\s/.test(line) || /^\[\^[^\]]+\]:/.test(line)
    if (block.length === 0) {
      if (isBreak) continue
      block.push(line)
      continue
    }
    if (isBreak) break
    block.push(line)
  }
  return stripMarkdown(block.join('\n')).slice(0, EXCERPT_MAX)
}

function linkDestinationEnd(text: string, start: number): number | undefined {
  let depth = 0
  const limit = Math.min(text.length, start + EXCERPT_LINK_PART_MAX + 1)
  for (let index = start; index < limit; index += 1) {
    const character = text.charAt(index)
    if (/\s/u.test(character)) return undefined
    if (character === '\\') {
      index += 1
      continue
    }
    if (character === '(') {
      depth += 1
      continue
    }
    if (character !== ')') continue
    if (depth === 0) return index
    depth -= 1
  }
  return undefined
}

/** 발췌용으로 링크 표시문과 목적지를 각각 최대 256자까지 본다. */
function stripLinkDestinations(text: string): string {
  const parts: string[] = []
  let cursor = 0
  // `[` 앞의 `!` 나 `\` 는 그 문자가 이스케이프되지 않았을 때만(앞의 백슬래시가 짝수) 링크를 막는다.
  for (const { index } of text.matchAll(/(?<!(?<!\\)(?:\\\\)*[!\\])\[/gu)) {
    if (index < cursor) continue
    const prefix = text.slice(index, index + EXCERPT_LINK_PART_MAX + 3)
    const match = /^\[((?:[^\\[\]\r\n]|\\[^\r\n])+)\]\(/u.exec(prefix)
    const label = match?.[1]
    if (match === null || label === undefined) continue
    const end = linkDestinationEnd(text, index + match[0].length)
    if (end === undefined) continue
    parts.push(text.slice(cursor, index), label.replaceAll(/\\([\\[\]|])/gu, '$1'))
    cursor = end + 1
  }
  parts.push(text.slice(cursor))
  return parts.join('')
}

/** 마크다운 마커 제거 — 불릿 · 링크 목적지 · 각주 마커 · 강조 · 인라인 코드. */
function stripMarkdown(text: string) {
  return stripLinkDestinations(text.replaceAll(/^[-*]\s+/gm, ''))
    .replaceAll(/\[\^[^\]]+\]/g, '')
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/\*([^*]+)\*/g, '$1')
    .replaceAll(/`([^`]+)`/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim()
}
