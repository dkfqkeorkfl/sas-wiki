import path from 'node:path'

import { isDraft } from './draft.ts'
import {
  collectMarkdownFilesRecursive,
  derivePathAndBreadcrumb,
  parseMarkdownFile,
} from './parse.ts'

import type { Env } from './cliEnv.ts'
import type { ParsedMarkdown } from './parse.ts'

export interface HeadDocument extends ParsedMarkdown {
  breadcrumb: string[]
  relPath: string
}

export interface HeadDocumentSnapshot {
  parsedDocs: readonly HeadDocument[]
  strayDocPaths: Set<string>
}

export interface CollectedHeadDocuments extends HeadDocumentSnapshot {
  files: string[]
  parsedDocs: HeadDocument[]
}

export interface HeadDocExclusion {
  id: string | null
  message: string
  path: string
  reasonCode: string
}

export interface HeadDocRef {
  filePath: string
  id: string
}

export interface HeadDoc extends HeadDocRef {
  draft: boolean
}

export interface HeadDocState extends HeadDocumentSnapshot {
  draftExcludedDocs: HeadDocument[]
  excluded: readonly HeadDocExclusion[]
  headDocs: HeadDoc[]
  invalidDocs: HeadDocument[]
  invalidRefs: HeadDocRef[]
  visibleDocs: HeadDocument[]
}

/** 문서와 피드가 공유하는 현재 위키 루트. */
export const WIKI_PREFIX = 'wiki/'

/** 파일 수집과 원문 파싱. 작성 규칙과 ID 이력을 감사하지 않는다. */
export function collectHeadDocuments(vaultDir: string): CollectedHeadDocuments {
  const wikiDir = path.join(vaultDir, WIKI_PREFIX)
  const files = collectMarkdownFilesRecursive(wikiDir)
  const parsedDocs: HeadDocument[] = []
  const strayDocPaths = new Set<string>()
  for (const filePath of files) {
    let parsed: ParsedMarkdown | null
    try {
      parsed = parseMarkdownFile(filePath)
    } catch (error: unknown) {
      if (!(error instanceof Error)) throw error
      throw new Error(`${path.relative(vaultDir, filePath)}: PARSE ${error.message}`, {
        cause: error,
      })
    }
    if (!parsed) {
      strayDocPaths.add(path.relative(vaultDir, filePath).split(path.sep).join('/'))
      continue
    }
    const derived = derivePathAndBreadcrumb(filePath, wikiDir)
    parsedDocs.push({ ...parsed, breadcrumb: derived.breadcrumb, relPath: derived.path })
  }
  return { files, parsedDocs, strayDocPaths }
}

/** 제외 목록과 피드 해석이 공유하는 리포 상대 POSIX 경로. */
export function docPath(doc: Pick<HeadDocument, 'relPath'>, wikiPrefix = WIKI_PREFIX): string {
  return `${wikiPrefix}${doc.relPath}.md`.split(path.sep).join('/')
}

/** 이미 계산한 제외 데이터를 투영한다. 검사 정책은 호출하지 않는다. */
export function createHeadDocState(
  { parsedDocs, strayDocPaths }: HeadDocumentSnapshot,
  env: Env,
  excluded: readonly HeadDocExclusion[] = [],
): HeadDocState {
  const excludedPaths = new Set(excluded.map((entry) => entry.path))
  const invalidDocs = parsedDocs.filter((doc) => excludedPaths.has(docPath(doc)))
  const invalidSet = new Set(invalidDocs)
  const candidates = env === 'dev' ? parsedDocs : parsedDocs.filter((doc) => !isDraft(doc))
  const visibleDocs = candidates.filter((doc) => !invalidSet.has(doc))
  const draftExcludedDocs = env === 'dev' ? [] : parsedDocs.filter((doc) => isDraft(doc))
  const invalidRefs = invalidDocs
    .map((doc) => ({ filePath: docPath(doc), id: doc.frontmatter.id }))
    .filter((doc): doc is HeadDocRef => typeof doc.id === 'string')
  const headDocs = parsedDocs
    .filter((doc) => !invalidSet.has(doc))
    .flatMap((doc) => {
      const id = doc.frontmatter.id ?? doc.relPath
      return typeof id === 'string' ? [{ draft: isDraft(doc), filePath: docPath(doc), id }] : []
    })
  return {
    draftExcludedDocs,
    excluded,
    headDocs,
    invalidDocs,
    invalidRefs,
    parsedDocs,
    strayDocPaths,
    visibleDocs,
  }
}

export function loadHeadDocState(vaultDir: string, env: Env): HeadDocState {
  return createHeadDocState(collectHeadDocuments(vaultDir), env)
}
