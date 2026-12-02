// 추적 파일 스캔 프리미티브 — 부재 가드(LS·PL) 공용.
//
// ★ **판정하지 않는다**. `expect` 가 없고 "위반인가" 도 묻지 않는다 — 사실만 캔다.
//   「레거시인가」의 판정 권위는 스펙 본문의 **예외 레지스트리 하나**에만 산다. 스캐너에 예외 술어를
//   흩뿌리면 판정이 두 곳에 살고, 그 순간 한쪽만 고쳐도 통과하는 구멍이 생긴다.
//
// 왜 이 형태인가 (부록 B 하드닝 체크리스트):
//   H5 — `rg` 는 ignore·hidden·binary·symlink 4종을 **조용히** 건너뛴다. 그 조용함이 부재 가드를
//        공허하게 만드는 주범이라, 여기서는 건너뛴 것을 `skipped` 에 **실어 돌려준다**.
//   H7 — 비-git 디렉토리·git 실패는 **throw** 다. 빈 배열로 접으면 gitleaks #1450
//        (_"scanning zero files, which succeeds trivially"_ → `no leaks found` + exit 0)이 된다.
//   D-H — 스캔 범위는 **git 이 아는 파일**(`ls-files` ∪ `ls-files --others --exclude-standard`)이다.
//        파일시스템 전역을 고르면 gitignore 된 `logs/coverage/lcov-report/**.html` 2건 때문에
//        **영구 red** 가 된다(실측 33 vs 35). `--exclude-standard` 가 그 경계를 그대로 지킨다 —
//        상세 근거는 `listTracked` 도크.
//
// vitest 기본 include 는 테스트 파일만 잡으므로 test-utils 모듈은 테스트로 수집되지 않는다.
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'

import ts from 'typescript'

export interface TrackedSkip {
  path: string
  why: string
}

export interface TrackedFiles {
  files: string[]
  skipped: TrackedSkip[]
}

export interface TrackedScanOptions {
  files: readonly string[]
  pattern: RegExp
  repoRoot: string
  stripComments?: boolean | undefined
}

export interface TrackedHit {
  line: number
  path: string
  text: string
}

export interface TrackedScanObservation {
  hits: TrackedHit[]
  scannedFiles: number
  scannedLines: number
}

interface ErrnoError {
  code?: string | undefined
}

function isErrnoError(error: unknown): error is ErrnoError {
  return (
    ((typeof error === 'object' && error !== null) || typeof error === 'function') &&
    (!('code' in error) || error.code === undefined || typeof error.code === 'string')
  )
}

/**
 * 9p 공유 마운트의 소유자 불일치로 git 이 _"detected dubious ownership"_ 로 죽는 것은 **이 스캔이
 * 겨냥한 실패가 아니다.** git 정식 env config(`GIT_CONFIG_COUNT`/`_KEY_n`/`_VALUE_n`)로 그 한 줄만
 * 되살린다 — `feedVisibility.visibility.test.ts` 의 `withSafeDirectory` 와 같은 조치를 **프로세스
 * 전역 변이 없이 자식 env 로만** 건다(전역 변이는 병렬 실행 중 다른 스펙과 경합한다).
 *
 * identity(`GIT_AUTHOR_*`)는 여전히 주입하지 않으므로 헤르메틱 규약은 깨지지 않는다.
 */
function gitEnv(root: string) {
  return {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: root,
  }
}

/** TS 어휘로 읽는 확장자. 나머지(`.md`·`.yml` 등)는 문자열 개념이 없는 텍스트다. */
const SCRIPT_FILE_RE = /\.[cm]?[jt]s$/u

