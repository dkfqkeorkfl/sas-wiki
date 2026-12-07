# Plan: P2 링크·제목 검사기 (`documentMarkdown.ts` · `documentLinks.ts` · mdast 파서 devDependency 4개)

## Summary

위키 본문의 제목·링크를 마크다운 AST 로 읽어 새 규칙(본문 h1·빈 id·중복 id 금지, 위키링크 잔존 금지, 내부 링크의 경로·앵커 존재, 외부 링크는 `http(s)` 만)을 판정하는 하네스 모듈 두 개를 `harness/wiki-documents/` 에 만든다. 파서(`mdast-util-from-markdown` + GFM)는 집행 전용 devDependency 4개로 정확 고정하고, 제목 id 는 Phase 1 의 공개 모듈 `headingIds.slug` 로 계산한다. 모듈은 합성 문서를 쓰는 하네스 자체 회귀(`harness-self`)로만 검증하며 **실제 위키 가드에는 연결하지 않는다**(연결은 문서 변환과 한 커밋인 Phase 3). 실제 위키는 기존 위키링크 가드로 계속 통과해야 한다.

## User Story

As a 이 저장소의 유지보수자,
I want 링크와 제목의 작성 규칙을 AST 기반 검사기가 판정하고 그 검사기가 합성 문서로 검증돼 있기를,
So that Phase 3 에서 위키링크를 표준 링크로 바꾸는 순간 새 규칙을 바로 집행에 연결할 수 있다.

## Problem → Solution

링크 검사는 정규식 위키링크(`extractWikilinks`)와 `derive.ts` 의 대상 해석에 묶여 있고 펜스·표·각주·Setext 를 구분하지 못한다 → 파서로 위치가 있는 제목·링크·금지 구문을 뽑는 `documentMarkdown.ts` 와, 가시 문서 색인과 목적지를 대조하는 `documentLinks.ts` 가 생기고, 두 모듈은 합성 문서의 정상·위반 입력으로 검증된다. 기존 모듈(`parse.ts`·`derive.ts`·`documentIntegrity.ts`)은 이 phase 에서 바뀌지 않는다.

## Metadata

- **Complexity**: Medium (신규 devDependency 4 · 신규 모듈 2 · 신규 테스트 3 내외, 기존 코드 변경 없음)
- **Source PRD**: `docs/prds/markdown-links/prd.md`
- **PRD Phase**: 2 — 링크·제목 검사기
- **Estimated Files**: 신규 모듈 2 + 신규 테스트 3 내외 + `package.json`·`pnpm-lock.yaml`

---

## UX Design

N/A — 내부 변경. 이 phase 는 어떤 응답(summary·feeds·wiki)도, 실제 위키 문서도, 집행 결과도 바꾸지 않는다.

---

## Mandatory Reading

| Priority | File                                                        | Lines                                    | Why                                                                                    |
| -------- | ----------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------- |
| P0       | `docs/prds/markdown-links/prd.md`                           | Phase 2 상세·Decisions Log·Open Q        | 범위·성공 신호·이 phase 에서 확정할 질문                                               |
| P0       | `docs/prds/markdown-links/contract.md`                      | §1 · §2 · §3 · §4 · AC6~AC8              | 링크 문법·경로/fragment 해석·제목 id·진단 8종                                          |
| P0       | `docs/prds/markdown-links/architecture.md`                  | 집행 문법 · 모듈과 공개 계약 · 검증 배치 | AST 사용법·모듈 책임·자체 회귀 배치·설치 경계                                          |
| P0       | `scripts/lib/headingIds.ts`                                 | 전체(31줄)                               | 제목 id 계산의 유일한 진입점(`slug`). 접미사 생성기는 쓰지 않는다                      |
| P0       | `harness/wiki-documents/documentRules.ts`                   | 3~20                                     | 기존 진단의 모양(`code`·`message`)과 순수 함수 시그니처                                |
| P0       | `scripts/lib/headState.ts`                                  | 12~~15 · 69~~71                          | `HeadDocument`(`relPath` 는 `wiki/`·`.md` 없는 경로)와 `docPath`                       |
| P0       | `scripts/lib/parse.ts`                                      | 10~16                                    | `ParsedMarkdown.body`·`bodyLineOffset`(원문 줄 = AST 줄 + 오프셋)                      |
| P1       | `harness/wiki-documents/documentIntegrity.ts`               | 175~260(`collectDeadlinks` 계열)         | Phase 3 에서 교체될 기존 데드링크 집행. 이 phase 는 건드리지 않고 연결 지점만 파악한다 |
| P1       | `harness/wiki-documents/__tests__/documentRules.test.ts`    | 1~30                                     | 하네스 자체 회귀의 테스트 모양(합성 입력 + `it.each`)                                  |
| P1       | `harness/enforce/filename-tokens.project.json`              | 전체                                     | 새 테스트 파일 이름의 대상·종류 토큰 허용 여부                                         |
| P1       | `vitest.config.strict-harness.ts`                           | 14~19                                    | 하네스 커버리지 하한(문장 96·분기 90·함수 98·줄 97) — 새 모듈에 적용된다               |
| P2       | `.claude/skills/sas-tdd-implement/references/lock-tests.md` | 판정·허용                                | 값 재기입(잠금) 회피 기준                                                              |

## External Documentation

| Topic              | Source                                                                                        | Key Takeaway                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 파서·확장 상태     | 상위 `research.md`(npm 레지스트리·각 GitHub 저장소 교차검증 기록)                             | 4개 모두 MIT·ESM·유지 중, archived·deprecated 아님. `from-markdown`·`to-string` 은 잠금 파일에 이미 있다     |
| `fromMarkdown` API | `syntax-tree/mdast-util-from-markdown` README, 설치 후 `index.d.ts`                           | `fromMarkdown(value, { extensions, mdastExtensions })`, 노드의 `position.start.line` 은 입력 기준 1부터      |
| GFM 확장 옵션      | `micromark/micromark-extension-gfm`·`syntax-tree/mdast-util-gfm` README, 설치 후 `index.d.ts` | `gfm({ singleTilde })` 와 `gfmFromMarkdown()`. 표·각주·취소선·맨 URL 자동 링크. 옵션 철자는 Task 1 에서 확정 |
| 링크 문법          | CommonMark 0.31.2 · GFM 명세                                                                  | `<…>` 목적지·괄호 균형·참조 정의·자동 링크의 해석                                                            |

---

## Patterns to Mirror

### 진단의 모양과 순수 함수

```ts
// SOURCE: harness/wiki-documents/documentRules.ts:8-11,17-20
export interface DocumentRuleIssue {
  code: string
  message: string
}

/** relativeFile은 wiki/ 기준 POSIX 경로다. 검사 실패는 파일을 고치지 않고 사유로 반환한다. */
export function inspectDocument(
  relativeFile: string,
  parsed: DocumentRuleInput | null | undefined,
): DocumentRuleIssue[] {
```

