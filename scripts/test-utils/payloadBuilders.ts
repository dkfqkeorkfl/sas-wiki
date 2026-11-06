// 3 페이로드 Test Data Builder — payloads·invariants·schema 테스트 공용 (tdd §4).
//
// DAMP 경계: 이 파일은 **정상(green) 픽스처만** 만든다. `expect` 를 넣지 않는다.
//   위반은 스펙 본문에서 **딱 한 곳만** 망가뜨린다 → 무엇이 틀렸는지가 테스트 본문에 보인다.
//   (vitest.config.ts는 scripts 아래의 .test.ts와 문서 guard 테스트를 수집하므로 이 파일은 제외된다.)
//
// 세계관(aWorld): active 2 · disable 1 · 피드 2(하나는 disable 문서를 가리킨다).
//   이 조합은 **불변식 8종을 전부 통과**한다 — 정상적인 disable 운영이 빌드를 죽이면 계약이 틀린 것이다.

import type {
  ActiveDoc,
  BodyDoc,
  BodyPayload,
  DisableStub,
  FeedItem,
  FeedsPagePayload,
  SummaryDoc,
  SummaryPayload,
  SummaryTreeNode,
} from '../lib/payloads.ts'
import type { GitBufferOptions, GitRunOptions, GitTextOptions, RunGit } from '../lib/git.ts'
import type { JsonSchema, JsonSchemaValue } from '../lib/schemaValidator.ts'

export function assertSchemaObject(
  value: JsonSchemaValue | undefined,
): asserts value is JsonSchema {
  if (value === undefined || typeof value === 'boolean') throw new Error('객체 스키마가 필요하다')
}

export function readSchemaDefinition(schema: JsonSchema, key: string): JsonSchema {
  const value = schema.definitions?.[key]
  assertSchemaObject(value)
  return value
}

export function readSchemaProperty(schema: JsonSchema, key: string): JsonSchema {
  const value = schema.properties?.[key]
  assertSchemaObject(value)
  return value
}

export function readSchemaRequired(schema: JsonSchema): readonly string[] {
  const { required } = schema
  if (required === undefined) throw new Error('필수 키 목록이 없다')
  return required
}

export function readSchemaProperties(schema: JsonSchema): Record<string, JsonSchemaValue> {
  const { properties } = schema
  if (properties === undefined) throw new Error('속성 목록이 없다')
  return properties
}

export function readFirst<T>(values: readonly T[]): T {
  const [value] = values
  if (value === undefined) throw new Error('첫 항목이 없다')
  return value
}

export interface DocRecordsObservation extends DocsObservation, Record<string, unknown> {
  docs: Record<string, unknown>[]
}

export function assertDocRecordsPayload(value: unknown): asserts value is DocRecordsObservation {
  assertDocsPayload(value)
  assertObjectArray(value.docs)
}

export interface ItemRecordsObservation extends ItemsObservation, Record<string, unknown> {
  items: Record<string, unknown>[]
}

export function assertItemRecordsPayload(value: unknown): asserts value is ItemRecordsObservation {
  assertItemsPayload(value)
  assertObjectArray(value.items)
}

export interface ErrorObservation {
  code?: unknown
  message?: unknown
}

export function parseDocRecordsJson(text: string): DocRecordsObservation {
  const value: unknown = JSON.parse(text)
  assertDocRecordsPayload(value)
  return value
}

export function parseItemRecordsJson(text: string): ItemRecordsObservation {
  const value: unknown = JSON.parse(text)
  assertItemRecordsPayload(value)
  return value
}

export function parseObjectJson(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text)
  assertObjectRecord(value)
  return value
}

export function isErrorObject(value: unknown): value is object & ErrorObservation {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

export function trackGitCalls(runGit: RunGit, calls: (readonly string[])[]): RunGit {
  function run(args: readonly string[], options?: GitTextOptions): string
  function run(args: readonly string[], options: GitBufferOptions): Buffer
  function run(args: readonly string[], options: GitRunOptions): string | Buffer
  function run(args: readonly string[], options: GitRunOptions = {}): string | Buffer {
    calls.push(args)
    return runGit(args, options)
  }
  return run
}

export function assertObjectRecord(value: unknown): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('객체 레코드가 필요하다')
  }
}

