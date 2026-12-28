// @vitest-environment node
//
// 비용 프로파일 · **런타임 로드 관측** · 얕은 티어 근절 (TR1~TR6)
//
// 조회 경로의 비용은 도구별로 관측한다. feeds 는 라이브 이력을 읽으므로 git 호출이 있어야 하고,
// wiki 는 지정 파일 하나를 읽으므로 git 호출이 없어야 한다. 전체 조회 경로에 0건을 요구하지 않는다.
//
// ★ 조회 도구의 git 계약은 분리되었다. `scripts/feeds.ts` 는 커서 기반 라이브 워크를 직접
//   수행하므로 `rev-parse`·`rev-list` 양성이 정답이지만, `scripts/wiki.ts` 는 절대경로로 지정된 마크다운
//   파일 하나만 파싱하므로 git 호출 0건이 정답이다. 양성 계약은 PU4, 0건 계약과 관측기
//   생존 대조는 PU5 케이스가 각각 지킨다.
//
// ★ "열지 않았다" 는 소스 구조가 아니라 **실행에서** 관측한다. 재생성 분기가
//   `await import()` 라서 소스의 정적 import 만 따지면 툴체인이 실제로 로드되는 상태를 놓친다
//   (CX-J′ 가 정확히 그 변이다). 정적 import 는 프로그램 시작 때 모두 로드되므로 실행 관측이 정적
//   간선까지 포함하고, `import type` 은 지워져 세지 않는다. 계측은 `NODE_V8_COVERAGE` 다.
//
// 비용·로드 관측이 필요한 실패 사례:
//   · TR1·TR2 — `feeds`·`wiki` 가 요청마다 vault 를 재파싱하면 비용이 커진다(실측: tmp vault
//     기준 git 9회 · 실 vault 20회 — M2·M3).
//   · TR3·TR5 — 두 CLI 가 `node_modules` 185+ · `scripts/lib/derive.ts`·
//     `scripts/lib/parseVault.ts` 를 **실행했다**(실측).
//   · TR4 — **pair**. 생성 경로는 반대 방향이다 — "아예 생성하지 못하는 구현" 배제.
//   · TR6 — 당시 프로덕션 소스에 남아 있던 세 심볼의 제거를 확인했다. 현재도 부재를 회귀로 지킨다.
//     소스 텍스트를 읽는 검사라 `servingCostProfile.invariant.source-scan.test.ts` 에 있다.
//
// 관측 층: 이 파일은 **자식 프로세스 계측**(git argv · V8 coverage url)뿐이다.
//   기능(무엇이 나오는가)은 FC·WK·DR 이 문다 — 구조 단언과 기능 단언을 한 케이스에 섞지 않는다.
//
// 자식 프로세스 기동과 마운트에서의 V8 계측 파일 읽기는 수 초씩 걸린다. `beforeAll`에서 얻은 관측을
// 각 테스트가 재사용하고, 계측 비용을 감안해 시간 상한을 둔다. 공개 제목 id 모듈의 직접 실행은
// 해당 테스트에서만 수행해 모듈을 불러오지 못한 실패가 그 테스트에 표시되게 한다.
import { strictEqual } from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { cleanup } from '../test-utils/tmpGitVault.ts'
import { runCliWithLoadLog, unexpectedNodeModuleUrls } from '../test-utils/runtimeLoad.ts'
import type { CliObservation } from '../test-utils/runtimeLoad.ts'
import { DRIFT_REL, seedControlVault } from '../test-utils/driftedVault.ts'
import { assertItemsPayload } from '../test-utils/payloadBuilders.ts'

/**
 * ★ PU4 — 조회는 라이브 커서 워크로 페이지를 구하므로 다음은 **반드시 내는**
 * git 동사 집합이다 — `rev-parse`(커서 3단 검증 ② · D10)와 `rev-list`(배치 워크 · D12).
 *
 * 정렬 리터럴이다(개수 단독 금지 → **정렬 집합 단언을 동반**한다). 「전량 동등」이 아니라
 * 「이 둘이 반드시 있다」인 이유: 워크는 문서 해석을 위해 `log`·`show` 도 내므로 전량을 리터럴로
 * 박으면 내부 구현 분해에 결속되어 깨지기 쉬운 가드가 된다.
 *
 * `scripts/wiki.ts` 는 이 집합의 소비처가 아니다. 같은 git shim 에서 `scripts/feeds.ts` 호출을 양성 대조로
 * 삼아, `scripts/wiki.ts` 의 0건이 관측기 사망이 아니라 실제 비용 계약임을 구분한다.
 */
