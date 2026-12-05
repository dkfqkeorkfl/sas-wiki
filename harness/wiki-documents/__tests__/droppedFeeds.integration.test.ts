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
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

import { repoRoot, withProbe } from '#harness/test-utils/vitestProbe'
import { parseItemRecordsJson, parseObjectJson } from '#scripts/test-utils/payloadBuilders'
import { runFeedsCli } from '#scripts/test-utils/cursorVault'
import { commit, feedCommit, git } from '#scripts/test-utils/tmpGitVault'

const guard = 'harness/enforce/__tests__/wikiDocuments.guard.test.ts'
/** 가드가 import 하는 모듈. 임시 프로젝트에서 같은 별칭으로 풀리도록 실제 파일을 재수출한다. */
const guardModules = [
  'scripts/lib/git.ts',
  'scripts/lib/headState.ts',
  'scripts/lib/parse.ts',
  'harness/wiki-documents/documentIntegrity.ts',
  'harness/wiki-documents/documentRules.ts',
]
const DOC_ID = '0193a000-0000-7000-8000-0000000000a1'
/** 문서 본문·제목 어디에도 없는 문자열이라, 출력에 있으면 드랍 진단이 새어 나온 것이다. */
const DROPPED_SUBJECT = '위키 밖에만 남긴 소식'

/** 저장소의 실제 모듈을 그대로 내보내는 소스. */
function reexportSource(file: string) {
  const href = pathToFileURL(path.join(repoRoot, file)).href
  return `export * from ${JSON.stringify(href)}\n`
}

function publicDoc(body: string) {
  return ['---', 'type: concept', 'status: active', `id: "${DOC_ID}"`, '---', '', body].join('\n')
}

/** spawn 결과의 출력을 문자열로 모은다. 출력이 없으면 빈 문자열이다. */
function cliOutput({ status, stderr, stdout }: ReturnType<typeof runFeedsCli>) {
  return { status, stderr: stderr ?? '', stdout: stdout ?? '' }
}

/** 드랍 피드 1건과 남는 문서 피드 1건을 시딩하고, 가드·feeds CLI·리포트의 출력을 모은다. */
function runDroppedFeedCase() {
  return withProbe(({ root, write, copy, run }) => {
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
    const kept = feedCommit(root, { subject: '공개 문서 소식' })

    const enforcement = run()
    const stdout = cliOutput(runFeedsCli(root, { count: 200 }))
    const generated = cliOutput(runFeedsCli(root, { count: 200, out: 'cache/feeds.dev.json' }))
    return {
      artifact: readFileSync(path.join(root, 'cache', 'feeds.dev.json'), 'utf8'),
      dropped: {
        id: dropped.slice(0, 12),
        subject: git(root, ['log', '-1', '--format=%s', dropped]),
      },
      enforcement,
      generated,
      head: kept,
      keptId: kept.slice(0, 12),
      reports: (['dev', 'prod'] as const).map((env) => ({
        env,
        text: readFileSync(path.join(root, 'logs', `wiki-validation-report.${env}.json`), 'utf8'),
      })),
      stdout,
    }
  })
}

describe('빠진 피드의 보고 범위', () => {
  it(
    '콘솔에 요약과 상세 줄로만 보고하고, 테스트·CLI stdout·--out 아티팩트·검사 리포트에는 진단을 넣지 않는다',
    { timeout: 120_000 },
    () => {
      const result = runDroppedFeedCase()
      const { output, status } = result.enforcement
      const leaks = [result.dropped.id, DROPPED_SUBJECT, 'dropp']

      // 문서 집행: dev·prod 각각 성공하며 요약과 상세 줄 전문으로 보고한다.
      expect(status, output).toBe(0)
      expect(output.match(/ dropped=\d+/gu)).toEqual([' dropped=1', ' dropped=1'])
      const detail = `[wiki] dropped-feed: ${result.dropped.id} ${result.dropped.subject}`
      const detailLines = output.split('\n').filter((line) => line.includes('dropped-feed:'))
      expect(detailLines, output).toEqual([detail, detail])

      // feeds CLI stdout: 남는 피드만 싣고 드랍 진단이 없다.
      expect(result.stdout.status, result.stdout.stderr).toBe(0)
      expect(parseItemRecordsJson(result.stdout.stdout).items.map((item) => item.id)).toEqual([
        result.keptId,
      ])
      for (const leak of leaks) expect(result.stdout.stdout).not.toContain(leak)

      // --out 아티팩트: stdout 은 비고, 파일에도 드랍 진단이 없다.
      expect(result.generated.status, result.generated.stderr).toBe(0)
      expect(result.generated.stdout).toBe('')
      expect(parseItemRecordsJson(result.artifact).items.map((item) => item.id)).toEqual([
        result.keptId,
      ])
      for (const leak of leaks) expect(result.artifact).not.toContain(leak)

      // 검사 리포트: 이번 실행의 리포트이며 드랍 진단이 없다.
      for (const { env, text } of result.reports) {
        expect(parseObjectJson(text).sourceCommit, env).toBe(result.head)
        for (const leak of leaks) expect(text, env).not.toContain(leak)
      }
    },
  )
})