export function assertString(value: unknown): asserts value is string {
  if (typeof value !== 'string') throw new TypeError('문자열이 필요하다')
}

export function assertStringArray(value: unknown): asserts value is string[] {
  if (!Array.isArray(value) || value.some((entry: unknown) => !(typeof entry === 'string'))) {
    throw new Error('문자열 배열이 필요하다')
  }
}

export function assertObjectArray(value: unknown): asserts value is Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new TypeError('객체 배열이 필요하다')
  for (const entry of value) assertObjectRecord(entry)
}

export function assertError(value: unknown): asserts value is Error {
  if (!(value instanceof Error)) throw new Error('Error 인스턴스가 필요하다')
}

export interface DocsObservation {
  docs: unknown[]
}

export function assertDocsPayload(value: unknown): asserts value is DocsObservation {
  assertObjectRecord(value)
  if (!Array.isArray(value.docs)) throw new TypeError('문서 배열이 필요하다')
}

export interface ItemsObservation {
  items: unknown[]
}

export function assertItemsPayload(value: unknown): asserts value is ItemsObservation {
  assertObjectRecord(value)
  if (!Array.isArray(value.items)) throw new TypeError('항목 배열이 필요하다')
}

export interface FeedIdsObservation extends ItemsObservation, Record<string, unknown> {
  items: Pick<FeedItem, 'id'>[]
}

export function assertFeedIdsPayload(value: unknown): asserts value is FeedIdsObservation {
  assertItemsPayload(value)
  for (const item of value.items) {
    assertObjectRecord(item)
    assertString(item.id)
  }
}

export function assertActiveDoc(value: unknown): asserts value is ActiveDoc {
  assertObjectRecord(value)
  assertStringArray(value.aliases)
  assertStringArray(value.breadcrumb)
  assertStringArray(value.tags)
  if (
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.excerpt !== 'string' ||
    (value.created !== null && typeof value.created !== 'string') ||
    (value.updated !== null && typeof value.updated !== 'string') ||
    (value.status !== undefined && typeof value.status !== 'string') ||
    (value.type !== undefined && typeof value.type !== 'string') ||
    value.status === 'disable'
  ) {
    throw new Error('유효한 active 문서가 필요하다')
  }
}

export function assertSummaryDoc(value: unknown): asserts value is SummaryDoc {
  assertObjectRecord(value)
  assertStringArray(value.breadcrumb)
  if (typeof value.id !== 'string' || typeof value.title !== 'string') {
    throw new TypeError('유효한 summary 문서가 필요하다')
  }
  if (value.status !== 'disable') assertActiveDoc(value)
}

type KnownPatch<Patch> = {
  [
    Key in keyof Patch as string extends Key
      ? never
      : number extends Key
        ? never
        : symbol extends Key
          ? never
          : Key
  ]: Patch[Key]
}

type DefinitePatch<Patch> = {
  [
    Key in keyof KnownPatch<Patch> as object extends Pick<KnownPatch<Patch>, Key> ? never : Key
  ]: KnownPatch<Patch>[Key]
}

type DynamicPatch<Patch> = {
  [
    Key in keyof Patch as string extends Key
      ? Key
      : number extends Key
        ? Key
        : symbol extends Key
          ? Key
          : never
  ]: unknown
}

type PatchValue<Patch, Key extends PropertyKey> = Patch extends object
  ? Key extends keyof Patch
    ? Patch[Key]
    : never
  : never

type Patched<T, Patch> = {
  [Key in keyof T as Key extends keyof DefinitePatch<Patch> ? never : Key]:
    T[Key] | PatchValue<Patch, Key>
} & DefinitePatch<Patch> &
  Omit<KnownPatch<Patch>, keyof T> &
  DynamicPatch<Patch>

interface BuilderMethods<T extends object, Extras> {
  build: () => T
  with: <Patch extends object>(patch: Patch) => Builder<Patched<T, Patch>, Extras>
}

interface BuilderAssembly<T extends object> extends Record<string, unknown> {
  build: () => T
  with: (patch: object) => BuildableFixture
}

