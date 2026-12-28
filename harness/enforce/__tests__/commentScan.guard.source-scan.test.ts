import { describe, expect, it } from 'vitest'

import {
  commentSources,
  inTrackedWorkspace,
  prepareScanRepository,
  scanComments,
} from '#harness/test-utils/commentScan'
import { repositoryRoot } from '#harness/test-utils/repositoryPolicy'

const requiredFiles = [
  'eslint.config.ts',
  'knip.config.ts',
  'stryker.config.ts',
  'stryker.config.harness.ts',
  'vitest.config.ts',
  'vitest.config.strict.ts',
  'vitest.config.strict-harness.ts',
  'vitest.config.mutation.ts',
  'vitest.config.mutation-harness.ts',
  'tsconfig.json',
  '.github/workflows/ci.yml',
  'pnpm-workspace.yaml',
  'lefthook.yml',
  '.lefthook/pre-push/verify.sh',
]

describe('주석 수집 범위', () => {
  it('추적 설정·셸 훅과 실제로 존재하는 형식을 빠짐없이 읽는다', async () => {
    const repository = await prepareScanRepository(repositoryRoot)
    const visited: string[] = []
    const diagnostics = await scanComments(
      repository,
      [...commentSources, 'docs/memory/**/*.md'],
      ({ file }) => {
        visited.push(file)
      },
    )
    expect(diagnostics).toEqual([])
    expect(visited).toEqual(expect.arrayContaining(requiredFiles))
    for (const extension of ['.ts', '.json', '.yml', '.yaml', '.md']) {
      expect(
        visited.some((file) => file.endsWith(extension)),
        extension,
      ).toBe(true)
    }
  }, 120_000)

  it('여섯 형식의 주석을 읽고 문자열·코드 블록·셸 데이터는 주석으로 보지 않는다', async () => {
    const marker = '수집할 설명'
    const decoy = '문자열 안의 설명'
    const files = {
      'tools/probe.mjs': `// ${marker}\nexport const text = "// ${decoy}"\n`,
      'types/probe.d.ts': `// ${marker}\nexport declare const text: string\n`,
      'config/tsconfig.probe.json': `// ${marker}\n{ "text": "// ${decoy}" }\n`,
      'config/probe.jsonc': `/* ${marker} */\n{}\n`,
      '.github/workflows/probe.yaml': `# ${marker}\ntext: "# ${decoy}"\n`,
      '.lefthook/pre-push/verify.sh': `#!/bin/sh\n# ${marker}\nprintf '%s' '# ${decoy}'\n`,
      'tools/run.sh': `# ${marker}\ncat <<'EOF'\n# ${decoy}\nEOF\n`,
      'styles/probe.css': `/* ${marker} */\na { content: "/* ${decoy} */"; }\n`,
      'harness/guide.md': [marker, '', '```text', decoy, '```', ''].join('\n'),
    }
    await inTrackedWorkspace(files, async (root) => {
      const repository = await prepareScanRepository(root)
      const visited: string[] = []
      const diagnostics = await scanComments(repository, commentSources, (input) => {
        visited.push(input.file)
        const text = input.comments.map(({ start, end }) => input.source.slice(start, end)).join('')
        expect(text, input.file).toContain(marker)
        expect(text, input.file).not.toContain(decoy)
      })
      expect(diagnostics).toEqual([])
      expect(visited.toSorted()).toEqual(Object.keys(files).toSorted())
    })
  })

  it('설치본·서브모듈·생성물·위키·작업 문서와 일반 JSON을 열지 않는다', async () => {
    const excluded = [
      'sas-devc',
      '.claude',
      '.codex',
      '.devcontainer',
      'harness/common-ts',
      'harness/common-hooks',
      'harness/common-scripts',
      'node_modules',
      'logs',
      'cache',
      'wiki',
      'docs/prds',
      'dist',
      'tools/dist',
      'tools/node_modules',
    ]
    const files = Object.fromEntries(excluded.map((root) => [`${root}/broken.ts`, '/*']))
    await inTrackedWorkspace(
      {
        ...files,
        'pnpm-lock.yaml': 'text: "',
        'package.json': '{',
        'scripts/schema/probe.json': '{',
        'tools/owned.ts': 'export {}\n',
      },
      async (root) => {
        const repository = await prepareScanRepository(root)
        const visited: string[] = []
        expect(
          await scanComments(repository, commentSources, ({ file }) => {
            visited.push(file)
          }),
        ).toEqual([])
        expect(visited).toEqual(['tools/owned.ts'])
      },
    )
  })

  it.each([
    ['JS/TS', 'tools/broken.ts', '/*'],
    ['JSONC', 'config/tsconfig.broken.json', '/*'],
    ['YAML', 'config/broken.yml', 'text: "'],
    ['셸', 'tools/broken.sh', 'if then\n'],
    ['CSS', 'styles/broken.css', '/*'],
  ])('%s 구문 오류를 보고하고 다른 파일은 계속 읽는다', async (_label, file, source) => {
    const valid = 'tools/valid.ts'
    await inTrackedWorkspace({ [file]: source, [valid]: 'export {}\n' }, async (root) => {
      const repository = await prepareScanRepository(root)
      const visited: string[] = []
      const diagnostics = await scanComments(repository, commentSources, ({ file: selected }) => {
        visited.push(selected)
      })
      expect(diagnostics).toEqual([
        expect.objectContaining({ code: 'common-ts/comments/syntax', path: file, line: 1 }),
      ])
      expect(visited).toEqual([valid])
    })
  })
})
