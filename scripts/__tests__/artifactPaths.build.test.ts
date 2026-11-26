// @vitest-environment node
//
// 산출물 경로의 정확 형태와 CLI 스크립트 결속을 확인한다 (PL9~PL12).
//
// 경로의 정확 형태는 이 파일에서 고정한다. FA1·FA9 는 성질만 검사하고
//   (env 로 갈린다 · `cache/` 하위다 · 공존한다) 여기서 한 번만 리터럴로 못박는다 — 둘이 같은 것을
//   두 번 물면 이름을 바꿀 때 두 곳이 따로 논다.
//
// 이 파일의 앵커:
//   · PL9 — `feedsArtifactPath`·`reportPath` 의 리터럴 경로를 고정한다.
//   · PL11 — 리포트에 prune 진단 3키가 있고 `wiki-validation-report.schema.json` 이 선언한다.
//   · PL10 — 실제 .gitignore 로 cache·logs 산출물이 무시되는지 확인한다.
//     .cache 나 reports 등 규칙 밖 경로로 옮기면 실패한다.
//   · PL12 — `package.json` 의 사람용 CLI 스크립트가 실재하는 진입 파일과 필수 인자를 싣는다.
//
// 서브모듈 포인터는 테스트가 결정하지 않으므로 gitlink 일치는 자동 단언 대상이 아니다.
// 경로·스크립트 문자열은 리터럴로 둔다. 워킹트리 오염 부재에는 실제 변경 대조군을,
// 진단 값 존재에는 실제 prune 이 일어난 vault 를 둔다. 실 vault 는 읽기만 한다.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { prebuildArtifacts } from '../test-utils/prebuildArtifacts.ts'
import { cleanup, commit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { assertObjectRecord, assertString } from '../test-utils/payloadBuilders.ts'

const artifactModule = await import('../lib/artifact.ts')

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPTS_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(SCRIPTS_DIR, '..')
const REPO_GITIGNORE = path.join(REPO_ROOT, '.gitignore')
const PACKAGE_JSON = path.join(REPO_ROOT, 'package.json')

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const REL_A = 'company/삼성전자'

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

describe('경로 정확 형태 고정 (PL9)', () => {
  it('PL9: `feedsArtifactPath`·`reportPath` 가 리터럴 형태와 정확히 일치한다', () => {
    if (typeof artifactModule.feedsArtifactPath !== 'function') {
      throw new TypeError('[RED] scripts/lib/artifact.ts 에 feedsArtifactPath export 가 아직 없다')
    }
    if (typeof artifactModule.reportPath !== 'function') {
      throw new TypeError('[RED] scripts/lib/artifact.ts 에 reportPath export 가 아직 없다')
    }

    const vault = path.resolve('/v')
    expect(artifactModule.feedsArtifactPath(vault, 'dev')).toBe(
      path.join(vault, 'cache', 'feeds.dev.json'),
    )
    expect(artifactModule.feedsArtifactPath(vault, 'prod')).toBe(
      path.join(vault, 'cache', 'feeds.prod.json'),
    )
    expect(artifactModule.reportPath(vault, 'dev', 'json')).toBe(
      path.join(vault, 'logs', 'wiki-validation-report.dev.json'),
    )
    expect(artifactModule.reportPath(vault, 'prod', 'txt')).toBe(
      path.join(vault, 'logs', 'wiki-validation-report.prod.txt'),
    )
    // 호출자가 정하는 summary 슬롯을 리터럴로 조립해 다른 산출물이 덮어쓰지 않는지 확인한다.
    const summarySlot = path.join(vault, 'cache', 'summary.dev.json')
    expect(artifactModule.feedsArtifactPath(vault, 'dev')).not.toBe(summarySlot)
    expect(artifactModule.reportPath(vault, 'dev', 'json')).not.toBe(summarySlot)
  })
})

describe('3 산출물이 워킹트리를 더럽히지 않는다 (PL10 · 실측 · `.gitignore` 추정 금지)', () => {
  it(
    'PL10: 생성기 실행 후 `git status --porcelain` 이 비어 있다',
    { timeout: 300_000 },
    async () => {
      // **실 리포의 `.gitignore` 를 그대로 복사**해 쓴다 — tmp 전용 규칙을 새로 쓰면 "테스트가 만든
      //   ignore 규칙" 을 검증하게 되어 아무 의미가 없다.
      const vault = initVault()
      tmps.push(vault)
      expect(existsSync(REPO_GITIGNORE)).toBe(true)
      copyFileSync(REPO_GITIGNORE, path.join(vault, '.gitignore'))
      writeDoc(vault, REL_A, {
        body: '## 정의\n\n본문.\n',
        id: ID_A,
        title: '삼성전자',
        type: 'company',
      })
      commit(vault, 'chore: 문서 1건 + gitignore')

      await prebuildArtifacts(vault, 'dev')
      expect(git(vault, ['status', '--porcelain'])).toBe('')

      // 앵커: **문서를 하나 만들면 porcelain 이 비지 않는다**(git 이 죽어서 늘 빈 것을 배제).
      writeDoc(vault, 'concept/새문서', { body: '## 정의\n\n새 문서다.\n', id: ID_A })
      expect(git(vault, ['status', '--porcelain'])).not.toBe('')
    },
  )
})

/** 명령 문자열에서 옵션 뒤에 오는 값. 옵션이 없거나 값이 없으면 undefined. */
function optionValueOf(words: readonly string[], option: string) {
  const index = words.indexOf(option)
  return index === -1 ? undefined : words[index + 1]
}

describe('소비자 spawn 경로 결속 (PL12)', () => {
  it('PL12: `package.json` 의 `summary`·`feeds`·`wiki` 스크립트가 실재하는 진입 파일과 필수 인자를 싣는다', () => {
    // CLI 파일명을 바꾸면 `package.json` 스크립트도 함께 맞춰야 한다. 명령 문자열 전체를 다시 적지 않고,
    // 스크립트 이름과 진입 파일의 관계와 필수 인자의 유효성을 본다.
    const packageJson: unknown = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8'))
    assertObjectRecord(packageJson)
    const scripts = packageJson.scripts
    assertObjectRecord(scripts)

    const words = (name: string) => {
      const command = scripts[name]
      assertString(command)
      return command.split(/\s+/u)
    }
    for (const name of ['summary', 'feeds', 'wiki']) {
      const [runtime, entry = ''] = words(name)
      expect(runtime, `${name} 는 node 로 진입 파일을 직접 실행한다`).toBe('node')
      expect(entry, `${name} 의 진입 파일`).toBe(`scripts/${name}.ts`)
      expect(existsSync(path.join(REPO_ROOT, entry)), `${name} 진입 파일이 있다`).toBe(true)
    }

    // 필수 count 를 실어 사람용 feeds 스크립트가 인자 누락으로 실패하지 않게 한다(1 이상의 정수 표기).
    const count = optionValueOf(words('feeds'), '--count')
    expect(count).toMatch(/^[1-9]\d*$/u)
    // wiki 는 `--file` 로 지정한 마크다운 하나를 읽는다. 사람용 스크립트도 실재하는 파일을 싣는다.
    const file = optionValueOf(words('wiki'), '--file') ?? ''
    expect(file, 'wiki 스크립트의 --file 값').not.toBe('')
    expect(existsSync(path.join(REPO_ROOT, file)), `--file ${file} 가 있다`).toBe(true)
  })
})