const LIVE_WALK_VERBS = new Set(['rev-list', 'rev-parse'])

/** 로드 관측 좌표 — 경로 조각 리터럴. */
const DERIVE = '/lib/derive.ts'
const PARSE = '/lib/parse.ts'
const PARSE_VAULT = '/lib/parseVault.ts'
const GIT_WALK = '/lib/gitWalk.ts'
const GENERATOR = '/lib/generator.ts'
const FEED_CURSOR = '/lib/feedCursor.ts'
const FEED_DOC_IDS = '/lib/feedDocIds.ts'
const HEADING_IDS = '/lib/headingIds.ts'
const AJV = '/node_modules/ajv/dist/2020.js'

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

let argumentErrorSummary: CliObservation
let coldFeeds: CliObservation
let hitFeeds: CliObservation
let hitWiki: CliObservation
let summaryStdout: CliObservation
let warm: CliObservation
let warmFeeds: CliObservation

beforeAll(() => {
  // 워밍 vault — 드리프트 없는 대조 vault(문서 2건 + 피드 1건). 아티팩트를 먼저 발행해 둔다.
  //
  // ★ 워밍은 `--out` 으로 낸다. `--status` 는 지원하지 않는 플래그라
  //   그대로 두면 착륙 즉시 **이 파일 전체가 준비 단계에서 죽는다**(exit 2). `--out` 은 오늘도 있고
  //   착륙 뒤에도 남는 **양 시대 공통 통로**다(D2).
  // ★ `scripts/feeds.ts --out` 이 feeds 아티팩트 생산자다. summary 실행은 summary 파일만 만들고, 이 줄이
  //   같은 형태의 feeds 파일을 만든다. 준비 단계의 exit code 는 아래 조회 arm 의 앵커가 대신 문다.
  const control = seedControlVault()
  tmps.push(control.vault)
  const summaryOut = path.join(control.vault, 'cache', 'summary.dev.json')
  const feedsOut = path.join(control.vault, 'cache', 'feeds.dev.json')
  const ignorePath = path.join(control.vault, 'test-ignore.json')
  writeFileSync(ignorePath, '[]')
  warm = runCliWithLoadLog('summary.ts', ['--env', 'dev', '--out', summaryOut], {
    vault: control.vault,
  })
  warmFeeds = runCliWithLoadLog(
    'feeds.ts',
    ['--count=200', '--out', feedsOut, '--ignore', ignorePath],
    {
      vault: control.vault,
    },
  )
  // S4: `warmFeeds` 의 spawn 결과가 이전까지 어디서도 확인되지 않았다 — warm/cold arm 준비가
  //   조용히 무너져도(예: 생성기가 exit 0 이면서 아티팩트를 못 씀) 그것을 잡는 히트 케이스가 없었다
  //   (다른 vault·다른 CLI 를 호출하는 hitFeeds/coldFeeds 로는 이 준비 단계 실패가 전파되지 않는다).
  //   exit 0 과 아티팩트 실재를 함께 못박는다 — exit 0 인데 파일이 없으면 exit code 만으로는 못 잡는다.
  strictEqual(warmFeeds.exitCode, 0, warmFeeds.stderr)
  strictEqual(existsSync(feedsOut), true, 'warmFeeds 준비가 feeds 아티팩트를 만들지 않았다')

  // ★ §4.5-③ arm 갱신 — D15 로 `--count` 가 **필수**가 되므로 PU4 가 관측하는 이 arm 이 그것을 실어야
  //   한다. 안 실으면 C4 착륙 즉시 이 arm 이 exit 2(count 누락)가 되어 PU4 의 red 사유가 「조회가 git 을
  //   안 부른다」에서 「인자가 모자란다」로 조용히 바뀐다 — 종료코드뿐 아니라 실패 사유도 지켜야 한다.
  //   오늘은 `--count` 가 옵셔널이라 이 한 줄이 **현재 판정을 바꾸지 않는다**(피드 2건 < 5).
  hitFeeds = runCliWithLoadLog('feeds.ts', ['--count=5'], { vault: control.vault })
  // `scripts/wiki.ts` 는 `--file <절대경로>` 하나만 받는다. PU5·TR5′ 가 인자 오류가 아니라 정상
  // 실행의 git 호출·로드 프로파일을 물 수 있도록 실재하는 문서의 절대경로를 넘긴다.
  hitWiki = runCliWithLoadLog(
    'wiki.ts',
    ['--file', path.join(control.vault, 'wiki', `${DRIFT_REL}.md`)],
    { cwd: control.vault },
  )
  // 인자 오류로 일찍 끝나는 실행이다. `summary.ts` 정상 실행은 파생을 여는 것이 계약(PU3)이라,
  // 판정 경로가 툴체인을 물지 않는다는 계약은 이 실행에서만 관측할 수 있다.
  argumentErrorSummary = runCliWithLoadLog('summary.ts', ['--bogus'], { vault: control.vault })
  // 정상 summary 조회 — `--out` 없이 stdout 으로 응답을 낸다. 위 `warm` 은 산출물 쓰기 실행이라 소비자가
  // 요청마다 띄우는 stdout 실행의 로드 집합은 따로 관측한다.
  summaryStdout = runCliWithLoadLog('summary.ts', ['--env', 'dev'], { vault: control.vault })

  // `scripts/wiki.ts` 콜드 arm 을 제거해도 무감시가 되는 자식 계약은 없다. 아티팩트 부재 계약은 부모
  // `wiki.doc-serving.contract.test.ts` P-6 이 관측하고, 자식은 절대경로 문서만 파싱한다.
  // 콜드 arm — 발행 아티팩트가 없는 vault. `scripts/feeds.ts` 의 라이브 워크는 아티팩트에 의존하지
  // 않으므로, 히트 arm 과 같은 성공 경로를 사용한다.
  const cold = seedControlVault()
  tmps.push(cold.vault)
  coldFeeds = runCliWithLoadLog('feeds.ts', ['--count=5'], { vault: cold.vault })
}, 420_000)

