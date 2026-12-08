// 산출물에서 빠진 피드는 문서 집행의 콘솔에만 보고한다.
//
// 문서 id 를 하나도 읽지 못한 `feed:` 커밋은 피드 산출물에서 빠진다. 문서 집행은 그 사실을 요약 줄의
//   `dropped=N` 과 상세 줄 `[wiki] dropped-feed: <12자리 sha> <제목>` 으로 알리되, 판정이 아니므로 테스트를
//   실패시키지 않는다. 진단은 콘솔에만 남고 feeds CLI stdout·`--out` 아티팩트·검사 리포트에는 들어가지 않는다.
//
// 한 드랍 사례에서 네 출력을 함께 본다. 실제 가드를 임시 프로젝트에서 돌리고, 가드가 import 하는 모듈은
//   저장소의 실제 파일을 재수출해 무결성 검사·리포트 쓰기까지 실제 코드로 실행한다. 가드는 자기 위치에서
//   저장소 루트를 유도하므로 임시 프로젝트 루트가 곧 vault 다. 같은 루트에 feeds CLI 를 실행해 stdout 과
//   아티팩트를 얻는다.
//
// 세 JSON 출력은 strict 스키마(`additionalProperties: false`)로 검증한다. 그래서 진단을 새 키로 덧붙이는
//   변화는 키 이름과 무관하게 실패하고, 기존 키에 실리는 경우는 정상 피드·집계의 정확한 값 비교가 잡는다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

import { repoRoot, withProbe } from '#harness/test-utils/vitestProbe'
import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import { parseObjectJson } from '#scripts/test-utils/payloadBuilders'
import { runFeedsCli } from '#scripts/test-utils/cursorVault'
import { commit, feedCommit, git } from '#scripts/test-utils/tmpGitVault'

import type { FeedsCliResult } from '#scripts/test-utils/cursorVault'
import type { ProbeContext } from '#harness/test-utils/vitestProbe'

const guard = 'harness/enforce/__tests__/wikiDocuments.guard.test.ts'
/** 가드가 import 하는 모듈. 임시 프로젝트에서 같은 별칭으로 풀리도록 실제 파일을 재수출한다. */
const guardModules = [
  'scripts/lib/git.ts',
  'scripts/lib/headState.ts',
  'scripts/lib/parse.ts',
  'harness/wiki-documents/documentIntegrity.ts',
  'harness/wiki-documents/documentReport.ts',
  'harness/wiki-documents/documentRules.ts',
]
const DOC_ID = '0193a000-0000-7000-8000-0000000000a1'
/** 문서 본문·제목 어디에도 없는 문자열이라, 출력에 있으면 드랍 진단이 새어 나온 것이다. */
const DROPPED_SUBJECT = '위키 밖에만 남긴 소식'
const KEPT_SUBJECT = '공개 문서 소식'
/** 남는 피드의 작성 시각. 피드 `ts` 는 Git 버전과 무관하게 UTC 를 `Z` 로 쓴다. */
const KEPT_DATE = '2026-01-02T03:04:05Z'

/** 가드 실행의 상한. `runVitest` 가 자식 Vitest 에 거는 시간과 같다. */
const GUARD_BUDGET_MS = 30_000
/** feeds CLI 한 번의 상한. 작은 임시 vault 라 실제로는 몇 초 안에 끝난다. */
const CLI_BUDGET_MS = 30_000
/** 임시 저장소 시딩과 파일 읽기의 여유. */
const SEED_BUDGET_MS = 20_000
/** 자식 실행이 모두 상한까지 걸려도 테스트 제한 안에서 원인을 담아 실패하도록 합으로 정한다. */
const TEST_TIMEOUT_MS = GUARD_BUDGET_MS + 2 * CLI_BUDGET_MS + SEED_BUDGET_MS

const feedsSchema = loadSchema(path.join(repoRoot, 'scripts/schema/feeds.schema.json'))
const reportSchema = loadSchema(
  path.join(repoRoot, 'scripts/schema/wiki-validation-report.schema.json'),
)

/** 저장소의 실제 모듈을 그대로 내보내는 소스. */
function reexportSource(file: string) {
  const href = pathToFileURL(path.join(repoRoot, file)).href
  return `export * from ${JSON.stringify(href)}\n`
}

function publicDoc(body: string) {
  return ['---', 'type: concept', 'status: active', `id: "${DOC_ID}"`, '---', '', body].join('\n')
}

/** 드랍 피드 1건과 남는 문서 피드 1건을 시딩한 임시 프로젝트. */
function seedDroppedFeedProject({ root, write, copy }: ProbeContext) {
  copy(guard)
  for (const file of guardModules) write(file, reexportSource(file))
  // 임시 프로젝트의 실행 파일은 이력에 넣지 않는다. 피드 해석과 커밋 규약 검사가 보는 이력은 문서뿐이다.
  write('.gitignore', '/*\n!/.gitignore\n!/wiki/\n!/notes/\n')
  git(root, ['init', '-q'])
  write('wiki/concept/공개.md', publicDoc('## 정의\n\n공개 문서.\n'))
  commit(root, 'chore: 공개 문서 작성')
  write('notes/기사.txt', '위키 밖 파일만 건드린다.\n')
  const dropped = feedCommit(root, { subject: DROPPED_SUBJECT })
  write('wiki/concept/공개.md', publicDoc('## 정의\n\n공개 문서 갱신.\n'))
  const kept = feedCommit(root, { date: KEPT_DATE, subject: KEPT_SUBJECT })
  return { droppedId: dropped.slice(0, 12), head: kept, keptId: kept.slice(0, 12) }
}

