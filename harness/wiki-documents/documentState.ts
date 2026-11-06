import path from 'node:path'

import { DOC_ID_FIELD, findDuplicateIds, isDocId, judgeDocId } from '../../scripts/lib/docId.ts'
import { isDraft } from '../../scripts/lib/draft.ts'
import { createHeadDocState, docPath, WIKI_PREFIX } from '../../scripts/lib/headState.ts'
import {
  anyMarkdown,
  collectDeletedDocEvents,
  readFrontmatterFieldChange,
  readIdAtDeletion,
} from '../../scripts/lib/git.ts'
import { loadSchema, validateItem } from '../../scripts/lib/schemaValidator.ts'

import type { Env } from '../../scripts/lib/cliEnv.ts'
import type { RunGitText } from '../../scripts/lib/git.ts'
import type {
  HeadDocExclusion,
  HeadDocState,
  HeadDocument,
  HeadDocumentSnapshot,
} from '../../scripts/lib/headState.ts'
import type { Frontmatter } from '../../scripts/lib/parse.ts'
import type { JsonSchemaValue } from '../../scripts/lib/schemaValidator.ts'

export const REASON_CODES = [
  'NO_FRONTMATTER',
  'MISSING_TYPE',
  'SCHEMA_VIOLATION',
  'DUPLICATE_PATH',
  'DUPLICATE_ID',
  'ID_TAMPERED',
  'DELETED_ID_REUSE',
] as const

export type ReasonCode = (typeof REASON_CODES)[number]

export interface JudgeDocument extends Pick<HeadDocument, 'relPath' | 'raw'> {
  frontmatter?: Frontmatter | null | undefined
}

export interface JudgeContext {
  runGit?: RunGitText | undefined
  strayPaths?: Iterable<string> | null | undefined
  wikiPrefix: string
  wikiSchema: JsonSchemaValue
}

interface GitJudgeContext extends JudgeContext {
  runGit: RunGitText
}

export interface DocumentIssue {
  message: string
  reasonCode: ReasonCode
}

export interface DocumentExclusion extends HeadDocExclusion {
  reasonCode: ReasonCode
}

export interface JudgedDocuments<Doc> {
  excluded: DocumentExclusion[]
  visible: Doc[]
}

export interface AuditOptions {
  runGit: RunGitText
  schemaDir: string
}

export function judgeDocs<Doc extends JudgeDocument>(
  parsedDocs: readonly Doc[] | null | undefined,
  ctx: JudgeContext,
): JudgedDocuments<Doc> {
  const wikiPrefix = ctx.wikiPrefix
  const wikiSchema = ctx.wikiSchema
  const issues = new Map<Doc, DocumentIssue>()

  const docs = parsedDocs ?? []
  checkDocumentSchemas(docs, issues, wikiPrefix, wikiSchema)
  checkDuplicatePaths(docs, issues)
  checkDuplicateDocIds(docs, issues, wikiPrefix)

  if (hasGitRunner(ctx)) {
    checkTamperedDocIds(docs, issues, wikiPrefix, ctx)
    checkDeletedDocIdReuse(docs, issues, wikiPrefix, ctx)
  }

  const excluded: DocumentExclusion[] = Array.from(ctx.strayPaths ?? [], (strayPath) => ({
    id: null,
    message: `frontmatter 가 없어 문서로 해석되지 않는 파일: ${strayPath}`,
    path: strayPath,
    reasonCode: 'NO_FRONTMATTER',
  }))
  for (const [doc, issue] of issues) {
    excluded.push({
      id: typeof doc.frontmatter?.id === 'string' ? doc.frontmatter.id : null,
      message: issue.message,
      path: docPath(doc, wikiPrefix),
      reasonCode: issue.reasonCode,
    })
  }
  excluded.sort((a, b) => a.path.localeCompare(b.path, 'ko'))

  const excludedDocs = new Set(issues.keys())
  return {
    excluded,
    visible: docs.filter((doc) => !excludedDocs.has(doc)),
  }
}