새 모듈도 파일 IO·Git 호출·전역 상태 없이 입력을 받아 진단 배열을 돌려준다. 기존 `DocumentRuleIssue` 코드(`FRONTMATTER`·`AUTHORED_TITLE`·`PATH`·`DATE`·`TYPE`·`AS_OF`·`AS_OF_NOTICE`)와 문서 제외 사유 코드(`INVALID_FRONTMATTER`·`DUPLICATE_ID`·`ID_TAMPERED`)와 이름이 겹치지 않는다.

### 문서 입력과 줄 번호

```ts
// SOURCE: scripts/lib/parse.ts:10-16
export interface ParsedMarkdown {
  body: string
  bodyLineOffset: number
  filePath: string
  frontmatter: Frontmatter
  raw: string
}
```

`body` 는 머리말을 뗀 본문이다. 진단 줄은 AST 줄에 `bodyLineOffset` 을 더한 원문 줄이다.

### 제목 id 계산

```ts
// SOURCE: scripts/lib/headingIds.ts:23-25
export function slug(text: string): string {
  return packageSlug(text)
}
```

검사기는 `#scripts/lib/headingIds` 의 `slug` 만 쓴다(접미사 없는 기본 id). `harness → scripts` import 는 허용 방향이다.

### 하네스 자체 회귀의 테스트 모양

```ts
// SOURCE: harness/wiki-documents/__tests__/documentRules.test.ts:1-12
import { describe, expect, it } from 'vitest'

import { inspectDocument } from '../documentRules.ts'

function doc(asOf = '2026-08-28', extra: Record<string, unknown> = {}) {
  return {
    frontmatter: { type: 'concept', meta: { asOf }, ...extra },
    body: `이 분석은 **${asOf} 기준**이다.\n\n## 개요\n\n본문.\n`,
  }
}
```

하네스 내부 import 는 `.ts` 확장자를 붙인 상대 경로, 제품 코드는 `#scripts/*` 별칭이다. 테스트 이름은 `대상.종류.test.ts`, 제목에 PRD 사례 ID(R·AC 번호)를 쓰지 않는다.

---

## Files to Change

### 의존성·모듈

| File                                         | Action | Justification                                                  |
| -------------------------------------------- | ------ | -------------------------------------------------------------- |
| `package.json`                               | UPDATE | `devDependencies` 에 4개 정확 고정(`pnpm add -D --save-exact`) |
| `pnpm-lock.yaml`                             | UPDATE | `pnpm add` 결과(직접 편집 금지)                                |
| `harness/wiki-documents/documentMarkdown.ts` | CREATE | 본문 파싱 → 제목·링크·위키링크 사실 추출, 제목·위키링크 진단   |
| `harness/wiki-documents/documentLinks.ts`    | CREATE | 가시 문서 색인과 목적지 해석, 링크 진단                        |

### 테스트

| File                                                                    | Action | Justification                                                                                                |
| ----------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| `harness/wiki-documents/__tests__/documentMarkdown.test.ts`             | CREATE | 제목·링크 추출, h1·빈 id·중복 id·위키링크 진단, 펜스·Setext·표·각주·줄 번호                                  |
| `harness/wiki-documents/__tests__/documentLinks.test.ts`                | CREATE | 목적지 해석 전수(경로·fragment·스킴·가시성·비활성), 링크 진단 4종                                            |
| `harness/wiki-documents/__tests__/documentMarkdown.source-scan.test.ts` | CREATE | 두 모듈이 파일 IO·Git 을 import 하지 않음, 제품 소스가 파서를 import 하지 않음(Task 1 결과로 필요 여부 확정) |

기존 파일은 수정하지 않는다. `documentRules.ts`·`documentIntegrity.ts`·`parse.ts`·`derive.ts` 도 그대로다.

## NOT Building

- 실제 위키 가드(`wikiDocuments.guard.test.ts`·`documentIntegrity.ts`)에 새 검사 연결, 위키링크 289건 변환, `derive.ts`·`parse.ts` 의 위키링크·블록 id·`checkAnchorExists` 삭제, excerpt 변경(Phase 3).
- README·작성 가이드·`docs/memory`·소비자 전달 문서(Phase 4).
- 진단을 `파일:줄 → 목적지 (사유)` 문자열로 만드는 출력기. 호출 지점이 생기는 Phase 3 에서 만든다(진단 객체는 이 phase 에서 완결).
- 아홉 번째 진단 코드. 이미지·HTML 링크·수동 id 는 `LINK_DESTINATION_INVALID` 로 흡수한다(결정 2).
- `unist-util-visit`·`@types/mdast` 등 파서 4개 외의 의존성(결정 3). 필요해지면 Task 1 결과로 기록하고 교차검증 뒤에만 더한다.
- 실제 위키 내용에 기대는 테스트. 위키 전수 확인은 일회성 조사(Task 6)이며 저장소에 남기지 않는다.
- 변환 사본의 R1 id 검사(변환기가 Phase 3 소유라 이 phase 에서 만들 수 없다). 대체 근거는 Task 6 의 실제 위키 제목 R1 id 전수 확인(h1·빈 id·중복 id 건수)이며, 변환 사본 검사는 Phase 3 로 넘긴다.
- push·PR, 이력 재작성(`--amend`·rebase·squash·force-push), 사용자 소유 보호 설정 파일(`harness/common-hooks/config/protectedPaths.json`)의 열람·수정·스테이징, 소비자(sas-webfront) 수정.

---

## Step-by-Step Tasks

### Task 1: 사전 조사 확정 (코드 변경 없음, 결과는 이 문서 `## Task 1 결과` 에 기록)