/**
 * 줄 수를 **보존하며** 주석을 걷어낸다 — 주석 제거의 유일한 공용 입구다. 테스트마다 지역 스캐너를
 * 두지 않는다. 공용만 고치면 지역 사본이 사각지대로 남기 때문이다.
 *
 * 스크립트 파일은 TS 토큰으로 읽고, 그 밖의 텍스트는 확장자로 갈라 문자 스캐너로 읽는다. Tier T 가
 * 확장자를 가리지 않아 두 종류가 같은 호출로 들어온다.
 *
 * @param source 파일 내용
 * @param filePath 파일 경로 — 확장자로 어휘를 고른다
 * @returns 주석을 걷어낸 내용. 줄 주석은 지우고 블록 주석은 공백으로 덮으며 개행은 남긴다
 */
export function stripCodeComments(source: string, filePath: string): string {
  return SCRIPT_FILE_RE.test(filePath)
    ? stripScriptComments(source, filePath)
    : stripCStyleComments(source)
}

/**
 * TS 스캐너의 토큰으로 주석을 가른다. 문자열·템플릿·정규식 안의 주석 모양은 토큰 안에 있으므로
 * 주석으로 잡히지 않고, 템플릿 보간식 안의 진짜 주석은 주석으로 잡힌다.
 *
 * 줄 주석 뒤의 개행은 토큰 밖이라 그대로 남는다. 블록 주석은 개행만 남기고 공백으로 덮는다(H9).
 * 코드의 `://` 는 진짜 주석이므로 지운다. 문자열 안의 URL 은 토큰이 지킨다.
 */
function stripScriptComments(source: string, filePath: string) {
  const { regexStarts, templateStarts } = contextualTokenStarts(source, filePath)
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    source,
  )
  let out = ''
  let copiedTo = 0

  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    const start = scanner.getTokenStart()
    if (isSlash(kind) && regexStarts.has(start)) {
      scanner.reScanSlashToken()
    } else if (kind === ts.SyntaxKind.CloseBraceToken && templateStarts.has(start)) {
      scanner.reScanTemplateToken(false)
    } else if (kind === ts.SyntaxKind.SingleLineCommentTrivia) {
      out += source.slice(copiedTo, start)
      copiedTo = scanner.getTokenEnd()
    } else if (kind === ts.SyntaxKind.MultiLineCommentTrivia) {
      out += source.slice(copiedTo, start) + blankKeepingLines(scanner.getTokenText())
      copiedTo = scanner.getTokenEnd()
    }
  }
  return out + source.slice(copiedTo)
}

const isSlash = (kind: ts.SyntaxKind) =>
  kind === ts.SyntaxKind.SlashToken || kind === ts.SyntaxKind.SlashEqualsToken

const blankKeepingLines = (text: string) =>
  text
    .split('\n')
    .map((line) => ' '.repeat(line.length))
    .join('\n')

/**
 * 스캐너 혼자 못 가르는 토큰의 시작 위치를 파서에서 얻는다. `/` 가 정규식인지 나눗셈인지, `}` 가
 * 보간식의 끝인지 블록의 끝인지는 문맥으로만 갈리며, 그 문맥을 아는 것은 파서다. 직전 토큰으로
 * 추측하면 `if (ready) /'/u` 처럼 괄호 뒤의 정규식에서 다시 어긋난다.
 */
function contextualTokenStarts(source: string, filePath: string) {
  const sourceFile = ts.createSourceFile(filePath, source, {
    jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
    languageVersion: ts.ScriptTarget.Latest,
  })
  const regexStarts = new Set<number>()
  const templateStarts = new Set<number>()

  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      regexStarts.add(node.getStart(sourceFile))
    } else if (
      node.kind === ts.SyntaxKind.TemplateMiddle ||
      node.kind === ts.SyntaxKind.TemplateTail
    ) {
      templateStarts.add(node.getStart(sourceFile))
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return { regexStarts, templateStarts }
}

