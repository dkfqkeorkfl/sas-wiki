import { getFileCommitDates } from './git.ts'
import {
  extractBlockIds,
  extractFootnoteDefs,
  extractHeadings,
  extractHeadingsWithLines,
  slugifyHeading,
} from './parse.ts'
import { renderMarkdownToHtml } from './render.ts'

import type { GitFileCommitDates, RunGitText } from './git.ts'
import type { HeadDocument } from './headState.ts'
import type { Frontmatter, HeadingWithLine } from './parse.ts'
import type { BodyRecord, SummaryDoc, SummaryTreeNode } from './payloads.ts'

interface DerivableDocument extends Pick<
  HeadDocument,
  'body' | 'breadcrumb' | 'frontmatter' | 'relPath'
> {
  filePath?: string | undefined
}

interface EnrichedDocument extends DerivableDocument {
  created: GitFileCommitDates['created']
  id: string
  updated: GitFileCommitDates['updated']
}

interface ResolvedDocument extends EnrichedDocument {
  blockIds: Set<string>
  headingsWithLines: HeadingWithLine[]
}

interface AnchorDocument {
  blockIds: ReadonlySet<string>
  headingsWithLines: readonly Pick<HeadingWithLine, 'anchor'>[]
}

interface TargetResolution {
  ambiguous: boolean
  candidates?: readonly string[] | undefined
  path: string | null | undefined
}

type TargetResolver = (targetRaw: string) => TargetResolution

interface TreeBuilderNode {
  children: Map<string, TreeBuilderNode>
  docs: string[]
  path: string
}

export interface DerivedVault {
  bodies: BodyRecord[]
  docs: SummaryDoc[]
  pathToDoc: Map<string, ResolvedDocument>
  resolveTargetPath: TargetResolver
  tags: Record<string, string[]>
  tree: SummaryTreeNode[]
}

/** excerpt 최대 길이(평문 기준). 초과하면 말줄임표 없이 자른다. */
const EXCERPT_MAX = 160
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

export function checkAnchorExists(
  pathToDoc: ReadonlyMap<string, AnchorDocument>,
  targetPath: string,
  anchorRaw: string | null | undefined,
): boolean {
  if (!anchorRaw) return true
  const targetDoc = pathToDoc.get(targetPath)
  if (!targetDoc) return false
  if (anchorRaw.startsWith('^')) return targetDoc.blockIds.has(anchorRaw.slice(1))
  return targetDoc.headingsWithLines.some((heading) => heading.anchor === slugifyHeading(anchorRaw))
}

/**
 * 파싱된 문서 → summary 파생물 + 본문 레코드.
 *
 * - `docs`   : summary 레코드. active = 10키 / **disable = 4키 스텁**(id·breadcrumb·title·status)
 * - `bodies` : 본문 레코드(active 만) — `buildBody` 입력
 * - `tree`   : `[{ path, docs: id[], children }]` — 루트 래퍼 없음. active 만
 * - `tags`   : `Record<tag, docId[]>` — active 만
 * - `pathToDoc` : **disable 포함**(위키링크 데드링크 방지)
 */
