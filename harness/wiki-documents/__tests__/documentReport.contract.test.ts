import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'
import { inspectVault } from '../documentIntegrity.ts'
import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import {
  assertError,
  assertObjectArray,
  parseObjectJson,
} from '#scripts/test-utils/payloadBuilders'
const REPORT_SCHEMA = fileURLToPath(
  new URL('../../../scripts/schema/wiki-validation-report.schema.json', import.meta.url),
)
const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const REL_A = 'company/삼성전자'
const STRAY_PATH = 'wiki/concept/메모장.md'
const DUP_REL = 'company/복제'
const DUP_PATH = 'wiki/company/복제.md'
const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})
describe('문서 검사 계약 회귀', () => {
  it(
    'PL11: prune 이 실제로 일어난 vault 에서 `prunedFeeds` 등이 **>0** 이고 스키마가 선언한다',
    { timeout: 300_000 },
    () => {
      // 진단 채널이다 — 사유는 아티팩트가 아니라 **리포트**가 받는다(D-C: 부정 정보를 발행물에 싣지 않는다).
      // 앵커: 전부 0 인 vault 로 통과하는 것을 배제하려고 **prune 이 실재하는** vault 를 만든다.
      const vault = initVault()
      tmps.push(vault)
      writeDoc(vault, REL_A, {
        body: '## 정의\n\n본문.\n',
        id: ID_A,
        title: '삼성전자',
        type: 'company',
      })
      // frontmatter 가 없는 `.md` — 문서 후보이되 문서가 아니다(stray). 이것을 가리키는 피드는
      //   id 를 읽을 수 없어(unresolved) 문서가 남지 않으므로 드랍된다 → prunedFeeds 가 실제로 올라간다.
      mkdirSync(path.join(vault, 'wiki', 'concept'), { recursive: true })
      writeFileSync(path.join(vault, STRAY_PATH), '그냥 메모다. frontmatter 가 없다.\n')
      commit(vault, 'chore: 문서 1건 + 메모 1건')
      writeFileSync(path.join(vault, STRAY_PATH), '메모를 고쳤다. 여전히 frontmatter 가 없다.\n')
      feedCommit(vault, {
        date: '2026-05-01T00:00:00Z',
        subject: '메모장 소식',
      })
      // 같은 id 를 쓴 복제 문서 — 두 문서가 함께 DUPLICATE_ID 로 제외된다. 이 문서를 가리킨 피드는
      //   생존하되(fail-open) 그 참조의 `{path, sha}` 가 리포트로 전달돼야 한다.
      writeDoc(vault, DUP_REL, { id: ID_A, title: '복제', type: 'company' })
      commit(vault, 'chore: 같은 id 의 복제 문서')
      writeDoc(vault, DUP_REL, {
        body: '## 정의\n\n복제본을 고쳤다.\n',
        id: ID_A,
        title: '복제',
        type: 'company',
      })
      const dupFeedSha = feedCommit(vault, {
        date: '2026-05-02T00:00:00Z',
        subject: '복제 문서 소식',
      })

      // PL11: 리포트는 **생성기 발행물에 포함되지 않고**
      //   문서 검사 경로로 이사한다. 그래서 생성 주체와 읽는 경로를 함께 옮긴다 —
      //   **prune 진단 3키 계약 자체는 그대로 유지한다**(그것이 이 케이스의 본체다).
      //   ★ 이 vault 는 frontmatter 없는 문서(NO_FRONTMATTER 제외)가 실재하므로 문서 검사가
      //     fail-loud 로 끊는다 — exit 는 0 이 아니다. **그래도 리포트는
      //     기록돼야 한다**: 진단 채널은 게이트가 통과할 때가 아니라 **막힐 때** 가장 필요하고, D5 가
      //     리포트 내용으로 지정한 것(무엇이 어떤 사유로 제외됐고 어떤 피드가 그것을 가리켰는가)이
      //     정확히 그 상황의 정보다. 그래서 exit code 를 단언하지 않고 **리포트 실재**를 앵커로 쓴다.
      const reportDir = mkdtempSync(path.join(tmpdir(), 'p5-report-'))
      tmps.push(reportDir)
      let failure: unknown
      try {
        inspectVault({ vault, env: 'dev', reportDir })
      } catch (error) {
        failure = error
      }
      expect(failure).toBeDefined()
      assertError(failure)

      // 앵커: 리포트 2형식이 **지정한 디렉토리에** 실제로 생겼다(읽기 실패로 뭉개지는 것을 배제).
      const reportJson = path.join(reportDir, 'wiki-validation-report.dev.json')
      expect(existsSync(reportJson), failure.message).toBe(true)
      expect(
        existsSync(path.join(reportDir, 'wiki-validation-report.dev.txt')),
        failure.message,
      ).toBe(true)
      const report = parseObjectJson(readFileSync(reportJson, 'utf8'))
      assertObjectArray(report.unresolvedPaths)

      // 메모장 피드 하나만 드랍된다(복제 문서 피드는 fail-open 으로 생존).
      expect(report.prunedFeeds).toBe(1)
      // id 를 읽지 못한 참조는 피드 드랍으로 드러나고 경로 목록에는 기록하지 않는다.
      expect(report.unresolvedPaths).toEqual([])
      // id 가 있는 제외 문서를 가리킨 참조는 좌표가 리포트까지 전달된다.
      expect(report.invalidExcludedRefs).toEqual([{ path: DUP_PATH, sha: dupFeedSha }])

      // 실제로 기록한 리포트를 스키마가 수용하고, 선언하지 않은 키는 거절한다. 스키마가 strict
      //   (`additionalProperties:false`)라 리포트와 스키마가 어긋나면 이 대조가 실패한다.
      const schema = loadSchema(REPORT_SCHEMA)
      expect(validateItem(report, schema, '$')).toEqual([])
      expect(validateItem({ ...report, extraKey: 'evil/forged' }, schema, '$')).not.toEqual([])
    },
  )
})