const countUrls = (observation: CliObservation, fragment: string) =>
  observation.loadedUrls.filter((url) => url.includes(fragment)).length
const gitVerbs = (observation: CliObservation) =>
  observation.gitCalls.map((argv) => argv.filter((token) => !token.startsWith('-')).join(' '))

/**
 * git argv 의 **verb 위치**(첫 서브커맨드 토큰). `-c <key>=<value>` 글로벌 옵션이 verb 앞에 올 수
 * 있고 그 값 토큰(`core.quotepath=false` 등)은 대시로 시작하지 않으므로 "대시로 시작하지 않는 첫
 * 토큰"을 그대로 verb 로 삼으면 그 값을 verb 로 오인한다(`gitVerbs` 의 문자열 표현이 같은 이유로
 * 이 자리에 못 쓰인다 — 그 주석). `-c` 뒤 토큰은 항상 그 값이므로 함께 건너뛴다.
 */
function gitVerb(argv: readonly string[]) {
  let index = 0
  let verb: string | undefined
  while (index < argv.length) {
    const token = argv[index]
    if (token === undefined) throw new Error('git 인자 토큰이 필요하다')
    if (token === '-c') {
      index += 2
      continue
    }
    if (token.startsWith('-')) {
      index += 1
      continue
    }
    verb = token
    break
  }
  return verb
}

/**
 * 그 동사가 **verb 위치**에서 실제로 불린 횟수. `argv.includes(verb)` 는 그 문자열이 인자값·경로로
 * 위장돼 있어도(예: `git log --grep rev-list` — 'rev-list' 가 grep 패턴 값일 뿐 verb 가 아니다) 참이
 * 되므로 위치 무관 매칭은 위장에 취약하다 — verb 위치만 본다.
 */
const verbCount = (observation: CliObservation, verb: string) =>
  observation.gitCalls.filter((argv) => gitVerb(argv) === verb).length