- **ACTION**: 설치 직후(Task 2 이후) 아래를 직접 확인한다. 달라진 점은 이 문서의 해당 Task 를 고친다.
- **조사 항목**:
  1. API 철자: `mdast-util-from-markdown`·`mdast-util-gfm`·`micromark-extension-gfm`·`mdast-util-to-string` 의 내보내기 이름과 옵션(`gfm({ singleTilde: false })`, `gfmFromMarkdown()`, `toString(node)`)을 설치된 `index.d.ts` 로 확정한다.
  2. 타입: `@types/mdast` 없이 `ReturnType<typeof fromMarkdown>`(= `Root`)에서 노드 유니온을 얻어 `type` 판별로 재귀할 수 있는지 `tsc` 로 확인한다. 안 되면 `@types/mdast`(이미 4.0.4 가 전이 설치됨)를 devDependency 로 더하는 안을 근거와 함께 기록하고 두 곳 이상 출처로 교차검증한 뒤 진행한다.
  3. 위치: `position.start.line` 이 `body` 기준 1부터인지, 표 셀·각주 정의·인용·목록 안 노드에도 위치가 있는지, Setext 제목이 `heading` depth 1·2 로 나오는지 합성 입력으로 본다.
  4. 목적지: `link.url` 이 이미 이스케이프·엔티티는 풀렸고 퍼센트 인코딩은 그대로인지, `<…>` 와 괄호 균형 경로(`a(b).md`)가 어떻게 나오는지, GFM 맨 URL(`www.`·이메일)이 `link` 노드(`http://www…`·`mailto:`)로 나오는지, `definition`·`linkReference`·`image`·`imageReference`·`html` 노드 모양을 본다.
  5. `toString(heading)` 기본 옵션이 인라인 코드·강조·링크·엔티티·이미지 alt 에서 내는 값(GitHub 렌더 제목과 같은지)을 합성 입력으로 확인한다.
  6. 새 devDependency 4개가 영향을 줄 수 있는 결속 가드: `knipSettings`(선언된 의존성 읽기)·`textRequirements`(package.json 형태)·`sasDevcManifest.guard`(공통 의존성 버전 범위)·`pnpmWorkspace`(`minimumReleaseAge`)·`gitHooks.contract`(의존성 단언). `minimumReleaseAge`(기본 1440분)가 4개와 그 전이 의존에 영향이 없음을 `pnpm add` 출력으로 확인한다.
  7. ESLint 가 제품 코드(`scripts/**`)의 devDependency import 를 막는지(`import-x/no-extraneous-dependencies` 등 활성 규칙)를 설정 해석으로 확인한다. 막고 있으면 `documentMarkdown.source-scan.test.ts` 의 「제품 소스가 파서를 import 하지 않음」 단언은 만들지 않는다(중복 장치).
  8. 새 테스트 파일 이름이 `harness/enforce` 의 이름 검사를 통과하는지(`source-scan`·`documentLinks`·`documentMarkdown` 토큰) 해당 enforce 테스트로 확인한다. 수정이 필요하고 보호로 막히면 `blocked-edit-fallback` 으로 사용자에게 적용을 넘긴다.
  9. `harness-self` 의 새 테스트가 `vitest.config.strict-harness.ts` 의 커버리지 측정 대상에 드는지, 신규 모듈이 `knip` 에서 테스트 import 만으로 사용으로 잡히는지(미사용 export 보고 여부)를 본다.
- **VALIDATE**: 각 항목(1~9)의 결과가 `## Task 1 결과` 에 한 줄씩 있다.

### Task 2: 의존성 추가 (환경 준비, 오케스트레이터)

- **ACTION**: `pnpm add -D --save-exact mdast-util-from-markdown@2.1.0 mdast-util-to-string@4.0.0 mdast-util-gfm@3.1.0 micromark-extension-gfm@3.0.0`. 네트워크가 필요하고 `package.json`·`pnpm-lock.yaml`·`node_modules` 가 바뀐다. RED 담당은 설치하지 않으므로 RED 전에 끝낸다.
- **GOTCHA**: `/workspace` 는 느린 마운트라 설치가 느리다. 설치 뒤 `pnpm install --offline --frozen-lockfile --ignore-scripts` 가 사본에서 통과해야 한다(모든 테스트 스크립트가 이 형태). `from-markdown`·`to-string` 은 잠금 파일에 이미 전이 의존으로 있으니 같은 버전이 직접 선언으로 승격되는지 확인한다. 락 파일은 직접 편집하지 않는다. `^`·`~` 범위가 들어가면 정확 고정으로 고친다.
- **VALIDATE**: `package.json` `devDependencies` 에 4개가 정확 버전으로 있고 `dependencies` 는 그대로다. `knip` 은 아직 모듈이 없으므로 이 시점에는 돌리지 않는다.

### Task 3: documentMarkdown — RED → GREEN

#### RED (`documentMarkdown.test.ts`)

- **ACTION**: 구현보다 먼저 실패하는 테스트를 합성 문서로 쓴다.
- **공개 표면(테스트가 고정하는 계약)**:

  ```ts
  type DocumentDiagnosticCode =
    | 'HEADING_H1'
    | 'HEADING_ID_EMPTY'
    | 'HEADING_ID_DUPLICATE'
    | 'WIKILINK_REMAINS'
    | 'LINK_DESTINATION_INVALID'
    | 'LINK_SCHEME_INVALID'
    | 'LINK_TARGET_MISSING'
    | 'LINK_ANCHOR_MISSING'

  interface DocumentDiagnostic {
    code: DocumentDiagnosticCode
    line: number // 원문 기준 1부터(AST 줄 + bodyLineOffset)
    message: string // 한국어 사유
    destination?: string // 링크 진단일 때 작성한 목적지
  }
  interface MarkdownHeading {
    depth: number
    text: string
    id: string
    line: number
  }
  interface MarkdownLink {
    kind: 'inline' | 'reference' | 'autolink' | 'image' | 'html'
    destination: string
    line: number
  }
  interface ParsedDocumentMarkdown {
    headings: MarkdownHeading[]
    links: MarkdownLink[]
    wikilinks: { line: number; raw: string }[]
  }

  parseDocumentMarkdown(body: string, bodyLineOffset?: number): ParsedDocumentMarkdown
  inspectDocumentMarkdown(parsed: ParsedDocumentMarkdown): DocumentDiagnostic[] // HEADING_* · WIKILINK_REMAINS
  ```

  (이름·필드는 구현이 근거 있게 바꿀 수 있으나 코드 8종의 철자와 「줄은 원문 기준」은 고정이다.)

- **테스트 케이스**(모두 합성 문서, 기대값은 리터럴):
  - 제목: h2~h6 의 `depth`·`text`·`id`·`line`. 인라인 코드·강조·링크·엔티티가 든 제목의 평문과 id. 펜스 코드 안 `# 주석`·들여쓰기 코드·표 셀·html 블록 안 `#` 은 제목이 아니다. 인용·목록 안 제목도 제목이다. 각주 정의 안 문단은 제목이 아니다.
  - `HEADING_H1`: ATX `# 제목`, Setext `제목\n====`(h1) 은 실패, Setext `---`(h2) 는 정상. 펜스 안 `# x` 는 정상.
  - `HEADING_ID_EMPTY`: `## ` 뒤가 비었거나 id 가 지워지는 문자뿐인 제목(`## ★`)은 실패. 정상 제목은 통과.
  - `HEADING_ID_DUPLICATE`: 같은 문서의 같은 기본 id 둘째부터 실패하고 메시지가 첫 위치 줄을 가리킨다. 접미사 `-1` 로 해소되는 중복도 실패(접미사로 통과시키지 않는다). h2 와 h3 의 같은 텍스트도 중복이다. id 가 다르면 통과.
  - `WIKILINK_REMAINS`: 본문 `[[대상]]`·`[[대상#앵커|표시]]` 실패(줄 번호 포함). 표 셀 안 `[[a|b]]`(raw 파이프)도 실패. 인라인 코드·펜스 코드 안과 `\[\[x\]\]` 이스케이프 예시는 정상. 앞 백슬래시 짝수 개(`\\[[x]]`)는 위키링크다.
  - 링크 추출: 인라인 링크·표 셀 안·각주 정의 안·인용 안 링크의 `destination`·`line`. 참조 링크(`[글][id]` + `[id]: 목적지`)는 사용 위치 줄에 정의의 목적지로 한 건. 정의 없는 참조는 링크가 아니다. `<…>` 목적지·`%20`·괄호 균형 경로·한글 경로. 맨 URL·`<https://…>` 자동 링크(`autolink`). 이미지·이미지 참조는 `image`, 링크·id·`img` 를 담은 raw HTML 은 `html`, `<br>` 같은 무관한 HTML 은 링크가 아니다. 인라인 코드·펜스 안 `[x](y)` 는 링크가 아니다.
  - 들여쓰기 코드(4칸) 안의 `# x`·`[x](y)`·`[[x]]` 는 제목·링크·위키링크가 아니다.
  - 제목 안 이미지·인라인 HTML: `toString` 기본 옵션이 이미지 alt 와 HTML 값을 제목 평문에 포함하는 결과(id)를 단언하고, 같은 이미지 노드는 링크 추출에서 `image` 로 잡힌다(제목 id 계산과 금지 노드 판정이 서로 다른 규칙임을 보인다).
  - 줄 번호: `bodyLineOffset` 을 주면 모든 진단과 추출 줄에 더해진다(0 이면 본문 기준).
  - 취소선 `~a~`(단일 물결)는 취소선이 아니고 `~~a~~` 만 취소선이다(`singleTilde: false`) — 본문의 `~` 범위 표기가 제목·링크 판정을 깨지 않는다.
