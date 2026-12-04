# sas-wiki

마크다운 vault(→ [저장소 구조](#저장소-구조) 에서 정의) 와 **git 히스토리**를 입력으로 받아, 위키 화면과 뉴스 피드에 필요한 JSON 을 CLI 로 뱉는 데이터 리포지토리다.

서버가 아니다. `node scripts/<이름>.ts` 로 실행하면 endpoint CLI 는 stdout 에 JSON 한 줄을 낸다. 빌드 경로는 `summary --out` 이 summary 아티팩트를, `feeds --out` 이 feeds 아티팩트를, 문서 집행 테스트가 검사 리포트를 쓴다 — [산출물](#산출물). 소비자(개발 서버·미래의 실서버)는 프로세스를 띄워 stdout JSON 을 받아간다.

**검사와 생성은 호출 순서로 연결한다.** 일반 `test`가 기능과 실제 문서의 오류를 검사하고, `build`는 summary·feeds를 생성한다. CI는 테스트를 통과한 같은 커밋을 빌드한다. 생성·조회는 전체 작성 규칙과 ID 이력을 다시 감사하지 않는다 — [게이트는 어디서 도는가](#게이트는-어디서-도는가).

핵심 아이디어 두 개만 알면 나머지는 따라온다.

1. **문서의 정체성은 경로가 아니라 frontmatter**(문서 맨 위 `---` 로 감싼 YAML 블록)**에 적힌 UUIDv7 `id`** 다. 그래서 문서를 옮기고 이름을 바꾸고 전면 재작성해도 과거 뉴스가 그 문서를 계속 가리킨다.
2. **`feed:` 커밋 하나가 뉴스 카드 하나**다. 뉴스는 별도 파일에 손으로 적는 게 아니라 커밋에서 유도된다. 그래서 피드는 그 자체로 변경 이력이자 감사 추적이 된다.

---

## 빠른 시작

```bash
pnpm install                 # 최초 1회 (의존성 + git 훅 설치 — 아래 git 훅과 CI)

pnpm run test                # 기능 테스트 + 실제 문서 집행(dev/prod)
pnpm run test:strict         # 같은 대상 + 커버리지·순서 섞기(pre-push·CI 게이트)
pnpm run build-dev           # summary 아티팩트 → feeds 아티팩트
pnpm run summary --env dev   # 화면 뼈대(문서 목록·폴더 트리·태그), stdout 전용
pnpm run feeds --env dev --count 20
pnpm run wiki                # 마크다운 1건 파싱 — 대상 파일은 package.json 이 고정한다
```

`--env dev` 는 초안(draft) 문서까지 전부 보고, `--env prod` 는 초안을 뺀다 — 자세한 건 [dev / prod](#dev--prod).

플래그는 `--` 없이 그대로 이어 붙인다. 이 리포의 pnpm(11 이상)은 `--` 를 스크립트에 그대로 넘기는데, 세 스크립트(`summary`·`feeds`·`wiki`)는 위치 인자를 받지 않으므로 `pnpm run summary -- --env dev` 는 `알 수 없는 인자: --` 로 exit 2 다.

스크립트를 직접 불러도 된다. 결과는 같다.

```bash
node scripts/feeds.ts --env dev --count 20
```

<!-- contract:invocation -->

호출 형태의 정본은 공개 계약 파일 `scripts/contract.json` 이다. CLI 옵션·종료 코드·산출물 경로·응답 스키마 목록을 담는다. 상류(개발 서버)는 이 파일을 읽거나 대조해 어긋남을 알아챈다.

- `node scripts/<name>.ts` — **정식**. 소비자가 써야 하는 형태다. Node 24 가 타입을 지우고 직접 실행하므로 빌드가 필요 없다.
- `pnpm run <name>` — **예정**. 추후 소비자가 이 형태만 쓰도록 바꿀 예정이다. 그래서 `package.json` 의 `summary`·`feeds`·`wiki` 스크립트 이름은 바뀌면 안 되는 계약이다.

`pnpm run` 에서는 플래그 앞에 `--` 를 붙이지 않는다(붙이면 exit 2).

CLI 옵션을 추가하거나 바꾸면 `scripts/contract.json` 도 함께 고친다.

<!-- /contract:invocation -->

---

## 저장소 구조

```text
wiki/**/*.md            문서 원본. 폴더 구조가 곧 위키의 계층이다
  dev/**                개발용 예제 문서 — 이 폴더 아래는 전부 draft 다(아래 dev / prod)
scripts/
  summary.ts            엔드포인트 겸 생성기 — 화면 뼈대 + summary 아티팩트
  feeds.ts              엔드포인트 겸 생성기 — 뉴스 피드 + feeds 아티팩트
  wiki.ts               엔드포인트 — 마크다운 파일 1건 파싱(판정 없음)
  contract.json         공개 계약 파일 — 호출 형태·CLI 옵션·종료 코드·산출물 경로·스키마 목록(정본, 「빠른 시작」 참고)
  checkDocIds.ts        커밋 직전 훅 — 문서 id 를 판단해 채우거나 커밋을 막는다(엔드포인트 아님)
  lib/                  공용 부품 (파싱·git 워크·payload)
  schema/               JSON Schema 6종 — 아래 산출물 참고
harness/wiki-documents/  문서 검사 정책과 __tests__(수동 회귀·설정 연결 계약)
harness/enforce/         공용 하네스 승인·정책 파일(규칙 결정·인라인 억제 승인·이름 토큰·사례 ID·텍스트 요구 조건 등)과 __tests__(자동 집행 테스트)
harness/test-utils/      하네스 테스트의 공통 지원 코드
cache/                  발행 아티팩트(gitignore)
logs/                   생성 리포트(gitignore)
ignore-feeds.json       잘못 발행한 피드를 억제하는 목록(tombstone). 아래 피드 발행법 참고
.husky/                 git 훅 — 커밋 직전 문서 id·lint-staged(시크릿 검사 포함), push 직전 타입·린트·포맷·미사용 코드·중복·시크릿·테스트+커버리지
.github/workflows/      CI — PR·main push 에서 시크릿·포맷·린트·미사용 코드·중복·타입·테스트·build
```

## 산출물

`build`/`build-dev` 체인이 summary → feeds 순서로 만든다. 경로와 버전은 아래가 정본이다.

<!-- contract:artifacts -->

| 산출물     | 경로                                     | 무엇                                    |
| ---------- | ---------------------------------------- | --------------------------------------- |
| summary    | `cache/summary.<env>.json`               | 화면 뼈대. **유일한 wire 아티팩트**     |
| feeds      | `cache/feeds.<env>.json`                 | 최근 200건 윈도우. 응답과 **같은 형태** |
| 리포트     | `logs/wiki-validation-report.<env>.json` | 문서 집행 테스트의 제외·prune 진단      |
| 리포트(문) | `logs/wiki-validation-report.<env>.txt`  | 위와 같은 내용의 사람용                 |

- 봉투는 `schemaVersion: 1` 을 싣는다. summary·feeds 아티팩트와 wire 페이로드가 같은 값을 쓴다.
- **빌드 쓰기 순서는 summary → feeds다.** 검사 보고서는 테스트가 생성하며 필수 빌드 단계가 아니다. 도중에 죽으면 뒤 단계 산출물이 갱신되지 않는다.
  신선도 판정은 없고, 호출자는 빌드를 명시적으로 다시 실행해야 한다.
- 생성기는 재생성 건너뛰기를 하지 않는다. 같은 입력을 주면 같은 payload 를 계산하고, 쓰기 여부는 호출자가
  명시한 출력 경로가 결정한다.
- 독자는 발행물을 **전면 불신**한다. 부재·파싱 실패·버전 불일치·env 불일치를 실패로 보고, 옛 계약과 새
  계약을 동시에 지원하지 않는다.

스키마는 역할이 둘로 갈린다. 상류가 받는 응답 스키마는 `summary`·`feeds`·`wiki` 셋이고, `scripts/contract.json` 의 `endpoints.<이름>.stdout` 이 가리킨다. 나머지 셋(`wiki-frontmatter`·`wiki-validation-report`·`ignore-feeds`)은 이 리포 안에서 문서·검사 리포트·억제 목록을 검사하는 내부용이라 상류가 읽을 필요가 없다. `contract.json` 의 `schemas` 에는 여섯 모두 실린다.

스키마 6종(`scripts/schema/`):

| 파일                                 | 무엇                                              |
| ------------------------------------ | ------------------------------------------------- |
| `wiki-frontmatter.schema.json`       | 문서 frontmatter                                  |
| `summary.schema.json`                | summary wire                                      |
| `feeds.schema.json`                  | feeds 페이지 — 응답과 발행 아티팩트가 같은 형태다 |
| `wiki-validation-report.schema.json` | 문서 검사 리포트                                  |
| `ignore-feeds.schema.json`           | 억제 목록                                         |
| `wiki.schema.json`                   | wiki 응답 — 3키 객체 또는 null                    |

<!-- /contract:artifacts -->

용어 두 개를 먼저 못 박는다.

- **vault** — `wiki/` 아래의 마크다운 문서 전체. 이 리포에서 "데이터" 라고 하면 이것이다.
- **엔드포인트** — 소비자가 프로세스로 띄워 JSON 페이로드를 받아가는 세 스크립트(`summary`·`feeds`·`wiki`). 문서 집행은 Vitest 테스트로 실행한다.

각 엔드포인트 파일은 **순수 함수 export + 얇은 CLI 가드**의 이중 모드다. 함수 export 는 테스트와 리포 내부 재사용을 위한 것이고, **바깥 소비자에게 노출되는 계약은 프로세스 경계(CLI)뿐이다** — 이유는 아래 [누가 이걸 소비하나](#누가-이걸-소비하나) 에 있다. 서빙 로직은 어디에도 없다.

---

## 데이터 모델

### 문서 — 위키의 단위

문서 하나 = `wiki/` 아래 마크다운 파일 하나. **frontmatter**(문서 맨 위 `---` 로 감싼 YAML 블록)가 메타데이터, 그 아래가 본문이다.

```markdown
---
id: '01088d26-ee68-7a11-b53c-398f328d520e'
type: company
status: active
aliases: ['Samsung', '005930']
tags: ['반도체', '메모리']
meta:
  ticker: '005930'
  sector: '반도체'
  exchange: 'KOSPI'
---

## 개요

삼성전자는 …
```

### 문서 id — 정체성은 경로가 아니다

`id` 는 **UUIDv7** 이고, 새 문서를 커밋할 때 [커밋 훅](#git-훅과-ci)이 채운다. 한 번 정해지면 바뀌지 않는다. 내용 안에 살기 때문에 이동·이름변경·전면재작성을 모두 견딘다.

id 에는 게이트 세 개가 걸린다.

| 게이트 | 내용                                                                    | 어디서 도는가              |
| ------ | ----------------------------------------------------------------------- | -------------------------- |
| 형식   | UUIDv7 패턴에 맞아야 한다                                               | 커밋 훅 · 문서 집행 테스트 |
| 불변성 | **id 줄을 마지막으로 바꾼 커밋의 바로 전 id** 와 지금 id 가 같아야 한다 | 커밋 훅 · 문서 집행 테스트 |
| 유일성 | 살아 있는 문서끼리 id 가 겹치면 안 된다 ([불변식](#불변식-5종) 8)       | 문서 집행 테스트           |

문서 집행 테스트는 pre-push와 CI의 일반 테스트에 포함된다([git 훅과 CI](#git-훅과-ci)). 생성·조회는 이 감사를 반복하지 않는다. 검증된 커밋에서 산출물을 생성하는 책임은 호출자에게 있다.

불변성은 git blame 으로 판단한다. id 줄을 마지막으로 바꾼 커밋을 찾아 그 **바로 전** 값(전)과 지금 값(후)을 비교한다.

| 전(바로 전 값)                | 후(지금 값)                   | 판단                        |
| ----------------------------- | ----------------------------- | --------------------------- |
| 없음 · 빈 값 · 형식이 틀린 값 | UUIDv7                        | 정상 — 처음 등록이다        |
| UUIDv7                        | 같은 UUIDv7                   | 정상                        |
| UUIDv7                        | 다른 UUIDv7                   | **변경** — `ID_TAMPERED`    |
| UUIDv7                        | 없음 · 빈 값 · 형식이 틀린 값 | **훼손** — 커밋 훅이 막는다 |
| 없음 · 빈 값 · 형식이 틀린 값 | 없음 · 빈 값 · 형식이 틀린 값 | 미등록 — 커밋 훅이 채운다   |

비교는 줄 글자가 아니라 해석한 값으로 한다 — 따옴표·공백만 바꾼 커밋은 변경이 아니다. 바꿨다가 되돌린 id 도 **변경**이다(되돌린 커밋의 바로 전 값과 다르다).

**지운 경로에 다시 문서를 만들면 그건 복원이 아니라 새 문서다.** 새 id 를 받는다(커밋 훅이 채운다). 경로는 정체성이 아니고, 과거 피드는 삭제 직전의 id 를 그대로 싣기 때문에, 같은 경로에 옛 id 를 다시 쓰면 그 과거 피드가 엉뚱한 새 내용을 가리키게 된다. 문서 집행 테스트가 이걸 별도 게이트로 막는다.

피드 id 와는 폭으로 구분된다 — 문서 id 는 UUIDv7, 피드 id 는 12자리 hex 라 절대 충돌하지 않는다.

시간을 건너뛰는 참조(피드·태그·트리)는 **id** 로, 지금 이 순간의 스냅샷과 URL 은 **현재 경로**로 가리킨다.

### 계층 — 폴더가 곧 경로다

문서의 위치는 frontmatter 에 적지 않는다. 폴더 구조에서 유도한다.

```text
wiki/company/삼성전자.md
        → breadcrumb = ["company", "삼성전자"]
        → path       = "company/삼성전자"   (breadcrumb.join('/'))
```

**문서**의 계약에는 문자열 `path` 필드가 없다 — summary 의 `docs[]` 를 봐도 `breadcrumb` 뿐이고, 경로는 거기서 만든다. (`tree[]` 는 문서가 아니라 폴더 노드라 `path` 를 직접 갖는다. wiki CLI 응답에는 `path` 가 없고, 소비자(서버 층)가 응답에 얹는 값이다.)

### 피드 — 커밋 하나가 뉴스 하나다

`feed:` 로 시작하는 커밋 하나가 뉴스 카드 하나가 된다. 커밋 제목이 헤드라인, 본문이 카드 본문, 그 커밋이 건드린 문서들이 "관련 문서" 칩이 된다.

뉴스를 별도 파일로 관리하지 않는 이유: 그렇게 하면 "무엇이 바뀌었나"(git)와 "무엇이 뉴스인가"(파일)가 따로 놀다가 반드시 어긋난다. 커밋에서 유도하면 둘이 구조적으로 같은 것이 된다.

피드가 문서를 가리킬 때는 **그 커밋이 건드린 경로**를 기준으로, 그 문서가 마지막으로 존재한 커밋(삭제됐다면 삭제 직전)의 frontmatter id 를 읽어 해석한다. 이름변경 추적에 기대지 않고, id 를 읽을 수 없으면 그 참조를 걷어낸다. 그래서 문서를 옮겨도 과거 뉴스가 살아 있다.

---

## CLI

### 공통 계약

세 엔드포인트의 규약이다. wiki는 `--file`만 받고, summary·feeds가 `--vault`·`--env`를 받는다.

| 항목      | 계약                                                                |
| --------- | ------------------------------------------------------------------- |
| 성공 출력 | **stdout 에 JSON 한 줄** + 개행                                     |
| 실패 출력 | stderr 에 에러 메시지 + 0 이 아닌 [종료 코드](#종료-코드)           |
| `--vault` | 생략하면 **이 스크립트가 속한 리포 루트**. 현재 디렉토리와 무관하다 |
| `--env`   | `dev` \| `prod`. 생략하면 `prod`                                    |
| 위치 인자 | 받지 않는다. 전부 이름 있는 플래그다                                |

`--vault` 기본값은 cwd 폴백이 아니라 `import.meta.url` 에서 유도한다. 어디서 부르든 자기 리포를 읽으므로 엉뚱한 디렉토리를 파싱하는 사고가 나지 않는다. 다른 vault 를 읽으려면 명시적으로 `--vault <경로>` 를 준다.

`--env` 는 **fail-closed** 다 — **미지정**이면 prod 로 떨어진다. 실수하면 더 많이 보이는 쪽이 아니라 **더 적게 보이는 쪽**으로 잘못된다.

단 **오타는 조용히 폴백하지 않는다.** 열거값(`dev`\|`prod`)이 아닌 값은 summary·feeds 모두 [exit 2](#종료-코드) 로 끊는다. `--env Dev` 하나로 dev 예제를 본다고 믿는 사람이 prod 산출물을 받는 것(반대 방향이면 미공개 데이터 누출)을 막기 위해서다. 여기서 막는 것은 **오타뿐**이고, 미지정은 여전히 prod 다.

### summary

화면 뼈대. 사이드바 트리·태그·검색 색인·필터에 필요한 것만 담고 **본문은 담지 않는다**. 기본 실행은 아무 파일도 쓰지 않고 stdout 에 summary payload 한 줄만 낸다.

```bash
node scripts/summary.ts [--vault <dir>] [--env dev|prod]
                         [--out <file>]
```

| 플래그  | 의미                                                           |
| ------- | -------------------------------------------------------------- |
| `--out` | summary 아티팩트 경로. 상대 경로는 `--vault` 기준으로 해석한다 |

기본 실행은 캐시 봉투를 만들지 않는다. 산출물 발행은 명시 출력 경로를 받은 빌드 경로가 담당한다.

### feeds

뉴스 피드. 커서 위치에서 `--count` 건을 git 히스토리에서 직접 계산한다 — 억제 반영·커서 페이징까지 여기서 끝난다.

```bash
node scripts/feeds.ts [--vault <dir>] [--env dev|prod]
                       --count <n> [--after <cursor>]
                       [--doc <docId>] [--ignore <file>] [--out <file>]
```

| 플래그     | 기본값          | 의미                                                                          |
| ---------- | --------------- | ----------------------------------------------------------------------------- |
| `--count`  | **필수**        | 페이지 크기(1 이상 정수). 누락·무효면 [exit 2](#종료-코드) — 조용한 폴백 없음 |
| `--after`  | 없음            | 커서. 반환값의 `nextCursor` 를 **그대로** 넘긴다(12자리 소문자 16진수)        |
| `--doc`    | 없음            | 문서 id. 해당 문서를 가리키는 항목만 반환한다                                 |
| `--ignore` | 없음(억제 없음) | 억제 목록 파일 경로. 상대 경로는 `--vault` 기준                               |
| `--out`    | 없음            | feeds 아티팩트 생성 모드. stdout 은 비고 상대 경로는 vault 기준               |

빌드 체인은 `--count 200 --ignore ignore-feeds.json --out cache/feeds.<env>.json` 을 넘긴다. 200은 그 인자 자체가 소유하는 윈도우 크기이며 별도 상수는 없다.

`--count` 에 기본값이 없는 것은 의도다. 오배선(`abc`·`0`·`-5`·`1.9`)이 조용히 어떤 개수로 흡수되면 그 실패는 관측되지 않는다 — 값이 1 이상의 정수 표기가 아니면 끊는다.

억제도 명시 인자로만 걸린다. 파일이 vault 에 있다는 이유로 자동 적용되지 않으므로, 억제를 원하는 호출자(빌드 체인·서버)가 `--ignore` 를 붙인다.

```bash
# 1페이지 → items: bd8bf74279b0, 4eb6ee1c9d6b
#           nextCursor: "4eb6ee1c9d6b"
node scripts/feeds.ts --env dev --count 2
# 2페이지 — 1페이지 응답의 nextCursor 를 그대로 넘긴다 → items: eca3be1e87bd, fdabfe65a127
node scripts/feeds.ts --env dev --count 2 --after 4eb6ee1c9d6b
```

커서는 **불투명 문자열**이다. 클라이언트는 파싱·생성·수정·비교하지 않고 받은 값을 그대로 되돌린다 — 값이 마침 item `id` 와 같아도 그 계약은 그대로다.

`nextCursor` 가 `null` 인 것은 **히스토리 끝**을 뜻하며, 그것이 「끝」을 알리는 유일한 신호다. 억제가 밀집한 구간에서 `items` 가 0건이어도 커서는 끊기지 않는다(계속 넘기면 결국 전체를 지나간다).

순서는 **git 워크 순서**다 — 정렬 플래그를 붙이지 않으므로 `git rev-list` 기본 순서가 곧 페이지 순서이고 `nextCursor` 의 근거다.

### wiki

마크다운 파일 **1건을 파싱해** 원문과 머리말 투영만 낸다. 🔴 **어느 문서를 서빙할지 가르는 판정은 이
CLI 에 없다** — 명부 조회(있는 문서인가) · 비활성 스텁 · 발행 이력 조립은 전부 **호출자(서버 층)** 가
소유한다. 이 CLI 는 호출자가 이미 판정해 넘긴 파일 경로를 그대로 믿는다.

```bash
node scripts/wiki.ts --file <경로>
```

| 플래그   | 기본값   | 의미                                                     |
| -------- | -------- | -------------------------------------------------------- |
| `--file` | **필수** | 파싱할 마크다운 파일 경로. 누락이면 [exit 2](#종료-코드) |

🔴 `--vault` · `--env` · `--path` · `--summary` · `--ignore` 는 **없다.** 넘기면 `Unknown option` 으로
exit 2 다. vault·env 개념이 사라진 것은 이 CLI 가 더 이상 명부를 읽지 않기 때문이고, `--summary` 가
사라진 것은 아티팩트를 읽는 주체가 호출자로 옮겨갔기 때문이다.

산출 3키와 갈래별 종료 코드는 [wiki 반환값](#wiki-반환값) 절이 소유한다.

```bash
node scripts/wiki.ts --file "$PWD/wiki/KOSPI/삼성전자/삼성전자.md"
```

### 문서 검사

일반 `test`에는 스크립트 기능 테스트와 `harness/enforce/__tests__`의 집행 테스트(실제 문서 가드·공용 저장소 검사)가 포함된다. 실제 문서 가드는 파일명 제목·TREND/REPORT 날짜 규칙과 dev/prod의 문서·이력·참조·산출물 무결성을 검사한다.

```bash
pnpm run test
pnpm run test:strict
```

검사기 자체의 정상·위반 입력, 무력화 검출, 수집·훅·CI 설정 계약은 하네스를 개발할 때 집행 테스트와 함께 수동으로 실행한다.

```bash
pnpm run test:harness
```

실제 집행은 커밋 컨벤션 → 문서 제외(허용치 0) → 데드링크 → 피드 해석 실패 → 산출물 스키마(strict) → [불변식 5종](#불변식-5종)을 확인한다. 없는 문서·앵커는 기본 경고, 동명 문서 충돌은 실패다. 억제 목록의 파싱·스키마 오류는 실패이고 대응 피드 없는 오래된 억제 항목은 경고다.

확인 가능한 제외·prune·미해석 진단은 정책 실패 전에 `logs/wiki-validation-report.<env>.json`과 `.txt`에 남는다. 보고서 쓰기 실패도 테스트 실패다. 파싱 자체가 실패해 보고 재료를 얻지 못하면 파일 경로와 원인을 알린다.

```text
[wiki] env=dev total=6 included=6 excluded=0 prunedFeeds=0 unresolved=0 invalidExcludedRefs=0 sourceCommit=<40hex>
[wiki] docs=6 feeds=6 prune=1 prunedFeeds=0 unresolved=0 dropped=0 warnings=0
```

첫 줄은 실패 전 상태 요약이고 둘째 줄은 통과한 조립 결과의 통계다. 예시 값은 vault 상태에 따라 달라진다. 보고·경고 상세의 어휘는 다음과 같다.

<!-- contract:warning-labels -->

```text
[wiki] deadlink: <출처> -> [[대상]] (사유)
[wiki] dropped-feed: <sha> <제목>
[wiki] excluded: <경로> <사유 코드> <원인>
[wiki] invalid-excluded-ref: <sha> <경로>
[wiki] unpublished-feed: <sha> <제목>
[wiki] unresolved: <sha> <경로>
[wiki] warning: <sha> <사유>
```

<!-- /contract:warning-labels -->

경고는 테스트 실패가 아니다. feed 이력 오류는 SHA와 경로, 문서 오류는 경로와 원인을 포함한다. `build`의 feeds는 최근 200건을 저장하지만 문서 집행은 자르기 전 전체 피드도 검사한다.

### 게이트는 어디서 도는가

문서의 전체 작성 규칙·중복·ID 변경·삭제 ID 재사용·커밋 규약·deadlink·산출물 전체 불변식은 하네스의 실제 문서 가드가 소유한다. dev는 draft까지 검사하고 prod는 가시성 적용 후의 참조·산출물 정합도 확인한다.

<!-- contract:reason-codes -->

| 사유 코드          | 언제                                            |
| ------------------ | ----------------------------------------------- |
| `NO_FRONTMATTER`   | frontmatter 블록이 없다                         |
| `MISSING_TYPE`     | `type` 이 없다                                  |
| `SCHEMA_VIOLATION` | frontmatter 가 스키마를 어긴다                  |
| `DUPLICATE_PATH`   | 같은 경로가 둘이다                              |
| `DUPLICATE_ID`     | 살아 있는 문서끼리 id 가 겹친다(**둘 다** 제외) |
| `ID_TAMPERED`      | id 줄을 바꾸기 바로 전 id 와 지금 id 가 다르다  |
| `DELETED_ID_REUSE` | 삭제된 문서의 id 를 다시 썼다                   |

<!-- /contract:reason-codes -->

제외는 검사 재료의 문서·트리·태그·본문·피드 참조에 함께 반영하고 사유를 보고한다. 제외가 있으면 실제 집행은 실패한다. 생성기는 문서를 감사해 자동 정제하지 않는다.

생성·조회에 남는 것은 해당 동작에 필요한 인자·파일 읽기·파싱·환경 가시성·날짜/rename/삭제의 Git 조회·명시한 억제 목록의 읽기와 적용이다. 읽는 캐시가 있으면 그 스키마·환경·세대를 확인한다. wiki는 지정한 파일 한 개를 파싱한다.

### 종료 코드

<!-- contract:exit-codes -->

| 코드     | 뜻                                       |
| -------- | ---------------------------------------- |
| `exit 0` | 요청한 계산·생성 성공                    |
| `exit 1` | Git·파싱·파일 쓰기 등 기능 실행 실패     |
| `exit 2` | 알 수 없는 옵션·잘못된 환경 등 호출 오류 |

<!-- /contract:exit-codes -->

`--env` 오타는 조용히 prod로 떨어지지 않고 exit 2다. 미지정만 prod다. 문서 감사 전용 생성 옵션이나 별도 검증 CLI는 없다. 문서 오류는 일반 `test`로 확인한다.

---

## 반환 데이터형

세 엔드포인트의 반환값을 하나씩 본다. `summary`·`feeds` 예시는 이 리포의 예제 vault 를 `--env dev` 로 돌린 **실제 출력**이며, 길면 `…` 로 줄였다. `wiki` 는 `--env` 를 받지 않으므로 `--file` 로 예제 문서 1건을 돌린 출력이다.

summary 와 feeds 는 같은 `sourceCommit`(= 그 응답을 만든 커밋의 40자 해시, **세대 식별자**)을 가질 때만 한 세트다. 세대가 섞이면 참조가 조용히 깨지므로 소비자는 반드시 같은 세대끼리 묶어 쓴다. wiki 응답에는 `sourceCommit` 이 없으므로 세대 대조는 summary·feeds 로 한다.

### summary 반환값

<!-- contract:summary-payload -->

```jsonc
{
  "schemaVersion": 1,
  "env": "dev",
  "generatedAt": "2026-07-26T03:35:20.000Z",
  "sourceCommit": "5a624e1b9c2d0f3e8a71c4b5d6e2f9a0c8b3d417",
  "docs": [/* … */],
  "tree": [/* … */],
  "tags": {/* … */},
}
```

| 키              | 타입                 | 설명                                                                                                                 |
| --------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion` | `number`             | **내부 wire 계약 버전** — 릴리즈 버전이 아니다. 아래 「계약 버전의 의미」 참조                                       |
| `env`           | `string`             | `dev` \| `prod`. 경로와 **독립으로** 대조하기 위해 파일 안에도 싣는다                                                |
| `generatedAt`   | `string`             | **실행 시각이 아니다.** 가장 최근 문서 `updated`/피드 `ts` 에서 유도한 결정적 값(`SOURCE_DATE_EPOCH` 가 있으면 그것) |
| `sourceCommit`  | `string`             | 이 응답을 만든 커밋의 40자 해시. **세대 식별자**                                                                     |
| `docs`          | `SummaryDoc[]`       | 문서 목록. status 로 모양이 갈린다                                                                                   |
| `tree`          | `TreeNode[]`         | 폴더 트리 (재귀)                                                                                                     |
| `tags`          | `Record<태그, id[]>` | 태그 → 문서 id 역색인. active 문서만                                                                                 |

#### 계약 버전의 의미

`schemaVersion` 은 **이 리포 안에서만 쓰는 wire 계약 번호**다. 패키지 릴리즈 버전이 아니고, semver 도 아니다.

- **읽는 법은 등가 비교 하나뿐이다.** 소비자는 `===` 로 같은지만 본다 — 크다/작다를 따지는 코드는 어디에도 없고, "이 버전 이상이면 호환" 같은 규칙도 없다. 값이 다르면 **해석하지 않고 통째로 실패로 접는다**(옛 계약과 새 계약을 동시에 지원하지 않는다).
- **그래서 minor/patch 로 쪼개지 않는다.** 응답은 strict 로 검증하므로(`additionalProperties: false`) 필드를 **하나 추가하는 것도 소비자에겐 파괴적**이다. "안전한 추가" 라는 등급이 성립하지 않으니 나눌 축이 없다.
- **지금 값은 1이다.** 내부 R&D 단계의 계약 재구성이고, gitlink 배포는 업데이트를 강제할 수 있으므로 이전 내부 번호를 이어받지 않는다.
- 캐시 신선도 판정은 없다. 번호는 **계약 모양이 바뀌었음을 사람이 명시하는 표지**다.

**`docs[]` — status 로 갈리는 유니온.**

active 문서는 10키다.

```jsonc
{
  "id": "01088d26-ee68-7a11-b53c-398f328d520e",
  "breadcrumb": ["company", "삼성전자"],
  "title": "삼성전자",
  "status": "active",
  "type": "company", // concept | company | moc
  "tags": ["반도체", "메모리"],
  "aliases": ["Samsung", "005930"], // 검색용 별칭
  "excerpt": "삼성전자는 메모리·시스템 반도체와 …", // 본문 첫 문단 요약
  "created": "2006-01-02T22:05:05Z", // git 이 아는 생성 커밋 시각
  "updated": "2026-07-23T14:11:49+09:00", // 마지막 수정 커밋 시각
}
```

`status: "disable"` 문서는 **4키 스텁**만 남는다. 본문은 지우되 링크는 살려두기 위해서다 — 과거 피드나 위키링크가 이 문서를 가리키고 있어도 제목만은 보여줄 수 있다.

```jsonc
{
  "id": "01088d2a-97e8-7dcd-808d-3b7f9180fa79",
  "breadcrumb": ["concept", "온디바이스-AI"],
  "title": "온디바이스 AI",
  "status": "disable",
}
```

`created`/`updated` 는 frontmatter 에 적는 게 아니라 git 히스토리에서 유도한다. 적으면 검증이 거부한다.

**`tree[]` — 폴더 노드.**

```jsonc
[
  { "path": "company", "docs": ["01088d27-…", "01088d28-…", "01088d26-…"], "children": [] },
  { "path": "moc", "docs": ["01088d2c-…"], "children": [] },
  { "path": "tech", "docs": ["01088d29-…"], "children": [] },
]
```

`docs` 에는 **active 문서 id 만** 들어간다. 그래서 disable 문서만 있는 폴더는 노드 자체가 없다(이 리포의 예제 vault 에서 `concept` 이 트리에 없는 이유다). `path` 는 항상 그 문서들의 `breadcrumb.slice(0, -1).join('/')` 와 일치한다.

**`tags`**

```jsonc
{
  "메모리": ["01088d27-…", "01088d26-…", "01088d29-…"],
  "반도체": ["01088d27-…", "01088d28-…", "01088d26-…", "01088d2c-…"],
  "파운드리": ["01088d28-…"],
  "AI": ["01088d29-…"],
}
```

태그의 정본은 문서 frontmatter 다. 피드에는 태그가 없다(피드는 `keywords` 를 따로 갖는다).

<!-- /contract:summary-payload -->

### feeds 반환값

<!-- contract:feeds-payload -->

```jsonc
{
  "schemaVersion": 1,
  "env": "dev",
  "generatedAt": "2026-07-26T03:35:20.000Z",
  "sourceCommit": "5a624e1b…",
  "items": [/* … */],
  "nextCursor": null,
}
```

**`items[]` — 정확히 7키.**

```jsonc
{
  "id": "fdabfe65a127", // 커밋 해시 앞 12자리
  "ts": "2006-01-02T22:12:05Z", // author date
  "title": "삼성전자, HBM3E 12단 양산 승인", // 커밋 제목의 "feed: " 뒤
  "body": "삼성전자가 HBM3E 12단 제품의 양산 승인을 획득했다. 하반기 공급이 시작된다.", // 커밋 본문(트레일러 줄 제외 — 아래 피드 발행법)
  "keywords": ["HBM", "양산", "삼성전자"], // Keywords: 트레일러
  "importance": "breaking", // normal | highlight | breaking | fix
  "docs": [{ "id": "01088d26-ee68-7a11-b53c-398f328d520e" }],
}
```

**`docs[]` — 이 커밋이 고친 문서. 정확히 1키.**

| 키   | 타입     | 설명                                                   |
| ---- | -------- | ------------------------------------------------------ |
| `id` | `string` | 문서 id. **경로가 아니다** — 문서가 이동해도 안 깨진다 |

> **피드는 문서를 가리킬 뿐, 문서 안의 위치는 가리키지 않는다.** 카드의 점프는 문서 단위다 — 문서 안쪽으로 들어가는 링크는 [위키링크](#위키링크) 가 담당한다.

**`nextCursor` — 커서 페이징.** 12자리 소문자 16진수 문자열이다.

```jsonc
"eca3be1e87bd"
```

**`null` 은 히스토리 끝을 뜻하며, 그것이 「끝」을 알리는 유일한 신호다.** 억제가 밀집한 구간에서 `items` 가 0건이어도 값은 남는다 — 0건에 `null` 을 주면 「끝」을 거짓으로 신고하는 것이고, 그 순간 "계속 넘기면 결국 전체를 지나간다"는 보장이 깨진다.

값은 **이번 페이지 마지막 항목**의 재개 지점이며(0건이면 마지막으로 워크한 커밋), 그대로 다음 호출의 `--after` 에 넣으면 된다. 오프셋이 아니라 커밋 좌표라서 그 사이에 피드가 선형으로 쌓여도 밀리거나 중복되지 않는다. 한계: 커서가 해시 하나뿐이라 처음 순회하던 HEAD 를 기억하지 못하므로, 페이지를 넘기는 사이에 병합이 들어와 오래된 날짜의 커밋이 커서 앞쪽으로 끼어들면 그 커밋은 이어 읽는 쪽에서 건너뛴다.

값이 마침 item `id` 와 같지만 **커서는 불투명 문자열**이다 — 파싱·생성·수정·비교하지 않고 받은 값을 그대로 되돌린다. 그래야 나중에 데이터 소스가 git 이 아니게 되어도 계약이 살아남는다.

**`env` — `dev` | `prod`.** 응답에도 아티팩트에도 실린다. `schemaVersion` 이 동결돼 표지 대조의 구분력이 사라졌으므로, 엉뚱한 환경의 산출물이 서빙되는 것을 막는 판별축은 이것 하나다.

<!-- /contract:feeds-payload -->

### wiki 반환값

<!-- contract:wiki-payload -->

호출 형태는 하나다.

```bash
node scripts/wiki.ts --file /absolute/path/to/wiki/company/삼성전자.md
```

`--file`에는 절대 경로를 넘긴다. 옛 인자 `--vault`·`--path`·`--env`·`--summary`·`--ignore`는
더 이상 없다.

**① 정상 문서 — exit 0, 정확히 3키.**

```jsonc
{
  "md": "## 개요\n\n…",
  "meta": { "ticker": "005930", "sector": "반도체", "exchange": "KOSPI" },
  "status": "active",
}
```

| 키       | 설명                                      |
| -------- | ----------------------------------------- |
| `md`     | 마크다운 본문 원문                        |
| `meta`   | frontmatter의 `meta` 객체. 없으면 빈 객체 |
| `status` | frontmatter의 문서 상태                   |

**② 머리말이 없는 파일 — `null`, exit 0.** `null`이 stdout에 한 줄로 찍힌다. 닫는 `---` 가 없는 머리말도 같다. 닫혀 있지만 `키: 값` 형식이 틀린 머리말은 `null` 이 아니라 stderr 에 이유를 쓰고 exit 1 이다.

**③ 실패 — 파일 부재는 exit 1, 인자 계약 위반은 exit 2.** 알 수 없는 인자나 필수 `--file` 누락은
사용법 오류이므로 stderr에 이유를 쓰고 exit 2로 끝난다.

응답의 나머지 `feed`·`path` 2키와 비활성 문서 스텁 4키는 소비자(서버 층)가 얹는 값이며, 이 CLI의
계약이 아니다.

<!-- /contract:wiki-payload -->

---

## 문서 작성법

`wiki/<폴더>/<문서명>.md` 를 만들고 frontmatter 를 채운다.

| 필드      | 필수 | 값                                                          |
| --------- | ---- | ----------------------------------------------------------- |
| `id`      | ✔    | UUIDv7. 커밋할 때 훅이 채운다. **한 번 정해지면 변경 금지** |
| `type`    | ✔    | `concept` \| `company` \| `moc`                             |
| `status`  | ✔    | `active` \| `disable`                                       |
| `aliases` |      | 검색용 별칭 배열 (영문명·티커 등)                           |
| `tags`    |      | 태그 배열                                                   |
| `meta`    |      | 자유 객체 → 인포박스                                        |
| `draft`   |      | dev 전용 표식(불리언). 아래 [dev / prod](#dev--prod) 참고   |

`type: company` 는 `meta.ticker`·`meta.sector`·`meta.exchange` 가 **필수**다(값이 `null` 인 건 허용).

표시 제목은 **`.md` 확장자를 뺀 파일명 전체**에서 자동 생성한다. frontmatter에 `title`을 적지 않는다. 웹의 위키 트리와 문서 상단에 같은 제목을 표시한다. 예를 들어 `wiki/TREND/2026-08/28. 원화 강세.md`의 제목은 `28. 원화 강세`다. 엔드포인트가 제공하는 `title` 필드는 유지하며, 이전 frontmatter에 남은 `title`은 표시 제목으로 사용하지 않는다.

id 는 적지 않아도 된다. `id:` 줄을 빼거나 비워 두고 커밋하면 커밋 훅이 UUIDv7 을 채운다(`id:` 줄이 없으면 frontmatter 첫 줄에 넣고, 빈 값·형식이 틀린 값이면 그 줄을 제자리에서 바꾼다). **다른 문서를 복사해 새 문서를 만들 때는 `id:` 줄을 지우고** 커밋한다 — 복사된 id 는 형식이 맞아 훅이 그대로 두고, push 직전 검사에서 중복(`DUPLICATE_ID`)으로 걸린다. 직접 만들어 넣으려면 리포 루트에서 `pnpm install` 을 한 뒤 이렇게 만든다.

```bash
node -e "import('uuid').then(({ v7 }) => console.log(v7()))"
```

`created`·`updated` 는 **적지 않는다.** git 히스토리에서 유도하며, 적혀 있으면 검증이 거부한다.

> **예제 브랜치(`test`)에 문서를 추가한다면 `draft: true` 를 반드시 함께 적는다.** 예제 vault 의 문서는 전부 draft 이고, 새 문서만 draft 없이 들어가면 그 문서만 prod 에 남는다. 그 상태에서 예제 문서로 위키링크를 걸면 prod 검증이 "대상 문서 없음" 데드링크로 죽는다 — 파일은 멀쩡히 있는데 없다고 나오므로 원인을 찾기 매우 어렵다.

### 저장만으로는 아무 일도 일어나지 않는다

새 `.md` 를 만들고 저장한 직후에 CLI 를 돌리면 **세 엔드포인트가 전부 exit 1 로 죽는다.**

```text
생성 커밋을 찾을 수 없습니다: wiki/tech/CXL.md
```

frontmatter 를 틀린 게 아니다. `created` 를 git 에서 유도하는데 생성 커밋이 아직 없어서다. **커밋해야 문서가 존재하기 시작한다.**

```bash
git add wiki/tech/CXL.md
git commit -m "chore: CXL 문서 추가"
```

### id 를 고쳐야 할 때

- **커밋 훅이 막았다** — 메시지에 원래 id 가 나온다. 그 값으로 되돌려 `git add` 한 뒤 다시 커밋한다. 메시지가 "이미 이력에 있습니다" 이면 이번 커밋이 아니라 앞선 커밋(훅을 건너뛴 커밋)에서 바뀐 것이라 되돌려도 풀리지 않는다 — 아래 정정 방법을 쓴다.
- **push 직전 검사가 중복 id 로 막았다**(대개 복사한 문서) — 아직 push 하지 않은 커밋이라 되돌려 고친다. 브랜치가 갈라진 지점으로 `git reset --soft "$(git merge-base HEAD @{upstream})"`(처음 push 하는 브랜치면 `@{upstream}` 대신 `origin/main`) 하고, 복사본의 `id:` 줄을 지워 `git add` 한 뒤 다시 커밋한다. 커밋 훅이 새 id 를 채운다. 원격 끝(`@{upstream}` 자체)으로 되돌리지 않는다 — 그사이 남이 올린 변경이 되돌리는 변경으로 스테이징돼 다음 커밋이 그것을 지운다.
- **이미 push 한 문서의 id 를 정정해야 한다**(id 규칙 변경 등) — 두 방법이 있다.
  1. **id 줄을 지우는 커밋 → 새 id 를 넣는 커밋.** 두 번째 커밋의 바로 전 값이 비어 있으므로 처음 등록으로 판단된다. 생성일과 과거 피드 연결이 유지된다. 첫 커밋은 커밋 훅이 "훼손"으로 막으므로 **사람이** 훅을 건너뛰어(`git commit --no-verify`) 만든다.
  2. **파일을 지우는 커밋 → `id:` 줄 없이 다시 추가하는 커밋.** 훅이 새 문서로 보고 id 를 채우므로 훅을 건너뛸 필요가 없다. 대신 생성일이 새로 잡히고, 그 문서를 가리키던 과거 피드는 끊긴다(prune). 옛 id 는 삭제된 문서의 id 로 남아 재사용할 수 없다. **다른 살아 있는 문서와 id 가 겹친 복사본에는 쓰지 않는다** — 복사본을 지우면 그 삭제 기록 때문에 원본 문서가 `DELETED_ID_REUSE` 로 제외되고, 되돌릴 수 없다. 그 경우는 1번을 쓴다.

한 커밋 안에서 id 를 바로 다른 값으로 바꾸면 그 자체가 변경이라 어느 방법에도 해당하지 않는다. push 한 커밋을 amend·rebase 로 고치지 않는다(히스토리 재작성 금지).

### 각주 = 출처

본문에 마크다운 각주 정의를 쓸 수 있다. frontmatter 가 아니라 본문이다. wiki 응답에서는 `md` 원문에 그대로 포함되며 소비자가 처리한다.

```markdown
자세한 규격은 공개 문서에 있다[^spec].

[^spec]: CXL Consortium, CXL 3.1 Specification (2023)
```

### 위키링크

문서끼리는 `[[대상]]` / `[[대상#앵커]]` 로 잇는다.

- **대상** = 전체 경로(`company/삼성전자`) 또는 **문서 파일명**(`삼성전자`). 파일명이 유일하지 않으면 "동명 문서 충돌" 로 잡힌다.
- **`aliases` 는 링크 대상이 아니다.** `[[Samsung]]` 은 데드링크다 — aliases 는 검색용이다.
- **앵커는 URL 슬러그로 적는다**(`[[삼성전자#메모리-로드맵]]`). heading 원문 그대로(`#메모리 로드맵`) 써도 문서 집행 테스트는 통과하지만 슬러그로 정규화되지 않아 실제 점프가 깨진다.

대상이나 앵커가 없으면 문서 집행 테스트가 데드링크로 잡는다.

> **앵커는 위키링크 `[[대상#앵커]]` 에서만 쓰고, 문서 안쪽을 가리킨다.** 앵커는 다른 문서의 특정 heading 을 가리키는 URL 슬러그다. **피드**(`feeds` 의 `docs[]`)는 문서만 가리키고 위치는 가리키지 않는다 — 거기엔 앵커가 없다.

---

## 피드 발행법

### 커밋 컨벤션

**기계가 읽는 접두사는 `feed:` 하나뿐이다.** `feed:` 로 시작하는 커밋이 뉴스 카드를 만들고, 나머지 커밋(`chore:`·`docs:`·접두사 없음 등)은 **조용한 저작**이다. 무엇을 쓰든 자유이고 파이프라인은 그것을 보지 않는다.

**저작과 발행이 분리된다.** 아직 뉴스로 내고 싶지 않으면 비-`feed:` 커밋으로 저장해 두었다가, 나중에 `feed:` 커밋으로 발행한다. `feed:` 커밋이 새 문서를 만들어도 된다 — 생성과 발행을 한 커밋에 담는 것을 막지 않는다.

**유일한 커밋 가드**: 한 커밋이 vault 문서 **추가와 삭제를 동시에** 담으면 접두사와 무관하게 문서 집행 테스트가 실패한다(exit 1). 이동+전면재작성을 한 커밋에 몰아넣으면 git 이 rename 을 놓치고 **문서 id 가 바뀌어 과거 피드가 전부 끊기기** 때문이다. 이동·이름변경은 `git mv` 로 커밋하면 rename 으로 기록되어 이 가드에 걸리지 않는다.

### feed 커밋 메시지 → 피드 필드

```text
feed: 삼성전자 HBM3E 양산 승인

삼성전자가 HBM3E 12단 제품의 양산 승인을 획득했다. 하반기 공급이 시작된다.

Keywords: HBM, 양산
Importance: breaking
```

| 커밋의 무엇               | 피드의 무엇  |
| ------------------------- | ------------ |
| 커밋 해시 앞 12자리       | `id`         |
| author date               | `ts`         |
| `feed: ` 뒤 제목          | `title`      |
| 본문(트레일러 제외)       | `body`       |
| `Keywords:` 트레일러      | `keywords[]` |
| `Importance:` 트레일러    | `importance` |
| diff 가 건드린 vault 문서 | `docs[].id`  |

### 트레일러 규칙

트레일러 인식 규칙이 조금 까다로우니 정확히 알아두는 게 좋다.

- 커밋 본문의 **마지막 빈 줄 이후 블록 전체**가 후보다.
- 그 블록의 **모든 줄**이 `Key: value` 형태여야 트레일러로 인정된다. 한 줄이라도 아니면 **트레일러 0개**로 처리되고, 그 줄들은 그냥 본문(`body`)에 남는다.
- 키는 대소문자를 구분하지 않는다(`keywords:` 도 된다).
- `Keywords` 는 콤마로 나눈다. 공백은 다듬고 빈 항목은 버린다.
- `importance` 허용값은 아래 4종이다(대소문자 무관). 다른 값을 쓰면 `normal` 로 떨어지고 **경고로 집계**된다 — 조용히 무시하지 않는다. 트레일러가 아예 없으면 `normal`.

<!-- contract:importance -->

| 값          | 뜻                       |
| ----------- | ------------------------ |
| `normal`    | 기본                     |
| `highlight` | 강조                     |
| `breaking`  | 속보                     |
| `fix`       | 기사 없는 단순 정정 알림 |

<!-- /contract:importance -->

`fix` 는 기사가 아니라 정정이므로 **연결된 문서가 0건이면 피드 자체가 사라진다** — 아래 생존 규칙 참고.

즉 트레일러 블록 앞에는 **반드시 빈 줄**이 있어야 하고, 그 블록에 산문을 섞으면 안 된다.

### 피드 생존 규칙

피드가 가리킨 문서가 사라져도 **피드 자체는 대개 살아남는다** — 피드는 문서의 부속물이 아니라 그 자체로 기사이자 감사 추적이기 때문이다. 다만 **참조가 사라진 사유**에 따라 극성이 갈린다.

<!-- contract:feed-ref-reasons -->

| 사유               | 무슨 상황                               | 그 참조  | 피드                                          |
| ------------------ | --------------------------------------- | -------- | --------------------------------------------- |
| `deleted`          | 문서가 삭제됐다(삭제 직전 id 를 싣는다) | 유지한다 | **생존**(env 무관)                            |
| `draft-excluded`   | prod 에서 draft 라 빠졌다               | 걷어낸다 | prod 미노출(fail-closed 가 우선)              |
| `invalid-excluded` | 생성기가 검증으로 제외했다              | 걷어낸다 | **생존**(fail-open)                           |
| `unresolved`       | 경로에서 문서 id 를 읽지 못했다         | 걷어낸다 | 남는 문서가 0건이면 **드랍**(데이터 결함이다) |

<!-- /contract:feed-ref-reasons -->

- 참조가 **0건이어도 생존**한다(기사 전용 피드 — 의도된 동작).
- **예외는 `fix` 다** — 정정 알림인데 가리킬 문서가 없으면 무의미하므로 드랍한다.
- 이 판정은 **생성기 안에만** 산다. 서빙은 그 결과를 읽을 뿐 사유를 다시 계산하지 않는다.

### 예제 데이터 규칙

이 리포의 예제 `feed:` 커밋은 진짜 뉴스와 **기계적으로 구분되지 않는다** — 둘 다 그냥 `feed:` 커밋이다. 그래서 예제가 prod 로 새지 않게 하는 것은 규약의 몫이다.

> **예제 `feed:` 커밋은 draft 문서를 최소 1건 건드리고, 그 문서를 삭제하지 않는다.**

두 조건이 **둘 다** 필요하다. 생존 규칙(위)이 사유별로 갈리기 때문이다.

- 문서를 **하나도 안 건드리면** 참조 0건 → 기사 전용 피드로 **생존**한다(env 무관).
- 가리킨 문서를 나중에 **삭제하면** 사유가 `deleted` 가 되어 그것도 **생존**한다(env 무관).

draft 문서를 가리킨 채로 두어야만 prod 에서 `draft-excluded` 로 걸러진다.

> 현 예제 vault 에 이 규칙을 어긴 피드 `폐기예정 메모 관련 소식` 이 있었다. 가리킨 문서가 나중에 삭제돼 사유가 `deleted` 였고 그래서 `--env prod` 피드에 남았지만, 문서 id 를 읽는 방식이 바뀐 지금은 그 경로에서 id 를 읽을 수 없어 `unresolved` 로 드랍되므로 어느 env 에도 나오지 않는다(드랍한 피드는 `dropped-feed` 보고로 남는다). 이 결과는 예제 vault 의 이력에 기댄 것이라, 새 예제 피드는 위 규칙을 그대로 지킨다.

### 잘못 발행한 피드 되돌리기

**히스토리를 다시 쓰지 않는다.** rebase·squash·amend·force-push 는 이 리포에서 금지다 — 커밋 해시가 곧 피드의 정체성이라 히스토리를 손대면 과거 피드가 통째로 뒤틀린다.

대신 `ignore-feeds.json` 에 묘비(tombstone)를 추가해 **억제**한다. 억제는 삭제가 아니다 — 원본 커밋과 문서는 그대로 남고 피드 출력에서만 빠진다. 커밋 없이 파일 저장만으로 즉시 반영된다.

`ignore-feeds.json` 은 **주석을 허용하지 않는 표준 JSON** 이다. 주석을 넣으면 세 엔드포인트가 전부 파싱 에러로 죽는다.

```json
[
  {
    "id": "fdabfe65a127",
    "when": "2026-07-25T14:30:00Z",
    "reason": "수치 오기 — 정정 피드로 대체",
    "by": "shlee"
  }
]
```

| 필드     | 필수 | 값                                                             |
| -------- | ---- | -------------------------------------------------------------- |
| `id`     | ✔    | 억제할 피드 id (= 커밋 해시 앞 12hex)                          |
| `when`   | ✔    | 억제 시각. RFC3339 date-time — `2026-07-25` 처럼 날짜만은 거부 |
| `reason` |      | 억제 사유. 선택이지만 강력 권장 (감사 추적)                    |
| `by`     |      | 억제한 사람                                                    |

---

## dev / prod

`--env` 는 **draft 문서를 보여줄지**를 결정한다. `dev` 는 전부, `prod` 는 draft 를 뺀다.

문서가 draft 인 판정은 **OR** 다 — 신호가 하나라도 있으면 숨긴다.

| 신호        | 조건                                                                             |
| ----------- | -------------------------------------------------------------------------------- |
| frontmatter | `draft` 가 있고 값이 `false` 가 아니면 draft. 즉 `draft: yes` 같은 오타도 숨긴다 |
| 경로        | 문서 경로가 `dev` 이거나 `dev/` 아래면 draft (`develop/` 는 해당 없음)           |

`draft` 에는 `true`/`false` 만 쓴다. 불리언이 아닌 값은 엔드포인트가 숨겨 주긴 하지만(누출은 없다), dev 문서 집행 테스트가 스키마 위반으로 죽인다(`draft` 는 boolean 타입). **prod 검증으로는 이 오타를 못 잡는다** — prod 는 draft 문서를 스키마 검사 _전에_ 빼버리기 때문이다.

두 신호를 AND 가 아니라 OR 로 묶은 이유는 방향 때문이다. 플래그를 깜빡해도 폴더가 잡고, 폴더를 안 써도 플래그가 잡는다. 오타로 **숨는** 사고는 눈에 띄어 금방 고쳐지지만, 오타로 **새는** 사고는 되돌릴 수 없다.

draft 문서는 검증·파생·데드링크 검사보다 **먼저** 제거된다. 그래서 어떤 페이로드에도 흔적이 남지 않는다. draft 문서를 가리키던 피드는 삭제와 같은 방식으로 걷어내고(부재의 사유가 설명되므로 "해석 실패" 로 세지 않는다), 한 피드가 draft 문서와 공개 문서를 함께 가리키면 공개 쪽만 남는다.

dev → prod 승격은 어떤 신호로 숨겼느냐에 따라 다르다.

- **플래그로 숨긴 문서** — `draft` 를 지우면 끝이다. id 도 경로도 바뀌지 않는다.
- **`dev/` 폴더로 숨긴 문서** — 폴더 밖으로 옮겨야 한다. id 는 그대로지만 **경로가 바뀐다**(= URL 과 서버가 조회하는 명부 경로가 바뀐다). 이동은 `git mv` 로 커밋한다(rename 으로 기록돼야 id 가 산다).

**개발용 예제 문서는 `wiki/dev/` 아래에 모은다.** 이 리포에 들어 있는 6건이 그것이고, 새로 만드는 예제도 거기에 둔다. 폴더만 봐도 샘플인지 알 수 있게 하려는 컨벤션이며, 그 문서들은 frontmatter `draft` 플래그도 함께 달고 있다 — 두 신호가 OR 로 겹치는 것이 정상이고, 어느 한쪽을 지워도 여전히 숨는다.

---

## 규칙과 불변식

### 클론 요건

입력은 `wiki/**/*.md` **와 전체 git 히스토리** 둘 다다.

| 입력              | 쓰임                                                              |
| ----------------- | ----------------------------------------------------------------- |
| 마크다운 파일     | 현재 내용과 frontmatter (저작된 UUIDv7 `id` 포함)                 |
| 전체 git 히스토리 | 생성·수정 시각, 피드, 경로별 마지막 id, 삭제 반영, id 불변성 검사 |

**shallow clone 과 partial clone 은 유효한 입력이 아니다.** shallow 는 생성 커밋을 가려 날짜와 피드를 조용히 바꾸고, partial 은 검증에 필요한 blob(불변성 게이트가 읽는 과거 시점 frontmatter)을 가린다. 검출되면 응답을 내기 전에 실패한다.

### 불변식 5종

문서 집행 테스트가 강제한다. 위반하면 exit 1 로 죽는다.

아래 표의 `summary`·`feeds` 는 같은 이름의 엔드포인트 응답이다.

> 1번은 피드가 가리키는 문서 id 가 summary 에 있는지 대조하던 불변식으로, 피드 문서 id 해석을 단순화하는 변경에 앞서 폐기했다(draft·삭제 판정을 summary 가 맡으면 그 id 가 summary 에 없을 수 있다). 이 대조는 소비자가 맡고, 산출물에서 빠진 피드는 `dropped-feed` 보고로 남는다. 2번은 본문 맵의 키 정합 불변식으로, 내부 본문 페이로드와 함께 폐기했다. 6번은 피드의 앵커 참조 정합 불변식으로, 피드에서 앵커 필드를 없앨 때 폐기했다. 문서 집행 테스트는 위키링크의 앵커를 마크다운 원문에서 계속 확인한다.
> **번호는 재사용하지 않는다** — 과거 진단 로그와 교차 참조되는 식별자이지 순번이 아니다.

<!-- contract:invariants -->

| #   | 불변식                                                                           | 깨지면 생기는 일                     |
| --- | -------------------------------------------------------------------------------- | ------------------------------------ |
| 3   | `tree[].docs[]` 는 active id 만 담고, 모든 active 문서는 정확히 한 노드에 속한다 | 사이드바 행이 비거나 사라진다        |
| 4   | `tags[*]` 는 active id 만 담는다                                                 | 태그 페이지가 비거나 개수가 오염된다 |
| 5   | `tree[].path` = 그 문서들의 `breadcrumb.slice(0, -1).join('/')`                  | 서브트리 필터가 엉뚱한 문서를 낸다   |
| 7   | 두 페이로드(summary·feeds)의 `sourceCommit` 이 같고, 한 세트로만 소비된다        | 세대가 섞여 참조가 조용히 깨진다     |
| 8   | `summary.docs[].id` 가 유일하다                                                  | 참조가 엉뚱한 문서로 간다            |

<!-- /contract:invariants -->

여기에 더해 응답은 **strict** 로 검증한다. 계약에서 사라진 필드가 하나라도 남아 있으면 실패다 — 파이프라인 버그를 조용히 흘려보내지 않기 위해서다.

삭제된 문서를 가리키던 피드는 삭제 직전의 id 를 그대로 싣는다. id 를 읽지 못한 참조와 draft 로 숨긴 참조는 걷어내고(prune), 그 결과 문서가 하나도 남지 않은 피드는 사라진다(처음부터 문서를 가리키지 않은 기사 전용 피드와 검증으로 제외된 문서만 가리킨 피드는 [생존 규칙](#피드-생존-규칙)대로 남는다). 걷어낸 개수는 문서 집행 테스트가 항상 보고한다 — 갑작스러운 급증은 이력에서 id 를 읽지 못하는 경로가 늘었다는 신호다.

---

## 누가 이걸 소비하나

현재 소비자는 **sas-webfront 의 개발 서버**다. Vite dev 미들웨어가 이 스크립트들을 자식 프로세스로 띄워 stdout JSON 을 파싱한다. 모듈로 `import` 하지 않는다.

프로세스 경계를 계약 경계로 잡은 이유는 미래 때문이다. 실서버는 Rust 로 만들 예정이고, Rust 는 node 모듈을 import 할 수 없다 — CLI 나 HTTP 로만 부를 수 있다. 지금 개발 서버가 CLI 로 소비해두면 그 통합을 미리 연습하는 셈이고, stdout JSON 은 순수 함수의 반환값과 같은 모양이라 나중에 HTTP 로 승격해도 계약이 흔들리지 않는다.

소비자 쪽에서 이 리포는 git submodule 이지만, 의존성 설치는 소비자가 자동으로 하지 않는다(`pnpm install` 을 한 번 직접 돌린다). 미설치 상태로 부르면 자식 프로세스가 시끄럽게 죽고 소비자가 설치 안내를 띄운다 — 조용히 빈 데이터로 통과하지 않는다.

이 `pnpm install` 은 devDependency 까지 받는 전체 설치여야 한다. `prepare` 스크립트가 git 훅(husky)을 설치하는데, `--prod` 로 devDependency 를 빼면 `husky: not found` 로 설치가 실패한다.

---

## 개발

```bash
pnpm test                        # 스크립트 기능 + 집행 테스트(실제 wiki 문서·공용 저장소 검사)
pnpm run test:strict             # test 와 같은 대상 + 제품 커버리지·순서 섞기
pnpm run test:watch              # test 와 같은 대상을 제자리에서 감시
pnpm run test:harness            # 집행 + 하네스 자체 회귀: 하네스 변경·sas-devc 갱신 시 수동 실행
pnpm run test:harness:enforce    # 실제 wiki 문서·공용 저장소 집행만 실행
pnpm run test:harness:self       # 검사기·가드·설정 연결 회귀·sas-devc 매니페스트 관계만 실행
pnpm run test:harness:strict     # 집행 + 자체 회귀, 하네스 커버리지·순서 섞기
pnpm run test:mutation           # 제품 뮤테이션·파일별 하한 → logs/mutation(PR 직전 수동)
pnpm run test:harness:mutation   # 하네스 뮤테이션·파일별 하한 → logs/mutation-harness(수동)
pnpm run test:mutation:all       # 제품 + 하네스 → logs/mutation-all(수동)
pnpm run test:mutation:force     # 제품 증분 결과를 재사용하지 않고 다시 실행
pnpm run test:harness:mutation:force # 하네스 증분 결과를 재사용하지 않고 다시 실행
pnpm run test:ci                 # 제품 계측 → 집행 비계측, 사본 없이 제자리에서 실행(CI 용)
pnpm run test:mutation:ci        # 제품 뮤테이션·파일별 하한을 제자리에서 실행
pnpm run typecheck               # typecheck:node 별칭(tsc 타입 검사)
pnpm run typecheck:node
pnpm format                     # prettier --write .
pnpm format:check
pnpm run secretlint             # 작업 트리 전체 시크릿 검사(CI 와 같음)
pnpm run lint:strict            # 전체 ESLint + 순환 import 검사(pre-push·CI 와 같음)
pnpm run knip                   # 미사용 파일·export·의존성 검사(pre-push·CI 게이트)
pnpm run dup:report             # 코드 중복·설치본 복사 경계 → logs/jscpd·logs/jscpd-boundaries
pnpm run jscpd                  # dup:report 별칭(CI 게이트)
```

**뮤테이션** — 제품(`test:mutation`, `scripts/`)과 하네스(`test:harness:mutation`, `harness/wiki-documents/`)의 대상은 겹치지 않고, 전체(`test:mutation:all`)는 두 범위의 합집합이다. 테스트·선언·지원 코드는 대상에서 뺀다. 각 `mutate` 대상이 같은 범위를 재는 일반 커버리지에 드는지 공용 `stryker-config` 집행 가드가 검사한다. 제품은 `vitest.config.strict.ts`, 하네스는 `vitest.config.strict-harness.ts`, 전체는 두 범위를 합친 `vitest.config.mutation-all.ts` 와 짝이다.

각 범위는 `--incremental --incrementalFile logs/<범위>/stryker-incremental.json` 으로 이전 결과를 재사용한다. Stryker 성공 뒤 같은 사본에서 `common-ts mutation-floor check --report logs/<범위>/mutation-report.json --options '{"floor":65,"recommended":75}'` 를 실행해 파일별 65 미만은 실패, 75 미만은 검토 대상으로 판정한다. Stryker 자체 `thresholds` 는 두지 않는다. 의존성·환경 변수 변경은 증분 판정에 반영되지 않을 수 있어 제품·하네스에 별도 `:force` 명령을 둔다. 강제 실행도 같은 사본과 증분 파일에 `--force` 만 더한다. 작업자 수는 기본적으로 Stryker 가 CPU 로 정하며 `STRYKER_CONCURRENCY` 로 실행마다 지정할 수 있다. 예: `STRYKER_CONCURRENCY=8 pnpm run test:mutation`.

테스트가 Git 이력을 읽으므로 Stryker 샌드박스에 `.git` 을 포함한다. Stryker 의 `ignorePatterns` 가 `sas-devc` 를 빼므로 서브모듈 매니페스트를 읽는 `sasDevcManifest.guard` 는 하네스 뮤테이션에서 제외한다. 소스를 직접 읽는 `*.source-scan.test.ts` 도 변환된 모듈을 보지 못해 뮤테이션에서 제외한다. 훅·CI 에서는 뮤테이션을 실행하지 않는다(PR 직전 수동 정책).

`test:harness:strict` 는 자체 회귀를 먼저 계측하고 집행 테스트는 기본 설정에서 커버리지 없이 순서만 섞어 따로 돌린다. 하네스 제품 코드의 커버리지를 `logs/coverage-harness` 에 쓴다. 설치본·테스트·지원 코드·선언 파일은 측정에서 뺀다. 제품 커버리지 하한은 상속하지 않고, 하네스 하한(문장 96·분기 90·함수 98·줄 97)을 따로 둔다.

`lint:strict` 는 `lint` 에 순환 import 규칙(`import-x/no-cycle`)을 켠 전체 검사다. 이 규칙은 import 그래프를 따라가 비용이 커서 `eslint.config.ts` 에서는 꺼 두고 게이트에서만 `--rule` 로 켠다. `knip` 은 미사용 파일·export·의존성과 설정·태그 힌트도 실패로 센다.

**jscpd** — `dup:report`(`jscpd` 별칭)는 `.jscpd.json` 의 범위(`scripts`·`harness` 의 코드, 테스트·선언 파일·sas-devc 와 공용 설치 폴더 제외)에서 50토큰·5줄 이상 같은 코드(공용 정책의 권장 최소값)를 찾는다. 중복이 한 건이라도 있으면 `threshold: 0` 으로 실패하고, 분석할 파일이 없어도 실패한다(`failOnEmpty`). 중복을 허용하는 기준선은 두지 않는다(공용 정책이 `baseline`·`failOnNewClones` 를 금지한다). 중복이 잡히면 공용 도우미로 모으거나 구조를 바꿔 없앤다. 이어 `.jscpd.boundaries.json` 으로 설치본 `harness/common-ts/dist` 와 소유 소스(`scripts`·`harness/enforce`·`harness/wiki-documents`·`harness/test-utils`) 사이의 복사를 검사한다. 보호 경로는 제외하지 않고 선언 파일만 제외하며, JavaScript 와 TypeScript 를 교차 비교한다. `installed-common-ts` 경계 위반은 종료 코드 1 로 실패하고 보고서를 `logs/jscpd-boundaries` 에 쓴다. 의미 기반 검색은 모델 유무에 따른 결과 차이를 피하도록 끈다. 가드는 실제 설정의 각 보호 경로·소유 영역에 합성 복사를 심고 양쪽 파일 보고와 실패를 확인하며, 설정된 실제 폴더에 코드가 있는지도 확인한다.

**느린 마운트의 테스트 사본** — 배치 테스트·뮤테이션은 공용 `common-ts replica sync` 로 작업 트리를 컨테이너 디스크의 사본에 동기화한 뒤 실행한다(동작 계약: `harness/common-ts/docs/checks/replica.md`). 마운트 종류와 관계없이 항상 사본을 쓴다. `test:ci` 와 `test:mutation:ci` 두 진입점만 제자리 실행용으로 두며, 사본의 `test:strict` 와 `test:mutation` 이 각각 호출한다. 나머지 사본 스크립트는 `--run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm exec <도구> …'"` 로 도구를 인라인 실행한다. `test:mutation:ci` 는 제품 범위만 실행하고, `test:mutation:all` 은 별도 사본에서 `stryker.config.all.ts` 를 직접 실행한다. `test:watch` 와 `:ci` 스크립트는 제자리에서 돈다.

- Vitest 배치 명령은 `/tmp/sas-wiki/test` 를 공유한다. 제품 뮤테이션은 `/tmp/sas-wiki/mutation`, 하네스는 `/tmp/sas-wiki/mutation-harness`, 전체는 `/tmp/sas-wiki/mutation-all` 을 쓴다. `--dest` 자체가 사본 루트이며, 다음 실행은 바뀐 파일만 동기화한다. 한 목적지는 원본 하나 전용이다.
- 추적 파일의 미커밋 변경, Git 이 무시하지 않는 미추적 파일, `.git`, 초기화된 서브모듈의 작업 트리와 Git 메타데이터를 복사한다. 지운 추적 파일은 사본에서도 지운다. `node_modules` 같은 무시 대상은 복사하지 않고, 매 실행 사본에서 오프라인 설치한다. 사본의 무시된 보고서·증분 파일·설치 의존성은 다음 실행에도 남는다. 이 저장소는 설치본에 커밋된 파일을 사용하므로 빌드 산출물 `--include` 는 필요 없다.
- 도구 보고서는 사본의 `logs/` 에 남는다. 전체 명령이 성공한 경우에만 `&& rm -rf logs/<범위> && mkdir -p logs && cp -R /tmp/sas-wiki/<사본>/logs/<범위> logs/<범위>` 로 원본에 회수한다. 커버리지는 `coverage`·`coverage-harness`, 뮤테이션은 `mutation`·`mutation-harness`·`mutation-all` 이다. 실패하면 원본의 이전 보고서는 유지되므로 실패 실행의 진단은 사본에서 확인한다. 콘솔과 보고서 안의 경로는 사본 기준이다.
- 루트 `.git` 은 실제 폴더여야 한다. 부모 저장소의 서브모듈처럼 `.git` 이 파일인 배치에서는 독립 클론을 쓰거나 제자리 `:ci` 명령을 실행한다. 같은 목적지의 동시 실행은 잠금으로 직렬화된다. 사본에서 고친 코드는 원본으로 돌아오지 않는다.
- 실행 체인은 POSIX `sh` 를 사용한다. Windows 호스트 직접 실행과 OS 통합은 미검증이며, 컨테이너와 Linux CI 를 기준으로 한다.

`wiki/` 는 prettier 대상에서 제외한다 — append-only 데이터이고, 포매터가 문서를 손대면 그 커밋이 rename 추적·불변성 게이트를 흔든다. (문서 정체성은 frontmatter UUIDv7 이고, 커밋 해시는 **피드 id 와 히스토리 앵커**로 남는다.)

`docs/금융 리서치/` 도 prettier 대상에서 제외한다 — 리서치 프롬프트 원고라 prettier 의 마크다운 정리가 원문을 바꾼다(도식에 쓴 단독 `+` 줄을 앞 줄 끝으로 붙이고 표를 다시 정렬하는 등).

ESLint 설정은 타입 인식 설정 `eslint.config.ts` 하나다. 커밋 훅은 스테이징 파일만, push 훅과 CI 는 저장소 전체를 `lint:strict`(순환 import 포함)로 검사하며 `tsc` 타입 검사도 수행한다. 커밋 단계를 가벼운 설정으로 나누지 않는 것은 사용자 결정(2026-11-19)이다 — 비타입 설정과의 차이(10파일 기준 Linux 약 6초 → 13초, 훅은 두 번 돈다)가 커밋 대기에서 의미가 없고, 같은 규칙을 커밋 때 바로 본다.

`git blame` 에서 기계적 개명 커밋을 건너뛰려면 클론마다 한 번 `git config blame.ignoreRevsFile .git-blame-ignore-revs` 를 실행한다. 전역 설정으로 두지 않는다 — 이 파일이 없는 다른 저장소에서 `git blame` 이 실패한다.

### git 훅과 CI

문서 id 와 코드 품질을 커밋·push·CI 에서 확인한다.

| 단계       | 언제           | 하는 일                                                                                                                                                   |
| ---------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pre-commit | `git commit`   | 문서 id 판단 → lint-staged(ESLint 자동 수정 → Prettier → ESLint 재검사 → secretlint)                                                                      |
| pre-push   | `git push`     | `typecheck` → `lint:strict` → `format:check` → `knip` → `dup:report` → `secretlint` → `test:strict`(기능·집행·커버리지)                                   |
| CI         | PR · main push | 시크릿 검사 → 포맷 → 린트(`lint:strict`) → 미사용 코드(knip) → 중복(jscpd) → 타입 → 테스트(`test:ci`, 커버리지·순서 섞기) → `build` → prod 세트 확인·저장 |

두 훅 파일은 sas-devc 와 같은 부분을 「sas-devc 공통」, 이 저장소에만 있는 검사(문서 id·실패 안내)를 「sas-wiki 전용」 구역으로 나누고 줄마다 하는 일을 주석으로 적는다.

**설치** — `pnpm install` 이 `prepare` 스크립트로 husky 를 설치한다(`core.hooksPath` 를 `.husky/_` 로 둔다). 이후 `.husky/pre-commit`·`.husky/pre-push` 가 위 표의 검사를 실행한다. lint-staged 는 `pnpm exec lint-staged --concurrent false` 로 실행한다. `test:harness` 는 훅·CI 에서 자동 실행하지 않는다.

pre-push는 테스트 실행 전에 Git의 저장소 환경변수를 해제한다. 서브모듈에서 전달된 `GIT_DIR` 등이 임시 Git 저장소를 만드는 테스트에 영향을 주지 않도록 격리하며, 검사 실패 시에는 그대로 push를 차단한다.

**커밋 훅(`check-doc-ids`)**

- 이번 커밋에 들어가는 wiki 문서(인덱스에서 추가·수정·이동·타입 변경된 일반 파일)마다 [불변성 표](#문서-id--정체성은-경로가-아니다)대로 판단한다. 이번 커밋에서 id 줄을 바꿨다면 바로 전 값은 직전 커밋의 값이고, 그대로 두었다면 그 줄을 마지막으로 바꾼 커밋의 바로 전 값이다. 변경이 이번 커밋이 아니라 이미 커밋된 이력에 있으면(훅을 건너뛴 커밋) 그렇게 알리고 [정정 방법](#id-를-고쳐야-할-때)을 가리킨다.
- frontmatter 가 해석되지 않으면(BOM·최상위 들여쓰기·닫는 `---`) id 를 읽을 수 없으므로 frontmatter 를 고치라고 막는다.
- 인덱스(이번 커밋에 들어갈 내용)와 작업 트리에 **같은 id** 를 넣는다. 작업 트리에 유효한 id 가 있으면 새로 발급하지 않고 그것을 쓴다. 인덱스는 blob 을 직접 바꾸므로 `git add -p` 로 일부만 스테이징한 변경이 커밋에 섞이지 않는다.
- 막을 문서가 하나라도 있으면 아무 파일도 고치지 않는다. frontmatter 가 없거나 해석되지 않는 문서, UTF-8 이 아닌 문서도 막는다(채우면 원문이 망가진다).
- 충돌을 풀고 병합 커밋을 만드는 중(`MERGE_HEAD` 가 있음)에는 채우지 않는다 — 병합 커밋에 훅의 수정을 섞지 않는다. 판단·차단은 한다. 그때 건너뛴 문서는 병합 커밋 뒤 빈 `id:` 줄을 넣고 `git add` 해 커밋하면 채워진다(손대지 않으면 채워지지 않고 push 직전 검사에서 걸린다).
- `git commit <경로>` 처럼 경로를 지정해 커밋하면 git 이 훅에 커밋 뒤 버려지는 임시 인덱스를 넘긴다. 그 인덱스에 쓰면 저장소 인덱스에 남지 않아 다음 커밋이 id 를 지우므로, 훅은 작업 트리에만 id 를 넣고 커밋을 멈춘다. `git add <경로>` 후 다시 커밋하면 된다.
- `git commit --amend` 는 고치는 대상 커밋과 비교한다. 커밋을 고칠 때는 `git reset --soft` 로 되돌려 다시 커밋한다.

문서 id 검사를 통과하면 lint-staged 가 스테이징 파일만 순차 처리한다. `scripts`·`harness` 아래 `.js`·`.mjs`·`.ts`·`.mts` 파일은 `lint:staged`(ESLint 자동 수정) → `format:staged`(Prettier) → `lint:staged:check`(ESLint 재검사) 순으로 돈다. 나머지 파일은 Prettier 만 적용한다(루트 설정 파일의 ESLint 는 push·CI 가 본다). 마지막으로 모든 스테이징 파일을 `secretlint:staged`(secretlint `--no-glob --no-gitignore`)로 검사해, 시크릿이 있으면 값을 가린 채 커밋을 막는다. lint-staged 구성과 스크립트는 sas-devc 와 같다. `--no-gitignore` 로 `.gitignore` 를 적용하지 않으므로 `git add -f` 로 강제 추가한 무시 대상 파일도 커밋 전에 검사한다. 강제 추가 자체는 `trackedIgnores` 집행 테스트가 따로 막는다. 고친 내용은 다시 스테이징하며 고칠 수 없는 위반은 커밋을 막는다. 부분 스테이징 변경은 백업·복원한다. 자동 복원이 실패하면 `git stash list` 에서 `lint-staged automatic backup` 을 찾아 해당 백업으로 복구한다.

억제 주석(`eslint-disable` 등)의 승인은 커밋 직전이 아니라 push 직전과 CI 의 집행 테스트(`suppression`)가 본다. 상류 common-ts 가 승인 검사를 CLI 에서 API 로 옮기면서 커밋 시점 검사와 승인의 시간 창·git 이력 판정을 없앴다. 테스트는 현재 작업 트리 파일의 억제 주석을 `harness/enforce/inline.grants.json` 의 승인(주석의 지시문과 설명 첫머리의 `id; 사유`)과 대조한다. 그래서 승인 없는 억제 주석을 넣어도 커밋은 통과하고 push 에서 걸린다. secretlint 를 끄는 표지 금지는 상류가 승인 검사에서 뺐으므로 같은 테스트가 작은 자체 검사로 맡는다. 이 검사는 sas-devc 가 설치한 파일과 `docs/prds/`(표지 이름을 인용하는 PRD 문서)를 빼고, 확장자와 관계없이 추적 파일 전부(`.sh`·`.toml`·확장자 없는 훅 포함)의 표지를 본다. 승인 대조·금지 표현·인용 검사는 같은 수집(`harness/test-utils/commentScan.ts`)을 쓴다. JS/TS·JSONC·YAML·셸(`.husky` 훅 포함)·CSS·Markdown 수집기가 설치본·서브모듈·산출물을 뺀 작업 트리 파일을 한 번씩 읽는다. 셸 수집기는 개발 의존성 `sh-syntax`(상류 common-ts 의 선택 피어, 정확 고정)가 필요하고, JS/TS·JSONC 는 `typescript`, YAML 은 `yaml` 을 쓴다. 구문 오류가 있는 JS/TS·CSS 파일은 수집이 실패한다.

**문서 집행 테스트** — `harness/enforce/__tests__/wikiDocuments.guard.test.ts`는 실제 wiki 문서 전체를 검사하며 일반 `test`·`test:strict`에 포함된다. TREND·REPORT의 공통 경로(`YYYY-MM/DD. 제목.md`), 실제 날짜, `meta.asOf` 일치, `type: concept`, 본문 첫 줄 기준일 안내와 모든 문서의 frontmatter `title` 금지를 확인한다. 표시 제목은 확장자를 뺀 파일명 전체다. dev/prod의 문서·이력·참조·산출물 무결성도 검사한다. 전체 wiki 입력이 없으면 실패하지만, prod에서 draft를 제외한 결과가 0건이라는 이유만으로 실패하지는 않는다. 새 자료와 사실 정정의 구분처럼 본문 의미가 필요한 판단은 작성·리뷰 단계에서 확인한다.

**공용 저장소 검사 집행 테스트** — 같은 `harness/enforce/__tests__/`가 공용 하네스 검사를 실제 저장소에 돌린다: test-targets·case-ids·rule-decisions·lint-bypass(`repositoryChecks`), 공용 기본 + 프로젝트 추가 파일 `restricted-messages.project.json` 의 금지 메시지 안내와 그 정책이 저장소 ESLint 의 활성 제약 규칙을 모두 덮는지(`restrictedMessages`), `docs/memory` 링크와 코드·설정·셸 주석의 인용이 실재하는 파일·제목·심볼을 가리키는지(`citations`), explicit-rules(`explicitRules`), 억제 승인 전체 검사·secretlint 표지 금지(`suppression`), 주석 금지 패턴(`commentPatterns`), 주석 수집 범위(`commentScan`: 형식별 수집기가 저장소 작업 트리 파일을 빠짐없이 읽는지), 승인 파일 이름·`$schema`(`approvalFiles`), `minimumReleaseAgeExclude` 형식(`pnpmWorkspace`), 설정·스크립트·훅 텍스트의 공용 요구 조건(`textRequirements`), 게이트 스크립트의 실행 계약과 호출 배선(`gateScripts`), ESLint 실효 규칙 값과 검사 범위(`lintEffectiveConfig`), Stryker 뮤테이션 대상과 일반 커버리지의 관계(`strykerConfig`), Knip·jscpd·Secretlint 가 실제로 검출하는 범위(`knipSettings`·`jscpdSettings`·`secretlintSettings`), Prettier·tsc 의 검사 범위(`prettierTscScope`), 강제 추가된 무시 대상(`trackedIgnores`). 공용 check 의 입력 범위와 이름 규칙은 `eslint.config.ts`의 named export(`code`·`tests`·`testFilenameRules`·`commonPolicyConfig`)를 그대로 쓴다. 주석 검사(`suppression`·`citations`·`commentPatterns`·`commentScan`)의 범위 정본은 이 export 가 아니라 `harness/test-utils/commentScan.ts` 의 수집 범위다. 공용 수집기는 Git 이 무시하지 않는 미추적 파일도 검사하며, 작업 트리에서 지운 추적 파일과 서브모듈·디렉터리는 제외한다. `citations` 는 찾은 진단을 모두 보고한다.

- `textRequirements` — sas-devc 공용 텍스트 요구 조건 정책(`text-requirements` 기본·패키지 정책)을 이 저장소의 package.json 분석기 스크립트 전부, 두 Git 훅, CI 워크플로·Vitest·Stryker·tsconfig·ESLint·Knip·jscpd·Prettier·Secretlint 설정과 ignore 파일에 연결해 판정한다. 필수 스크립트 모양, 도구별 금지 옵션, `|| true`, 설정의 필수·금지 키를 공용 정책이 정하고, 오류는 실패·권장 위반은 경고 출력이다. Stylelint 는 쓰지 않아 끈다. jscpd 의 공용 단일 명령 규칙에는 첫 중복 검사 명령을 넘기고, 두 설정의 연결 전체는 `gateScripts` 가 강제한다. 뮤테이션 점수 두 규칙은 공용 CLI 의 `--options` JSON 형태에 맞춰 `harness/enforce/text-requirements.project.json` 이 같은 값 조건으로 대체한다. 공용 규칙이 늘면 요청을 더하기 전까지 실패한다.
- `gateScripts` — 공용 정책이 보지 않는 게이트 스크립트의 실행 계약을 본다. 별칭(`typecheck → typecheck:node`, `jscpd → dup:report`)이 그 스크립트만 부르는지, 테스트·뮤테이션이 사본 실행기 안에서 `run` 으로 도는지, 뮤테이션이 Stryker 성공 뒤에만 하한 검사를 하는지, 검사 전에 성공으로 끝내거나 실패를 바꾸는 단계·셸 문법(`|| :`·`|| exit 0`·`;`·선행 `exit 0`)이 없는지, tsc 자신의 파서로 읽은 옵션(철자 변형·잘못된 인자·watch), ESLint 설정 교체·`--fix-dry-run`·CLI `--rule` 덮어쓰기·스테이징 자체 대상, Secretlint `--maskSecrets` 명시, 두 단계 커버리지 게이트의 첫 설정 계측 활성, 둘째 기본 설정의 집행 전용·순서 섞기와 두 단계 모두의 CLI 커버리지 옵션 금지를 본다. 작은 임시 프로젝트에서 사본 실행기의 인자·실패 전달, 하한 검사 연결, 실제 ESLint 인자의 경고·순환 import 실패, 실제 tsc 인자의 무출력·암묵적 any 거부를 실행해 확인한다. 훅·CI·lint-staged 의 호출은 `pnpm run <스크립트>` 그대로여야 하고바로 뒤가 `&&`·`||`·줄바꿈이어야 하며, AND 목록 중간 게이트의 실패는 감싼 블록 뒤 `|| { … exit 1 }` 가 받아야 한다.
- `lintEffectiveConfig` — 공용 `lint-effective-config` 검사로 ESLint 가 실제로 계산한 규칙 값(제품·테스트 코드의 대표 파일마다 프리셋 규칙과 직접 켠 규칙 몇 개)이 가드에 따로 적은 기대값보다 약하지 않은지 본다. 옵션까지 보는 규칙은 ESLint 가 채운 기본 옵션까지 기대값에 적는다. 소유 코드 파일은 모두 ESLint 검사 대상이어야 하고(테스트 파일만 빼도 실패한다), sas-devc 설치본과 서브모듈은 실제로 무시해야 한다. 공용 검사는 「무시」 기대를 실제 검사해도 통과시키므로 관측값을 직접 비교한다.
- `strykerConfig` — 공용 `stryker-config` 검사로 제품(`stryker.config.ts`↔`vitest.config.strict.ts`)·하네스(`stryker.config.harness.ts`↔`vitest.config.strict-harness.ts`)·전체(`stryker.config.all.ts`↔`vitest.config.mutation-all.ts`) 뮤테이션 대상이 모두 같은 범위의 일반 커버리지에 드는지, 원본 설정이 `testFiles` 를 선언하지 않았는지 본다. 짝을 바꾼 음성 대조군도 둔다.
- `knipSettings`·`jscpdSettings`·`secretlintSettings` — 임시 작업공간에 실제 설정과 카나리를 두고 도구가 실제로 검출하는지 본다. Knip 은 문제 유형마다(미사용 파일·export·타입·의존성·미선언·바이너리·해석 불가) 보고하는지와 소유 코드 파일 자리마다 심은 미선언 의존성을 모두 보고하는지(`project` 로 소유 폴더를 빼면 실패), 보고를 줄이는 억제가 `.secretlintrc.json` 의 규칙 id 로만 쓰이는 패키지 하나의 `ignoreDependencies` 뿐인지 본다. jscpd 는 작은 중복 검출, 무중복 성공, 소유 코드 파일 자리마다 심은 중복 검출(검사 경로·패턴·ignore 축소 시 실패), 빈 분석 범위 실패를 본다. Secretlint 는 합성 토큰 검출, 추천 preset 을 그대로 쓰는지(규칙 항목의 allows·allowMessageIds·options·severity·preset 안 rules 금지), 추적 파일 자리마다 심은 토큰 중 서브모듈 안의 것만 빠지는지(`*.json` 같은 부분 제외는 실패) 본다. 설정 선언 자체(Knip 의 `rules`·`include`·`exclude`, jscpd 의 `baseline`·`failOnNewClones`·`baselineFromRef`·`exitCode: 0` 과 `ignore`·최소 크기, Secretlint 의 `disabled: true`)는 `textRequirements` 가 판정한다.
- `prettierTscScope` — Prettier(`.prettierignore` 로 `getFileInfo`)와 tsc(`tsconfig.json` 이 고르는 파일 집합)가 sas-devc 설치본·서브모듈을 빼고 소유 코드를 모두 보는지 본다.
- 설정 예외를 승인하는 표는 없다. 승인표(`harness/enforce/inline.grants.json`)는 인라인 억제 표지만 다루고, 위 가드는 예외(Knip 의 preset 의존성 하나, 설치본·서브모듈 제외)를 각자의 기대로 적는다.
- `trackedIgnores` — 루트·하위 `.gitignore` 에 걸리는 파일을 `git add -f` 로 추적하지 않는다. 추적할 파일은 `.gitignore` 의 `!` 부정 패턴으로 연다. 저장소 전체 인덱스를 Git 으로 조회하고 걸리는 파일을 모두 보고한다.

**하네스 회귀 테스트** — `harness/wiki-documents/__tests__/`의 테스트는 검사기·가드가 정상 입력을 허용하고 위반을 검출하는지, 검사 무력화·수집 누락·실패 전달을 잡는지 확인한다. 테스트 수집·Git 훅·CI 연결의 계약과 sas-devc 매니페스트 관계(공통 의존성의 버전 범위 만족, `packageManager`·`engines.node` 일치 — 서브모듈 작업 트리 필요)도 포함한다. `pnpm run test:harness` 로 하네스 설정·개발·변경과 sas-devc 포인터 갱신 때 집행과 자체 회귀를 함께 실행한다. 자체 회귀만 보려면 `test:harness:self`, 실제 wiki 전량 집행만 보려면 `test:harness:enforce` 를 쓴다. 자체 회귀는 임시 입력으로 시험하며, 일반 기능 테스트나 제품 coverage 에는 포함하지 않는다. 수집은 폴더로 나뉜다: `vitest.config.ts` 의 projects `scripts`(`scripts/`)·`harness-enforce`(`harness/enforce/`, 자동)·`harness-self`(`harness/wiki-documents/`, 수동)이며 공용 `createHarnessTestPatterns` 로 하네스 두 폴더의 패턴을 만든다. `test`·`test:strict`·`test:watch` 는 앞의 둘을, `test:harness`·`test:harness:strict` 는 뒤의 둘을 고른다. `test` 는 `harness-self` 를 넣지 않는다. 폴더명·파일명·종류의 의미는 부모 workspace 규칙을 따른다. 선택한 project 전체가 비면 실행이 실패하고, project 별 수집(각 1건 이상)은 수동 회귀의 수집 계약(testSelection)이 확인한다.

**push 직전 훅** — 위 표의 일곱 게이트를 `pnpm run <스크립트>` 로 차례로 실행한다. 빠른 타입 검사부터 돌고 정적 검사를 모두 통과한 뒤 테스트를 돈다. 첫 실패에서 멈추고 push 를 차단한다. `test:strict` 는 순서를 섞어 기능과 실제 문서를 검사하고 제품 커버리지 하한을 확인하며, 보고서를 `logs/coverage`(gitignore)에 쓴다. 문서 id 문제로 걸리면 [원인을 고친다](#id-를-고쳐야-할-때).

검사 대상은 지금 작업 트리다. 커밋하지 않은 변경까지 검사하고, CI 는 체크아웃한 커밋을 다시 검사한다. `test:strict` 는 마운트와 관계없이 [테스트 사본](#개발)에서 실행하고 나머지 여섯 게이트는 제자리에서 실행한다.

**CI** — `.github/workflows/ci.yml` 이 PR 과 main push 에서 돈다.

1. 전체 이력으로 체크아웃한다(`fetch-depth: 0`). id 변경 판별(git blame)과 피드가 이력을 읽고, 얕은 클론이면 문서 집행과 생성이 실패한다([클론 요건](#클론-요건)).
2. pnpm → Node.js 순으로 실행 환경을 준비한다.
3. `pnpm install --frozen-lockfile` — 잠금 파일과 다르면 실패한다.
4. `pnpm run secretlint` 로 작업 트리 전체의 시크릿을 검사한다. 훅을 건너뛴 커밋까지 막는 백스톱이다.
5. `pnpm run format:check` → `pnpm run lint:strict` → `pnpm run knip` → `pnpm run jscpd` → `pnpm run typecheck` 순으로 정적 검사를 수행한다.
6. 단계 환경에 `VITEST_MAX_WORKERS: 2` 를 두고 `pnpm run test:ci` 를 제자리에서 실행한다. `test:ci` 는 첫 단계에서 `vitest.config.strict.ts --project scripts` 로 제품 테스트만 계측하고 순서를 섞는다. 둘째 단계는 `vitest.config.ts --project harness-enforce --sequence.shuffle` 로 집행 테스트를 커버리지 없이 따로 실행한다. 집행 테스트는 위키 전체를 통과시키는 검사라 그 커버리지가 제품 동작의 검증을 뜻하지 않으므로 제품 커버리지에 합산하지 않는다. 두 단계는 `&&` 로 이어 첫 단계가 실패하면 집행 단계도 실행하지 않는다. CI 에서는 뮤테이션을 실행하지 않는다(PR 직전 수동 정책).
7. `pnpm run build` 로 같은 커밋의 prod 산출물을 만든다.
8. `cache/summary.prod.json`과 `cache/feeds.prod.json`을 각각 읽어 JSON·버전·prod 환경·해당 스키마와 `GITHUB_SHA`의 일치를 확인한다. 두 `generatedAt`도 같아야 한다. 파일 하나만 빠지거나 다른 커밋의 파일이 섞여도 실패한다.
9. 앞 단계가 모두 성공한 경우에만 두 prod 파일을 zip artifact 한 개로 저장한다. dev 파일·보고서·캐시 폴더 전체를 업로드하지 않는다.

산출물 이름은 `wiki-prod-<event>-<sha>-<run_id>-<run_attempt>`다. 커밋·실행·재시도를 구분하며 기존 세트를 덮어쓰지 않는다. Actions 실행 화면에서 해당 artifact를 확인할 수 있고, 보관 기간과 만료는 저장소 설정을 따른다.

릴리즈에 사용할 후보는 **main push의 성공한 verify 실행**에서 고른다. 같은 실행의 두 파일을 함께 사용하며, PR 검증용 세트를 운영 후보와 섞지 않는다. PR의 SHA는 일반적으로 head가 아닌 검증한 merge 커밋이다. 실제 릴리즈 발행·다운로드 자동화·배포 연결은 별도 작업이다.

CI는 체크아웃한 커밋의 현재 파일과 그 커밋까지의 이력을 검사한다. [id 정정 1번](#id-를-고쳐야-할-때)(id 줄 삭제 → 새 id)은 허용하는 정정 절차다. action은 전체 커밋 SHA로 고정하고 토큰 권한은 읽기 전용으로 유지한다. CI는 커밋·push하지 않으므로 `HUSKY=0`으로 git 훅을 설치하지 않는다.

**부모 workspace 연결 시 별도 조치** — 부모의 `/workspace/scripts/wiki-dev-server/__tests__/wikiSetup.contract.source-scan.test.ts`에는 sas-wiki가 `validate` 명령을 소유해야 한다는 옛 단언이 남아 있다. 새 검사 체계로 포인터를 갱신할 때 해당 단언을 실제 자동 문서 가드와 `test` 소유 확인으로 바꿔야 한다. 부모 파일·포인터 갱신은 부모 저장소에서 별도로 처리한다. 제거한 CLI를 되살려 해결하지 않는다.

**CI 가 머지를 막으려면** GitHub 저장소 설정에서 main 에 `verify` 검사를 필수 상태 검사로 걸어야 한다. 걸지 않으면 CI 는 실패를 보여 줄 뿐 머지를 막지 않는다.

git 훅은 건너뛸 수 있다(`--no-verify`, `HUSKY=0`). 건너뛴 변경도 push 직전 검사와 CI의 문서 집행 테스트 에서 다시 걸린다.

git 날짜(`%aI`)는 git 2.45 부터 UTC 를 `+00:00` 대신 `Z` 로 쓴다. 스크립트가 `Z` 로 맞추므로 git 버전과 무관하게 결과가 같다.