describe('조회 경로 git 프로파일 (PU4: 조회는 **라이브 워크**다)', () => {
  it('PU4(구 TR1): `feeds.ts` 조회 실행이 `rev-parse`·`rev-list` 를 **각각 1회 이상** 낸다', () => {
    // ★★ 조회의 git 프로파일을 관측한다:
    //   「조회는 git 을 안 부른다」는 기대는 라이브 워크와 맞지 않는다. 조회는
    //    거짓이 된다"_. 해석 A 의 직접 귀결이다 — `scripts/feeds.ts` 의 조회 경로가 아티팩트 읽기에서
    //   커서 기반 git 워크로 **교체**된다(D10 3단 검증 + D12 배치 워크).
    //   빈 호출 목록(`hitFeeds.gitCalls === []`) 대신 git 동사의 집합과 횟수를 검사한다.
    //   **관측 대상 자체가 바뀐 것**이지 방어가 약해진 것이 아니다.
    //
    // ★ 앵커는 그대로 둔다(§4.1 변이 ⑤). 위험 실재 축 = `scripts/summary.ts` 실행이 같은 shim 에서 실제로
    //   `log`·`rev-list` 를 낸다 — 관측기(PATH shim)가 죽어 빈 배열인 상태를 배제한다.
    expect(warm.exitCode, warm.stderr).toBe(0)
    expect(warm.gitCalls.length).toBeGreaterThan(0)
    expect(verbCount(warm, 'rev-list')).toBeGreaterThan(0)
    expect(verbCount(warm, 'log')).toBeGreaterThan(0)

    expect(hitFeeds.exitCode, hitFeeds.stderr).toBe(0)
    // 앵커: 조회가 git 을 **한 번이라도** 부른다(0건이면 아래 집합 단언이 사유를 못 가른다).
    expect(
      hitFeeds.gitCalls.length,
      `git 호출 0건 (exit=${String(hitFeeds.exitCode)})`,
    ).toBeGreaterThan(0)

    // 개수 단독 금지: **정렬 verb 집합 동등**과 verb 별 개수 하한을 함께 문다.
    // ★ 이 단언이 **무는 방향과 안 무는 방향**을 정직하게 적어 둔다.
    //   · 문다(누락): 기대 동사 중 하나라도 verb 위치에서 나지 않으면 red 다. 위장에 속지 않는 것은
    //     `verbCount` 가 `argv.includes` 가 아니라 `gitVerb`(verb 위치)로 세기 때문이다 — 실측
    //     프로브에서 `git log --grep rev-list` 처럼 값 토큰에 동사 문자열만 끼워 넣은 호출이 예전
    //     구현을 통과했다.
    //   · 안 문다(잉여): 아래 `filter` 로 기대 집합 밖 동사는 버린다. **의도한 것**이다 — 라이브
    //     워크는 가용성 확인·문서 해석 계층에서도 git 을 부르므로 "이 동사들만 난다"는 참이 아니다.
    //     잉여 동사를 금지하고 싶으면 그것은 별도 축이어야 한다(여기서 뭉치면 둘 다 못 문다).
    //   그래서 `observedVerbs` 를 기대 배열에서 유도하지 않고 `hitFeeds.gitCalls` 에서 직접 뽑는다 —
    //   집계의 출처는 실측 데이터이고, 기대 집합은 **비교 상대**로만 쓰인다.
    const observedVerbs = [...new Set(hitFeeds.gitCalls.map((argv) => gitVerb(argv)))]
      .filter((verb) => verb !== undefined && LIVE_WALK_VERBS.has(verb))
      .toSorted((a, b) => {
        const left = String(a)
        const right = String(b)
        return left < right ? -1 : Number(left > right)
      })
    expect(observedVerbs, `관측된 git 호출: ${JSON.stringify(gitVerbs(hitFeeds))}`).toEqual(
      [...LIVE_WALK_VERBS].toSorted(),
    )
    expect(verbCount(hitFeeds, 'rev-parse')).toBeGreaterThanOrEqual(1)
    expect(verbCount(hitFeeds, 'rev-list')).toBeGreaterThanOrEqual(1)
  })

  // ★★ **「승계」가 아니라 「대체」다 — 이 문단을 지우면 다음 독자가 «방어가 약해졌다»고 읽는다.**
  //
  //    지키던 것 → 지키게 된 것: 「`scripts/wiki.ts` 가 문서 응답의 이력을 조달하려고
  //    `rev-parse`·`rev-list` 를 반드시 부른다」 → **「절대경로로 받은 마크다운 파일 하나만
  //    파싱하며 git 을 한 번도 부르지 않는다」**. 이력 조달과 문서 응답 조립은 소비자 층으로
  //    옮겨 갔으므로, 예전의 양성 단언을 삭제하지 않고 **0건 단언으로 반전**해 이관 성과를 문다.
  //    같은 PATH shim 에서 `scripts/feeds.ts` 가 git 을 실제로 부른다는 양성 대조를 두어, 빈 배열이
  //    관측기 사망이 아니라 `scripts/wiki.ts` 자체의 계약임을 구분한다.
  it('PU5(구 TR2): `wiki.ts` 히트 실행은 git 을 **한 번도 부르지 않는다** (🔴축 교체)', () => {
    // 앵커 ⓐ: 인자 계약 위반(exit 2)으로 죽은 것이 아니다 — 사유 뒤바뀜 방지.
    expect(hitWiki.exitCode, hitWiki.stderr).toBe(0)
    // 앵커 ⓑ: 같은 하네스의 PATH shim 이 `scripts/feeds.ts` 실행에서는 git 을 실제로 관측한다.
    expect(
      hitFeeds.gitCalls.length,
      `feeds git 호출 0건 (exit=${String(hitFeeds.exitCode)})`,
    ).toBeGreaterThan(0)

    expect(hitWiki.gitCalls).toHaveLength(0)
  })
})