- **MIRROR**: 하네스 자체 회귀의 테스트 모양, `it.each` 표.
- **GOTCHA**: 테스트 제목에 사례 ID 를 쓰지 않는다. 기대값을 구현이나 패키지에서 유도하지 않는다(리터럴). 설정·상수 재기입 잠금을 만들지 않는다. 변경 전부터 통과하는 단언은 없어야 한다(모듈이 없으므로 모두 미구현으로 실패).
- **VALIDATE**: 사본에서 새 테스트만 실행 → 실패 사유가 모두 「모듈 미구현」(수집 실패·오타 아님).

#### GREEN (`documentMarkdown.ts`)

- **ACTION**: 테스트를 통과시키는 최소 구현.
- **IMPLEMENT**:
  - `fromMarkdown(body, { extensions: [gfm({ singleTilde: false })], mdastExtensions: [gfmFromMarkdown()] })`(철자는 Task 1-1).
  - 직접 재귀(`unist-util-visit` 없음). 노드 유니온은 `fromMarkdown` 반환형에서 얻는다(Task 1-2). 노드 순회는 한 함수로, 판별은 `type` 문자열.
  - 제목: `depth`·`toString(node)`·`slug(text)`(`#scripts/lib/headingIds`)·`position.start.line + bodyLineOffset`.
  - 링크: `link`·`definition`(+`linkReference` 사용 위치)·`image`·`imageReference`·`html` 중 링크·id·`img` 를 담은 것. 목적지는 `url` 그대로.
  - 위키링크: AST 가 아니라 **원문 줄**에서 찾는다. `code`·`inlineCode` 노드 위치 범위를 같은 길이의 공백으로 가린 사본에서 `[[` … `]]`(같은 줄)를 찾고, 앞의 연속 백슬래시가 홀수 개면 이스케이프로 보고 건너뛴다. AST `text.value` 는 이스케이프를 잃고 표에서 raw 파이프가 위키링크를 두 셀로 끊기 때문이다.
  - `inspectDocumentMarkdown`: h1 → `HEADING_H1`, depth 2~6 의 빈 id → `HEADING_ID_EMPTY`, 같은 id 둘째부터 `HEADING_ID_DUPLICATE`(h1 은 id 색인에 넣지 않는다), 위키링크 → `WIKILINK_REMAINS`. 진단은 줄 순이다. 입력을 바꾸지 않고 새 배열을 돌려준다(불변).
  - 파일 IO·Git·전역 상태 없음. 함수는 50줄 아래로 나눈다.
- **IMPORTS**: `mdast-util-from-markdown`(`fromMarkdown`), `mdast-util-gfm`(`gfmFromMarkdown`), `micromark-extension-gfm`(`gfm`), `mdast-util-to-string`(`toString`), `#scripts/lib/headingIds`(`slug`).
- **GOTCHA**: mdast `url` 은 퍼센트 디코딩 전이다. 목적지 해석은 `documentLinks` 의 몫이므로 여기서 디코딩하지 않는다. 억제 주석으로 lint 를 끄지 않는다(타입·복잡도 문제는 구조로 푼다).
- **VALIDATE**: Task 3 RED 테스트 전부 통과, `pnpm run typecheck`, 변경 파일 `eslint`·`prettier`.

### Task 4: documentLinks — RED → GREEN

#### RED (`documentLinks.test.ts`)

- **ACTION**: Task 3 의 `ParsedDocumentMarkdown`·진단 타입을 입력으로 쓰는 실패 테스트를 쓴다. 파싱 결과를 손으로 만든 객체와 `parseDocumentMarkdown` 로 만든 입력을 섞어 쓴다.
- **공개 표면**:

  ```ts
  interface LinkTargetDocument {
    path: string // wiki/ 기준 POSIX 경로, '.md' 포함(예: 'company/삼성전자.md')
    status: 'active' | 'disable'
    headingIds: readonly string[] // h2~h6 의 기본 id(빈 id 제외)
  }
  type LinkIndex = ReadonlyMap<string, LinkTargetDocument>

  buildLinkIndex(docs: readonly LinkTargetDocument[]): LinkIndex
  inspectDocumentLinks(
    input: { path: string; parsed: ParsedDocumentMarkdown },
    index: LinkIndex,
  ): DocumentDiagnostic[]
  ```

  색인에 넣을 문서의 가시성(dev 는 draft 포함, prod 는 draft 제외)은 호출자가 정한다. `HeadDocument.relPath` 는 `.md` 가 없으므로 Phase 3 호출자가 `${relPath}.md` 로 만든다.

