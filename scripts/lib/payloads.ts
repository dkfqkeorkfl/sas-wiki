import type { Env } from './cliEnv.ts'

export interface ActiveDoc {
  aliases: string[]
  breadcrumb: string[]
  created: string | null
  excerpt: string
  id: string
  status: string | undefined
  tags: string[]
  title: string
  type: string | undefined
  updated: string | null
}

export interface DisableStub {
  breadcrumb: string[]
  id: string
  status: 'disable'
  title: string
}

export type SummaryDoc = ActiveDoc | DisableStub

export interface SummaryTreeNode {
  children: SummaryTreeNode[]
  docs: string[]
  path: string
}

export interface FeedDocRef {
  id: string
}

export interface FeedItem {
  body: string
  docs: FeedDocRef[]
  id: string
  importance: string
  keywords: string[]
  title: string
  ts: string
}

export interface FeedsPayload {
  generatedAt: string
  items: readonly FeedItem[]
  schemaVersion: number
  sourceCommit: string | null
}

export interface FeedsPagePayload extends FeedsPayload {
  nextCursor: string | null
}

export interface SummaryPayload {
  docs: Partial<SummaryDoc>[]
  env: Env
  generatedAt: string
  schemaVersion: number
  sourceCommit: string | null
  tags: Record<string, string[]>
  tree: readonly SummaryTreeNode[]
}

interface FeedsInput {
  generatedAt: string
  items: readonly FeedItem[]
  sourceCommit: string | null
}

interface FeedsPageInput {
  items: readonly FeedItem[]
  nextCursor: string | null
  sourceCommit: string | null
}

interface SummaryInput {
  docs: readonly SummaryDoc[]
  env: Env
  generatedAt: string
  sourceCommit: string | null
  tags: Record<string, string[]>
  tree: readonly SummaryTreeNode[]
}

// summary·feeds 페이로드 조립 — **wire 경계**다.
//
// 투영(projection)이 여기 있는 이유: 파생 단계의 레코드에 계약 밖 필드가 섞여 들어와도 summary
// 에는 계약 키만 실린다(스키마가 잡아주긴 하지만, 그건 사후 검출이다).

/**
 * 계약 버전(정수) — 발행 아티팩트와 wire 페이로드 전체를 덮는 공용 상수다.
 *
 * 소비자는 gitlink 원자 업데이트로 계약 변경을 함께 반영할 수 있다.
 * `cache/`·`logs/` 산출물은 배포되지 않고 빌드 1회로 재생성되며, 옛 산출물은 `env` 부재나 버전 불일치로
 * 읽기 경로에서 거부된다. 실배포·외부 소비자가 생기면 버전 정책을 다시 연다(D30).
 */
export const SCHEMA_VERSION = 1

/** summary active doc — 10키. */
const ACTIVE_DOC_KEYS = [
  'aliases',
  'breadcrumb',
  'created',
  'excerpt',
  'id',
  'status',
  'tags',
  'title',
  'type',
  'updated',
] as const satisfies readonly (keyof ActiveDoc)[]

/** disable 스텁 — 4키. 링크를 살려두는 최소 정보만. */
const DISABLE_STUB_KEYS = [
  'breadcrumb',
  'id',
  'status',
  'title',
] as const satisfies readonly (keyof DisableStub)[]

/**
 * feeds 봉투 — **wire 응답과 `cache/feeds.<env>.json` 아티팩트가 같은 함수를 쓴다**(층 ②).
 *
 * ★ feeds 는 실행 환경(`dev`·`prod`)을 모른다. 피드는 "어느 문서 id 에 대한 뉴스인가"만 알리고, draft
 *   문서를 화면에서 숨기는 일은 summary(`--env prod`)와 대조하는 소비자가 맡는다. 그래서 봉투에 `env` 가
 *   없다. `cache/feeds.<env>.json` 의 `<env>` 는 빌드 체인이 파일을 놓는 자리일 뿐이고 두 파일의
 *   내용은 같다. 환경을 가르는 판별축은 summary 의 `env` 와 `readArtifact` 의 대조가 맡는다.
 *
 * ★ 응답과 아티팩트는 같은 봉투를 쓴다. 억제는 `--ignore` 한 곳에서 걸리고 캐시 빌드도 그것을
 *   적용하므로 아티팩트도 억제 **후**다. 그래서 함수를 나눌 이유가 없다.
 *
 * ★ **`nextCursor` 는 여기 없다**(층 ①·③ 은 5키, 이 층은 4키). 커서는 「무엇을 담았는가」가 아니라
 * 「어디서 이어받는가」라 봉투가 아니라 **페이지 계산**의 산출이다. 페이지로 내보낼 때는 `buildFeedsPage` 가
 * 커서를 얹으며 `generatedAt` 도 거기서 계산한다.
 *
 * 담기는 항목은 **이미 걸러진** 것뿐이다(자르는 것은 호출부다 — 여기서 자르면 필터가 조용히 틀어진다).
 */