function checkDocumentSchemas<Doc extends JudgeDocument>(
  docs: readonly Doc[],
  issues: Map<Doc, DocumentIssue>,
  wikiPrefix: string,
  wikiSchema: JsonSchemaValue,
) {
  for (const doc of docs) {
    if (doc.frontmatter?.type === undefined) {
      setIssue(issues, doc, 'MISSING_TYPE', `type 필드가 없습니다: ${docPath(doc, wikiPrefix)}`)
      continue
    }

    const errors = validateItem(doc.frontmatter ?? {}, wikiSchema, docPath(doc, wikiPrefix))
    if ('created' in (doc.frontmatter ?? {}) || 'updated' in (doc.frontmatter ?? {})) {
      errors.push('created/updated는 frontmatter에서 제거되었습니다(git 히스토리 유도).')
    }
    if (errors.length > 0) {
      setIssue(issues, doc, 'SCHEMA_VIOLATION', errors.join('\n'))
    }
  }
}

function checkDuplicatePaths<Doc extends JudgeDocument>(
  docs: readonly Doc[],
  issues: Map<Doc, DocumentIssue>,
) {
  const pathGroups = groupsBy(docs, (doc) => doc.relPath)
  for (const [relPath, group] of pathGroups) {
    if (group.length < 2) continue
    for (const doc of group) {
      setIssue(issues, doc, 'DUPLICATE_PATH', `중복 path 발견: ${relPath}`, {
        force: !issues.has(doc),
      })
    }
  }
}

function checkDuplicateDocIds<Doc extends JudgeDocument>(
  docs: readonly Doc[],
  issues: Map<Doc, DocumentIssue>,
  wikiPrefix: string,
) {
  const duplicateIds = findDuplicateIds(docs, (doc) => doc.frontmatter?.id)
  for (const [id, group] of duplicateIds) {
    // 무효 id 를 공유하는 그룹은 대표 하나만 SCHEMA_VIOLATION 을 유지하고 나머지를 DUPLICATE_ID 로
    // 낮춘다. 대표는 **입력 배열 위치가 아니라 docPath 정렬**로 고른다 — `index === 0` 이면 같은
    // 문서 집합을 순서만 바꿔 넣었을 때 어떤 문서가 대표가 되는지도 뒤바뀐다(순서 의존, 재현됨).
    const representative = isDocId(id)
      ? null
      : group.toSorted((a, b) =>
          docPath(a, wikiPrefix).localeCompare(docPath(b, wikiPrefix), 'ko'),
        )[0]
    for (const doc of group) {
      if (doc === representative) continue
      // MISSING_TYPE·DUPLICATE_PATH 는 사유 우선순위 표(DG9·DG8)에서 DUPLICATE_ID 보다 상위다 —
      // 대표가 아닌 문서라도 이미 그 상위 사유를 갖고 있으면 덮지 않는다(하위 사유가 상위를 이기면 안 된다).
      const priorReason = issues.get(doc)?.reasonCode
      if (priorReason === 'MISSING_TYPE' || priorReason === 'DUPLICATE_PATH') continue
      setIssue(issues, doc, 'DUPLICATE_ID', `중복 id 발견: ${id}`, { force: true })
    }
  }
}

function hasGitRunner(ctx: JudgeContext): ctx is GitJudgeContext {
  return typeof ctx.runGit === 'function'
}

function checkTamperedDocIds<Doc extends JudgeDocument>(
  docs: readonly Doc[],
  issues: Map<Doc, DocumentIssue>,
  wikiPrefix: string,
  ctx: GitJudgeContext,
) {
  for (const doc of docs) {
    if (issues.has(doc)) continue
    // 커밋 훅과 같은 판단(`judgeDocId`)이다. id 가 비었거나 형식이 틀린 경우(미등록·훼손)는 위
    //   스키마 검사가 이미 SCHEMA_VIOLATION 으로 걸렀으므로, 여기서 남는 판단은 정상·변경뿐이다.
    const [before, after] = readFrontmatterFieldChange(ctx.runGit, docPath(doc, wikiPrefix), {
      contents: doc.raw,
      pattern: DOC_ID_FIELD,
    })
    if (judgeDocId([before, after]) === 'changed') {
      setIssue(
        issues,
        doc,
        'ID_TAMPERED',
        `id 변경: 원래 id(${String(before)}) ≠ 현재 id(${String(after)})`,
      )
    }
  }
}

