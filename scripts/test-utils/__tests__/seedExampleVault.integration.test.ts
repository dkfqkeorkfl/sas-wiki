import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { fromMarkdown } from 'mdast-util-from-markdown'
import { expect, it } from 'vitest'

import { seedVault } from '../seedExampleVault.ts'
import { cleanup } from '../tmpGitVault.ts'
import { git, readVaultFacts } from '../vaultFacts.ts'

type MarkdownRoot = ReturnType<typeof fromMarkdown>
type MarkdownNode = MarkdownRoot | MarkdownRoot['children'][number]

function destinations(node: MarkdownNode): string[] {
  if (node.type === 'link') return [node.url]
  return 'children' in node ? node.children.flatMap((child) => destinations(child)) : []
}

it('최종 HEAD의 상대 링크가 이동한 HBM을 가리키고 이동 커밋에는 rename만 있다', () => {
  const vault = mkdtempSync(path.join(tmpdir(), 'wiki-seed-head-'))
  try {
    git(vault, ['init', '-q', '-b', 'main'])
    writeFileSync(path.join(vault, 'README.md'), '# 예제 vault\n')
    git(vault, ['add', 'README.md'])
    git(vault, [
      '-c',
      'user.name=Vault Fixture',
      '-c',
      'user.email=fixture@example.com',
      'commit',
      '--no-gpg-sign',
      '-m',
      '예제 vault 초기화',
    ])
    const rootSha = git(vault, ['rev-parse', 'HEAD'])
    seedVault({ branch: 'test', repo: vault })

    const { commits, mdFiles } = readVaultFacts(vault, { rootSha })
    const movedHbm = 'wiki/tech/HBM.md'
    const livePaths = new Set(mdFiles)
    const brokenLinks = []
    const legacyLinkSources = []
    const hbmLinkSources = new Set<string>()

    for (const file of mdFiles) {
      const source = git(vault, ['show', 'HEAD:' + file])
      if (source.includes('[[')) legacyLinkSources.push(file)

      const links = destinations(fromMarkdown(source))
      for (const destination of links) {
        const [target = ''] = destination.split('#', 1)
        const resolved = path.posix.join(path.posix.dirname(file), decodeURIComponent(target))
        if (path.posix.isAbsolute(target) || !livePaths.has(resolved))
          brokenLinks.push({ destination, file })
        if (resolved === movedHbm) hbmLinkSources.add(file)
      }
    }

    const moves = commits.filter(({ changes }) =>
      changes.some(({ newPath }) => newPath === movedHbm),
    )
    const moveChanges = moves.map(({ sha }) =>
      git(vault, [
        'diff-tree',
        '--no-commit-id',
        '--name-status',
        '--find-renames=100%',
        '-r',
        sha,
      ]),
    )

    expect({
      brokenLinks,
      legacyLinkSources,
      mocLinksToHbm: hbmLinkSources.has('wiki/moc/반도체.md'),
      moveChanges,
    }).toEqual({
      brokenLinks: [],
      legacyLinkSources: [],
      mocLinksToHbm: true,
      moveChanges: ['R100\twiki/concept/HBM.md\twiki/tech/HBM.md'],
    })
  } finally {
    cleanup(vault)
  }
})
