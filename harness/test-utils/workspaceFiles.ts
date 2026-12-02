import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** 작업공간 기준 상대 경로와 파일 내용의 표. */
export type WorkspaceFiles = Readonly<Record<string, string>>

/**
 * root 기준 상대 경로를 절대 경로로 바꾼다. 절대 경로나 `..` 로 root 밖을 가리키면 던진다. 설정 값에서
 * 온 경로가 임시 작업공간 밖의 파일을 읽거나 덮어쓰지 않게 한다.
 */
export function resolveInside(root: string, file: string): string {
  const target = path.resolve(root, file)
  const relative = path.relative(root, target)
  const escapes =
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  assert.ok(!escapes, `${file}: ${root} 밖을 가리키는 경로다.`)
  return target
}

/** 표의 파일을 root 아래에 쓴다. 경로를 모두 확인한 뒤에 쓰므로 밖을 가리키는 경로가 있으면 하나도 쓰지 않는다. */
export function writeWorkspaceFiles(root: string, files: WorkspaceFiles): void {
  const targets = Object.entries(files).map(
    ([file, text]) => [resolveInside(root, file), text] as const,
  )
  for (const [target, text] of targets) {
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
}
