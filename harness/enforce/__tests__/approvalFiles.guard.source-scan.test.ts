// harness/enforce/ 의 승인 파일이 공용 스키마와 짝을 이루는지 집행한다.
//   · 이름: `<기능>.json`·`<기능>.project.json` 은 `<기능>.schema.json`, `<이름>.grants.json` 은
//     `grants.schema.json` 과 짝이다. `.local.` 같은 점 조각을 더한 이름은 문법 위반이다.
//   · 내용: 첫 키가 `$schema` 이고, 그 경로가 파일 위치 기준으로 실재하며 짝 스키마와 이름이 같다.
// 기능 이름은 설치된 공용 스키마 파일에서 얻는다. 이름 조각에 기능 이름이 없고 공용 스키마도 선언하지
// 않는 JSON(도구가 읽고 쓰는 파일 등)은 대상이 아니다. 지금 harness/enforce 에는 그런 파일이 없다.
import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  indexNotice,
  readRepositoryJson,
  repositoryRoot,
  selectWorktreePaths,
} from '#harness/test-utils/repositoryPolicy'
import { isPlainObject } from '#scripts/lib/schemaValidator'

const approvalFiles = ['harness/enforce/**/*.json']
const schemaDirectory = path.join(repositoryRoot, 'harness/common-ts/dist/schemas')
const schemaSuffix = '.schema.json'

function sharedSchemaStems(): Set<string> {
  return new Set(
    readdirSync(schemaDirectory)
      .filter((name) => name.endsWith(schemaSuffix))
      .map((name) => name.slice(0, -schemaSuffix.length)),
  )
}

const grantTableName = /^[^.]+\.grants\.json$/u
const featureTableName = /^(?<stem>[^.]+)(?:\.project)?\.json$/u

/** 이름 문법이 가리키는 짝 스키마 파일 이름. 문법에 맞지 않거나 짝 스키마가 없으면 undefined. */
function pairedSchema(name: string, stems: ReadonlySet<string>): string | undefined {
  const stem = grantTableName.test(name) ? 'grants' : featureTableName.exec(name)?.groups?.stem
  return stem !== undefined && stems.has(stem) ? `${stem}${schemaSuffix}` : undefined
}

function firstEntry(content: unknown): [string, unknown] | undefined {
  return isPlainObject(content) ? Object.entries(content)[0] : undefined
}

/**
 * 공용 스키마와 관계된 파일(이름 조각이 기능 이름이거나 내용이 공용 스키마를 선언)이면 문제 목록을,
 * 관계없는 파일이면 undefined 를 돌려준다.
 */
function approvalFileProblems(
  file: string,
  content: unknown,
  stems: ReadonlySet<string>,
): string[] | undefined {
  const name = path.posix.basename(file)
  const value = isPlainObject(content) ? content.$schema : undefined
  const schemaPath = typeof value === 'string' ? value : undefined
  const namesFeature = name
    .split('.')
    .slice(0, -1)
    .some((part) => stems.has(part))
  const declaresShared = schemaPath?.endsWith(schemaSuffix) === true
  if (!namesFeature && !declaresShared) return undefined

  const expected = pairedSchema(name, stems)
  if (expected === undefined) return [`${file}: 승인 파일 이름 문법에 맞지 않는다.`]
  const [key] = firstEntry(content) ?? []
  if (key !== '$schema' || schemaPath === undefined) {
    return [`${file}: 첫 키가 $schema 여야 한다.`]
  }
  const problems: string[] = []
  const resolved = path.resolve(repositoryRoot, path.posix.dirname(file), schemaPath)
  if (!existsSync(resolved) || !statSync(resolved).isFile()) {
    problems.push(`${file}: $schema ${schemaPath} 가 실재하지 않는다.`)
  }
  if (path.basename(resolved) !== expected) {
    problems.push(`${file}: $schema 는 ${expected} 를 가리켜야 한다.`)
  }
  return problems
}

const sharedSchema = (name: string) => `../common-ts/dist/schemas/${name}`

describe('승인 파일과 공용 스키마의 짝', () => {
  let stems = new Set<string>()
  let checked: { file: string; problems: string[] }[] = []

  beforeAll(async () => {
    stems = sharedSchemaStems()
    const selected = await selectWorktreePaths(approvalFiles)
    checked = selected
      .map((file) => {
        const content = readRepositoryJson(file)
        return { file, problems: approvalFileProblems(file, content, stems) }
      })
      .filter(
        (entry): entry is { file: string; problems: string[] } => entry.problems !== undefined,
      )
  })

  it('추적 승인 파일이 이름 문법과 $schema 짝을 지킨다', () => {
    expect(stems.size).toBeGreaterThan(0)
    expect(checked.length, indexNotice).toBeGreaterThan(0)
    expect(checked.flatMap(({ problems }) => problems)).toEqual([])
  })

  it.each([
    ['기능 이름', 'harness/enforce/case-ids.json', sharedSchema('case-ids.schema.json')],
    [
      '프로젝트 추가 표',
      'harness/enforce/case-ids.project.json',
      sharedSchema('case-ids.schema.json'),
    ],
    ['승인표', 'harness/enforce/review.grants.json', sharedSchema('grants.schema.json')],
  ])('%s 형식은 짝 스키마를 가리키면 통과한다', (_label, file, schema) => {
    expect(approvalFileProblems(file, { $schema: schema, items: [] }, stems)).toEqual([])
  })

  it.each([
    ['기능 이름에 점 조각을 더한 이름', 'harness/enforce/case-ids.local.json', 'case-ids'],
    ['공용 스키마를 선언한 다른 이름', 'harness/enforce/foo.local.json', 'case-ids'],
    ['다른 기능의 스키마', 'harness/enforce/case-ids.json', 'rule-decisions'],
  ])('%s 은 위반이다', (_label, file, schemaStem) => {
    const content = { $schema: sharedSchema(`${schemaStem}${schemaSuffix}`), items: [] }
    expect(approvalFileProblems(file, content, stems)).not.toEqual([])
  })

  it('$schema 가 첫 키가 아니거나 실재하지 않으면 위반이다', () => {
    const file = 'harness/enforce/case-ids.json'
    const schema = sharedSchema('case-ids.schema.json')

    expect(approvalFileProblems(file, { items: [], $schema: schema }, stems)).not.toEqual([])
    expect(
      approvalFileProblems(file, { $schema: '../missing/case-ids.schema.json', items: [] }, stems),
    ).not.toEqual([])
  })

  it.each([
    ['잘못된 이름', 'harness/enforce/foo.local.json', '승인 파일 이름 문법에 맞지 않는다.'],
    ['올바른 이름', 'harness/enforce/case-ids.json', '첫 키가 $schema 여야 한다.'],
  ])('%s에서 $schema 가 둘째 키여도 위반을 검출한다', (_label, file, problem) => {
    const content = { items: [], $schema: sharedSchema('case-ids.schema.json') }

    expect(approvalFileProblems(file, content, stems)).toEqual([`${file}: ${problem}`])
  })

  it('공용 스키마와 관계없는 도구 소유 파일은 대상이 아니다', () => {
    expect(
      approvalFileProblems('harness/enforce/tool-report.json', { clones: [] }, stems),
    ).toBeUndefined()
  })
})