/**
 * 비스크립트 텍스트용 문자 스캐너다. 줄 수를 **보존하며** C 계열 주석을 걷어낸다 — 따옴표 상태를
 * 추적한다(정규식 치환이 아니다). 정규식 두 방(블록 먼저 → 줄 나중)을 순서대로 쏘면 두 맹점이 생긴다:
 *   ① 문자열·템플릿 리터럴 안의 `//`·`/*` 쌍도 주석으로 오인해 그 뒤 실제 코드를 지운다.
 *   ② 줄 주석 안에 우연히 `/*` 가 있으면(URL 등) 블록 주석 시작으로 오인해 다음 별표·슬래시까지 실제
 *      코드를 통째로 삼킨다 — 이 리포에서 같은 형태의 스캐너가 실제로 **16파일 773줄**을 이렇게
 *      놓쳤다.
 *
 * 그래서 이 스캐너는 **줄 주석을 블록 주석보다 먼저 판정**하고, 홑따옴표·겹따옴표·백틱 문자열
 * 안에서는 어떤 주석 판정도 하지 않는다(역슬래시 이스케이프 포함). 미종료 블록 주석은 EOF 까지
 * 소거한다(자바스크립트의 실제 동작과 같다).
 *
 * ★ 원본 정규식(`(^|[^:])\/\/.*$`)이 갖던 `://` 보호는 **그대로 승계**한다: 직전 문자가 `:` 면
 * `//` 를 줄 주석 시작으로 보지 않는다. 문자열 안의 URL 은 이제 따옴표 추적 자체가 지키지만, 이
 * 스캐너는 `.md`·`.yml` 처럼 문자열 개념이 없는 추적 파일에도 걸린다(`scanTierT` — Tier T 는
 * `!isProductionSource` 필터만 걸어 확장자를 가리지 않는다) — 그런 파일의 산문에 박힌
 * `https://…` 링크가 따옴표 밖에 있어도 이 보호가 계속 막아 준다.
 *
 * ★ **줄번호 보존**: 블록 주석을 통째로 들어내면 **줄번호가 밀린다.** 진단 메시지가 `경로:줄` 을
 * 담아야 하는 이 파일에서는 그 자체가 결함이라(H9), 블록 주석은 개행만 남기고 나머지는 공백으로
 * 덮는다 — 삭제가 아니라 **자리보전**이다.
 *
 * ★ 정규식 리터럴도 문자열처럼 다룬다(따옴표 아님) — 처음엔 안 다뤘다가 **자기 발등을 찍은 실측**으로
 *   추가했다: 이 파일 자신이 속한 배치를 검수하며 이 스캐너로 `scripts/__tests__/legacySweep.source-scan.test.ts` 를 스캔했더니,
 *   그 파일의 `/\bmessage: '/` 같은 정규식 리터럴 안의 홑따옴표를 "문자열 시작"으로 오인해 상태가
 *   어긋났고, 그 뒤로 등장하는 진짜 `//` 주석들이 더는 주석으로 인식되지 않아 주석 안의 레거시 접두사
 *   언급이 **거짓 위반으로 노출**됐다(5건 — 실제로는 전부 역사 서술 주석). 그래서 나눗셈과 정규식
 *   시작을 가르는 표준 휴리스틱(직전 유의미 토큰이 `(`·`,`·`=`·`return`·줄 시작 등 "값이 아직 안
 *   끝난 자리"면 정규식, 식별자·닫는 괄호·리터럴 뒤면 나눗셈)을 쓴다 — 완전한 JS 파서는 아니라 오판할
 *   수 있지만, 오판의 방향은 "정규식을 나눗셈으로 본다"(안전 — 그 뒤 문자를 평범하게 계속 스캔할
 *   뿐 상태가 깨지지 않는다)이지 그 반대가 아니다.
 * ★ 남는 한계(정직하게 적어 둔다): 위 휴리스틱은 렉서가 아니다. 스크립트 파일은 이 경로를 타지
 *   않으므로 코드 안의 ASI·중첩 템플릿 오판은 여기 해당하지 않고, 산문의 코드 조각에서만 남는다.
 *   좁아진 만큼은 호출부의 `scannedLines` 하한(LS0)이 방어한다.
 */
