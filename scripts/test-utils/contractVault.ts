// 공개 계약 시험용 vault 와 엔드포인트 실행 도우미.
//
// vault 에는 문서 두 건(공개 1·초안 1)과 공개 문서를 가리키는 피드 두 건, 억제할 항목이 없는 억제
// 목록 파일이 있다. 피드가 두 건이라 `--count 1` 페이지가 다음 커서를 돌려준다. CLI 는 이 vault 를
// 읽기만 하므로 한 파일 안의 케이스가 공유해도 된다(출력 경로는 따로 받은 임시 폴더에 둔다).
//
// 엔드포인트는 같은 프로세스에서 실행한다. 자식 프로세스 안의 실행은 뮤테이션 도구가 관측하지 못한다.
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { main as feedsMain } from '../feeds.ts'
import { main as summaryMain } from '../summary.ts'
import { main as wikiMain } from '../wiki.ts'
import { runCliMainInProcess } from './inProcessCli.ts'
import { cleanup, commit, feedCommit, initVault, makeOut, writeDoc } from './tmpGitVault.ts'

import type { ContractEndpoint, ContractOption } from './contractFile.ts'

const ACTIVE_ID = '0192a000-0000-7000-8000-0000000000aa'
const DRAFT_ID = '0192b000-0000-7000-8000-0000000000bb'

/** 계약에 없는 옵션을 거절하는지 확인할 때 쓰는 이름. */
export const UNKNOWN_OPTION = '--undeclared-option'

/** 시험이 실행할 수 있는 엔드포인트. 계약의 `endpoints` 키 집합과 같아야 한다. */
const ENDPOINT_MAINS = {
  feeds: feedsMain,
  summary: summaryMain,
  wiki: wikiMain,
} satisfies Record<string, (argv: readonly string[]) => Promise<void>>

export type EndpointName = keyof typeof ENDPOINT_MAINS

function isEndpointName(name: string): name is EndpointName {
  return Object.hasOwn(ENDPOINT_MAINS, name)
}

export const ENDPOINT_NAMES: EndpointName[] = Object.keys(ENDPOINT_MAINS)
  .filter(isEndpointName)
  .toSorted()

export interface ContractVault {
  activeDocFile: string
  ignoreFile: string
  outDir: string
  vault: string
}

/**
 * 시험 vault 와 출력 폴더를 만든다. 도중에 실패하면 이미 만든 폴더를 지우고 원래 예외를 다시
 * 던진다 — 호출부는 반환값을 받지 못하므로 남은 폴더를 정리할 수 없다.
 */
export function seedContractVault(): ContractVault {
  const vault = initVault()
  let outDir: string | undefined
  try {
    const activeDocFile = writeDoc(vault, 'company/삼성', { id: ACTIVE_ID, type: 'company' })
    writeDoc(vault, 'dev/초안', { id: DRAFT_ID })
    const ignoreFile = path.join(vault, 'suppressed.json')
    writeFileSync(ignoreFile, '[]\n')
    commit(vault, 'chore: 문서 생성')
    writeDoc(vault, 'company/삼성', {
      body: '## 정의\n\n첫 갱신.\n',
      id: ACTIVE_ID,
      type: 'company',
    })
    feedCommit(vault, { date: '2026-01-05T00:00:00Z', subject: '첫 소식' })
    writeDoc(vault, 'company/삼성', {
      body: '## 정의\n\n둘째 갱신.\n',
      id: ACTIVE_ID,
      type: 'company',
    })
    feedCommit(vault, { date: '2026-01-06T00:00:00Z', subject: '둘째 소식' })
    outDir = makeOut()
    return { activeDocFile, ignoreFile, outDir, vault }
  } catch (error: unknown) {
    cleanup(vault, outDir)
    throw error
  }
}

/** `seedContractVault` 가 만든 폴더를 지운다. 시딩이 끝나지 않아 값이 없으면 할 일이 없다. */
export function cleanupContractVault(fixture: ContractVault | undefined): void {
  if (fixture === undefined) return
  cleanup(fixture.vault, fixture.outDir)
}

interface EndpointRun {
  exitCode: number
  stderr: string
  stdout: string
}

