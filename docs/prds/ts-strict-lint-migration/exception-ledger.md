# 린트 억제 예외 원장 (R11) 설계

이 문서는 ts-strict-lint-migration PRD의 R11을 구체화한다. 목표는 LLM이 린트·타입 오류를 억제 주석으로 넘길 때 **근거를 쓰게 하고, 사용자 컨펌 없이는 커밋하기 어렵게 하며, 억제 근거를 한곳에 모으는 것**이다. 완벽한 차단은 목표가 아니다. 훅 우회(`--no-verify`, `HUSKY=0` 등)는 `.claude/settings.json`이 이미 막고 있어 범위 밖이고, 커밋 시각 위조도 우선 배제한다.

표기: **확정**은 사용자가 정한 것, **기본안**은 조사 권장이며 이의가 없으면 채택, **미결**은 phase plan 또는 사용자 판단이 남은 항목이다.

> **sas-devc 우선(2026-11-04)**: R11은 sas-devc 공용 하네스의 suppression-grants로 구현한다. 이 문서의 목표와 흐름은 유지하되, 항목 형식과 검사기는 공용 구현이 우선한다. 예를 들어 `commitBy` 대신 `approvedAt`+`timeoutSeconds`(최대 3600초)를 쓰고 승인 파일은 `*.grants.json`이다. 위치는 `harness/enforce/`이며 세부는 Phase 4 plan에서 정한다.

## 1. 흐름 (확정)

1. LLM이 억제 주석을 근거와 함께 쓴다. 예: `// eslint-disable-next-line <규칙> -- [SUP-0001] <근거>`
2. LLM이 사용자에게 `harness/`의 원장에 이 예외를 추가해 달라고 요청한다. 요청에는 파일, 근거, 제안하는 커밋 제한 시각(epoch, 권장 5분 뒤)을 적는다.
3. 사용자가 원장에 항목을 적용한다(보호 경로라 에이전트가 쓰지 않는다).
4. LLM이 제한 시각 안에 커밋한다. 시각을 넘기면 pre-commit 검사가 에러를 낸다.
5. 원장에 없거나, 근거 문구가 주석과 다르거나, 제한 시각을 넘긴 억제는 에러다. 에러 메시지는 "사용자 컨펌 후 원장 등록으로만 가능"을 안내한다. `AGENTS.md`에도 같은 취지를 적는다.

## 2. 원장 항목 (기본안)

필드는 사용자 제안(파일 + 근거 + 커밋 제한 시각)과 같고 ID만 추가했다. 아래 값은 설명용 합성 예시다.

| 필드         | 의미                                                                                 | 예시(합성)                                                                                 |
| ------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `id`         | 불변 키. 주석에 ID 태그로 단다                                                       | `SUP-0001`                                                                                 |
| `kind`       | 억제 수단 분류                                                                       | `eslint-next-line`, `ts-expect-error`, `v8-ignore-next`, `config:rule-off`, `test-skip` 등 |
| `file`       | 억제가 있는 파일(저장소 상대 경로)                                                   | `scripts/lib/example.ts`                                                                   |
| `rules`      | 끄는 규칙 목록                                                                       | `["@typescript-eslint/no-unsafe-assignment"]`                                              |
| `reason`     | 근거. 주석 `--` 뒤 문구와 정규화 후 완전 일치해야 한다                               | `외부 JSON 픽스처라 타입이 없다`                                                           |
| `commitBy`   | 커밋 제한 시각(epoch 초). 검사 시점에 `commitBy - now > 3600`이면 에러, 권장은 300초 | `1790000300`                                                                               |
| `approvedAt` | (선택) 승인 시각                                                                     | 필요 시                                                                                    |

- 줄번호는 키로 쓰지 않는다. 편집에 취약하다. "파일 + 규칙 + 다음 코드 줄 해시"는 Prettier 재서식에 깨진다. ID 태그가 가장 안전하다. 보조로 다음 코드 줄의 정규화 해시를 두어 드리프트를 경고하고 사람이 재승인하는 방안은 plan에서 판단한다.
- 근거 문구 정규화 범위(공백·구두점)는 **미결**. 원장과 규칙 판정표의 파일 형식(JSON 또는 TS 모듈 등)도 **미결**이다(판정표는 JSON이 기본안, toolchain.md 4절).
- `commitBy` 기본·최대값은 **확정**: 최대 3600초, 권장 300초. 최대 1시간 검사는 발급 시각을 따로 두지 않고 검사 시점의 `commitBy - now`로 한다.

## 3. 검사기 두 개 (기본안)

### 3.1 형식 검사 - ESLint 안 (결정적, 파일 단위)

