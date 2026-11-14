#!/usr/bin/env node
// 느린 9p 마운트에서는 push 대상 커밋만 임시 클론에서 검사한다.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

import { makeGitRunner } from './lib/git.ts'
import {
  commandStatus,
  isSlowMount,
  linkNodeModules,
  lockSandbox,
  safeDirectoryArgs,
  sandboxEnv,
  sandboxPath,
} from './lib/sandbox.ts'

export function parsePushRefs(text: string): string[] {
  const commits = new Set<string>()
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const fields = line.trim().split(/\s+/u)
    const [, localSha, , remoteSha] = fields
    if (
      localSha === undefined ||
      remoteSha === undefined ||
      fields.length !== 4 ||
      !/^[0-9a-f]{40}$/u.test(localSha) ||
      !/^[0-9a-f]{40}$/u.test(remoteSha)
    ) {
      throw new Error('pre-push 입력은 ref·sha 네 필드여야 합니다.')
    }
    if (localSha !== '0'.repeat(40)) commits.add(localSha)
  }
  return [...commits]
}

export function sandboxDir(repo: string, tmpRoot: string): string {
  return sandboxPath('sas-wiki-push', repo, tmpRoot)
}

interface Options {
  env: NodeJS.ProcessEnv
  repo?: string
  stdin?: string
  tmpRoot?: string
  isSlow?: (dir: string) => boolean
  log?: (line: string) => void
}

/** isSlow 로 임시 위치가 느리다고 판정되면 사본을 만들지 않고 실패한다. */
export function main({
  env,
  repo = process.cwd(),
  stdin,
  tmpRoot = tmpdir(),
  isSlow = isSlowMount,
  log = (line) => process.stderr.write(`${line}\n`),
}: Options): number {
  const report = (message: string) => {
    for (const line of message.split(/\r?\n/u)) log(`[wiki] pre-push: ${line}`)
  }
  try {
    const commits = parsePushRefs(stdin ?? readFileSync(0, 'utf8'))
    if (commits.length === 0) return 0
    if (isSlow(tmpRoot)) {
      throw new Error(`임시 위치 ${tmpRoot} 도 느린 v9fs 마운트여서 검사할 수 없습니다.`)
    }
    const dir = sandboxDir(repo, tmpRoot)
    const release = lockSandbox(dir)
    try {
      report(`임시 클론 ${dir}`)
      const sourceGit = makeGitRunner(repo, { env })
      const safeDirectory = safeDirectoryArgs(repo, sourceGit)
      const copyEnv = sandboxEnv((args) => sourceGit([...safeDirectory, ...args]), env)
      if (!existsSync(dir)) {
        makeGitRunner(repo, { env: copyEnv })([
          ...safeDirectory,
          'clone',
          '--quiet',
          '--no-checkout',
          repo,
          dir,
        ])
      }
      const git = makeGitRunner(dir, { env: copyEnv })
      for (const sha of commits) {
        report(`검사 커밋 ${sha}`)
        git([...safeDirectory, 'fetch', '--quiet', repo, sha])
        git(['checkout', '--quiet', '--force', '--detach', sha])
        git(['clean', '-fdxq', '-e', 'node_modules'])
        linkNodeModules(repo, dir)
        // Linux 임시 클론에서만 실행하므로 셸의 절대 경로를 쓴다.
        const result = spawnSync('/bin/sh', ['-e', '.husky/pre-push'], {
          cwd: dir,
          env: copyEnv,
          stdio: ['ignore', 'inherit', 'inherit'],
        })
        const status = commandStatus('/bin/sh -e .husky/pre-push', result, report)
        if (status !== 0) return status
      }
      return 0
    } finally {
      release()
    }
  } catch (error) {
    report(error instanceof Error ? error.message : String(error))
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main({ env: process.env })
}
