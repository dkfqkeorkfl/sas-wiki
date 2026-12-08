import path from 'node:path'

import { fromMarkdown } from 'mdast-util-from-markdown'
import { expect, it } from 'vitest'

import { createExampleVault } from '../seedExampleVault.ts'
import { cleanup } from '../tmpGitVault.ts'
import { git, readVaultFacts } from '../vaultFacts.ts'

type MarkdownRoot = ReturnType<typeof fromMarkdown>
type MarkdownNode = MarkdownRoot | MarkdownRoot['children'][number]

function destinations(node: MarkdownNode): string[] {
  if (node.type === 'link') return [node.url]
  return 'children' in node ? node.children.flatMap((child) => destinations(child)) : []
}

it('최종 HEAD의 상대 링크가 이동한 HBM을 가리키고 이동 커밋에는 rename만 있다', () => {
  const vault = createExampleVault()
  try {
    // 시드는 `test` 브랜치에 쌓이므로 `main` 은 초기 커밋에 남는다.
    const rootSha = git(vault, ['rev-parse', 'main'])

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