- `eslint-comments/no-use`(`allow: ['eslint-disable-next-line']`로 허용 형태를 하나로 좁힘), `require-description`, `no-unlimited-disable`, `no-restricted-disable`(끌 수 없는 규칙 목록은 **미결**).
- `reportUnusedDisableDirectives: 'error'`, `reportUnusedInlineConfigs: 'error'`. 실행은 `--max-warnings 0`.
- `@typescript-eslint/ban-ts-comment`: `ts-ignore`·`ts-nocheck` 금지, `ts-expect-error`는 설명 10자 이상 + `descriptionFormat`으로 ID 태그(예: `^ \[SUP-\d{4}\] \S.{9,}$`) 강제.
- `@vitest/eslint-plugin`의 `no-focused-tests`·`no-disabled-tests`. `.skip`/`.todo`를 원장에 포함할지 금지할지는 **미결**.
- `unicorn/no-abusive-eslint-disable`(eslint-comments `no-unlimited-disable`과 중복)와 `unicorn/expiring-todo-comments`(시간 의존이라 ESLint 캐시 문제, 원장 만료는 ESLint 밖)는 명시적으로 끈다.
- 주의: `require-description`은 길이·형식을 검사하지 않아 `-- x`도 통과한다. 그리고 `v8 ignore next -- @preserve`의 `@preserve`가 "설명"으로 인정되어 설명 강제가 무의미해진다. 둘 다 원장 대조와 `descriptionFormat`으로 보완한다.

### 3.2 원장 대조 - ESLint 밖의 독립 스크립트 (하니스)

- `new ESLint({ overrideConfigFile, ... })`로 `lintFiles`를 호출하고 결과의 `suppressedMessages[*].suppressions[{ kind: 'directive', justification }]`를 진실로 삼는다. ESLint가 이미 처리하는 서식 변주(블록·라인·다중 규칙·`-- 사유`)를 정규식으로 다시 파싱하지 않는다. `Linter` API를 직접 쓸 때는 `reportUnusedDisableDirectives`를 반드시 명시한다(미지정이면 `off`로 정규화된다).
- 양방향 판정: "원장에 없는 억제"와 "원장에 있는데 주석이 없는 항목(죽은 승인)" 둘 다 에러.
- 정규식이 필요한 것은 ESLint 밖 도구의 억제뿐이다(4절의 5~10, 15).
- 설정 파일 완화(4절의 7, 9~12, 14)는 **유효값 래칫**으로 다룬다. 도구별 정규화 출력(`eslint --print-config`, `tsc --showConfig`, knip·jscpd JSON, vitest 설정 모듈 import)을 보호 경로의 기준 파일과 비교해 느슨해지는 방향만 실패시키고, 의도적 완화는 `config:*` 원장 항목으로 승인한다.
- ESLint 캐시(`--cache`)는 게이트에서 쓰지 않는다. 타입 인식 규칙은 캐시가 낡은 결과를 낸다. 검사기를 ESLint 규칙으로 만들면 meta가 없는 로컬 플러그인의 코드 수정이 캐시 키에 반영되지 않는 문제도 생긴다.

## 4. 한 원장으로 포괄할 억제 수단과 탐지