describe('생성기 결속 0 — 런타임 로드 관측 (PU1)', () => {
  it('PU1: `feeds.ts`·`wiki.ts` 조회 실행이 `lib/generator.ts` 를 **로드하지 않는다**', () => {
    // ★★ **「승계」가 아니라 「대체」다 — 앵커 강도가 바뀌었음을 명시한다.**
    //
    //    지키던 것 → 지키게 된 것: 「`feeds.ts`·`wiki.ts` 모두가 `cliEnv.ts`·`feedDocIds.ts` 두 실재
    //    모듈을 담는다」 → **「`feeds.ts` 는 커서 워크(`feedCursor.ts`)와 문서 id 해석(`feedDocIds.ts`)
    //    두 앵커를 담고, `wiki.ts` 는 유일한 의존성 `parse.ts` 를 담는다」**(feeds 는 환경을 모르므로
    //    `cliEnv.ts` 를 더 이상 싣지 않는다). `wiki.ts` 의 비공허성 보증은 `parse.ts` 한 줄뿐이라 기존 강도로
    //    읽으면 안 된다. 이 양성 앵커가 빈 로드 로그와 생성기 부재를 구분한다.
    //
    // 앵커: 같은 관측기가 `feeds.ts --out` 실행에서는 생성기를 실제로 본다. 이 줄이 없으면 아래 두
    //   0건이 「안 열었다」인지 「좌표가 틀려 못 본다」인지 가를 수 없다.
    expect(countUrls(warmFeeds, GENERATOR)).toBeGreaterThan(0)
    // `--out` 생성 실행은 이력 워크(`gitWalk.ts`)만 연다. 문서 파생(`parseVault.ts`·`derive.ts`)은 로드하지 않는다.
    expect(countUrls(warmFeeds, GIT_WALK), 'feeds --out 이 이력 워크를 로드한다').toBeGreaterThan(0)
    expect(countUrls(warmFeeds, PARSE_VAULT), 'feeds --out 이 parseVault 를 로드한다').toBe(0)
    expect(countUrls(warmFeeds, DERIVE), 'feeds --out 이 derive 를 로드한다').toBe(0)

    expect(hitFeeds.exitCode, hitFeeds.stderr).toBe(0)
    expect(hitFeeds.loadedUrls.length, 'feeds.ts').toBeGreaterThan(0)
    expect(countUrls(hitFeeds, FEED_CURSOR), 'feeds.ts').toBeGreaterThan(0)
    expect(countUrls(hitFeeds, FEED_DOC_IDS), 'feeds.ts').toBeGreaterThan(0)
    expect(countUrls(hitFeeds, GENERATOR), 'feeds.ts 가 생성기를 로드한다').toBe(0)

    expect(hitWiki.exitCode, hitWiki.stderr).toBe(0)
    expect(hitWiki.loadedUrls.length, 'wiki.ts').toBeGreaterThan(0)
    expect(countUrls(hitWiki, PARSE), 'wiki.ts').toBeGreaterThan(0)
    expect(countUrls(hitWiki, GENERATOR), 'wiki.ts 가 생성기를 로드한다').toBe(0)
  })
})