- **테스트 케이스**:
  - 정상: 같은 폴더(`b.md`·`./b.md`)·상위(`../x/b.md`)·하위(`sub/b.md`) 상대경로, 같은 문서 `#id`, `경로#id`, `%20` 경로(`27.%20원화%20강세.md`), `<…>` 로 감싼 공백 경로, 괄호·`#`·`%` 가 퍼센트 인코딩된 경로(`a%28b%29.md`·`a%23b.md`·`a%25b.md`), 한글 경로·한글 fragment(퍼센트 인코딩과 평문 모두), `https://` 외부 링크와 맨 www 자동 링크(GFM 이 `http://` 를 붙이므로 http 허용은 이것으로 확인한다. `http://` 리터럴은 ESLint 규칙이 막는다). 비활성(`disable`) 문서로의 앵커 없는 링크.
  - `LINK_DESTINATION_INVALID`: 빈 목적지, 내부 쿼리(`b.md?x=1`·`b.md?x=1#id`), 빈 fragment(`b.md#`·`#`), 퍼센트 디코딩 실패(`b%E0.md`·`b.md#%E0`), 인코딩된 구분자(`a%2Fb.md`·`a%5Cb.md`), 위키 밖으로 나가는 `../..`, 루트 기준 `/company/b.md`, 빈 세그먼트(`a//b.md`·끝 `/`), 호스트 없는 `https://`, 그리고 `kind` 가 `image`·`html` 인 링크(메시지가 「이미지·HTML 링크·수동 id 는 허용하지 않는다」).
  - `LINK_SCHEME_INVALID`: `javascript:alert(1)`·`mailto:a@b.c`·`sftp://example.com`(`ftp://` 리터럴은 ESLint 규칙이 막는다)·`data:…`·`file:///x`·`//example.com`·`C:\x.md`.
  - `LINK_TARGET_MISSING`: 색인에 없는 경로(없는 문서, dev 에서만 있는 draft 가 prod 색인에 빠진 경우), 확장자 없는 `b`(확장자 추론 없음), 파일명만 쓴 `b.md` 가 다른 폴더에 있어도 현재 폴더 기준 정확 경로가 없으면 실패(파일명 전역 검색 없음), 대소문자가 다른 경로.
  - `LINK_ANCHOR_MISSING`: 대상 문서에 없는 fragment, 대소문자가 다른 fragment(정확 비교), 작성한 fragment 를 다시 슬러그화해 통과시키지 않음(`#달러인덱스(DXY) 메커니즘` 같은 원문 제목 표기는 실패), `^블록id`, 비활성 문서로의 fragment 링크, 같은 문서의 없는 `#id`. 퍼센트 디코딩은 한 번만(`%2523` → `%23` 비교). fragment 의 `+` 는 공백으로 바꾸지 않고 그대로 비교한다. 각주 자동 id(`#fn-1`·`#user-content-fn-1` 류)는 제목 색인 밖이라 앵커로 인정되지 않는다.
  - 정확도: 진단마다 `line`(원문 기준)과 `destination`(작성한 그대로)이 있고, 한 문서의 여러 위반이 줄 순으로 모두 보고된다. 위반이 없으면 빈 배열.
  - 참조 링크: 정의 한 개를 두 곳에서 써도 사용 위치마다 판정하고, 위반 정의는 사용 위치 줄에 보고된다.
- **MIRROR**: 하네스 자체 회귀의 테스트 모양, `it.each` 표.
- **GOTCHA**: 가시성·표시 규칙을 테스트에 다시 적지 않는다(색인을 입력으로 줄 뿐). 앵커 정확 비교는 정상·위반 짝으로 양쪽을 단언해 단언이 공허해지지 않게 한다. 실제 슬러그는 `%`·`#`·`+` 를 만들지 않으므로(예: `slug('a+b')` 는 `ab`) 퍼센트 디코딩 한 번·`+` 보존 단언은 실제 제목이 아니라 색인에 합성 id(`%23`·`a+b`)를 넣어 비교 규칙만 본다.
- **VALIDATE**: 사본에서 새 테스트만 실행 → 실패 사유가 모두 「모듈 미구현」이다.

#### GREEN (`documentLinks.ts`)

- **ACTION**: 최소 구현. 순서는 contract §2 그대로다.
- **IMPLEMENT**:
  1. `kind` 가 `image`·`html` → `LINK_DESTINATION_INVALID`.
  2. 빈 목적지 → `LINK_DESTINATION_INVALID`.
  3. 스킴 정규식 `^[A-Za-z][A-Za-z0-9+.-]*:` 에 맞으면 외부: `http`·`https` 이고 `URL` 로 해석돼 호스트가 있으면 통과, 호스트가 없으면 `LINK_DESTINATION_INVALID`, 다른 스킴이면 `LINK_SCHEME_INVALID`. `//` 로 시작하면 `LINK_SCHEME_INVALID`.
  4. `/` 로 시작(루트 기준) → `LINK_DESTINATION_INVALID`.
  5. 첫 리터럴 `#` 에서 경로·fragment 를 나눈다. 경로 쪽에 `?` 가 있으면 `LINK_DESTINATION_INVALID`, 빈 fragment(`#` 만 있음)도 같다.
  6. fragment 는 `decodeURIComponent` 한 번(실패·결과가 빈 문자열이면 `LINK_DESTINATION_INVALID`).
  7. 경로가 비면 같은 문서다. 아니면 `/` 로 세그먼트를 나눠 빈 세그먼트를 거부하고 각각 한 번 디코딩(실패 거부), 디코딩 결과에 `/`·`\` 가 있으면 거부, 현재 문서 디렉터리 기준 `path.posix` 로 정규화해 `..` 로 시작하면(위키 밖) 거부.
  8. 정규화한 경로를 색인에서 정확히 찾는다. 없으면 `LINK_TARGET_MISSING`. 같은 문서는 검사 중인 문서의 `parsed.headings`(depth 2~6, 빈 id 제외)를 쓴다.
  9. fragment 가 있으면 대상이 `disable` 이거나 `headingIds` 에 정확히(대소문자 포함) 없을 때 `LINK_ANCHOR_MISSING`.
  - 메시지는 한국어 사유 한 문장(어느 규칙을 어겼는지). 입력을 바꾸지 않는다. 파일 IO·Git 없음.
- **IMPORTS**: `node:path`(`posix` 만; 파일 시스템을 읽지 않는다), 타입은 `./documentMarkdown.ts`.
- **GOTCHA**: 파일명 전역 검색·확장자 추론·동명 후보 해소를 만들지 않는다(기존 `derive.ts` 해석과 다르다). 한글 경로의 NFC/NFD 차이는 정확 비교로 실패시킨다(위험 절 참조). `decodeURIComponent` 의 `+` 는 그대로다.
- **VALIDATE**: Task 4 RED 테스트 전부 통과, `pnpm run typecheck`, 변경 파일 `eslint`·`prettier`.

### Task 5: 구조 경계 테스트 (조건부)

- **ACTION**: Task 1-7 결과에 따라 `documentMarkdown.source-scan.test.ts` 를 만든다. 두 신규 모듈의 import 지정자에 `node:fs`·`node:child_process`·`simple-git` 류가 없음을 단언한다(순수 모듈). Task 1-7 에서 제품 소스의 파서 import 를 막는 장치가 없다고 나오면 `scripts/**` 비테스트 소스가 `mdast-util-*`·`micromark*` 를 import 하지 않음도 단언한다. 기존 `scripts/test-utils` 의 소스 스캔 헬퍼를 재사용한다.
- **VALIDATE**: 통과하고, 일부러 import 를 넣으면 실패함을 확인한다(양성 앵커 또는 합성 소스).

### Task 6: 일회성 AST 전수 조사 (저장소 비포함)

- **ACTION**: GREEN 뒤, `/tmp` 아래 작업 디렉터리의 임시 스크립트로 실제 `wiki/**/*.md` 본문 전부에 `parseDocumentMarkdown` 을 돌려 결과를 plan 의 `## Task 6 결과` 에 기록한다. 스크립트는 저장소에 두지 않는다.
- **기록 항목**: 파싱 예외 0건인지, 제목 수(R1 845개 근처인지)·h1·빈 id·중복 id 건수(기대 0, 실제 위키 제목 R1 id 전수 확인이며 변환 사본 검사를 대신하는 근거), Setext·인용/목록 안 제목 유무, 위키링크 건수(기대 289 근처 — 구 정규식 `extractWikilinks` 와 대조해 차이 원인), 링크 종류별 건수(인라인·참조·자동·image·html), 외부 링크의 `LINK_SCHEME_INVALID`·`LINK_DESTINATION_INVALID` 건수(기대 0 — 이메일 자동 링크가 걸리는지 포함), 표 안 위키링크 수.
- **VALIDATE**: 결과가 Phase 3 plan 의 입력이 된다. 예상과 다른 값(예: 이메일 링크, html 노드)이 있으면 Phase 3 에서 다룰 작성 오류 목록으로 보고하고, 이 phase 모듈을 고쳐야 하는 정확성 결함이면 GREEN 이어가기로 수정한다.