function consumeQuotedText(source: string, start: number) {
  const quote = source[start]
  let index = start + 1
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2
      continue
    }
    if (source[index] === quote) return index + 1
    index += 1
  }
  return index
}

function commentAt(source: string, index: number) {
  if (source[index] !== '/') return null
  const next = source[index + 1]
  if (next === '/' && source[index - 1] !== ':') {
    const newline = source.indexOf('\n', index)
    return { end: newline === -1 ? source.length : newline, text: '' }
  }
  if (next !== '*') return null
  const close = source.indexOf('*/', index + 2)
  const end = close === -1 ? source.length : close + 2
  return { end, text: blankKeepingLines(source.slice(index, end)) }
}

function stripCStyleComments(source: string) {
  let out = ''
  let index = 0
  while (index < source.length) {
    const char = source[index] ?? ''
    if (['"', "'", '`'].includes(char)) {
      const end = consumeQuotedText(source, index)
      out += source.slice(index, end)
      index = end
      continue
    }
    const comment = commentAt(source, index)
    if (comment !== null) {
      out += comment.text
      index = comment.end
      continue
    }
    if (char === '/' && precedesRegexLiteral(out)) {
      const end = consumeRegexLiteral(source, index)
      if (end !== null) {
        out += source.slice(index, end)
        index = end
        continue
      }
      // 닫는 '/' 를 같은 줄에서 못 찾았다 — 정규식이 아니라 나눗셈이었다. 안전한 기본 동작(아래
      //   fallthrough)으로 이 '/' 한 글자만 평범하게 통과시킨다.
    }
    out += char
    index += 1
  }
  return out
}

const REGEX_PRECEDING_PUNCTUATION = '([{,;:=!&|?+-*%^~<>'
const REGEX_PRECEDING_KEYWORD_RE =
  /(?:^|[^\w$])(?:return|typeof|instanceof|delete|void|throw|case|yield|await|in|of|new|else|do)$/u
const REGEX_KEYWORD_WINDOW = 'instanceof'.length + 1 // 가장 긴 키워드 + 그 앞의 경계 문자 한 글자

/**
 * 직전까지 방출된 코드(`out`)를 보고 다음 `/` 가 **정규식 리터럴의 시작일 가능성이 높은 자리**인지
 * 가른다(나눗셈 연산자와의 표준 휴리스틱 구분 — 완전한 파서 없이 실용적으로 가른다). 직전 유의미
 * 문자가 값을 "아직 안 끝낸" 토큰(여는 괄호·쉼표·대입·비교·논리 연산자 등)이거나 줄이 막 시작했거나
 * `return`/`typeof`/`case` 같은 정규식-선행 키워드로 끝나면 정규식으로 본다. 식별자·숫자·문자열·
 * `)`·`]`·`}` 뒤라면 나눗셈이다.
 */
function precedesRegexLiteral(out: string) {
  // `/` 마다 불리므로 `out` 전체를 훑으면 큰 파일에서 제곱 시간이 든다. 끝에서 필요한 만큼만 본다.
  let end = out.length // 같은 줄의 후행 공백만 건너뛴다 — 개행은 "줄 시작" 신호로 남긴다
  while (end > 0 && (out[end - 1] === ' ' || out[end - 1] === '\t')) end -= 1
  if (end === 0) return true // 파일 시작
  const last = out[end - 1] ?? ''
  return last === '\n' || REGEX_PRECEDING_PUNCTUATION.includes(last)
    ? true
    : REGEX_PRECEDING_KEYWORD_RE.test(out.slice(Math.max(0, end - REGEX_KEYWORD_WINDOW), end))
}

/**
 * 여는 `/`(`start`)부터 정규식 리터럴을 소비한다. 문자 클래스(`[...]`) 안의 `/` 는 종료 신호가
 * 아니고, 역슬래시 이스케이프는 다음 한 글자를 건너뛴다. 플래그(`gimsuy` 등)까지 소비한 뒤 인덱스를
 * 돌려준다. **같은 줄 안에서 닫는 `/` 를 못 찾으면 `null`**(정규식 리터럴은 여러 줄에 걸칠 수
 * 없다 — 이 경우 애초에 정규식이 아니었다는 뜻이므로 호출부가 나눗셈으로 되돌린다).
 */