export type Builder<T extends object, Extras = never> = BuilderMethods<T, Extras> &
  ([Extras] extends [never]
    ? unknown
    : {
        [Key in keyof Extras]: Extras[Key] extends (
          value: never,
          ...args: infer Args
        ) => infer Result
          ? Result extends object
            ? (...args: Args) => Builder<Patched<T, Result>, Extras>
            : never
          : never
      })

type BuilderExtra<T extends object> = (value: T, ...args: never[]) => object

export interface BodyFixture extends Omit<BodyPayload, 'docs'> {
  docs: Record<string, unknown>
}

export interface FeedsFixture extends Omit<FeedsPagePayload, 'items'> {
  items: unknown[]
}

export interface SummaryFixture extends Omit<SummaryPayload, 'docs' | 'tags' | 'tree'> {
  docs: unknown[]
  tags: unknown
  tree: unknown
}

export interface FeedItemFixture extends Omit<FeedItem, 'docs'> {
  docs: unknown
}

export interface BodyBuilderExtras {
  withDoc: (value: BodyFixture, docPath: string, bodyDoc: object) => Pick<BodyFixture, 'docs'>
}

export interface FeedItemBuilderExtras {
  refs: (value: FeedItemFixture, docs: unknown) => Pick<FeedItemFixture, 'docs'>
}

export interface FeedsBuilderExtras {
  withItem: (value: FeedsPagePayload | FeedsFixture, item: object) => Pick<FeedsFixture, 'items'>
}

export interface SummaryBuilderExtras {
  withDoc: (value: SummaryFixture, doc: object) => Pick<SummaryFixture, 'docs'>
  withTags: (value: SummaryFixture, tags: unknown) => Pick<SummaryFixture, 'tags'>
  withTree: (value: SummaryFixture, tree: unknown) => Pick<SummaryFixture, 'tree'>
}

export interface WorldFixture {
  body: BodyPayload
  feeds: WorldFeeds
  summary: WorldSummary
}

interface WorldFeeds extends FeedsPagePayload {
  items: FeedItem[]
}

interface WorldSummary extends SummaryPayload {
  docs: SummaryDoc[]
  tree: SummaryTreeNode[]
}

function assertSummaryTree(value: unknown): asserts value is SummaryTreeNode[] {
  assertObjectArray(value)
  for (const node of value) {
    assertString(node.path)
    assertStringArray(node.docs)
    assertSummaryTree(node.children)
  }
}

function assertSummaryFixture(value: SummaryFixture): asserts value is WorldFixture['summary'] {
  for (const doc of value.docs) assertSummaryDoc(doc)
  assertObjectRecord(value.tags)
  for (const ids of Object.values(value.tags)) assertStringArray(ids)
  assertSummaryTree(value.tree)
}

export function assertFeedsFixture(value: FeedsFixture): asserts value is WorldFixture['feeds'] {
  assertObjectArray(value.items)
  for (const item of value.items) {
    for (const field of ['body', 'id', 'importance', 'title', 'ts']) assertString(item[field])
    assertStringArray(item.keywords)
    assertObjectArray(item.docs)
    for (const ref of item.docs) assertString(ref.id)
  }
}

function assertBodyFixture(value: BodyFixture): asserts value is BodyFixture & BodyPayload {
  for (const doc of Object.values(value.docs)) {
    assertObjectRecord(doc)
    assertString(doc.html)
    assertObjectRecord(doc.meta)
    assertObjectArray(doc.headings)
    for (const heading of doc.headings) {
      assertString(heading.anchor)
      assertString(heading.text)
      if (typeof heading.level !== 'number') throw new TypeError('제목 단계가 필요하다')
    }
    assertObjectArray(doc.sources)
    for (const source of doc.sources) {
      assertString(source.label)
      assertString(source.text)
    }
  }
}

/** disable 문서 D — concept/온디바이스-AI (4키 스텁). id = frontmatter 저작 UUIDv7. */
export const DOC_D = { id: '0192d000-0000-7000-8000-0000000000dd', path: 'concept/온디바이스-AI' }