### Task 7: 검증·PRD 반영

- **ACTION**: 영향 범위 검증 → phase 마지막에 `sas-prp-task` 가 mini/full 감사와 `--regression unit-integration` 을 수행한다(이 plan 의 범위 밖). 이 phase 의 **성공 신호**: 모든 정적 게이트(`typecheck`·`lint:strict`·`format:check`·`knip`·`dup:report`·`secretlint`)와 `test`·`test:harness` 가 초록이고, 하네스 커버리지 하한(`test:harness:strict`)을 신규 모듈이 지키며, 실제 위키는 기존 가드로 계속 통과한다. pre-push 가 돌리는 `pnpm run test:strict`(제품·집행 커버리지와 순서 섞기)도 영향 범위 확인에 포함한다(모든 커밋이 pre-push 와 같은 게이트를 통과해야 한다).
- **PRD 반영**: `sas-prp-task` 가 Phase 2 Status 를 `complete` 로 바꿀 때 Decisions Log 에 아래 결정을 옮기고 Open Questions 를 반영한다. `unist-util-visit`·`@types/mdast` 필요 여부는 해소한다. 비활성 앵커·참조 링크·내부 쿼리/빈 fragment 는 검사기 정책만 확정하고, 소비자 확인은 미결로 유지해 Phase 4 전달 사항으로 남긴다(체크박스를 닫지 않는다). Task 6 결과를 Phase 3 입력으로 PRD 에 한 줄 남긴다.

---

## Testing Strategy

모두 `harness-self`(`harness/wiki-documents/__tests__/`)에서 합성 문서로 돈다. 실제 위키를 읽는 테스트는 없다.

| 영역             | 정상 입력                                                 | 위반·경계 입력                                                                                   |
| ---------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 코드 블록 제외   | 펜스·들여쓰기·인라인 코드 안 `# x`·`[x](y)`·`[[x]]`       | 코드 밖 같은 구문은 판정됨(짝 단언으로 제외가 공허하지 않음)                                     |
| 제목(h1·빈·중복) | h2~h6 정상, Setext `---`, 다른 id                         | ATX·Setext h1, 지워지는 문자뿐인 제목, 같은 기본 id(접미사로 해소되는 경우 포함)                 |
| 위키링크         | 이스케이프 예시·코드 안                                   | 본문·표 셀(raw 파이프)·홀수/짝수 백슬래시                                                        |
| 목적지 해석      | 상대경로·같은 문서·`%20`·`<…>`·인코딩된 괄호/`#`/`%`·한글 | 쿼리·빈 fragment·디코딩 실패·`%2F`·`../..`·루트·빈 세그먼트·`//host`·`javascript:`·image·html    |
| 대상·앵커        | 정확 경로·정확 id(대소문자)·비활성 문서(앵커 없음)        | 색인 밖(숨김 포함)·확장자 없음·파일명만·대소문자 다름·재슬러그 시도·`^블록`·비활성 문서 fragment |
| 위치             | `bodyLineOffset` 0                                        | 오프셋 양수·여러 위반의 줄 순서                                                                  |

엣지 체크리스트: 빈 본문, 제목·링크가 없는 본문, 같은 줄 여러 링크, 표 안 링크, 각주 정의 안 링크, 인용·목록 안 제목·링크, 매우 긴 줄, 개행 CRLF.

## Validation Commands

테스트는 사본 실행기로 돌린다(한 번에 하나, `GIT_CONFIG_*` safe.directory 설정).

```bash
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace
pnpm exec common-ts replica sync --dest /tmp/sas-wiki/test --run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm exec vitest run --project harness-self harness/wiki-documents/__tests__/documentMarkdown.test.ts harness/wiki-documents/__tests__/documentLinks.test.ts'"
```

- 정적: `pnpm run typecheck`, 변경 파일 `eslint`·`prettier --check`. 설정·의존성 변경 직후 `pnpm run knip` 1회.
- 영향 범위: `pnpm run test:harness:self`(하네스 자체 회귀 전체), `pnpm run test`(실제 위키 가드가 그대로 통과함을 확인).
- phase 마지막: 정적 게이트 6종, `pnpm run test`, `pnpm run test:strict`(pre-push 와 같은 제품·집행 커버리지 게이트), `pnpm run test:harness:self`, 하네스 커버리지 하한 확인용 `pnpm run test:harness:strict`.

## Acceptance Criteria

- [ ] 4개 devDependency 가 정확 고정으로 직접 선언되고 `knip`·의존성 정책을 억제 주석 없이 통과한다.
- [ ] 검사기가 contract §1·§2 의 모든 정상·위반 입력(펜스, Setext, 각주·표 안 링크, `%20`, 괄호·`#`·`%`)을 합성 문서로 검증한다.
- [ ] 진단 8종이 각각 합성 문서에서 실패한다.
- [ ] 실제 위키 가드(`wikiDocuments.guard`)와 기존 모듈은 바뀌지 않았고 `test`·`test:harness` 가 초록이다.
- [ ] 신규 모듈이 하네스 커버리지 하한을 지킨다.

## Completion Checklist

- [ ] 두 모듈에 파일 IO·Git·전역 상태·억제 주석이 없다.
- [ ] 진단은 새 객체를 돌려주고 입력을 바꾸지 않는다(불변).
- [ ] 코드·주석이 PRD·plan 등 저장소 내부 임시 문서를 참조하지 않는다.
- [ ] 한글 경로·앵커 정확 비교의 한계(NFC/NFD)가 테스트 또는 주석에 근거와 함께 있다.
- [ ] Task 6 결과가 Phase 3 입력으로 정리돼 있다.