| #   | 수단                                                                                                                      | 탐지 방법                                                                                                                                 | 비고                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | `eslint-disable`·`-line`·`-next-line`·`-enable`                                                                           | ESLint 결과의 `suppressedMessages` (3.2절). 미사용 지시어는 `reportUnusedDisableDirectives: 'error'`로 잡힌다                             | 주석 위치만 필요하면 `SourceCode#getDisableDirectives()`/`getInlineConfigNodes()`(준공개 API)                              |
| 2   | 인라인 설정 `/* eslint rule: off */`·`/* global */`·`/* exported */`                                                      | `no-use` 또는 `getInlineConfigNodes()`                                                                                                    | `noInlineConfig`가 아니면 `eslint rule: "off"`는 실제 효과가 있으므로 금지                                                 |
| 3   | ESLint bulk suppression(`eslint-suppressions.json`, `--suppress-all`)                                                     | 파일 존재·해시                                                                                                                            | 줄이 아닌 개수 기준이라 새 위반이 기존 억제를 소비할 수 있고 사유·시각이 없다. 정책상 금지 권고                            |
| 4   | `@ts-ignore`·`@ts-expect-error`·`@ts-nocheck`                                                                             | `ban-ts-comment`. 불필요해진 `@ts-expect-error`는 tsc 오류                                                                                | 허용 항목은 원장 등록                                                                                                      |
| 5   | `// prettier-ignore`·`<!-- prettier-ignore -->`·범위 무시·`.prettierignore`·`overrides`                                   | 정규식(파일 종류별) + `.prettierignore` 해시                                                                                              | `prettier --check`는 탐지하지 못한다. 포함 여부 **미결**                                                                   |
| 6   | 커버리지 무시 주석                                                                                                        | 정규식 `\/[*\/]\s*(?:v8\|c8\|istanbul\|node:coverage)\s+ignore\s+(?:next\|if\|else\|file\|start\|stop)`                                   | TS 소스는 esbuild가 주석을 지우므로 vitest 문서가 `-- @preserve`를 요구. Vite 8(Oxc)에서는 `@preserve` 없이도 유지됨(실측) |
| 7   | 커버리지 설정 완화                                                                                                        | `coverage.exclude`/`include`/`thresholds`/`excludeAfterRemap`, `test.exclude`/`include` 축소, CI·package.json의 `--coverage.thresholds.*` | 정확 일치가 아닌 래칫(임계 하향·제외 확대 금지)                                                                            |
| 8   | 테스트 비활성                                                                                                             | `it.skip`·`.todo`·`.only`·`xit`·주석 처리된 테스트                                                                                        | `@vitest/eslint-plugin`이 탐지. 원장 포함/금지는 **미결**                                                                  |
| 9   | knip 억제                                                                                                                 | 설정의 `ignore*`·`entry` 확장·`rules`·`exclude`, JSDoc 태그(`@public`·`@internal`·`@alias`·`@beta`·`// @lintignore`)                      | 태그 이름 정규식 + 설정 래칫                                                                                               |
| 10  | jscpd 억제                                                                                                                | `.jscpd.json`의 `ignore`·`ignorePattern`·`threshold`·`minLines`/`minTokens` 완화, `jscpd:ignore-start/end`                                |                                                                                                                            |
| 11  | `eslint.config`의 `ignores`·`files`별 `rules: off`·`linterOptions` 완화                                                   | 유효 설정 스냅샷: 대표 파일별 `--print-config` 결과를 커밋된 기준과 비교, severity가 낮아지거나 off가 늘면 실패하는 래칫                  | 텍스트 해시보다 의미 비교가 낫다                                                                                           |
| 12  | tsconfig `exclude`·`include` 축소·`skipLibCheck`·strict 완화                                                              | `tsc --showConfig`와 `tsc --listFilesOnly`를 기준과 비교                                                                                  |                                                                                                                            |
| 13  | 훅 우회(`--no-verify`, `HUSKY=0`, `core.hooksPath`)                                                                       | 로컬 탐지 불가. CI가 모든 게이트를 재실행하는 것이 백스톱                                                                                 | 범위 밖(settings가 이미 차단)                                                                                              |
| 14  | CI·package.json 스크립트 완화(`continue-on-error`, `\|\| true`, 단계 삭제, lint-staged 설정 변경)                         | 워크플로·package.json 스냅샷 또는 보호 경로                                                                                               |                                                                                                                            |
| 15  | 시크릿 도구 억제(`gitleaks:allow`·`.gitleaksignore`·`.gitleaks.toml` allowlist, `secretlint-disable`·`.secretlintignore`) | 정규식 + 설정 해시                                                                                                                        |                                                                                                                            |
| 16  | 타입 탈출(`as unknown as T`, `any`, `!`)                                                                                  | 억제가 아니므로 `no-explicit-any`·`no-unsafe-*`·`no-non-null-assertion`이 직접 규율                                                       | 원장 대상 아님                                                                                                             |

초기 구현 범위는 1·2·4·6(그리고 3의 금지)이고, 5·7~12·14·15는 phase plan에서 단계적으로 넣는다(분류 범위는 **미결**).

## 5. 시간 규칙 (확정: pre-commit 한정)

- **새로 도입하는 억제**: pre-commit에서 스테이징 diff(`git diff --cached`)로 "이번 커밋이 새로 도입하는 억제"를 찾아 `now <= commitBy`와 `commitBy - now <= 3600`을 확인한다. 원장 항목이 같은 커밋(스테이징) 또는 HEAD에 있어야 한다.
- **이미 커밋된 억제**: 원장 항목 존재와 근거 문구 일치만 확인한다. 시간 검사를 하지 않는다.
- **CI**: 존재와 일치만 검사한다. git 이력으로 커밋 시각을 재판정하지 않는다.
- 이력 기반 판정을 하지 않는 이유: rebase·squash·cherry-pick에서 커밋 날짜가 바뀌거나 사라지고, 병합 커밋은 `--first-parent` 선택에 따라 결과가 갈리며, 얕은 클론(`fetch-depth: 1`)에서는 판정할 수 없고, `log -S`/`-G`는 이력 전체를 훑어 비용이 크다. committer date는 `GIT_COMMITTER_DATE`로 위조할 수 있으나 이는 우선 배제한다.
- 검사기는 `--now`를 주입할 수 있어야 하고 테스트는 고정 시각을 쓴다(오래된 커밋을 CI에서 재실행해도 만료로 실패하지 않게).
- pre-commit에서는 lint-staged의 파일 glob 트리거와 무관하게 **항상** 돌린다(원장만 바뀐 커밋을 놓치지 않도록 함수형 task 또는 훅 파일에서 직접 호출).
- 부분 스테이징일 때 lint-staged는 `git stash` 백업을 쓴다. 검사기가 보는 파일 내용이 스테이징 내용과 일치하는지(워킹 트리 대 인덱스)는 phase plan에서 확정한다.

