# 표준 마크다운 링크 전환 설계

## 사용자 결정

- 제목 id는 R1을 적용한다. 제목의 렌더 텍스트를 `github-slugger` 2.0.0의 상태 없는 슬러그 함수에 전달한다. 위키의 제목 id 227개 변경을 수용한다. R1은 CommonMark의 제목 id 규칙이 아니라 이 저장소와 소비자가 공유하는 계약이다. [GitHub 제목 링크](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#section-links), [github-slugger 2.0.0 구현](https://github.com/Flet/github-slugger/blob/3461c4350868329c8530904d170358bca1d31448/index.js)
- 내부 링크는 문서 기준 상대경로에 `.md`를 붙인다. 같은 문서는 `#id`, 경로의 공백은 `%20`을 쓴다. 외부 링크는 HTTP·HTTPS만 허용한다. 표시 없는 281건은 작성한 대상 글자 그대로 라벨에 넣고 `|표시`가 있는 8건은 표시 글자를 쓴다.
- `[[ ]]` 잔존, 없는 문서·앵커, 허용하지 않는 링크·앵커 형식, 본문 h1, 빈 제목 id, 중복 기본 id는 집행 실패다. 이미지·HTML 링크·수동 id는 허용 대상에서 제외한다. `^` 블록 주소를 폐지하고, 코드 예시는 링크나 제목으로 해석하지 않는다. summary 발췌에 새 링크 원문이 노출되는 문제도 이번 전환에서 처리한다.
- 집행 파서는 `mdast-util-from-markdown` 2.1.0, `mdast-util-to-string` 4.0.0, `mdast-util-gfm` 3.1.0, `micromark-extension-gfm` 3.0.0을 `devDependencies`에 정확히 고정한다. [mdast-util-from-markdown](https://github.com/syntax-tree/mdast-util-from-markdown), [mdast-util-to-string](https://github.com/syntax-tree/mdast-util-to-string), [mdast-util-gfm](https://github.com/syntax-tree/mdast-util-gfm), [micromark-extension-gfm](https://github.com/micromark/micromark-extension-gfm)
- 이슈 #14의 공개 모듈은 `scripts/lib/headingIds.ts`다. Node 내장 모듈 없이 `github-slugger` 2.0.0을 감싸 `slug(text)`와 `createSlugger()`를 내보낸다. 접미사는 화면의 중복 방어용이다. 집행의 중복 판정과 링크 대상은 기본 id를 사용한다. [이슈 #14](https://github.com/dkfqkeorkfl/sas-wiki/issues/14)

기각된 안은 현행 R0 유지, 자체 슬러거, 기호 보존, 화면 id와 검사 키 분리다. 변환기는 기존 참조의 대상 제목을 찾는 데만 R0를 사용한다.

## 확인한 현재 상태

- 이전 집계에서 67개 문서 중 66개에 위키링크 289건이 있었다. 경로형 276건, 파일명만 11건, 같은 문서 2건이며 앵커 9건과 표시 8건은 이 집계에 포함된다. 정규식으로 찾은 인라인 마크다운 링크 984건은 모두 HTTP(S)였다. dev 67개·prod 61개에서 기존 해석 기준 대상 누락과 동명 충돌이 없었고, 비활성 `온디바이스-AI`를 가리키는 문서 링크 1건을 확인했다.
- 펜스 밖 ATX h2~h6 845개, 본문 ATX h1·R0 기준 중복/빈 id·기존 블록 id 각 0건은 줄 단위 집계다. R1의 227개 id 변경은 사용자 확인 집계다. Setext, 중첩 블록, 참조·자동 링크 등은 최종 AST로 전환 전에 전수 확인한다.
- 현행 `extractHeadingsWithLines`는 펜스를 제외하지 않고 원문 ATX 제목에 `slugifyHeading`·`withDedupSuffix`를 적용한다. `checkAnchorExists`는 fragment를 R0로 가공하거나 `^` 접두사를 블록 id로 해석한다. 이전 조사에서 Serena 참조 도구 호출이 보호 훅에 차단되어, 호출 연결은 허용된 파일의 import와 함수 본문으로 대조했다. [parse.ts](../../../scripts/lib/parse.ts), [derive.ts](../../../scripts/lib/derive.ts)

## 조회 경로와 집행 경로

| 호출 경로                | 현재 동작과 전환 후 책임                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `summary` stdout·`--out` | `runSummaryGenerator` → 동적 `parseVault` → `derive`. `headState`가 파일·머리말·경로를 읽어 문서 목록·트리·태그·발췌를 만든다. 현재 함께 계산하는 제목·블록 id 색인과 동명 대상 해석은 wire가 쓰지 않으므로 집행으로 옮긴다. 발췌에는 링크 표시문을 남긴다.                    |
| `feeds` stdout·`--out`   | stdout은 커서 워크·`makeFeedItemResolver`, `--out`은 `runFeedsGenerator`·`loadFeedHistory`를 이용한다. `feedDocIds.ts`가 읽는 이력 문서 UUID와 기존 억제 목록 검증으로 충분하다.                                                                                               |
| `wiki`                   | `parseMarkdownFile` → `parseFrontmatterYaml`. 한 파일의 `md`·`meta`·`status` 또는 `null`을 반환한다. 제목 id·링크를 계산하지 않는다.                                                                                                                                           |
| 실제 문서 집행           | `wikiDocuments.guard.test.ts`가 파일별 `inspectDocument`와 환경별 `inspectVault`를 호출한다. 현재 `collectDeadlinks`가 `parseVault`의 `context.derived`를 읽는다. 전환 후 `auditHeadDocState`의 `visibleDocs`로 검사 전용 색인을 만들고 기존 이력·wire·리포트 검사를 유지한다. |

[generator.ts](../../../scripts/lib/generator.ts), [parseVault.ts](../../../scripts/lib/parseVault.ts), [headState.ts](../../../scripts/lib/headState.ts), [feeds.ts](../../../scripts/feeds.ts), [wiki.ts](../../../scripts/wiki.ts), [documentIntegrity.ts](../../../harness/wiki-documents/documentIntegrity.ts)

```text
summary → parseVault → derive → 문서 목록·평문 excerpt
feeds   → 이력과 커서 워크 → 문서 UUID·피드
wiki    → parse → 머리말·본문 분리

wikiDocuments.guard.test.ts → documentRules / documentIntegrity
    → documentMarkdown → mdast·GFM
                       → headingIds.ts → github-slugger
    → documentLinks → 문서 경로·기본 id 대조

README 앵커 검사 ──────────→ headingIds.ts ← sas-webfront 렌더·목차
```

ESLint `import-x/no-restricted-paths`가 이미 `scripts`에서 하네스로 향하는 import를 막는다. 같은 규칙에 제품 진입점과 제품 라이브러리에서 `headingIds.ts`로 향하는 import를 막는 zone을 추가한다. `parse.ts`·`derive.ts`·`parseVault.ts`의 import·재export를 포함하며 제품 테스트·README 검사·하네스는 래퍼를 사용할 수 있다. release 전 import 그래프에서 세 CLI의 전이 경로를 확인한다. [eslint.config.ts](../../../eslint.config.ts)

`servingCostProfile.invariant.test.ts`의 기존 관측기는 `summary` 정상·인자 오류, `feeds` 조회·생성, `wiki` 조회에서 다른 모듈 로드를 확인한다. 정상 `summary` stdout·`--out`, `feeds` stdout·`--out`, `wiki`의 성공 종료와 실제 로드를 먼저 확인하고 `headingIds.ts`·집행 모듈 로드가 0인지 검사한다. 각 실행의 `unexpectedNodeModuleUrls`도 빈 배열이어야 파서와 슬러거의 전이 로드까지 감지한다. `SCHEMA_VALIDATOR_PACKAGES`의 Ajv 계열 허용 목록은 기존 범위로 둔다. 패키지 설치 분류는 조회 프로세스의 로드를 결정하지 않는다. [servingCostProfile.invariant.test.ts](../../../scripts/__tests__/servingCostProfile.invariant.test.ts), [runtimeLoad.ts](../../../scripts/test-utils/runtimeLoad.ts), [feeds.flow.test.ts](../../../scripts/__tests__/feeds.flow.test.ts)

## 모듈과 공개 계약

| 모듈                                           | 책임과 예상 크기                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/lib/headingIds.ts`                    | `slug(text: string): string`은 2.0.0의 상태 없는 함수에 위임한다. `createSlugger()`는 문서나 렌더 순회마다 새 `GithubSlugger`를 반환한다. 소비자는 `.slug(text)`를 제목 순서대로 호출한다. 첫 중복은 `-1`이며 이미 사용한 결과와의 충돌도 피한다. 전역 상태·파싱·IO 없이 약 10~25줄. |
| `harness/wiki-documents/documentMarkdown.ts`   | 본문을 파싱해 제목 깊이·렌더 텍스트·기본 id, 링크 목적지와 위치, 금지 구문 위치를 추출한다. mdast를 모듈 안에서 평평한 결과로 바꾼다. 약 80~150줄.                                                                                                                                   |
| `harness/wiki-documents/documentLinks.ts`      | 가시 문서의 경로와 문서별 기본 id를 색인으로 만들고 목적지를 대조한다. 파일 IO와 Git 호출 없이 약 80~140줄.                                                                                                                                                                          |
| 기존 `documentRules.ts`·`documentIntegrity.ts` | 파일별 작성 오류와 환경별 참조 오류를 각각 집행한다. 한 실행 안에서 본문 파싱 결과를 공유할 수 있다. 진단에는 `ParsedMarkdown.bodyLineOffset`를 더해 원문 줄을 표시한다.                                                                                                             |

**설치 경계.** `pnpm-workspace.yaml`의 `packages: ['.']`는 sas-wiki를 상류와 별도의 workspace로 세운다. 설정 주석대로 이 파일이 없으면 `pnpm -C`가 상류 workspace를 찾아 sas-wiki dev 의존성을 설치하지 않는다. 소비자가 서브모듈 루트에서 일반 `pnpm install`을 하면 두 의존성 그룹을 설치한다. `--prod`는 dev 의존성을 제외한다. 상류 루트 설치나 의존성 호이스팅에 공개 모듈 해석을 맡기지 않는다. manifest의 Node `>=24.15.0 <25`, workspace의 `engineStrict`·`strictPeerDependencies`와 정확 버전·lockfile도 설치 조건이다. 테스트 사본의 `--offline --frozen-lockfile --ignore-scripts`는 고정분이 lockfile과 로컬 스토어에 있어야 한다. 공개 래퍼가 실행하는 직접 의존성이므로 `github-slugger` 2.0.0은 `dependencies`를 권장한다. `devDependencies`는 소비자가 항상 서브모듈 전체 설치를 보장할 때 가능하다. 기존 직접 실행 의존성 Ajv는 `dependencies`에 있으며, Knip와 CLI 로드 검사는 설치 그룹과 별도로 적용된다. [pnpm-workspace.yaml](../../../pnpm-workspace.yaml), [package.json](../../../package.json), [pnpm 설치 옵션](https://pnpm.io/cli/install#--prod--p)

**외부 호출과 Knip.** `knip.config.ts`의 명시적 `scripts/*.ts` entry에 `scripts/lib/headingIds.ts` 한 파일을 추가한다. 현행 설정은 훅이 부르는 `checkDocIds.ts`를 외부 호출 진입점으로 선언한 선례가 있다. `includeEntryExports`를 켜지 않은 기본 동작에서 entry의 공개 export는 미사용으로 보고하지 않으며 모듈의 import·의존성은 분석한다. 제품 계약 테스트는 두 공개 export의 이름과 동작을 사용해 검증한다. `createSlugger`에 더미 호출이나 억제 주석을 붙일 필요가 없다. [knip.config.ts](../../../knip.config.ts), [Knip의 entry export 동작](https://knip.dev/reference/configuration#includeentryexports)

**기계가 읽는 모듈 표면.** `contract.json`의 `modules.headingIds`에 `{"entry":"scripts/lib/headingIds.ts","exports":["slug","createSlugger"]}` 형태로 표현하는 안을 권장한다. `PublicContract`, `parsePublicContract`의 엄격한 최상위·중첩 키 검사, 계약 fixture와 실제 모듈 import 테스트를 같은 커밋에서 갱신한다. `paths`도 정확한 키 집합이며 `endpoints`는 CLI 이름·옵션·stdout과 결속돼 래퍼를 담기 어렵다. 별도 모듈 명세 파일이나 README는 기존 판독기와 충돌을 피하는 대신 모듈 표면의 조회·검증 지점이 하나 늘어난다. 서브모듈의 파일 경로를 import하는 구조에서는 npm 배포나 `package.json`의 `exports`가 필요하지 않다. [contract.json](../../../scripts/contract.json), [contractFile.ts](../../../scripts/test-utils/contractFile.ts), [publicContract.contract.test.ts](../../../scripts/__tests__/publicContract.contract.test.ts)

구형 엄격 판독기는 `modules`를 거부한다. 현행 테스트는 `contractVersion === SCHEMA_VERSION`을 확인한다. README 정책의 첫 태그 또는 소비자가 배포 기준으로 삼은 gitlink가 있는지, 상류에서 계약 파일을 엄격히 읽는 곳이 있는지 확인한다. 그 기준점 전이면 번호 1 안에서 키와 판독기를 같이 전환한다. 기준점 이후라면 기존 버전 정책과 소비자 전환을 함께 검토한다. 계약 파일 번호만 분리해 올리는 안에는 두 번호의 결속을 해제하는 별도 계약 변경이 필요하다. [README 계약 버전의 의미](../../../README.md#계약-버전의-의미), [payloads.ts](../../../scripts/lib/payloads.ts)

**소비자 연결.** 사용자 확인에 따르면 sas-webfront의 `src/pages/news/wiki/markdown/slug.ts`에는 기존 두 함수의 복사본이 있고, 공개 래퍼가 나오면 그 복사본을 제거할 예정이다. 위키 응답은 `md`·`meta`·`status`, summary는 문서 UUID·`breadcrumb`과 메타데이터, feeds는 피드와 문서 UUID를 싣는다. 제목 id는 어느 응답에도 없다. 본문과 목차는 같은 제목 텍스트에서 계산한 id를 공유하고, `breadcrumb.join('/')`으로 문서 경로를 기존 UUID·라우트에 연결한다. 점프는 한 번 디코딩한 fragment의 id를 찾는다. 새 gitlink와 렌더러는 별도 소비자 저장소에서 같이 배포한다. [sas-webfront #96](https://github.com/dkfqkeorkfl/sas-webfront/issues/96), [wiki schema](../../../scripts/schema/wiki.schema.json), [summary schema](../../../scripts/schema/summary.schema.json), [feeds schema](../../../scripts/schema/feeds.schema.json)

## 집행 문법

- `fromMarkdown(body, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })`로 CommonMark와 GFM을 해석한다. ATX·Setext 제목, GFM 표·각주 안의 링크, 인라인·참조·자동 링크를 순회한다. 참조 정의는 같은 문서에서 찾아 사용 위치를 보고한다. 제목 텍스트는 `toString`으로 구하되 HTML과 이미지 alt를 포함할 수 있는 기본 옵션과 금지 노드 판정을 구분한다. 인라인 링크의 표시문·인라인 코드의 값 등은 소비자 제목 텍스트와 fixture로 맞춘다. 각주 자동 id는 제목 색인 밖이다. [CommonMark](https://spec.commonmark.org/0.31.2/), [GFM](https://github.github.com/gfm/)
- 본문 h1, 빈 기본 id, 문서 안의 중복 기본 id를 진단한다. 링크 대상 색인에는 유효한 h2~h6의 기본 id만 둔다. 펜스·들여쓰기 코드·인라인 코드 및 이스케이프된 위키링크 예시는 제외한다. `[[ ]]` 잔존은 원문 위치에서 검사한다. AST `text.value`는 이스케이프를 잃을 수 있고, raw 파이프는 테이블에서 위키링크를 두 셀로 끊을 수 있다. 이미지·이미지 참조와 raw HTML 링크·수동 id는 허용 대상에서 제외한다.
- 첫 리터럴 `#`에서 경로와 fragment를 나눈다. 경로는 세그먼트마다 한 번 디코딩한 뒤 출발 문서 디렉터리 기준 POSIX 경로로 계산하고, 인코딩된 경로 구분자·vault 밖 이탈·루트 기준 표기를 거부한다. `foo.md`는 같은 폴더의 정확한 파일, `#id`는 자기 문서를 가리킨다. 확장자 없는 basename 검색은 없앤다. 외부 HTTP(S)는 구문과 스킴을 검사한다. [상대 URI 참조](https://www.rfc-editor.org/rfc/rfc3986#section-4.2), [GitHub 상대 링크](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#relative-links)
- fragment는 percent decode를 한 번 적용해 기본 id와 정확히 비교한다. 잘못된 인코딩은 오류이며 `+`는 그대로 비교한다. 제목에 괄호·`#`·`%`가 있더라도 변환기가 직렬화하는 값은 R1으로 계산한 id다. 파일 경로는 세그먼트별로 공백을 `%20`, 괄호·`#`·`%` 등 구문 문자도 인코딩한다. 한글은 읽을 수 있는 표기를 쓸 수 있다. [CommonMark 링크](https://spec.commonmark.org/0.31.2/#links), [URL percent-encoding](https://url.spec.whatwg.org/#percent-encoded-bytes)

## 변경 대상과 검증 배치

| 기존 위치                                      | 변경할 심볼과 책임                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/parse.ts`                         | 파일·머리말 및 `derivePathAndBreadcrumb` 유지. `extractHeadingsWithLines`·`HeadingWithLine`은 AST 제목 추출로 대체한다. `slugifyHeading`·`withDedupSuffix`를 삭제하고 R1은 공개 래퍼로 제공한다. `Wikilink`·`WIKILINK_RE`·`extractWikilinks`·`extractBlockIds`를 제거한다.                                                                                                                                                                                 |
| `scripts/lib/derive.ts`·`parseVault.ts`        | `checkAnchorExists`, `buildBasenameIndex`, `makeTargetResolver`, `ResolvedDocument`·`AnchorDocument`·`TargetResolution`·`TargetResolver`, `DerivedVault.pathToDoc`·`resolveTargetPath`를 제거한다. 블록 오류용 `filePath` 선택 필드와 집행 전용 `context.derived`도 정리한다. `context.headState`는 제품 테스트가 쓴다.                                                                                                                                    |
| `harness/wiki-documents/documentIntegrity.ts`  | `collectDeadlinks`·`collectDocumentDeadlinks`를 정확한 경로·기본 id 판정으로 교체한다. `gateDeadlinks`·`formatDeadlinks`의 동명 후보·경고 기반 분기를 정리하고 없는 문서·앵커의 위치와 사유를 실패로 보고한다.                                                                                                                                                                                                                                             |
| `scripts/test-utils/githubSlug.ts`·README 가드 | 근사 함수를 제거하고 유틸에는 README 스캔 지원만 둔다. `readme.invariant.source-scan.test.ts` AC1은 공개 `slug`로 제목 id를 만든다. AC3의 두 슬러거 차이 단언은 `slug('dev / prod') === 'dev--prod'`와 실제 README `#dev--prod` 해소의 양성 확인으로 대체한다. AC2는 확인된 리터럴 기대값을 유지하고, 근사 전용 pin·AC6의 구두점 목록은 그 근거가 사라지므로 제거한다. AC4는 기본 id 중복을 검사한다. 펜스와 README 내부 링크의 출처·대상 검사는 유지한다. |

[README 앵커 유틸](../../../scripts/test-utils/githubSlug.ts), [README 차이 단언](../../../scripts/__tests__/readme.invariant.source-scan.test.ts#L166)

현재 README에 기존 스캔 도우미와 2.0.0 슬러그 규칙을 적용했을 때 제목 41개, 내부 앵커 참조 26개에서 누락과 기본 id 중복은 각각 0개였다. 구현 커밋에서는 실제 테스트로 확인한다.

**발췌.** 이전 스캔에서 `deriveExcerpt`가 읽을 수 있는 첫 문단에 위키링크가 있는 문서는 12개였다. `stripMarkdown`은 새 인라인 링크의 표시문만 남기고 기존 평문 160자 제한을 적용한다. 변환 표기와 기존 인라인 링크를 대상으로 이스케이프된 라벨·괄호 목적지·한글·공백 경로를 확인한다. 파서는 집행 쪽에 두고 제품은 링크 표시문 추출에 필요한 한정된 평문 처리만 한다. [derive.ts](../../../scripts/lib/derive.ts)

- **제품 검사**는 `scripts/lib/__tests__`·`scripts/__tests__`에 둔다. 공개 함수의 상태 없음·인스턴스 초기화·접미사 충돌, 발췌, wire·로드 경계를 확인한다. 구문 전환 뒤 기존 `parse.test.ts`·`derive.test.ts`·`derive.contract.test.ts`의 위키링크·블록·basename 검사를 새 하네스 규칙에 맞춰 이관하거나 제거한다.
- **실제 집행**은 `harness/enforce/__tests__/wikiDocuments.guard.test.ts`에 둔다. 파일별 작성 규칙과 dev/prod의 각 참조를 검사하고 파일·줄·목적지·사유를 표시한다.
- **하네스 자체 회귀**는 `harness/wiki-documents/__tests__`에서 합성 문서로 펜스·인라인 코드, Setext, 테이블 파이프, 각주, 중복·빈 id, 동명, 자기 문서, 공백·percent decode, 비허용 스킴, draft·disable을 검사한다. 기본 `test`·`test:ci`는 제품과 실제 문서 집행을 실행하며, 합성 회귀는 별도 `harness-self` 프로젝트가 맡는다. [sas-devc 기준 결정](../../memory/decisions/sas-devc-harness-baseline.md), [vitest.config.ts](../../../vitest.config.ts)

## 커밋별 전환 순서

| 커밋                     | 포함할 변경과 통과 조건                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. R1 모듈과 계약        | 공개 래퍼와 고정 의존성·lockfile, Knip entry, 공개 계약 판독기·fixture, 런타임 경계 가드를 추가한다. README 검사도 같은 커밋에서 R1 양성 단언으로 전환한다. 기존 실제 문서에는 기존 위키링크 해석을 유지한다. 공개 모듈·README·CLI·기존 실제 문서 가드가 통과해야 한다.                                                                                                                                    |
| 2. 집행기 준비           | 고정 AST 패키지와 검사 모듈을 제품 그래프 밖에 둔다. 합성 문서의 작성·참조 판정과 변환 사본의 R1 결과를 검사한다. 실제 corpus에는 기존 가드를 유지한다. 새 코드의 의미 있는 호출은 하네스 자체 회귀에 두고 Knip·타입·기존 실제 문서 가드를 통과시킨다.                                                                                                                                                     |
| 3. 문서와 가드 동시 전환 | 66개 문서·289건의 변환, 새 실패 조건 연결, 발췌 교체, 레거시 모듈과 기존 구문 테스트 제거를 한 커밋에 담는다. 변환 사본의 AST 진단을 dev/prod 양쪽에서 먼저 0으로 만들고 필요한 작성 오류 수정도 함께 반영한다. `[[ ]]` 잔존 및 없는 링크 실패는 이 커밋부터 실제 corpus에 적용한다. README·CLI 로드 검사·실제 문서 집행·CI build가 모두 통과해야 한다. 소비자는 이 시점의 gitlink를 전환 대상으로 삼는다. |

pre-push는 작업 트리의 타입·린트·서식·Knip·중복·시크릿 검사와 `test:strict`를 실행한다. CI는 대상 커밋에서 정적 검사와 `test:ci`(제품·실제 문서 집행), build를 실행한다. 단계별 검토에서는 해당 커밋을 독립적으로 검사한다. [pre-push](../../../.husky/pre-push), [CI](../../../.github/workflows/ci.yml), [package.json](../../../package.json)

## 변환과 데이터 영향

1. 같은 스냅샷에서 `정확한 전체 경로 → 유일한 basename` 순으로 기존 대상을 해석한다. 앵커는 기존 해석을 사용해 **대상 문서의 실제 제목 노드**를 고른 뒤 그 렌더 텍스트에 R1을 적용한다. 기존 fragment는 제목을 찾는 입력이고 새 fragment의 슬러그 입력은 아니다. 매칭이 없거나 후보가 여러 개거나 구 파서와 새 AST의 제목 위치가 어긋나면 자동 치환 전에 목록으로 낸다.
2. 앵커 9건 중 3건이 바뀐다. `교차-투자·중복-관계` 2건은 제목 `교차 투자·중복 관계`에서 계산한 `교차-투자중복-관계`로, `xAI·X-Corp-합병이-선례가-되지-못하는-이유` 1건은 제목 `xAI·X Corp 합병이 선례가 되지 못하는 이유`의 `xaix-corp-합병이-선례가-되지-못하는-이유`로 간다. `달러인덱스(DXY) 메커니즘`의 R1은 `달러인덱스dxy-메커니즘`이다. 변환표에서 9건을 개별 대조한다. 외부에 저장한 딥링크는 제목 id 227개 변경의 영향을 받을 수 있다. [안트로픽-동맹](../../../wiki/Anthropic-Ally/안트로픽-동맹.md), [Tesla-SpaceX 합병논의](../../../wiki/GroupX/Tesla-SpaceX-합병논의.md)
3. 281건은 `[[`와 `]]` 사이에 작성한 대상 표기를 라벨로 보존한다. `[[company/삼성전자]]`는 `[company/삼성전자](../company/삼성전자.md)`, `[[#갱신-트리거]]`는 `[#갱신-트리거](#갱신-트리거)`가 된다. 표시가 있는 8건은 첫 대상·표시 구분자 이후를 라벨로 쓴다. 표의 이스케이프된 구분자 `\|`도 위키링크 안에서는 대상·표시 경계로 읽는다. 라벨 자체의 리터럴 파이프는 GFM 셀에서 `\|`로 직렬화한다. 괄호·대괄호·역슬래시 등의 필요한 마크다운 이스케이프로 화면 글자를 보존한다. 공백 경로 예시는 `[원화 강세](../../TREND/2026-08/27.%20원화%20강세.md)`다. [GFM 테이블 이스케이프](https://github.github.com/gfm/#tables-extension-)
4. 치환은 원문 본문의 링크 구간에만 적용하고 코드·머리말·개행·구간 밖 문자를 보존한다. 파이프로 AST 셀이 갈라지는 레거시 사례는 원문에서 해석하고, 치환 후 GFM 재파싱으로 라벨·목적지와 표의 열 수를 확인한다. dry-run에서 소스 파일·줄, 원문과 새 링크, 경로·제목 매칭을 표로 낸다. 289건 대조, 두 번째 실행 변경 0건, dev/prod 무결성 및 문서 diff 검토를 전환 조건으로 둔다.

**업데이트 시각.** `getFileHistory`는 파일별 `git log --follow --find-renames`의 `%aI`(작성자 시각)를 읽고, `getFileCommitDates`는 최신 항목의 시각을 `updated`로 돌려준다. 66개 문서를 한 커밋에서 바꾸면 모두 최신 변경 이력이 교체되며, 각 환경에서 `updated`를 싣는 문서는 동일한 변환 커밋 시각을 보낸다. 비활성 스텁에는 wire `updated`가 없고 draft는 prod에서 빠진다. `SOURCE_DATE_EPOCH`이 없고 변환 커밋 시각이 보이는 문서의 최대 `updated`라면 summary `generatedAt`도 그 시각으로 바뀐다. 환경변수는 summary `generatedAt`만 덮으며, feeds의 `generatedAt`은 피드 항목 시각을 사용한다. 문서 UUID와 `created`는 유지된다. [git.ts](../../../scripts/lib/git.ts#L350), [derive.ts](../../../scripts/lib/derive.ts#L97), [parseVault.ts](../../../scripts/lib/parseVault.ts#L77)

소비자가 `updated`로 최신순을 정렬하거나 갱신을 표시하면 다수 문서가 한꺼번에 최신으로 보일 수 있다. 문서 변환을 내용 개정·피드 발행과 분리한 커밋으로 묶고 배포 전에 dev/prod summary의 바뀐 날짜와 개수를 비교해 알린다. 현행 이력 계약 안에서는 날짜 변화를 수용하는 안을 권장한다. 기술 변환을 갱신 목록에서 제외해야 한다면 Git 이력 해석이나 소비자 표시 정책을 별도로 결정한다. `SOURCE_DATE_EPOCH`만으로 개별 `updated` 변화를 완화할 수 없다.

로컬 설정과 호출 경로를 대조했고, R1의 고정 버전 구현과 실제 제목으로 3건의 fragment 결과를 확인했다. 새 의존성 설치, AST 전수 판정, 가드 실행과 소비자 브라우저 점프는 구현 단계에서 확인한다.

## 호출자 확인 필요

1. **중복 접미사의 소비자 전환.** 공개 래퍼의 첫 중복은 확정된 `-1`이다. 현행 복사본의 `-2`와 다른 방어 결과가 기존 딥링크나 검사 전 미리보기에 영향을 주는지 확인한다. 호환 처리가 필요한 실사용이 없다면 소비자 복사본 제거를 권장한다.
2. **비활성 문서 앵커.** 가시 disable 스텁을 가리키는 문서 링크는 유지한다. 본문으로 이동할 수 없는 스텁의 fragment는 실패시키는 안을 권장한다. 소비자가 비활성 문서의 본문과 id를 실제로 렌더하는 경로가 있다면 확인 후 허용 범위를 정한다.
3. **변환기 수명.** `/tmp/sas-wiki-markdown-links/`의 일회성 도구와 검토 가능한 문서 diff를 권장한다. 재실행 코드를 버전 관리할 필요가 있으면 `scripts/migrations/convertWikiLinks.ts`를 별도 커밋에 두고 변환 후 제거한다. 이 경우에도 모든 커밋에서 Knip과 실제 문서 가드를 통과시킨다.
4. **래퍼 의존성 선언 위치.** 공개 모듈의 직접 의존성이므로 `dependencies`의 정확 버전 `2.0.0`을 권장한다. 소비자가 모든 빌드에서 서브모듈 dev 의존성까지 설치하기로 계약하면 `devDependencies`도 가능하다. 두 방식 모두 동일한 조회 경로 불도달을 검증한다.
5. **내부 쿼리·빈 fragment.** `문서.md?키=값`과 `문서.md#`에는 확정된 의미가 없다. 하나의 목적지 표기를 유지하도록 둘 다 오류로 처리하는 안을 권장한다. 소비자가 쿼리나 문서 상단 이동을 사용한다면 해석과 집행 정책을 함께 정한다.
