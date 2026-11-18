// 공용 하네스를 배포하는 서브모듈 sas-devc 와 이 저장소의 매니페스트가 어긋나지 않는지 확인한다.
// 두 저장소가 함께 쓰는 레지스트리 패키지는 이 저장소 버전이 sas-devc 범위를 만족해야 하고,
// packageManager·engines.node 는 같아야 한다. 값을 다시 적지 않고 두 매니페스트의 관계만 본다.
// CI 는 서브모듈을 받지 않으므로 sas-devc 포인터를 올릴 때 수동 회귀로 돌린다.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { describe, expect, it } from 'vitest'

import { repoRoot } from '#harness/test-utils/vitestProbe'
import { isPlainObject } from '#scripts/lib/schemaValidator'

const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies']
const sharedFields = [['packageManager'], ['engines', 'node']] as const

type Manifest = Record<string, unknown>

function readManifest(file: string): Manifest {
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isPlainObject(manifest)) throw new TypeError(`${file}: 객체 매니페스트가 아니다.`)
  return manifest
}

function dependencySpecs(manifest: Manifest): Map<string, string> {
  const specs = new Map<string, string>()
  for (const field of dependencyFields) {
    const entries = manifest[field]
    if (!isPlainObject(entries)) continue
    for (const [name, spec] of Object.entries(entries)) {
      if (typeof spec === 'string') specs.set(name, spec)
    }
  }
  return specs
}

function fieldValue(manifest: Manifest, keys: readonly string[]): unknown {
  let value: unknown = manifest
  for (const key of keys) value = isPlainObject(value) ? value[key] : undefined
  return value
}

/**
 * 레지스트리 버전 지정자(정확 버전·범위)만 비교한다. `file:`·`workspace:`·`link:`·별칭 같은 다른
 * 지정 방식은 버전 관계가 없으므로 이름이 아니라 형식으로 뺀다.
 */
const isRegistrySpec = (spec: string) => semver.validRange(spec) !== null

const isCompatible = (ours: string, theirs: string) =>
  semver.valid(ours) === null ? semver.subset(ours, theirs) : semver.satisfies(ours, theirs)

interface ManifestComparison {
  compared: string[]
  problems: string[]
}

function compareManifests(ours: Manifest, theirs: Manifest): ManifestComparison {
  const theirSpecs = dependencySpecs(theirs)
  const compared: string[] = []
  const problems: string[] = []
  for (const [name, ourSpec] of dependencySpecs(ours)) {
    const theirSpec = theirSpecs.get(name)
    if (theirSpec === undefined || !isRegistrySpec(ourSpec) || !isRegistrySpec(theirSpec)) continue
    compared.push(name)
    if (!isCompatible(ourSpec, theirSpec)) {
      problems.push(`${name}: ${ourSpec} 이 sas-devc 범위 ${theirSpec} 를 만족하지 않는다.`)
    }
  }
  for (const keys of sharedFields) {
    const ourValue = fieldValue(ours, keys)
    const theirValue = fieldValue(theirs, keys)
    if (ourValue === undefined || ourValue !== theirValue) {
      problems.push(
        `${keys.join('.')}: ${JSON.stringify(ourValue)} 과 sas-devc ${JSON.stringify(theirValue)} 가 다르다.`,
      )
    }
  }
  return { compared, problems }
}

describe('sas-devc 매니페스트 관계', () => {
  it('함께 쓰는 패키지 버전과 실행 환경이 sas-devc 와 맞는다', () => {
    const sourceRoot = process.env.SAS_WIKI_SOURCE_REPO ?? repoRoot
    const submoduleManifest = path.join(sourceRoot, 'sas-devc', 'package.json')
    expect(
      existsSync(submoduleManifest),
      `${submoduleManifest} 가 없다. 서브모듈 작업 트리가 비어 있으면 git submodule update --init sas-devc 로 받은 뒤 다시 실행한다.`,
    ).toBe(true)

    const { compared, problems } = compareManifests(
      readManifest(path.join(repoRoot, 'package.json')),
      readManifest(submoduleManifest),
    )
    expect(compared.length).toBeGreaterThan(0)
    expect(problems).toEqual([])
  })

  const runtime = { packageManager: 'pnpm@1.0.0', engines: { node: '>=24.0.0' } }

  it('정확 버전과 범위가 범위를 만족하면 통과하고 다른 지정 방식은 비교하지 않는다', () => {
    const result = compareManifests(
      {
        ...runtime,
        devDependencies: { exact: '3.3.3', ranged: '~3.3.3', local: 'file:harness/common-ts' },
      },
      {
        ...runtime,
        devDependencies: { exact: '^3.3.2', ranged: '^3.3.2', local: 'workspace:*' },
      },
    )

    expect(result).toEqual({ compared: ['exact', 'ranged'], problems: [] })
  })

  it('sas-devc 범위를 벗어난 버전과 다른 실행 환경을 위반으로 본다', () => {
    const result = compareManifests(
      { ...runtime, devDependencies: { exact: '3.3.1' } },
      {
        packageManager: 'pnpm@2.0.0',
        engines: { node: '>=25.0.0' },
        devDependencies: { exact: '^3.3.2' },
      },
    )

    expect(result.compared).toEqual(['exact'])
    expect(result.problems).toHaveLength(3)
  })
})