/** active 문서 A — company/삼성전자. id = frontmatter 저작 UUIDv7. */
export const DOC_A = { id: '0192a000-0000-7000-8000-0000000000aa', path: 'company/삼성전자' }

/** active 문서 B — tech/HBM. id = frontmatter 저작 UUIDv7. */
export const DOC_B = { id: '0192b000-0000-7000-8000-0000000000bb', path: 'tech/HBM' }

export const GENERATED_AT = '2023-11-14T22:13:20.000Z'

/** 어디에도 없는 문서 id(유효 UUIDv7) — 불변식 1·3·4 의 위반 주입용 */
export const GHOST_ID = '0192f000-0000-7000-8000-0000000000ff'

/** 3 페이로드 공통 sourceCommit(40 hex) — 불변식 7 의 기준값. */
export const SOURCE_COMMIT = '9e0a3a0c8072f436503c5065ca4b4b863cd434fb'

const DEFAULT_BODY_DOC: BodyDoc = {
  headings: [{ anchor: 'hbm-사업', level: 2, text: 'HBM 사업' }],
  html: '<h2 id="hbm-사업">HBM 사업</h2>',
  meta: {},
  sources: [],
}

const DEFAULT_DOC: ActiveDoc = {
  aliases: [],
  breadcrumb: ['company', '삼성전자'],
  created: '2026-01-03T00:00:00Z',
  excerpt: '메모리·파운드리·완제품을 아우르는 종합 반도체 기업.',
  id: DOC_A.id,
  status: 'active',
  tags: ['반도체'],
  title: '삼성전자',
  type: 'company',
  updated: '2026-01-06T00:00:00Z',
}

const DEFAULT_FEED_ITEM: FeedItem = {
  body: '2026년 하반기 양산 목표를 제시했다.',
  docs: [{ id: DOC_A.id }],
  id: 'f1f1f1f1f1f1',
  importance: 'breaking',
  keywords: ['실적'],
  title: '삼성전자 HBM4 양산 로드맵 공개',
  ts: '2026-01-06T00:00:00Z',
}

const DEFAULT_STUB: DisableStub = {
  breadcrumb: ['concept', '온디바이스-AI'],
  id: DOC_D.id,
  status: 'disable',
  title: '온디바이스 AI',
}

/** wiki_body.json 봉투 — generatedAt 이 **없다**(§5.3). */
export function aBody(): Builder<BodyPayload, BodyBuilderExtras> {
  return builder<BodyPayload, BodyBuilderExtras>(
    { docs: {}, schemaVersion: 1, sourceCommit: SOURCE_COMMIT },
    {
      withDoc: (value, docPath, bodyDoc) => ({
        ...value,
        docs: { ...value.docs, [docPath]: unwrap(bodyDoc) },
      }),
    },
  )
}

/** body.docs[path] 값 — { html, headings, meta, sources } 4키. */
export function aBodyDoc(): Builder<BodyDoc> {
  return builder(DEFAULT_BODY_DOC)
}

/** disable 스텁 — 4키(id·breadcrumb·title·status). */
export function aDisableStub(): Builder<DisableStub> {
  return builder(DEFAULT_STUB)
}

/** active summary doc — 10키. */
export function aDoc(): Builder<ActiveDoc> {
  return builder(DEFAULT_DOC)
}

/** FeedItem — 정확히 7키. `.refs([{id}])` 로 문서 참조를 갈아끼운다. */
export function aFeedItem(): Builder<FeedItem, FeedItemBuilderExtras> {
  return builder<FeedItem, FeedItemBuilderExtras>(DEFAULT_FEED_ITEM, {
    refs: (value, docs) => ({ ...value, docs }),
  })
}