describe('런타임 로드 관측 (TR3′·TR5′)', () => {
  it('억제 목록을 검증할 때만 Ajv를 로드한다', () => {
    expect(warmFeeds.exitCode, warmFeeds.stderr).toBe(0)
    expect(countUrls(warmFeeds, AJV)).toBeGreaterThan(0)

    for (const observation of [summaryStdout, hitFeeds, hitWiki]) {
      expect(observation.exitCode, observation.stderr).toBe(0)
      expect(observation.loadedUrls.length).toBeGreaterThan(0)
      expect(countUrls(observation, AJV)).toBe(0)
    }
  })

  // ★ 이 케이스는 **PU2** 를 겸한다 — 계약과 관측 기법은 같고, 검사하는 것은
  //   조회 실행이 **생성기를 아예 안 부른다**는 것이다.
  //   짝(PU3)의 대상이 `coldFeeds` → `scripts/summary.ts` 로 옮겨간 것이 이 절의 유일한 구조 변경이다.
  // 관측기 생존의 앵커는 생성 경로(`scripts/summary.ts` warm 실행)다. 그 실행이 `derive` 를 실제로
  //   여는 것은 PU3 이 독립 케이스로 관측하므로, 앵커가 「있다고 가정한 것」이 아니라 「짝으로
  //   보장된 것」이다. 조회 실행의 부재 단언은 이 앵커 위에 선다.
  it('TR3′(=PU2): `feeds.ts` 히트 실행이 파생·파싱 툴체인을 **실행하지 않는다**', () => {
    // ★ 앵커(CX-K 대응): 같은 하네스가 `scripts/summary.ts` 실행에서는 `scripts/lib/derive.ts` 를 **실제로
    //   관측한다**. 관측기가 항상 빈 집합을 내면 아래 부재 단언들은 장식이다.
    expect(warm.loadedUrls.length).toBeGreaterThan(0)
    expect(countUrls(warm, DERIVE)).toBeGreaterThan(0)

    expect(hitFeeds.loadedUrls.length).toBeGreaterThan(0)
    expect(countUrls(hitFeeds, DERIVE)).toBe(0)
    expect(countUrls(hitFeeds, PARSE_VAULT)).toBe(0)
    expect(hitFeeds.loadedUrls.filter((url) => url.includes('/node_modules/'))).toEqual([])
  })

  // ★★ **「승계」가 아니라 「대체」다 — 반전된 단언이 책임 이관의 성과를 직접 문다.**
  //
  //    지키던 것 → 지키게 된 것: 「`scripts/wiki.ts` 가 문서 이력을 조달하려고 `scripts/lib/gitWalk.ts` 를
  //    실제로 연다」 → **「지정된 마크다운을 `scripts/lib/parse.ts` 로 파싱할 뿐 `scripts/lib/gitWalk.ts` 를 열지
  //    않는다」**. 이력 조달과 5키 응답 조립은 소비자 층으로 옮겨 갔고, `scripts/wiki.ts` 자체는
  //    `{md, meta, status}` 3키를 만드는 단일 문서 파서가 되었다. 그러므로 `GIT_WALK > 0` 을
  //    삭제하는 것이 아니라 **`GIT_WALK === 0` 으로 반전**한다. `loadedUrls.length > 0` 은 로드
  //    관측기가 살아 있음을, `PARSE > 0` 은 「아무것도 안 열었다」가 아니라 「git-walk 만
  //    안 열었다」는 것을 각각 증명한다. `derive` 0건 계약도 그대로 유지한다.
  it('TR5′: `wiki.ts` 히트 실행은 `parse` 만 열고 `derive`·`gitWalk` 는 **안 연다** (🔴축 교체)', () => {
    // 앵커: 이 실행의 로드 관측이 살아 있다(빈 로그로 아래 0건이 참이 되는 것을 배제).
    expect(hitWiki.loadedUrls.length).toBeGreaterThan(0)

    // 양성 축: 지정된 단일 문서는 실제로 파싱한다.
    expect(countUrls(hitWiki, PARSE)).toBeGreaterThan(0)

    expect(countUrls(hitWiki, DERIVE)).toBe(0)
    expect(countUrls(hitWiki, GIT_WALK)).toBe(0)
  })

  // ★★ **「승계」가 아니라 「대체」다 — 소스 파싱 검사 IG1·IG6 을 이 케이스가 잇는다.**
  //
  //    지키던 것 → 지키게 된 것: 「`summary.ts` 의 정적 전이 폐쇄에 `derive`·`parseVault` 가 없다」 →
  //    **「인자 오류로 끝나는 실행이 두 모듈을 로드하지 않는다」**. 정적 import 는 `main()` 이 돌기
  //    전에 모두 로드되므로, 이 실행의 로드 집합은 `summary.ts` 의 정적 폐쇄를 그대로 담는다.
  //    `import type` 은 지워져 세지 않으므로 타입 간선은 이 검사의 대상이 아니다. 정상 실행은 PU3 이
  //    요구하는 대로 두 모듈을 열기 때문에, 이 단언의 대상은 인자 오류 실행뿐이다.
  it('IG1′·IG6′: `summary.ts` 인자 오류 실행은 `derive`·`parseVault` 를 **로드하지 않는다**', () => {
    // 앵커: 같은 관측기가 정상 실행에서는 두 모듈을 실제로 본다(독립 케이스 PU3 이 그 짝이다).
    expect(countUrls(warm, DERIVE)).toBeGreaterThan(0)
    expect(countUrls(warm, PARSE_VAULT)).toBeGreaterThan(0)

    // 앵커: 인자 검증까지 도달해 exit 2 로 끝났고, 이 실행의 로드 로그가 살아 있다.
    expect(argumentErrorSummary.exitCode, argumentErrorSummary.stderr).toBe(2)
    expect(argumentErrorSummary.loadedUrls.length).toBeGreaterThan(0)

    expect(countUrls(argumentErrorSummary, DERIVE)).toBe(0)
    expect(countUrls(argumentErrorSummary, PARSE_VAULT)).toBe(0)
  })
})