## Risks

| Risk                                                            | Likelihood | Impact | Mitigation                                                                                       |
| --------------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------ |
| `@types/mdast` 없이 타입 유도가 안 됨                           | 중         | 낮음   | Task 1-2 에서 확인, 필요하면 교차검증 뒤 devDependency 로 추가(이미 전이 설치됨)                 |
| 이메일 등 맨 URL 이 `mailto:` 링크가 되어 새 규칙 위반으로 잡힘 | 낮음       | 중     | Task 6 으로 실제 건수 확인, 있으면 Phase 3 변환·수정 목록에 포함                                 |
| NFC/NFD 차이로 한글 경로가 정확 비교에서 실패                   | 낮음       | 중     | 실패는 눈에 띄는 쪽(fail-closed)이라 작성 오류로 고친다. 정규화 도입은 계약 변경이라 하지 않는다 |
| 하네스 커버리지 하한 미달                                       | 중         | 낮음   | 분기를 케이스로 덮고 `test:harness:strict` 로 확인                                               |
| 새 모듈이 knip 에서 미사용으로 보고됨                           | 낮음       | 낮음   | 테스트 import 가 사용으로 잡힘(Task 1-9). 안 잡히면 구조로 풀고 억제 주석은 쓰지 않는다          |

---

## Notes

SAS Research: 생략 — (i) 파서 4개의 도입은 사용자 결정이고(상위 PRD 의 Decisions Log), 버전·라이선스·ESM·유지 상태의 교차검증은 상위 PRD 리서치(`docs/prds/markdown-links/research.md`)에서 끝났다. 이 phase 는 확립된 저장소 패턴(하네스 순수 모듈·합성 입력 자체 회귀)만 쓴다. (ii) 설치 시점의 호환·`minimumReleaseAge` 영향과 남은 판단(`unist-util-visit`·`@types/mdast` 필요 여부, `gfm` 옵션 철자)은 Task 1·2 가 설치본의 타입·소스로 직접 확인하며, 그 결과가 사전 판단을 뒤집으면 교차검증을 다시 한다.

### 결정 (이 phase 에서 확정)

1. **진단 8종의 이름은 contract §4 의 제안을 그대로 확정한다.** 기존 `DocumentRuleIssue` 코드와 문서 제외 사유 코드 3종과 겹치지 않는다. 진단은 `{ code, line, message, destination? }` 객체이며 `파일:줄 → 목적지 (사유)` 문자열 출력은 호출 지점이 생기는 Phase 3 에서 만든다.
2. **이미지·HTML 링크·수동 id 는 `LINK_DESTINATION_INVALID` 로 흡수한다.** 계약의 진단 8종을 늘리지 않는다(수용 기준이 8종으로 고정돼 있고 현재 0건이라 별도 코드의 이득이 작다). 메시지로 구분한다.
3. **`unist-util-visit`·`@types/mdast` 는 도입하지 않는다.** 노드 트리는 직접 재귀로 걷고 타입은 `fromMarkdown` 반환형에서 유도한다. Task 1-2 에서 불가능하면 `@types/mdast` 만 교차검증 뒤 더한다.
4. **참조 링크는 같은 목적지 정책을 적용한다.** 정의의 목적지를 사용 위치 줄에 보고하고, 정의 없는 참조·쓰이지 않는 정의는 판정하지 않는다(CommonMark 에서 링크가 아니다).
5. **비활성(`disable`) 문서는 앵커 없는 링크의 대상으로 인정하고 fragment 링크는 `LINK_ANCHOR_MISSING` 이다.** contract §2.6 의 권장안이며 소비자의 비활성 문서 렌더 경로 확인은 Phase 4 전달 사항으로 남긴다.
6. **내부 쿼리(`?…`)와 빈 fragment(`문서.md#`)는 `LINK_DESTINATION_INVALID` 다.** contract §2.5 의 권장안이다.
7. **제목 평문은 `toString(node)` 기본 옵션(인라인 코드 값·강조·링크 글자·엔티티 해석·이미지 alt 포함)으로 얻는다.** `rehype-slug`·GitHub 렌더와 같은 입력이다. 소비자 렌더 제목과의 fixture 대조는 Phase 4 전달 사항이다.
8. **실제 위키 전수 확인은 코드 테스트가 아니라 일회성 조사다.** 위키 내용에 기대는 테스트는 문서 편집이 곧 검사기 테스트 실패가 되므로 만들지 않는다. 실제 집행은 Phase 3 의 가드가 맡는다.
9. **두 모듈은 순수 함수다.** 파일 IO·Git 을 쓰지 않고 `HeadDocument` 대신 필요한 필드만 받는다. 호출 어댑터(`relPath` → `.md` 경로, 가시 문서 색인 구성)는 Phase 3 에서 가드와 함께 만든다.

10. **문서 한 개 안에서 끝나는 작성 규칙(h1·빈 id·중복 id·`[[ ]]`)의 진단은 `documentMarkdown.inspectDocumentMarkdown` 에 둔다.** 상위 설계는 이를 `documentRules.ts` 소유로 적었으나, 이 phase 는 기존 모듈을 바꾸지 않고(`documentRules.ts` 무변경) Phase 3 의 호출 어댑터가 두 모듈의 진단을 가드에 연결한다. 파싱 결과를 한 번 만들어 규칙 진단과 링크 진단이 공유할 수 있어 중복 파싱을 피한다.

### Open Questions → Task 대응표

| 상위 PRD Open Question                                    | 처리                                          |
| --------------------------------------------------------- | --------------------------------------------- |
| `unist-util-visit`·`@types/mdast` 필요 여부               | Task 1-2·결정 3                               |
| 비활성 문서 앵커, 참조 링크, 내부 쿼리·빈 fragment        | Task 4 테스트·결정 4~6(소비자 확인은 Phase 4) |
| 변환기 수명, 변환 커밋 시각의 소비자 가시 영향, `updated` | 이 phase 범위 밖(Phase 3·4 plan 에서 확정)    |

### 환경 제약

- 사용자 소유 보호 설정 파일 `harness/common-hooks/config/protectedPaths.json` 은 읽지도 수정하지도 스테이징하지도 않는다. 커밋은 경로를 지정한 `git add` 만 쓰고 `-A`·`.` 는 쓰지 않는다.
- `harness/wiki-documents/` 의 신규 파일은 보호 대상이 아니지만 `harness/**` 의 승인·정책 파일(`filename-tokens.project.json` 등) 수정이 필요해 보호로 막히면 `blocked-edit-fallback` 으로 처리한다. 사용자 소유 보호 설정 파일은 읽지도 수정하지도 않는다.
- 새 의존성 설치(`pnpm add`)는 도구 설치라 오케스트레이터(Claude)가 RED 전에 수행한다(GREEN 담당은 설치하지 않는다).
- git 이 필요한 테스트는 Codex 샌드박스에서 못 돌 수 있으나 이 phase 의 자체 회귀는 합성 입력만 읽는다. 사본 실행은 항상 한 번에 하나.