## 6. 약점·악용 경로와 완화

| 경로                                                                                                         | 완화                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM이 원장 자체를 수정(경로 문자열 기반 훅은 명령 문자열에 경로가 드러나지 않는 git 조작으로 우회될 수 있음) | 원장·판정표·검사 스크립트·기준 스냅샷을 모두 보호 경로에 두고, 검사 스크립트가 자기 자신과 설정 파일 집합의 해시를 확인. 선택: 원장 변경 커밋에 사용자 서명을 요구하고 CI가 검증하는 안은 **미결**(새 절차). CODEOWNERS·브랜치 보호는 보조. 지침 문서의 우회 금지는 규범일 뿐 기술적 차단이 아님을 전제 |
| 주석 형식 변주                                                                                               | `no-use`로 허용 형태를 하나로 좁히고 검사기는 ESLint 결과를 진실로 사용                                                                                                                                                                                                                                 |
| 설정 우회(규칙 off, `ignores`, `files` 범위 조작, warn 강등, package 스크립트의 `--rule`)                    | 규칙 판정표 가드 G1·G2 + 유효값 래칫 + lint 명령 문자열을 계약 테스트로 잠금                                                                                                                                                                                                                            |
| 시각 위조                                                                                                    | 막을 수 없으므로 약한 신호로 취급. 강한 신호는 보호 경로 + 양방향 일치. 시간 창의 실익은 "오래된 승인 재사용 방지" 정도                                                                                                                                                                                 |
| 린트되지 않는 위치로 코드 이동                                                                               | `.ts` 외 코드 파일 금지 가드, 완화는 `__tests__/*.test.ts`에만, 제품→`test-utils` import 금지 zone                                                                                                                                                                                                      |
| 큰 개명 커밋에서 경로가 바뀌어 항목 대량 파손                                                                | 현재 억제 주석이 사실상 거의 없어 영향이 미미하다. **원장은 개명·타입 커밋 이후에 도입한다**                                                                                                                                                                                                            |
| 보호 해제 기간에 초기 원장이 신뢰되지 않음                                                                   | 원장 검사기와 판정표 가드는 Phase 4에서 만들고 Phase 5에서 훅·CI에 배선한다. 해제 중 초기 원장·판정표 내용은 사용자가 확인한 뒤 적용하고, Phase 6에서 보호를 복구한 상태로 내용을 재확인하며 같은 검사가 통과하는지 다시 본다. 정확한 절차는 **미결**                                                   |

## 7. 위치와 보호 (기본안)

- 원장, 규칙 판정표, 기준 스냅샷, 검사기 스크립트는 `harness/<분야>/` 아래 새 분야 폴더에 둔다. 분야 폴더 이름은 **미결**. 모두 `**/harness/**` 보호 경로 안이라 에이전트는 쓰지 않고 사용자가 적용한다(`blocked-edit-fallback` 절차).
- `eslint.config.ts`(또는 `.mjs`, 루트, 비보호)와 판정표를 분리하는 것이 핵심이다. 설정에서 규칙을 끄면 보호된 판정표와 어긋나 가드가 실패한다.
- 가드 자체의 회귀 시험(가짜 설정 주입)은 수동 `test:harness`에 둔다.

## 8. 테스트 관점 (Phase 4 입력)

- 정상: ID 태그와 근거가 원장과 일치하고 `commitBy`가 유효하면 통과.
- 위반: 원장 없음, 근거 문구 불일치, `commitBy` 초과, `commitBy - now > 3600`, 원장만 있고 주석 없음, ID 중복, 허용 형태 밖의 주석, 끌 수 없는 규칙을 끄는 억제, 파일 경로 불일치.
- 시간: `--now` 주입으로 경계(정확히 `commitBy`, `3600`초) 검증.
- pre-commit 통합: 원장만 바뀐 커밋에서도 검사기가 실행되는지, 부분 스테이징에서 판정이 일관한지.