describe('짝 가드 — 생성 경로는 반대 방향이다 (PU3 · 🟩pair)', () => {
  it('PU3(구 TR4): `summary.ts` 실행은 `parseVault`·`derive` 를 **로드한다**', () => {
    // "아예 만들지 못하는 구현" 배제 + **동적 import 가 실제로 열린다는 증거**. PU2 와 정확히 반대
    //   방향이다 — 로드 부재만 검사하면 동적 import 자체가 고장 난 구현을 통과시킬 수 있다.
    //
    // ★ `coldFeeds` 의 아티팩트 부재 실행을 로드 관측의 짝으로 쓰면
    //   그 실행은 **throw** 해서 아무것도 로드하지 않는다 — 그러면 이 짝이 통째로 죽고, PU2 의
    //   "로드하지 않는다" 가 **관측기 사망과 구분 불가**가 된다. 항상 파싱하는 `scripts/summary.ts` 로 옮긴다.
    expect(countUrls(warm, PARSE_VAULT)).toBeGreaterThan(0)
    expect(countUrls(warm, DERIVE)).toBeGreaterThan(0)
  })
})

describe('캐시 부재 — 판정 주체가 갈린다 (PU6 이동 · PU6b)', () => {
  // ★★ **「승계」가 아니라 「이동」이다 — 계약이 약해진 것이 아니라 주체가 옮겨 갔다.**
  //
  //   이 자리가 지키던 「발행 아티팩트가 없으면 500으로 실패하고 진단에 「빌드」 어휘를
  //   남긴다」는 계약은 아티팩트를 읽는 소비자(부모 서버) 층으로 옮겨 갔다. `scripts/wiki.ts` 는
  //   절대경로로 받은 마크다운 파일만 파싱하여 아티팩트 부재를 판정할 수 없으므로, 기존
  //   PU6 케이스는 여기서 소멸하고 `wiki.doc-serving.contract.test.ts` 의 **P-6** 이 그 계약을 인수한다.
  it('PU6b: 아티팩트가 없어도 `feeds.ts` 는 라이브 워크로 exit 0 이고 파싱 가능한 JSON 을 낸다', () => {
    // 앵커: 아티팩트가 **있는** 실행도 exit 0 + 파싱 가능 JSON 이다(둘이 같은 계산 경로를 탄다).
    expect(hitFeeds.exitCode, hitFeeds.stderr).toBe(0)
    expect(() => {
      JSON.parse(hitFeeds.stdout)
    }).not.toThrow()

    expect(coldFeeds.exitCode, coldFeeds.stderr).toBe(0)
    expect(() => {
      JSON.parse(coldFeeds.stdout)
    }).not.toThrow()
    // ★ 앵커: 빈 페이지로 통과하는 것을 배제한다 — 대조 vault 에는 피드가 실재한다.
    const payload: unknown = JSON.parse(coldFeeds.stdout)
    assertItemsPayload(payload)
    expect(payload.items.length).toBeGreaterThan(0)
  })
})