export function buildFeeds({ generatedAt, items, sourceCommit }: FeedsInput): FeedsPayload {
  return { generatedAt, items, schemaVersion: SCHEMA_VERSION, sourceCommit }
}

/**
 * feeds **페이지** 봉투 — 응답·`--out` 아티팩트·하네스 집행이 공유하는 5키 조립의 단일 자리다.
 *
 * `generatedAt` 을 입력으로 받지 않고 `items` 에서 직접 계산한다. 호출부가 억제 **전** 배열이나 다른 시각을
 * 넘겨 억제된 피드의 `ts` 가 새는 일을 타입으로 막기 위해서다(`latestItemTimestamp` 참조). 그래서 `items` 는
 * 호출부가 억제·자르기를 마친 **응답에 실릴 그대로**여야 한다. `nextCursor` 는 페이지 계산의 산출이라 호출부가 준다.
 */
export function buildFeedsPage({
  items,
  nextCursor,
  sourceCommit,
}: FeedsPageInput): FeedsPagePayload {
  return {
    ...buildFeeds({ generatedAt: latestItemTimestamp(items), items, sourceCommit }),
    nextCursor,
  }
}

/** 0건 페이지의 `generatedAt` 기준선 — 벽시계를 읽지 않는다(결정적 재빌드). */
const EPOCH = '1970-01-01T00:00:00.000Z'

/**
 * feeds `generatedAt` — 응답에 실린(억제 후) 항목 `ts` 의 최댓값. 항목이 없거나 시각으로 해석되는 `ts` 가
 * 하나도 없으면 epoch.
 *
 * 억제한 피드의 `ts` 는 응답 어디에도 남지 않는다(CWE-204 — 억제한 사실과 시각이 관측되면 안 된다).
 * 라이브 응답·`--out` 아티팩트·하네스 집행이 `buildFeedsPage` 를 거쳐 이 함수를 같이 쓴다.
 */
export function latestItemTimestamp(items: readonly FeedItem[]) {
  let latest = -Infinity
  for (const item of items) {
    const time = Date.parse(item.ts)
    if (!Number.isNaN(time) && time > latest) latest = time
  }
  // 유효한 시각이 하나도 없을 때만 기준선이다. epoch 는 최댓값 후보가 아니라서 그보다 이른 항목도 그대로 이긴다.
  return Number.isFinite(latest) ? new Date(latest).toISOString() : EPOCH
}

/**
 * `wiki_summary.json` — 화면 뼈대인 summary 발행 아티팩트.
 *
 * `generatedAt` 은 **주입**받는다 — 여기서 시계를 직접 읽으면 재빌드가 흔들린다(결정성 seam).
 *
 * 발행 환경(`env`)을 **여기서** 붙이는 이유: 생성기 쪽에서만 붙이면 이 함수는 6키를
 * 내는데 실제로 서빙되는 파일은 7키가 되어 **형태가 둘**이 된다. 그러면 이 함수를 계약 기준으로
 * 쓰는 소비자 테스트가 실제 계약과 다른 모양을 단언하게 된다. 파일 = stdout = 응답이 같은 7키다.
 *
 * 이 `env` 는 `readArtifact` 가 다른 환경의 파일을 거르는 판별축이다.
 */
export function buildSummary({
  docs,
  env,
  generatedAt,
  sourceCommit,
  tags,
  tree,
}: SummaryInput): SummaryPayload {
  return {
    docs: docs.map((doc) =>
      pick<Partial<ActiveDoc>, keyof ActiveDoc>(
        doc,
        doc.status === 'disable' ? DISABLE_STUB_KEYS : ACTIVE_DOC_KEYS,
      ),
    ),
    env,
    generatedAt,
    schemaVersion: SCHEMA_VERSION,
    sourceCommit,
    tags,
    tree,
  }
}

/** 계약 키만 남긴다. 키 순서는 상수 배열이 정한다 → JSON 직렬화가 결정적이다. */
function pick<T, K extends keyof T>(source: T, keys: readonly K[]) {
  const out: Partial<Pick<T, K>> = {}
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  return out
}