/** feeds 페이지 봉투 — v3 P2 부터 **6키**다(`env` · `nextCursor` 가산 · D22·D48). */
export function aFeeds(): Builder<FeedsPagePayload, FeedsBuilderExtras> {
  return builder<FeedsPagePayload, FeedsBuilderExtras>(
    {
      // v3 P2 · D22 — wire 응답과 아티팩트가 같은 형태이고, `env` 가 캐시 최소 검증의 유일한 판별축이다.
      env: 'dev',
      generatedAt: GENERATED_AT,
      items: [],
      // v3 P2 · D48 — `null` 은 「히스토리 끝」이며 required 6종에 포함된다.
      nextCursor: null,
      // v3 P1 · D29(§4.3 ②) — 계약 번호 리셋. 리터럴 유지는 규범 A 다.
      schemaVersion: 1,
      sourceCommit: SOURCE_COMMIT,
    },
    { withItem: (value, item) => ({ ...value, items: [...value.items, unwrap(item)] }) },
  )
}

/** wiki_summary.json 봉투 — env 를 포함한 7키다. */
export function aSummary(): Builder<SummaryPayload, SummaryBuilderExtras> {
  return builder<SummaryPayload, SummaryBuilderExtras>(
    {
      docs: [],
      env: 'dev',
      generatedAt: GENERATED_AT,
      schemaVersion: 1,
      sourceCommit: SOURCE_COMMIT,
      tags: {},
      tree: [],
    },
    {
      withDoc: (value, doc) => ({ ...value, docs: [...value.docs, unwrap(doc)] }),
      withTags: (value, tags) => ({ ...value, tags }),
      withTree: (value, tree) => ({ ...value, tree }),
    },
  )
}

/**
 * 불변식 8종을 **전부 통과**하는 정상 3 페이로드.
 *
 * 위반 픽스처는 이 결과를 받아 **한 곳만** 망가뜨린다(매 호출 새 객체 — 구조적 공유 없음).
 */
export function aWorld(): WorldFixture {
  const summary = aSummary()
    .withDoc(aDoc())
    .withDoc(
      aDoc().with({
        breadcrumb: ['tech', 'HBM'],
        id: DOC_B.id,
        tags: ['메모리'],
        title: 'HBM',
        type: 'concept',
      }),
    )
    .withDoc(aDisableStub())
    .withTree([
      { children: [], docs: [DOC_A.id], path: 'company' },
      { children: [], docs: [DOC_B.id], path: 'tech' },
    ])
    .withTags({ 메모리: [DOC_B.id], 반도체: [DOC_A.id] })
    .build()

  const feeds = aFeeds()
    .withItem(aFeedItem())
    .withItem(
      // disable 문서를 가리키는 피드 — **정상**이다(불변식 1 이 disable 을 포함한다).
      aFeedItem().with({
        docs: [{ id: DOC_D.id }],
        id: 'f2f2f2f2f2f2',
        title: '온디바이스 AI, 스마트폰 탑재 확대',
        ts: '2026-01-05T00:00:00Z',
      }),
    )
    .build()

  const body = aBody()
    .withDoc(DOC_A.path, aBodyDoc())
    .withDoc(
      DOC_B.path,
      aBodyDoc().with({
        headings: [{ anchor: '공급망', level: 2, text: '공급망' }],
        html: '<h2 id="공급망">공급망</h2>',
      }),
    )
    .build()

  assertSummaryFixture(summary)
  assertFeedsFixture(feeds)
  assertBodyFixture(body)
  return { body, feeds, summary }
}

function builder<T extends object>(value: T): Builder<T>
function builder<T extends object, Extras extends { [Key in keyof Extras]: BuilderExtra<never> }>(
  value: T,
  extras: Extras,
): Builder<T, Extras>
function builder<T extends object>(
  value: T,
  extras: Record<string, BuilderExtra<T>> = {},
): BuildableFixture {
  const api: BuilderAssembly<T> = {
    build: () => structuredClone(value),
    with: <Patch extends object>(patch: Patch) => builder({ ...value, ...patch }, extras),
  }
  for (const [name, function_] of Object.entries<BuilderExtra<T>>(extras)) {
    api[name] = (...args: never[]) => builder(function_(value, ...args), extras)
  }
  return api
}

interface BuildableFixture {
  build: () => unknown
}

function isBuildableFixture(candidate: object): candidate is BuildableFixture {
  return 'build' in candidate && typeof candidate.build === 'function'
}

function unwrap(candidate: object) {
  return isBuildableFixture(candidate) ? candidate.build() : structuredClone(candidate)
}