function collectLivePathById<Doc extends JudgeDocument>(
  docs: readonly Doc[],
  issues: Map<Doc, DocumentIssue>,
  wikiPrefix: string,
) {
  return new Map<string, string>(
    docs
      .filter((doc) => !issues.has(doc) && typeof doc.frontmatter?.id === 'string')
      .map((doc) => {
        const { frontmatter } = doc
        if (
          frontmatter === null ||
          frontmatter === undefined ||
          typeof frontmatter.id !== 'string'
        ) {
          throw new Error('현재 문서의 문자열 id가 없습니다.')
        }
        return [frontmatter.id, docPath(doc, wikiPrefix)]
      }),
  )
}

function checkDeletedDocIdReuse<Doc extends JudgeDocument>(
  docs: readonly Doc[],
  issues: Map<Doc, DocumentIssue>,
  wikiPrefix: string,
  ctx: GitJudgeContext,
) {
  const livePathById = collectLivePathById(docs, issues, wikiPrefix)
  const deletedEvents = collectDeletedDocEvents(ctx.runGit, { isDocPath: anyMarkdown })
  for (const event of deletedEvents) {
    const deletedId = readIdAtDeletion(ctx.runGit, event)
    if (deletedId === null || typeof deletedId !== 'string' || !livePathById.has(deletedId))
      continue
    const doc = docs.find((candidate) => candidate.frontmatter?.id === deletedId)
    if (doc && !issues.has(doc)) {
      setIssue(
        issues,
        doc,
        'DELETED_ID_REUSE',
        `삭제된 문서의 id 재사용: ${deletedId} ${event.path} -> ${String(livePathById.get(deletedId))}`,
      )
    }
  }
}

function setIssue<Doc>(
  issues: Map<Doc, DocumentIssue>,
  doc: Doc,
  reasonCode: ReasonCode,
  message: string,
  { force = false } = {},
) {
  if (!force && issues.has(doc)) return
  issues.set(doc, { message, reasonCode })
}

function groupsBy<Value, Key>(values: readonly Value[], getKey: (value: Value) => Key) {
  const out = new Map<Key, Value[]>()
  for (const value of values) {
    const key = getKey(value)
    if (!out.has(key)) out.set(key, [])
    const group = out.get(key)
    if (group === undefined) throw new Error('문서 그룹을 찾지 못했습니다.')
    group.push(value)
  }
  return out
}

/** 감사 결과를 공용 상태 투영에 전달한다. 파싱·가시성·피드 해석을 복제하지 않는다. */
export function auditHeadDocState(
  snapshot: HeadDocumentSnapshot,
  env: Env,
  { runGit, schemaDir }: AuditOptions,
): HeadDocState {
  const { parsedDocs, strayDocPaths } = snapshot
  const candidates = createHeadDocState(snapshot, env).visibleDocs
  const judged = judgeDocs(candidates, {
    runGit,
    strayPaths: strayDocPaths,
    wikiPrefix: WIKI_PREFIX,
    wikiSchema: loadSchema(path.join(schemaDir, 'wiki-doc.schema.json')),
  })
  const collisions =
    env === 'dev' ? new Map<string, HeadDocument[]>() : findDraftPublicIdCollisions(parsedDocs)
  const collisionPaths = new Set(
    collisions
      .values()
      .flatMap((docs) => docs)
      .map((doc) => docPath(doc)),
  )
  const collisionExcluded = collisions
    .entries()
    .flatMap(([id, docs]) =>
      docs.map<DocumentExclusion>((doc) => ({
        id,
        message: `중복 id 발견: ${id}`,
        path: docPath(doc),
        reasonCode: 'DUPLICATE_ID',
      })),
    )
    .toArray()
  const excluded = [
    ...judged.excluded.filter((entry) => !collisionPaths.has(entry.path)),
    ...collisionExcluded,
  ].toSorted((a, b) => a.path.localeCompare(b.path, 'ko'))
  return createHeadDocState(snapshot, env, excluded)
}

/** prod에서만 숨겨지는 draft가 공개 문서의 ID를 재사용하는 그룹. */
function findDraftPublicIdCollisions(parsedDocs: readonly HeadDocument[]) {
  return new Map(
    [...findDuplicateIds(parsedDocs, (doc) => doc.frontmatter.id)].filter(([, docs]) => {
      const flags = new Set(docs.map((doc) => isDraft(doc)))
      return flags.has(true) && flags.has(false)
    }),
  )
}