/** 자식 실행이 시간 초과·실행 오류 없이 0 으로 끝났는지 먼저 확인한다. 그 뒤에야 출력을 읽는다. */
function expectCompleted(run: FeedsCliResult, label: string) {
  expect(run.error, `${label} 실행 오류\n${String(run.stderr)}`).toBeUndefined()
  expect(run.signal, `${label} 신호 종료\n${String(run.stderr)}`).toBeNull()
  expect(run.status, `${label} 종료 상태\n${String(run.stderr)}`).toBe(0)
}

describe('빠진 피드의 보고 범위', () => {
  it(
    '콘솔에 요약과 상세 줄로만 보고하고, 테스트·CLI stdout·--out 아티팩트·검사 리포트에는 진단을 넣지 않는다',
    { timeout: TEST_TIMEOUT_MS },
    () => {
      withProbe((probe) => {
        const { root } = probe
        const seeded = seedDroppedFeedProject(probe)
        const subject = git(root, ['log', '-1', '--format=%s', seeded.droppedId])
        const leaks = [seeded.droppedId, DROPPED_SUBJECT, 'dropp']
        // 남는 피드는 드랍과 무관하게 응답에 그대로 실린다.
        const keptFeed = {
          body: '본문 문단이다.',
          docs: [{ id: DOC_ID }],
          id: seeded.keptId,
          importance: 'normal',
          keywords: [],
          title: KEPT_SUBJECT,
          ts: KEPT_DATE,
        }

        // 문서 집행: dev·prod 각각 성공하며, 드랍 수는 요약 줄에, 드랍 피드는 상세 줄에 보고한다.
        const enforcement = probe.run()
        expect(enforcement.status, enforcement.output).toBe(0)
        const lines = enforcement.output.split('\n')
        // 드랍 수는 dev·prod 요약 줄 두 곳에만 나오고, 그 요약 줄은 집계를 이 형태로 담는다.
        expect(enforcement.output.match(/ dropped=\d+/gu)).toEqual([' dropped=1', ' dropped=1'])
        expect(
          lines.filter((line) => line.startsWith('[wiki] docs=')),
          enforcement.output,
        ).toEqual([
          '[wiki] docs=1 feeds=1 dropped=1 warnings=0',
          '[wiki] docs=1 feeds=1 dropped=1 warnings=0',
        ])
        const detail = `[wiki] dropped-feed: ${seeded.droppedId} ${subject}`
        expect(
          lines.filter((line) => line.includes('dropped-feed:')),
          enforcement.output,
        ).toEqual([detail, detail])

        // 검사 리포트: 이번 실행의 리포트이며 집계는 문서 1건만 센다. 드랍 진단이 없다.
        for (const env of ['dev', 'prod'] as const) {
          const text = readFileSync(
            path.join(root, 'logs', `wiki-validation-report.${env}.json`),
            'utf8',
          )
          const report = parseObjectJson(text)
          expect(validateItem(report, reportSchema), env).toEqual([])
          expect(report, env).toMatchObject({
            env,
            excluded: [],
            sourceCommit: seeded.head,
            summary: { excluded: 0, included: 1, total: 1 },
          })
          for (const leak of leaks) expect(text, env).not.toContain(leak)
        }

        // feeds CLI stdout: 남는 피드만 싣고 드랍 진단이 없다.
        const live = runFeedsCli(root, { count: 200, timeoutMs: CLI_BUDGET_MS })
        expectCompleted(live, 'feeds CLI')
        const stdout = live.stdout ?? ''
        const payload = parseObjectJson(stdout)
        expect(validateItem(payload, feedsSchema), 'stdout').toEqual([])
        expect(payload).toMatchObject({ nextCursor: null, sourceCommit: seeded.head })
        expect(payload.items).toEqual([keptFeed])
        for (const leak of leaks) expect(stdout).not.toContain(leak)

        // --out 아티팩트: stdout 은 비고, 파일은 stdout 응답과 같다.
        const generated = runFeedsCli(root, {
          count: 200,
          out: 'cache/feeds.dev.json',
          timeoutMs: CLI_BUDGET_MS,
        })
        expectCompleted(generated, 'feeds CLI --out')
        expect(generated.stdout).toBe('')
        const artifactText = readFileSync(path.join(root, 'cache', 'feeds.dev.json'), 'utf8')
        const artifact = parseObjectJson(artifactText)
        expect(validateItem(artifact, feedsSchema), '--out 아티팩트').toEqual([])
        expect(artifact).toEqual(payload)
        for (const leak of leaks) expect(artifactText).not.toContain(leak)
      })
    },
  )
})
