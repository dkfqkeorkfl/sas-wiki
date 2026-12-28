import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../../', import.meta.url))

/** 저장소에 설치된 Lefthook 실행 파일 경로. 설치되지 않았으면 `pnpm install` 을 안내하며 실패한다. */
export function findLefthook(): string {
  const executable = path.join(repo, 'node_modules', '.bin', 'lefthook')
  if (!existsSync(executable)) throw new Error('Lefthook 이 없습니다. pnpm install 을 실행하세요.')
  return executable
}