/**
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

  const pathToDoc = new Map<string, ResolvedDocument>()
  for (const doc of enriched) {
    const blockIdPath = doc.filePath === '' ? doc.relPath : (doc.filePath ?? doc.relPath)
    pathToDoc.set(doc.relPath, {
      ...doc,
      blockIds: extractBlockIds(doc.body, blockIdPath),
      headingsWithLines: extractHeadingsWithLines(doc.body),
    })
  }
  const resolveTargetPath = makeTargetResolver(pathToDoc)

  const bodies: BodyRecord[] = []
  const docs: SummaryDoc[] = []
  const tags = new Map<string, string[]>()

  for (const doc of enriched) {
    const status = readString(doc.frontmatter.status)
    const title = doc.relPath.split('/').at(-1) ?? ''
    if (status === 'disable') {
      // 스텁 4키 — 다른 문서가 [[폐업기업]] 으로 링크할 때 그 링크를 살려두기 위함.
      docs.push({
        breadcrumb: doc.breadcrumb,
        id: doc.id,
        status: 'disable',
        title,
      })
      continue
    }

    const resolver = makeWikilinkResolver(pathToDoc, resolveTargetPath, doc.relPath)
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

    bodies.push({
      breadcrumb: doc.breadcrumb,
      headings: extractHeadings(doc.body),
      html: renderMarkdownToHtml(doc.body, resolver),
      meta: fields.meta,
      sources: Object.entries(extractFootnoteDefs(doc.body)).map(([label, text]) => ({
        label,
        text,
      })),
      status,
    })
  }

  return {
    bodies,
    docs,
    pathToDoc,
    resolveTargetPath,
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

function isMetadata(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readFrontmatter(frontmatter: Frontmatter) {
  return {
    aliases: isStringArray(frontmatter.aliases) ? frontmatter.aliases : [],
    meta: isMetadata(frontmatter.meta) ? frontmatter.meta : {},
    tags: isStringArray(frontmatter.tags) ? frontmatter.tags : [],
    type: readString(frontmatter.type),
  }
}

function buildBasenameIndex(pathToDoc: ReadonlyMap<string, unknown>) {
  const basenameIndex = new Map<string, string[]>()
  for (const relPath of pathToDoc.keys()) {
    const base = relPath.split('/').pop() ?? ''
    let paths = basenameIndex.get(base)
    if (paths === undefined) {
      paths = []
      basenameIndex.set(base, paths)
    }
    paths.push(relPath)
  }
  return basenameIndex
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
 * HTML 이 아니다(`<`·`&` 를 이스케이프하지 않는다) — 소비 측이 텍스트 노드로 렌더한다.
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

function makeTargetResolver(pathToDoc: ReadonlyMap<string, unknown>) {
  const basenameIndex = buildBasenameIndex(pathToDoc)
  return (targetRaw: string) => {
    if (pathToDoc.has(targetRaw)) return { ambiguous: false, path: targetRaw }
    const candidates = basenameIndex.get(targetRaw) ?? []
    if (candidates.length === 1) return { ambiguous: false, path: candidates[0] }
    if (candidates.length > 1) return { ambiguous: true, candidates, path: null }
    return { ambiguous: false, path: null }
  }
}

/**
 * 위키링크 대상 해석기 — `(target, anchor) => { path, exists }`.
 *
 * 렌더 플러그인(scripts/lib/wikilinkPlugin.ts)이 이 결과로 `<a>` 계약(class·href·data-*·label)을 조립한다.
 * 대상 생략(`[[#anchor]]`)은 자기 문서로, 미해결·동명충돌은 `exists:false` 로 돌려준다(데드 class).
 * 동명충돌은 검증에서 계속 선차단하고, 미해결 문서·앵커는 `--deadlinks` 심각도에 따라 런타임에
 * 도달할 수 있다.
 */
function makeWikilinkResolver(
  pathToDoc: ReadonlyMap<string, unknown>,
  resolveTargetPath: TargetResolver,
  selfPath: string,
) {
  return (target: string | null | undefined) => {
    const targetRaw = target ? target.trim() : ''
    if (targetRaw === '') return { exists: pathToDoc.has(selfPath), path: selfPath }
    const resolved = resolveTargetPath(targetRaw)
    return resolved.path
      ? { exists: pathToDoc.has(resolved.path), path: resolved.path }
      : { exists: false, path: targetRaw }
  }
}

/** 마크다운 마커 제거 — 불릿 · 위키링크(표시 ?? 대상) · 각주 마커 · 강조 · 인라인 코드. */
function stripMarkdown(text: string) {
  // 닫는 구분자로 나눠 미종료 꼬리는 탐색하지 않는다. 각 절도 256자로 제한해 되추적 범위를 고정한다.
  const parts = text.replaceAll(/^[-*]\s+/gm, '').split(']]')
  return parts
    .map((part, index) =>
      index === parts.length - 1
        ? part
        : `${part}]]`.replaceAll(
            /\[\[([^\]|#]{1,256})?(?:#([^\]|]{1,256}))?(?:\|([^\]]{1,256}))?\]\]/g,
            (
              _: string,
              target: string | undefined,
              anchor: string | undefined,
              display: string | undefined,
            ) => {
              const text = [display, target, anchor].find((value) => value !== undefined)
              return (text ?? '').trim()
            },
          ),
    )
    .join('')
    .replaceAll(/\[\^[^\]]+\]/g, '')
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/\*([^*]+)\*/g, '$1')
    .replaceAll(/`([^`]+)`/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim()
}