// 공개 제목 id 모듈은 소비자·문서 검사기용이다. 조회·생성 CLI 가 이 모듈을 열면 제목 id 패키지가 요청마다
// 뜨는 프로세스에 들어와 기동 비용이 늘어난다. 모든 관찰자 실행(정상 stdout·`--out` 생성·인자 오류·
// 산출물 없는 조회)이 그 모듈을 로드하지 않고, 허용 목록 밖 서드파티 패키지도 로드하지 않아야 한다.
//
// 관찰자별 0건이 관측기 사망이 아님은 두 겹으로 가른다. 각 실행의 로드 로그가 비어 있지 않고, 같은
// 관측기가 그 모듈을 진입점으로 직접 실행하면 모듈과 그 패키지의 로드를 실제로 본다.
describe('공개 제목 id 모듈은 조회·생성 실행에서 로드되지 않는다', () => {
  const observers: [string, () => CliObservation, number][] = [
    ['summary stdout(--env dev)', () => summaryStdout, 0],
    ['summary --out', () => warm, 0],
    ['feeds --out', () => warmFeeds, 0],
    ['feeds 조회', () => hitFeeds, 0],
    ['feeds 조회(산출물 없음)', () => coldFeeds, 0],
    ['wiki 조회', () => hitWiki, 0],
    ['summary 인자 오류', () => argumentErrorSummary, 2],
  ]

  it.each(observers)(
    '%s 실행은 공개 제목 id 모듈과 허용 목록 밖 패키지를 로드하지 않는다',
    (_label, observe, exitCode) => {
      const observation = observe()
      // 앵커: 의도한 갈래로 끝났고 이 실행의 로드 로그가 살아 있다.
      expect(observation.exitCode, observation.stderr).toBe(exitCode)
      expect(observation.loadedUrls.length).toBeGreaterThan(0)

      expect(countUrls(observation, HEADING_IDS)).toBe(0)
      expect(unexpectedNodeModuleUrls(observation.loadedUrls)).toEqual([])
    },
  )

  it('같은 관측기는 공개 제목 id 모듈을 직접 실행하면 그 모듈과 허용 목록 밖 패키지의 로드를 본다', () => {
    const anchor = runCliWithLoadLog('lib/headingIds.ts', [])

    expect(anchor.exitCode, anchor.stderr).toBe(0)
    expect(countUrls(anchor, HEADING_IDS)).toBeGreaterThan(0)
    expect(unexpectedNodeModuleUrls(anchor.loadedUrls).length).toBeGreaterThan(0)
  }, 120_000)
})
