import { findAndReplace } from 'mdast-util-find-and-replace'

import type { Properties } from 'hast'
import type { Root as MdastRoot } from 'mdast'
import type { Transformer } from 'unified'

export interface WikiLinkTarget {
  path: string
  exists: boolean
}

export type ResolveWikiLink = (target: string, anchor: string | undefined) => WikiLinkTarget

/**
 * `[[target#anchor|display]]` 위키링크 문법(모든 절 선택적)을 mdast link 노드로 치환하는
 * 자체 remark 플러그인. 코드스팬의 내용은 텍스트 노드가 아니라 inlineCode 노드이므로 `[[..]]` 가
 * 리터럴로 보존된다. 기존 link 컨텍스트는 자동 회피하지 않아 중첩 링크가 생길 수 있다.
 *
 * 링크 대상 해석은 주입된 `resolve(target, anchor) => { path, exists }` 가 담당하고(계약 SSOT
 * 는 scripts/lib/derive.ts), 플러그인은 그 결과로 `<a>` 출력 계약(class·href·data-*·label)을 조립한다.
 * 실제 속성 이스케이프는 rehype-stringify 가 수행한다(수동 escape 불요).
 *
 * ReDoS 방어를 위해 각 절의 반복에 `{1,300}` 상한을 둔다 — 안 닫힌 `[[` 뒤에 텍스트가 이어지면
 * 무제한 `+` 는 문서 길이의 제곱에 비례해 느려지지만, 상한을 두면 시도당 되추적 범위가 고정된다.
 */
const WIKILINK_RE = /\[\[([^\]#|]{1,300})?(?:#([^\]|]{1,300}))?(?:\|([^\]]{1,300}))?\]\]/g

function hrefOf(path: string, anchor: string | undefined) {
  const base = `#/wiki/${encodeURIComponent(path)}`
  return anchor ? `${base}@${encodeURIComponent(anchor)}` : base
}

export function remarkWikiLink(resolve: ResolveWikiLink): Transformer<MdastRoot> {
  return (tree) => {
    findAndReplace(tree, [
      [
        WIKILINK_RE,
        (
          _full: string,
          targetRaw: string | undefined = '',
          anchorRaw: string | undefined = '',
          displayRaw: string | undefined = '',
        ) => {
          const target = targetRaw.trim()
          const anchor = anchorRaw.trim() || undefined
          const display = displayRaw.trim() || undefined
          const { path, exists } = resolve(target, anchor)

          // label 우선순위: display ?? targetRaw ?? #anchor ?? path
          const label =
            display ?? (target || undefined) ?? (anchor ? `#${anchor}` : undefined) ?? path

          const hProperties: Properties = {
            className: exists ? ['wiki-link'] : ['wiki-link', 'wiki-link-dead'],
            dataPath: path,
          }
          if (anchor) hProperties.dataAnchor = anchor

          return {
            children: [{ type: 'text', value: label }],
            data: { hProperties },
            type: 'link',
            url: hrefOf(path, anchor),
          }
        },
      ],
    ])
    return tree
  }
}