/** 직접 실행과 같은 진입부로 엔드포인트를 실행한다. 종료 코드를 세우지 않았으면 0 이다. */
export async function runEndpoint(
  name: EndpointName,
  argv: readonly string[],
): Promise<EndpointRun> {
  const result = await runCliMainInProcess(ENDPOINT_MAINS[name], argv)
  return {
    exitCode: result.exitCode === undefined ? 0 : Number(result.exitCode),
    stderr: result.stderr,
    stdout: result.stdout,
  }
}

/** 옵션 표본을 만들 때 쓰는 값. `cursor` 는 시험 vault 의 첫 페이지가 돌려준 다음 커서다. */
export interface SampleContext extends ContractVault {
  cursor: string
  envs: readonly string[]
}

/** 시험 vault 에 옵션 표본에 필요한 다음 커서와 계약의 환경 목록을 더한다. */
export async function createSampleContext(
  fixture: ContractVault,
  envs: readonly string[],
): Promise<SampleContext> {
  return { ...fixture, cursor: await firstPageCursor(fixture.vault), envs }
}

/** 시험 vault 의 feeds 첫 페이지(1건)가 돌려준 다음 커서. */
async function firstPageCursor(vault: string): Promise<string> {
  const page = await runEndpoint('feeds', ['--vault', vault, '--count', '1'])
  const parsed: unknown = JSON.parse(page.stdout)
  const cursor =
    typeof parsed === 'object' && parsed !== null && 'nextCursor' in parsed
      ? parsed.nextCursor
      : null
  if (typeof cursor !== 'string') {
    throw new TypeError(`첫 페이지에 다음 커서가 없다: ${page.stdout}`)
  }
  return cursor
}

/** 계약이 선언한 값 종류에 맞는 정상 표본. 경로 옵션은 이름마다 시험 vault 의 경로를 고른다. */
export function validSamples(
  endpointName: string,
  option: ContractOption,
  context: SampleContext,
): string[] {
  switch (option.value) {
    case 'cursor': {
      return [context.cursor]
    }
    case 'docId': {
      return [ACTIVE_ID]
    }
    case 'env': {
      return [...context.envs]
    }
    case 'integer': {
      const min = String(option.min ?? 1)
      return option.max === undefined ? [min] : [min, String(option.max)]
    }
    case 'path': {
      return [pathSample(endpointName, option.name, context)]
    }
  }
}

/** 값 검사를 하는 종류의 틀린 표본. 경로·문서 id 는 CLI 가 형식을 보지 않으므로 없다. */
export function invalidSamples(option: ContractOption): string[] {
  switch (option.value) {
    case 'cursor': {
      return ['main']
    }
    case 'env': {
      return ['Dev', '']
    }
    case 'integer': {
      const below = String((option.min ?? 1) - 1)
      return option.max === undefined ? [below, '1.5'] : [below, '1.5', String(option.max + 1)]
    }
    case 'docId':
    case 'path': {
      return []
    }
  }
}

/**
 * 필수 옵션과 시험 vault 지정만 담은 인자. 기본 vault 는 실제 저장소라 시험에서 쓰지 않으므로
 * `--vault` 를 선언한 엔드포인트에는 늘 시험 vault 를 준다.
 */
export function baselineArgs(
  endpointName: string,
  endpoint: ContractEndpoint,
  context: SampleContext,
): string[] {
  return endpoint.options.flatMap((option) =>
    option.required || option.name === '--vault'
      ? [option.name, firstSample(endpointName, option, context)]
      : [],
  )
}

function firstSample(endpointName: string, option: ContractOption, context: SampleContext) {
  const [sample] = validSamples(endpointName, option, context)
  if (sample === undefined) throw new Error(`${endpointName} ${option.name} 의 표본이 없다`)
  return sample
}

function pathSample(endpointName: string, name: string, context: SampleContext) {
  if (name === '--vault') return context.vault
  if (name === '--file') return context.activeDocFile
  if (name === '--ignore') return context.ignoreFile
  if (name === '--out') return path.join(context.outDir, `${endpointName}.json`)
  throw new Error(`경로 옵션 ${name} 의 시험 표본이 없다 — contractVault.ts 에 표본을 더하라`)
}