function consumeRegexFlags(source: string, start: number) {
  let index = start
  while (index < source.length && /[a-zA-Z]/u.test(source[index] ?? '')) index += 1
  return index
}

function consumeRegexLiteral(source: string, start: number) {
  let index = start + 1
  let inClass = false
  while (index < source.length) {
    const char = source[index]
    if (char === '\n') return null
    if (char === '\\') {
      index += 2
      continue
    }
    if (char === '[') {
      inClass = true
      index += 1
      continue
    }
    if (char === ']') {
      inClass = false
      index += 1
      continue
    }
    if (char === '/' && !inClass) {
      return consumeRegexFlags(source, index + 1)
    }
    index += 1
  }
  return null
}

/** `git ls-files` 한 번. 실패는 삼키지 않는다(H7). */
function lsFiles(root: string, extraArgs: readonly string[]) {
  return execFileSync('git', ['-C', root, 'ls-files', '-z', ...extraArgs], {
    encoding: 'utf8',
    env: gitEnv(root),
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean)
}

/**
 * 인덱스에서 gitlink(서브모듈, mode 160000)인 경로. gitlink 는 다른 저장소의 커밋을 가리키는 1엔트리일 뿐
 * 이 저장소의 파일이 아니라 스캔 대상이 아니다 — 파일 종류를 파일시스템에서 추측하지 않고 인덱스의 mode 로
 * 구조적으로 가른다. `-s -z` 항목: `<mode> <sha> <stage>\t<경로>\0`.
 */
function lsGitlinks(root: string) {
  return new Set(
    lsFiles(root, ['-s'])
      .map((record) => /^(\d{6}) \S+ \d\t([\s\S]*)$/u.exec(record))
      .filter((match) => match?.[1] === '160000')
      .map((match) => {
        return match?.[2] ?? ''
      }),
  )
}

/**
 * **git 이 아는 파일 전수** — 추적(`ls-files`) ∪ 미추적-비무시(`--others --exclude-standard`).
 *
 * ★ 왜 `--others` 까지 넣나(추적 파일뿐 아니라 gitignore 되지 않은 미추적 파일도 검사한다):
 *   ① D-H 가 파일시스템 전역을 금지한 **이유**는 gitignore 된 `logs/coverage/lcov-report/**.html`
 *      2건이 영구 red 를 만들기 때문이다(실측 33 vs 35). `--exclude-standard` 는 `.gitignore` 를
 *      그대로 존중하므로 **그 이유는 완전히 충족**된다.
 *   ② 이 가드는 vitest 안에서만 돈다(git 훅은 문서 id·validate 만 보고, CI 는 이미 커밋된 트리를
 *      본다) — 로컬에서는 **아직 커밋되지 않은 새 파일**이 새 위반의 입구다. 추적본만 보면 가드가
 *      항상 한 커밋 늦게 깨어나고, 예외 레지스트리는 자기 자신(아직 미추적인 신규 가드 파일)을
 *      "죽은 예외" 로 오판한다.
 *   ③ 대신 감수하는 것: 워킹트리에 남은 **비무시 스크래치 파일**도 스캔된다. 그것이 red 를 내면
 *      그 파일은 곧 커밋될 후보이므로 red 가 정직하다(치우거나 예외로 등재하라는 신호다).
 *
 * NUL 구분은 **필수**다. 실측: 이 리포의 `wiki/` 에 한글 경로가 실재해 개행 파싱을 쓰면 git 이
 * `"wiki/company/..."` 형태로 따옴표 이스케이프한 문자열을 그대로 흘린다.
 *
 * @param repoRoot 리포 루트(절대·상대 무관 — 내부에서 resolve)
 * @returns `files` = 텍스트로 읽힌 것 · `skipped` = 읽지 못했거나 바이너리로 판정한 것.
 *   두 배열의 합집합이 엔트리 전수다(**조용히 버리는 것이 없다**). 단 gitlink(서브모듈)는 다른
 *   저장소의 내용이라 스캔 대상이 아니므로 어느 쪽에도 싣지 않는다.
 * @throws git 이 실패하면(비-git·권한·부재) 그대로 던진다 — 빈 배열로 접지 않는다(H7).
 */
export function listTracked(repoRoot: string): TrackedFiles {
  const root = path.resolve(repoRoot)
  const gitlinks = lsGitlinks(root)
  const allEntries = new Set([
    ...lsFiles(root, []),
    ...lsFiles(root, ['--others', '--exclude-standard']),
  ])
  const entries = [...allEntries.difference(gitlinks)]

  const files: string[] = []
  const skipped: TrackedSkip[] = []
  for (const rel of entries.toSorted()) {
    const full = path.join(root, rel)
    try {
      // `statSync` 는 심링크를 **따라가서** 그 타깃을 본다 — vault 밖을 가리키는 심링크가 그 타깃이
      //   마침 일반 파일이면 "일반 파일" 로 통과해 스캔에 들어오고, `skipped` 에는 남지 않는다.
      //   호출부(LS8)의 "스킵됐다" 주장과 실제가 어긋나는 지점이라 `lstatSync` 로 **엔트리 자신**을
      //   본다 — 심링크는 그 자체로 스킵 사유가 된다(타깃을 따라가 안전한지 판단하지 않는다. 상대적
      //   심링크든 vault 밖 절대경로 심링크든 전부 같은 사유로 배제해야 조용히 벗어나는 경로가 없다).
      const entryStat = lstatSync(full)
      if (entryStat.isSymbolicLink()) {
        skipped.push({ path: rel, why: 'symlink' })
        continue
      }
      // gitlink 는 위에서 mode 로 걸렀다 — 여기 남은 비-일반 파일(디렉터리·소켓 등)은 조용히 흘리지 않고 싣는다.
      if (!entryStat.isFile()) {
        skipped.push({ path: rel, why: 'not-a-regular-file' })
        continue
      }
      if (readFileSync(full).includes(0)) {
        skipped.push({ path: rel, why: 'binary' })
        continue
      }
      files.push(rel)
    } catch (error) {
      const code = isErrnoError(error) ? error.code : undefined
      skipped.push({ path: rel, why: `unreadable:${code ?? 'unknown'}` })
    }
  }
  return { files, skipped }
}

/**
 * 주어진 파일 목록에서 패턴에 걸리는 줄을 캔다. **예외를 적용하지 않는다**(판정 권위 하나).
 *
 * @param options.files `listTracked(...).files` 를 그대로 받는다(이미 읽기 가능·텍스트)
 * @param options.pattern 줄 단위 매치 패턴(전역 플래그는 제거하고 쓴다 — lastIndex 오염 방지)
 * @param options.repoRoot 리포 루트
 * @param options.stripComments true 면 주석을 걷어낸 뒤 매치한다(`stripCodeComments`)
 */
export function scanTracked({
  files,
  pattern,
  repoRoot,
  stripComments = false,
}: TrackedScanOptions): TrackedScanObservation {
  const root = path.resolve(repoRoot)
  const linePattern = new RegExp(pattern.source, pattern.flags.replace('g', ''))
  const hits = []
  let scannedFiles = 0
  let scannedLines = 0

  for (const rel of files) {
    const source = readFileSync(path.join(root, rel), 'utf8')
    const lines = (stripComments ? stripCodeComments(source, rel) : source).split('\n')
    scannedFiles += 1
    scannedLines += lines.length
    for (const [index, text] of lines.entries()) {
      if (linePattern.test(text)) hits.push({ line: index + 1, path: rel, text: text.trim() })
    }
  }

  return { hits, scannedFiles, scannedLines }
}