## Task 1 결과 (조사 확정)

Task 2 설치 뒤 RED·GREEN 담당과 오케스트레이터가 직접 확인한 결과다(항목 번호는 Task 1 의 조사 항목).

1. API 철자: plan 의 철자와 모두 같다. `fromMarkdown(value, options)` 는 `Root` 를 돌려주고, `gfmFromMarkdown()` 는 `mdast-util-gfm`, `gfm({ singleTilde })` 는 `micromark-extension-gfm` 에서 나온다(옵션은 `micromark-extension-gfm-strikethrough` 의 `singleTilde?: boolean`, 기본 true). `toString(value, { includeImageAlt, includeHtml })` 의 두 옵션은 기본 true 다.
2. 타입: `@types/mdast` 를 직접 선언하지 않고 `ReturnType<typeof fromMarkdown>`(= `Root`)의 유니온으로 `type` 판별 재귀가 `tsc --strict` 를 통과한다. 이후 구현도 이 방식으로 끝났으므로 `@types/mdast`·`unist-util-visit` 은 필요하지 않다(`unist-util-visit` 은 전이 의존으로 호이스팅돼 있으나 직접 선언은 없다).
3. 위치: `position.start.line` 은 본문 기준 1부터이고 표 셀·각주 정의·인용·목록 안 노드에도 있다. Setext `===` 는 depth 1, `---` 는 depth 2 다. CRLF 에서도 줄 번호가 같다. 예외: GFM 맨 URL 변환이 엔티티로 쪼개진 주소(`www&#46;example.com`)를 만나면 그 문단의 인라인 노드에서 위치가 사라진다(문단·강조 노드는 위치를 유지한다). 구현은 그런 노드를 가장 가까운 위치 있는 조상의 시작 줄에 보고한다.
4. 목적지: `<a b.md>` 는 `a b.md` 가 되고 이스케이프·엔티티는 풀리며 `%20` 은 그대로 남는다. 맨 주소는 GFM 이 스킴을 붙인다(`www.x` → `http://www.x`, 이메일 → `mailto:…`). 인라인 링크와 자동 링크는 둘 다 `link` 노드라 원문 offset 의 첫 글자(`[` 여부)로 구분한다. 정의 없는 참조(`[없음][모름]`)는 text 로 남는다. `html` 은 태그 하나가 노드 하나다.
5. `toString(heading)`: 인라인 코드 값·강조·링크 글자·엔티티 해석·이미지 alt 가 들어가고 인라인 HTML 원문도 들어간다. GitHub 렌더 제목과의 대조는 하지 않았다(소비자 몫, 미검증).
6. 결속 가드: phase 마지막 회귀(`test:strict`·`test:harness:strict`)에서 `knipSettings`·`textRequirements`·`sasDevcManifest.guard`·`pnpmWorkspace`·`gitHooks.contract` 를 포함한 집행·자체 회귀가 모두 통과했다. 새 devDependency 4개가 깨뜨린 가드는 없다.
7. 제품 코드의 devDependency import: 해석된 ESLint 설정에 이를 막는 규칙이 없다(`import-x/no-extraneous-dependencies` 비활성, `sonarjs/no-implicit-dependencies` 꺼짐). 그래서 Task 5 의 「제품 소스가 파서를 import 하지 않음」 단언을 만들었다(정적 분석 규칙이 생기면 대체되는 임시 테스트로 표시).
8. 새 테스트 파일 이름: `documentMarkdown`·`documentLinks`·`documentMarkdown.source-scan` 모두 이름·토큰 검사를 통과한다. 미추적 신규 테스트는 `repositoryChecks` 의 추적 테스트 개수 단언을 스테이징 전까지 1건 어긋나게 하지만(공용 수집기는 Git 인덱스만 센다) 스테이징하면 풀린다.
9. 커버리지·knip: `harness-self` 가 새 테스트를 수집하고 `vitest.config.strict-harness.ts` 의 `harness/**/*.ts`(테스트 제외)에 신규 모듈이 든다. 테스트가 변수 지정자 동적 import 로 모듈을 불러도 knip 은 사용으로 인정했다(미사용 파일·devDependency 보고 없음).

이 plan 작성 시 확인한 사실: `mdast-util-from-markdown` 2.1.0·`mdast-util-to-string` 4.0.0 은 잠금 파일에 전이 의존으로 있고 `node_modules` 에 설치돼 있다. `mdast-util-gfm`·`micromark-extension-gfm` 은 설치돼 있지 않다. `@types/mdast` 4.0.4 는 전이 의존으로 설치돼 있으나 직접 선언은 없다. `unist-util-visit` 은 없다. `HeadDocument.relPath` 는 `wiki/`·`.md` 가 없는 경로다. `git tag` 는 비어 있다.)

## Task 6 결과 (일회성 AST 전수 조사)

실제 `wiki/**/*.md` 67개 본문 전부에 `parseDocumentMarkdown`·`inspectDocumentMarkdown` 과 빈 색인의 `inspectDocumentLinks` 를 돌렸다(스크립트는 저장소 밖 스크래치에만 있다). 본문과 줄 오프셋은 기존 `parseMarkdownFile` 로 얻었다.

- 파싱 예외 0건, 머리말을 읽지 못한 파일 0건. 파일은 67개다(PRD 의 「66문서」는 위키링크가 든 문서 수이고 링크가 없는 1개 차이로 보인다. 파일 수 자체는 위키링크 수에 영향이 없다).
- 제목 845개(전부 h2~h6, 구 `extractHeadingsWithLines` 의 845와 같다). 본문 h1·빈 id·같은 id 중복 진단은 0건이라 R1 의 id 전수 확인과 일치한다. Setext 제목과 인용·목록 안 제목도 0건이다.
- 링크 998건: 인라인 984, 자동 링크 14, 참조 링크·이미지·html 0. 전부 `https` 이고 `LINK_SCHEME_INVALID`·`LINK_DESTINATION_INVALID` 는 0건이다(이메일 자동 링크·html 노드 없음). Phase 3 변환 뒤에는 내부 링크가 이 998건에 더해진다.
- 위키링크 289건. 구 `extractWikilinks` 의 289와 같고 문서별 차이도 없다. 표 행에 있는 것이 24건이라 표 셀 안 위키링크 변환(`|` 이스케이프)이 Phase 3 변환 스크립트의 실제 대상이다.
- 진단은 `WIKILINK_REMAINS` 289건뿐이다(변환 전이라 예상된 값이고 Phase 3 완료 뒤 0이 되어야 한다).
- 결론: 이 phase 모듈을 고쳐야 하는 정확성 결함은 발견되지 않았다. 예상과 다른 값(이메일 링크·html·이미지)도 없다.
