import { appendFileSync, symlinkSync, unlinkSync } from 'node:fs'
import path from 'node:path'

import { commit, feedCommit, git, writeDoc } from './tmpGitVault.ts'

/** 개인·시스템 Git 설정이 피드 해석에 섞이지 않게 하는 자식 프로세스 환경. */
export const isolatedGitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
}

/** 피드 id(12자) → 그 피드가 싣는 문서 id 목록. 칩 순서까지 비교하려고 Map 으로 둔다. */
export function docIdsByFeed(items: readonly { docs: readonly { id: string }[]; id: string }[]) {
  return new Map(items.map(({ id, docs }) => [id, docs.map((doc) => doc.id)]))
}

interface FeedExpectation {
  sha: string
  ids: readonly string[] | null
}

interface Scenario {
  name: string
  seed: (vault: string) => FeedExpectation[]
}

function feed(vault: string, subject: string, ...ids: string[]): FeedExpectation {
  return { ids: ids.length === 0 ? null : ids, sha: feedCommit(vault, { subject }) }
}

function update(vault: string, rel: string) {
  appendFileSync(path.join(vault, 'wiki', `${rel}.md`), '\n피드에서 문서 내용을 갱신했다.\n')
}

function remove(vault: string, rel: string) {
  git(vault, ['rm', '-q', '--', `wiki/${rel}.md`])
}

function move(vault: string, from: string, to: string) {
  git(vault, ['mv', '--', `wiki/${from}.md`, `wiki/${to}.md`])
}

// 병합 기준 커밋을 만들고 그 자리에서 사이드 브랜치를 판다. 메인 브랜치 이름을 돌려준다.
function forkBranch(vault: string, branch: string, otherId?: string) {
  writeDoc(vault, 'concept/other', otherId === undefined ? {} : { id: otherId })
  commit(vault, 'chore: 병합 기준')
  const main = git(vault, ['branch', '--show-current'])
  git(vault, ['branch', branch])
  return main
}

function merge(vault: string, branch: string) {
  git(vault, ['merge', '--no-ff', '--no-gpg-sign', '-m', `chore: ${branch} 병합`, branch])
}

// 사이드 브랜치의 변경은 기록으로만 남기고 병합 결과는 현재 브랜치의 트리 그대로 둔다.
function mergeKeepingMain(vault: string) {
  git(vault, ['merge', '-s', 'ours', '--no-ff', '--no-gpg-sign', '-m', 'chore: side 병합', 'side'])
}

// 메인에서 `x` 경로에 문서(MAIN-DOC)를 만든다.
function mainCreatesDoc(vault: string) {
  writeDoc(vault, 'concept/x', { id: 'MAIN-DOC' })
  commit(vault, 'chore: 메인에서 문서 작성')
}

// 메인에서 `x` 경로의 문서를 다른 경로로 옮긴다.
function mainMovesDoc(vault: string) {
  move(vault, 'concept/x', 'concept/moved')
  commit(vault, 'chore: 메인에서 문서 이동')
}

// 사이드 브랜치로 옮겨 `x` 경로에 문서를 쓰고 피드로 발행한다. 피드가 싣기로 기대하는 id 를 따로 줄 수 있다.
function sideWritesDocFeed(vault: string, id: string, expectedId = id) {
  git(vault, ['switch', '-q', 'side'])
  writeDoc(vault, 'concept/x', { id })
  return feed(vault, '사이드의 문서 소식', expectedId)
}

function sideDeletesDoc(vault: string) {
  remove(vault, 'concept/x')
  commit(vault, 'chore: 사이드에서 문서 삭제')
}

// 메인으로 돌아와 사이드를 병합한다.
function mergeSideInto(vault: string, main: string) {
  git(vault, ['switch', '-q', main])
  merge(vault, 'side')
}

// 메인으로 돌아와 사이드를 기록으로만 병합한다.
function mergeSideKeepingMain(vault: string, main: string) {
  git(vault, ['switch', '-q', main])
  mergeKeepingMain(vault)
}

// `x.md` 문서의 피드 뒤에 사이드가 다른 문서의 피드를 내고 `x.md` 를 지운 다음 병합한다. 두 피드의 기대를 돌려준다.
function finishDirectoryCase(vault: string, main: string, fileFeed: FeedExpectation) {
  update(vault, 'concept/other')
  const otherFeed = feed(vault, '다른 문서 소식', 'OTHER')
  remove(vault, 'concept/x')
  commit(vault, 'chore: 사이드에서 x.md 삭제')
  mergeSideInto(vault, main)
  return [fileFeed, otherFeed]
}

// 사이드 브랜치에서 `author` 로 문서를 쓰고 피드로 발행한 뒤 메인으로 돌아와 병합한다.
function publishOnSideAndMerge(
  vault: string,
  main: string,
  author: () => void,
  subject: string,
  ...ids: string[]
) {
  git(vault, ['switch', '-q', 'side'])
  author()
  const sideFeed = feed(vault, subject, ...ids)
  git(vault, ['switch', '-q', main])
  merge(vault, 'side')
  return sideFeed
}

// 사이드의 중간 커밋(문서 작성)을 메인이 먼저 병합하고, `retire` 로 메인이 그 문서를 치운 뒤, 그 중간 커밋에서
// 이어진 사이드 피드(문서를 고친다)를 나중에 병합한다. 피드와 메인의 공통 조상은 메인의 첫 부모 줄 밖에 있다.
function seedEarlierMergedPart(vault: string, retire: () => void) {
  const main = forkBranch(vault, 'side')
  git(vault, ['switch', '-q', 'side'])
  writeDoc(vault, 'concept/x', { id: 'A-DOC' })
  commit(vault, 'chore: 사이드에서 문서 작성')
  git(vault, ['branch', 'early'])
  update(vault, 'concept/x')
  const sideFeed = feed(vault, '사이드에서 갱신한 문서 소식', 'A-DOC')
  git(vault, ['switch', '-q', main])
  merge(vault, 'early')
  retire()
  mergeKeepingMain(vault)
  return [sideFeed]
}

// 공통 이력이 `x` 의 옛 문서(OLD)를 `vacate` 로 치워 경로를 비운 채 분기한다. 메인은 무관한 문서를 고치고, 사이드는
// 그 경로에 문서(SIDE)를 만들어 피드로 발행한 뒤 `finish` 로 마무리하고 병합한다.
function seedVacatedPath(
  vault: string,
  {
    vacate,
    publish = publishAddedDoc,
    finish,
  }: {
    vacate: (vault: string) => void
    publish?: (vault: string) => FeedExpectation
    finish?: (vault: string) => void
  },
) {
  writeDoc(vault, 'concept/x', { id: 'OLD' })
  commit(vault, 'chore: 옛 문서 작성')
  vacate(vault)
  commit(vault, 'chore: 공통 이력에서 경로 비움')
  const main = forkBranch(vault, 'side')
  update(vault, 'concept/other')
  commit(vault, 'chore: 메인에서 무관한 문서 갱신')
  const sideFeed = publish(vault)
  finish?.(vault)
  mergeSideInto(vault, main)
  return [sideFeed]
}

// 사이드의 피드 커밋이 문서를 새로 추가한다(상태 A).
function publishAddedDoc(vault: string) {
  return sideWritesDocFeed(vault, 'SIDE')
}

// 사이드가 문서를 일반 커밋으로 먼저 쓰고 `edits` 번 더 고친 뒤, 피드 커밋은 본문만 고친다(상태 M).
function publishAuthoredDoc(vault: string, edits: number) {
  git(vault, ['switch', '-q', 'side'])
  writeDoc(vault, 'concept/x', { id: 'SIDE' })
  commit(vault, 'chore: 사이드에서 문서 작성')
  for (let count = 0; count < edits; count += 1) {
    update(vault, 'concept/x')
    commit(vault, 'chore: 사이드에서 문서 고침')
  }
  update(vault, 'concept/x')
  return feed(vault, '사이드에서 고친 문서 소식', 'SIDE')
}

function removeDoc(vault: string) {
  remove(vault, 'concept/x')
}

// 사이드가 문서를 `b` 로 옮기며 같은 이름의 폴더에 파일을 더했다가 폴더를 지우고 병합한다. `correctedId` 가 있으면
// 옮기기 전에 문서의 id 를 그 값으로 정정한다.
function seedDirectoryBesideDoc(vault: string, correctedId?: string) {
  const main = forkBranch(vault, 'side')
  mainCreatesDoc(vault)
  mainMovesDoc(vault)
  const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC', correctedId ?? 'SIDE-DOC')
  if (correctedId !== undefined) {
    writeDoc(vault, 'concept/x', { id: correctedId })
    commit(vault, 'chore: 사이드에서 id 정정')
  }
  move(vault, 'concept/x', 'concept/b')
  writeDoc(vault, 'concept/x.md/inner', { id: 'INNER' })
  commit(vault, 'chore: 사이드에서 문서를 옮기고 같은 이름의 폴더에 문서 작성')
  git(vault, ['rm', '-q', '-r', '--', 'wiki/concept/x.md'])
  commit(vault, 'chore: 사이드에서 x.md 폴더 삭제')
  mergeSideInto(vault, main)
  return [sideFeed]
}

function moveAway(vault: string) {
  move(vault, 'concept/x', 'concept/a')
}

function moveAwayAndCommit(vault: string) {
  move(vault, 'concept/x', 'concept/b')
  commit(vault, 'chore: 사이드에서 문서 이동')
}

export const feedDocIdScenarios = {
  reuse: {
    name: 'S1 경로를 세 번 재사용해도 각 피드는 자기 시대의 id를 싣는다',
    seed(vault) {
      const entries = []
      for (const id of ['AAA', 'BBB', 'CCC', 'DDD']) {
        if (entries.length > 0) {
          remove(vault, 'concept/x')
          commit(vault, 'chore: 이전 문서 삭제')
        }
        writeDoc(vault, 'concept/x', { id })
        commit(vault, `chore: ${id} 문서 작성`)
        update(vault, 'concept/x')
        entries.push(feed(vault, `${id} 시대의 소식`, id))
      }
      return entries
    },
  },
  correction: {
    name: 'S2 id 줄을 지웠다가 정정하면 정정 전과 중간 시점의 피드도 NEW를 싣는다 (기존 동작 회귀)',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'OLD' })
      const before = feed(vault, '정정 전 소식', 'NEW')
      writeDoc(vault, 'concept/x')
      const interim = feed(vault, 'id가 없는 시점의 소식', 'NEW')
      writeDoc(vault, 'concept/x', { id: 'NEW' })
      const after = feed(vault, '정정 후 소식', 'NEW')
      return [before, interim, after]
    },
  },
  recreate: {
    name: 'S3·3b 삭제 후 재추가하면 시대를 나누고, 재추가 뒤 부여된 id도 읽는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'OLD' })
      writeDoc(vault, 'concept/y', { id: 'OLD2' })
      commit(vault, 'chore: 옛 문서 두 개 생성')
      update(vault, 'concept/x')
      const old = feed(vault, 'x 삭제 전', 'OLD')
      update(vault, 'concept/y')
      const old2 = feed(vault, 'y 삭제 전', 'OLD2')
      remove(vault, 'concept/x')
      remove(vault, 'concept/y')
      commit(vault, 'chore: 옛 문서 두 개 삭제')
      writeDoc(vault, 'concept/x', { id: 'NEW' })
      const current = feed(vault, 'x 재추가', 'NEW')
      writeDoc(vault, 'concept/y')
      const current2 = feed(vault, 'y 재추가', 'NEW2')
      writeDoc(vault, 'concept/y', { id: 'NEW2' })
      commit(vault, 'chore: y id 부여')
      return [old, current, old2, current2]
    },
  },
  merge: {
    name: 'S4a~d 병합 전·사이드 브랜치·병합 자체의 피드를 첫 부모 이력에 맞게 푼다',
    seed(vault) {
      writeDoc(vault, 'concept/d', { id: 'DID' })
      writeDoc(vault, 'concept/m')
      writeDoc(vault, 'concept/s', { id: 'SID' })
      commit(vault, 'chore: 병합 기준 문서')
      update(vault, 'concept/d')
      const beforeRemoval = feed(vault, '병합 전 삭제될 d', 'DID')
      const main = git(vault, ['branch', '--show-current'])
      git(vault, ['branch', 'side'])
      update(vault, 'concept/m')
      const beforeMerge = feed(vault, '병합 전 id 없는 m', 'SIDE')
      git(vault, ['switch', '-q', 'side'])
      update(vault, 'concept/s')
      const side = feed(vault, '사이드 브랜치의 s', 'SID')
      writeDoc(vault, 'concept/m', { id: 'SIDE' })
      remove(vault, 'concept/d')
      commit(vault, 'chore: m에 id 부여하고 d 삭제')
      git(vault, ['switch', '-q', main])
      git(vault, ['merge', '--no-ff', '--no-commit', 'side'])
      const merge = feed(vault, '병합으로 바뀐 d·m·s', 'DID', 'SIDE', 'SID')
      return [beforeMerge, beforeRemoval, side, merge]
    },
  },
  lastingPath: {
    name: '계약 #1·2 경로가 유지되면 마지막 존재 커밋의 id를 싣는다 (기존 동작 회귀)',
    seed(vault) {
      writeDoc(vault, 'concept/known', { id: 'KNOWN' })
      writeDoc(vault, 'concept/later')
      commit(vault, 'chore: id 유무가 다른 두 문서 작성')
      update(vault, 'concept/known')
      update(vault, 'concept/later')
      const both = feed(vault, '두 문서의 소식', 'KNOWN', 'ASSIGNED')
      writeDoc(vault, 'concept/later', { id: 'ASSIGNED' })
      update(vault, 'concept/known')
      commit(vault, 'chore: 한 문서를 갱신하고 다른 문서에 id 부여')
      return [both]
    },
  },
  personalSettings: {
    name: 'S5 루트 피드와 이동·재생성 이력에서 K2·K1·K3을 구분한다',
    seed(vault) {
      writeDoc(vault, 'concept/가 공백', { id: 'K2' })
      writeDoc(vault, 'concept/한 공백', { id: 'K1' })
      const root = feed(vault, '루트 피드', 'K2', 'K1')
      update(vault, 'concept/한 공백')
      const beforeMove = feed(vault, '이동 전 피드', 'K1')
      move(vault, 'concept/한 공백', 'concept/이동됨')
      commit(vault, 'chore: 경로 이동')
      update(vault, 'concept/이동됨')
      const afterMove = feed(vault, '이동 후 피드', 'K1')
      remove(vault, 'concept/이동됨')
      commit(vault, 'chore: 이동한 파일 삭제')
      writeDoc(vault, 'concept/한 공백', { id: 'K3' })
      const reused = feed(vault, '공백 경로 재생성', 'K3')
      return [root, beforeMove, afterMove, reused]
    },
  },
  sideMove: {
    name: 'S6 사이드 브랜치에서 생성하고 이동한 옛 경로만 가리키면 드랍한다',
    seed(vault) {
      writeDoc(vault, 'concept/main', { id: 'MAIN' })
      commit(vault, 'chore: 병합 기준')
      const main = git(vault, ['branch', '--show-current'])
      git(vault, ['switch', '-q', '-c', 'side'])
      writeDoc(vault, 'concept/old', { id: 'SID' })
      commit(vault, 'chore: 브랜치 안에서 새 문서 작성')
      update(vault, 'concept/old')
      const old = feed(vault, '같은 브랜치에서 쓴 문서 소식')
      move(vault, 'concept/old', 'concept/current')
      commit(vault, 'chore: 병합 전에 이동')
      git(vault, ['switch', '-q', main])
      git(vault, ['merge', '--no-ff', '--no-commit', 'side'])
      commit(vault, 'chore: 사이드 브랜치 병합')
      return [old]
    },
  },
  sideAfterMainRemoval: {
    name: '메인이 갈라진 뒤 지운 경로에 사이드 브랜치가 새 문서를 만들면 사이드 피드는 병합 결과의 문서 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      writeDoc(vault, 'concept/x', { id: 'MAIN-DOC' })
      const mainFeed = feed(vault, '메인의 문서 소식', 'MAIN-DOC')
      move(vault, 'concept/x', 'concept/moved')
      commit(vault, 'chore: 메인에서 문서를 다른 경로로 이동')
      const sideFeed = publishOnSideAndMerge(
        vault,
        main,
        () => writeDoc(vault, 'concept/x', { id: 'SIDE-DOC' }),
        '사이드의 문서 소식',
        'SIDE-DOC',
      )
      return [mainFeed, sideFeed]
    },
  },
  sideEditsMovedDoc: {
    name: '갈라지기 전부터 있던 문서를 사이드가 갱신하고 메인이 그 경로로 새 문서를 만들어도 사이드 피드는 옮겨진 옛 문서의 id를 싣는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'OLD' })
      const main = forkBranch(vault, 'side')
      move(vault, 'concept/x', 'concept/moved')
      commit(vault, 'chore: 메인에서 문서 이동')
      const sideFeed = publishOnSideAndMerge(
        vault,
        main,
        () => {
          update(vault, 'concept/x')
        },
        '사이드에서 갱신한 문서 소식',
        'OLD',
      )
      writeDoc(vault, 'concept/x', { id: 'NEW' })
      commit(vault, 'chore: 메인에서 같은 경로에 새 문서 작성')
      return [sideFeed]
    },
  },
  sideEditsRecreatedDoc: {
    name: '갈라지기 전에 지웠다가 다시 만든 문서도 갈라진 시점에 살아 있으면 병합 전 메인의 삭제를 센다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'FIRST' })
      commit(vault, 'chore: 처음 문서 작성')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 처음 문서 삭제')
      writeDoc(vault, 'concept/x', { id: 'OLD' })
      const main = forkBranch(vault, 'side')
      move(vault, 'concept/x', 'concept/moved')
      commit(vault, 'chore: 메인에서 문서 이동')
      return [
        publishOnSideAndMerge(
          vault,
          main,
          () => {
            update(vault, 'concept/x')
          },
          '사이드에서 갱신한 문서 소식',
          'OLD',
        ),
      ]
    },
  },
  sideReusesPathDeletedBeforeFork: {
    name: '갈라지기 전에 지운 경로는 살아 있지 않으므로 사이드 피드는 병합 전 메인의 삭제를 세지 않는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'GONE' })
      commit(vault, 'chore: 문서 작성')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 갈라지기 전에 문서 삭제')
      const main = forkBranch(vault, 'side')
      writeDoc(vault, 'concept/x', { id: 'MAIN-DOC' })
      commit(vault, 'chore: 메인에서 같은 경로에 문서 작성')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 메인에서 문서 삭제')
      return [
        publishOnSideAndMerge(
          vault,
          main,
          () => writeDoc(vault, 'concept/x', { id: 'SIDE-DOC' }),
          '사이드의 문서 소식',
          'SIDE-DOC',
        ),
      ]
    },
  },
  sideBeforeMergedRemoval: {
    name: '사이드 피드 뒤 사이드에 커밋이 더 있어도 병합 이후 삭제만 기준을 당긴다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      remove(vault, 'concept/x')
      commit(vault, 'chore: 메인에서 병합 전에 문서 삭제')
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      update(vault, 'concept/x')
      commit(vault, 'chore: 사이드에서 문서 갱신')
      mergeSideInto(vault, main)
      remove(vault, 'concept/x')
      commit(vault, 'chore: 병합 뒤 문서 삭제')
      writeDoc(vault, 'concept/x', { id: 'LATER-DOC' })
      const laterFeed = feed(vault, '병합 뒤 새 문서 소식', 'LATER-DOC')
      return [sideFeed, laterFeed]
    },
  },
  nestedSideMerge: {
    name: '사이드 브랜치를 다른 사이드 브랜치에 병합한 뒤 메인에 병합해도 병합 뒤 삭제 직전의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'outer')
      writeDoc(vault, 'concept/x', { id: 'MAIN-DOC' })
      commit(vault, 'chore: 메인에서 문서 작성')
      move(vault, 'concept/x', 'concept/moved')
      commit(vault, 'chore: 메인에서 병합 전에 문서 이동')
      git(vault, ['switch', '-q', 'outer'])
      git(vault, ['switch', '-q', '-c', 'inner'])
      writeDoc(vault, 'concept/x', { id: 'INNER-DOC' })
      const innerFeed = feed(vault, '안쪽 사이드의 문서 소식', 'INNER-DOC')
      git(vault, ['switch', '-q', 'outer'])
      update(vault, 'concept/other')
      commit(vault, 'chore: 바깥 사이드에서 다른 문서 갱신')
      merge(vault, 'inner')
      git(vault, ['switch', '-q', main])
      merge(vault, 'outer')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 병합 뒤 문서 삭제')
      return [innerFeed]
    },
  },
  sideDirectoryName: {
    name: '갈라지기 전부터 같은 이름의 폴더가 있었어도 폴더를 지우고 문서를 만든 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      writeDoc(vault, 'concept/x.md/inner', { id: 'INNER' })
      const main = forkBranch(vault, 'side', 'OTHER')
      git(vault, ['switch', '-q', 'side'])
      git(vault, ['rm', '-q', '-r', '--', 'wiki/concept/x.md'])
      commit(vault, 'chore: 사이드에서 x.md 폴더 삭제')
      writeDoc(vault, 'concept/x', { id: 'SIDE-DOC' })
      const fileFeed = feed(vault, '사이드에서 쓴 x.md 문서 소식', 'SIDE-DOC')
      return finishDirectoryCase(vault, main, fileFeed)
    },
  },
  sideForeignDirectory: {
    name: '병합 전 메인이 같은 이름의 폴더에 쓴 이력은 사이드 문서의 이력이 아니므로 사이드 피드는 자기 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side', 'OTHER')
      writeDoc(vault, 'concept/x.md/inner', { id: 'INNER' })
      commit(vault, 'chore: 메인에서 x.md 라는 폴더에 문서 작성')
      git(vault, ['switch', '-q', 'side'])
      writeDoc(vault, 'concept/x', { id: 'SIDE-DOC' })
      const fileFeed = feed(vault, '사이드에서 쓴 x.md 문서 소식', 'SIDE-DOC')
      return finishDirectoryCase(vault, main, fileFeed)
    },
  },
  sideDocGoneAfterMainMove: {
    name: '메인이 갈라진 뒤 옮긴 경로의 사이드 문서를 사이드가 지워 병합 결과에서 사라져도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      mainMovesDoc(vault)
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      sideDeletesDoc(vault)
      mergeSideInto(vault, main)
      return [sideFeed]
    },
  },
  sideDocRemovedBySideAfterMainMove: {
    name: '사이드가 피드 뒤에 문서의 id를 고치고 지우면 사이드 피드는 지우기 직전의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      mainMovesDoc(vault)
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-FIRST', 'SIDE-LAST')
      writeDoc(vault, 'concept/x', { id: 'SIDE-LAST' })
      commit(vault, 'chore: 사이드에서 id 정정')
      sideDeletesDoc(vault)
      mergeSideInto(vault, main)
      return [sideFeed]
    },
  },
  sideDocDroppedByMergeResult: {
    name: '병합 커밋이 사이드 문서의 경로를 뺀 경우에도 사이드 피드는 메인이 옮긴 문서가 아니라 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      mainMovesDoc(vault)
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      mergeSideKeepingMain(vault, main)
      return [sideFeed]
    },
  },
  sideDocLosesToMainDoc: {
    name: '메인과 사이드가 같은 경로에 각자 문서를 만들고 병합 결과가 메인 문서를 고르면 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      mergeSideKeepingMain(vault, main)
      return [sideFeed]
    },
  },
  sideDocLosesToMainDocThenMainEdits: {
    name: '병합 결과가 메인 문서를 골랐다면 그 뒤 메인이 문서를 고쳐도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      mergeSideKeepingMain(vault, main)
      update(vault, 'concept/x')
      commit(vault, 'chore: 병합 뒤 메인에서 문서 갱신')
      return [sideFeed]
    },
  },
  sideDocDroppedThenMainReusesPath: {
    name: '병합 결과에서 사이드 문서가 사라진 경로에 메인이 나중에 새 문서를 만들어도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      mergeSideKeepingMain(vault, main)
      writeDoc(vault, 'concept/x', { id: 'LATER-DOC' })
      commit(vault, 'chore: 병합 뒤 메인에서 같은 경로에 새 문서 작성')
      return [sideFeed]
    },
  },
  sideDocAfterPathMovedBeforeFork: {
    name: '공통 이력에서 옮겨 비운 경로에 사이드가 만든 문서를 사이드가 다시 옮겨도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, { finish: moveAwayAndCommit, vacate: moveAway })
    },
  },
  sideDocAfterPathDeletedBeforeFork: {
    name: '공통 이력에서 지워 비운 경로에 사이드가 만든 문서를 사이드가 다시 지워도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, { finish: sideDeletesDoc, vacate: removeDoc })
    },
  },
  sideDocReusesPathMovedBeforeFork: {
    name: '공통 이력에서 옮겨 비운 경로에 사이드가 만든 문서가 병합 결과에 남으면 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, { vacate: moveAway })
    },
  },
  sideAuthoredDocAfterPathMovedBeforeFork: {
    name: '공통 이력에서 옮겨 비운 경로에 사이드가 일반 커밋으로 문서를 쓰고 이어진 피드가 고친 뒤 옮겨도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, {
        finish: moveAwayAndCommit,
        publish: (target) => publishAuthoredDoc(target, 0),
        vacate: moveAway,
      })
    },
  },
  sideDocEditedTwiceAfterPathMovedBeforeFork: {
    name: '사이드가 문서를 쓰고 한 번 더 고친 뒤 낸 피드도 공통 이력에서 비운 경로의 옛 문서가 아니라 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, {
        finish: moveAwayAndCommit,
        publish: (target) => publishAuthoredDoc(target, 1),
        vacate: moveAway,
      })
    },
  },
  sideAuthoredDocAfterPathDeletedBeforeFork: {
    name: '공통 이력에서 지워 비운 경로에 사이드가 일반 커밋으로 쓴 문서를 피드가 고치고 사이드가 지워도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, {
        finish: sideDeletesDoc,
        publish: (target) => publishAuthoredDoc(target, 0),
        vacate: removeDoc,
      })
    },
  },
  sideAuthoredDocReusesPathMovedBeforeFork: {
    name: '공통 이력에서 옮겨 비운 경로에 사이드가 일반 커밋으로 쓴 문서가 병합 결과에 남으면 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedVacatedPath(vault, {
        publish: (target) => publishAuthoredDoc(target, 0),
        vacate: moveAway,
      })
    },
  },
  sideDocBesideDirectoryOfSameName: {
    name: '사이드가 문서를 옮기며 같은 이름의 폴더에 파일을 더했다 지워도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      return seedDirectoryBesideDoc(vault)
    },
  },
  sideCorrectedDocBesideDirectoryOfSameName: {
    name: '사이드가 id를 정정한 뒤 문서를 옮기며 같은 이름의 폴더에 파일을 더했다 지워도 사이드 피드는 폴더 기록을 건너뛰고 정정한 id를 싣는다',
    seed(vault) {
      return seedDirectoryBesideDoc(vault, 'SIDE-LAST')
    },
  },
  sideDocRemovedByMergeOverDifferentParentDocs: {
    name: '양쪽 부모가 같은 경로에 서로 다른 문서를 가지고 병합 커밋이 그 경로를 지워도 사이드 피드는 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = forkBranch(vault, 'side')
      mainCreatesDoc(vault)
      const sideFeed = sideWritesDocFeed(vault, 'SIDE-DOC')
      git(vault, ['switch', '-q', main])
      git(vault, ['merge', '-s', 'ours', '--no-ff', '--no-commit', 'side'])
      remove(vault, 'concept/x')
      commit(vault, 'chore: 병합에서 문서 경로 제거')
      return [sideFeed]
    },
  },
  sideFromUnrelatedHistory: {
    name: '공통 조상이 없는 사이드 이력을 병합해도 메인이 같은 경로에서 지운 문서를 세지 않고 사이드 문서의 id를 싣는다',
    seed(vault) {
      const main = git(vault, ['branch', '--show-current'])
      mainCreatesDoc(vault)
      remove(vault, 'concept/x')
      commit(vault, 'chore: 메인에서 문서 삭제')
      git(vault, ['switch', '-q', '--orphan', 'side'])
      writeDoc(vault, 'concept/x', { id: 'SIDE-DOC' })
      const sideFeed = feed(vault, '독립 이력의 문서 소식', 'SIDE-DOC')
      git(vault, ['switch', '-q', main])
      git(vault, [
        'merge',
        '--allow-unrelated-histories',
        '--no-ff',
        '--no-gpg-sign',
        '-m',
        'chore: 독립 이력 병합',
        'side',
      ])
      return [sideFeed]
    },
  },
  sideNewlinePathMovedByMain: {
    name: '개행이 든 경로의 문서를 메인이 옮겨도 사이드 피드는 옮겨진 옛 문서의 id를 싣는다',
    seed(vault) {
      const rel = 'concept/개행\n경로'
      writeDoc(vault, rel, { id: 'OLD', title: '개행 경로' })
      const main = forkBranch(vault, 'side')
      move(vault, rel, 'concept/moved')
      commit(vault, 'chore: 메인에서 문서 이동')
      return [
        publishOnSideAndMerge(
          vault,
          main,
          () => {
            update(vault, rel)
          },
          '사이드에서 갱신한 문서 소식',
          'OLD',
        ),
      ]
    },
  },
  sideFollowsEarlierMergedPart: {
    name: '사이드의 중간 커밋을 메인이 먼저 병합해 옮긴 문서를 나중에 병합한 사이드 피드가 고치면 옮기기 전 문서의 id를 싣는다',
    seed(vault) {
      return seedEarlierMergedPart(vault, () => {
        move(vault, 'concept/x', 'concept/moved')
        commit(vault, 'chore: 메인에서 문서 이동')
      })
    },
  },
  sideFollowsEarlierMergedPartReplaced: {
    name: '사이드의 중간 커밋을 메인이 먼저 병합해 지우고 같은 경로에 새 문서를 만들어도 나중에 병합한 사이드 피드는 지워진 문서의 id를 싣는다',
    seed(vault) {
      return seedEarlierMergedPart(vault, () => {
        remove(vault, 'concept/x')
        commit(vault, 'chore: 메인에서 문서 삭제')
        writeDoc(vault, 'concept/x', { id: 'NEW-DOC' })
        commit(vault, 'chore: 메인에서 같은 경로에 새 문서 작성')
      })
    },
  },
  sideFollowsEarlierMergedPartMovedAway: {
    name: '사이드의 중간 커밋을 메인이 먼저 병합해 옮기고 같은 경로에 새 문서를 만들어도 나중에 병합한 사이드 피드는 옮긴 문서의 id를 싣는다',
    seed(vault) {
      return seedEarlierMergedPart(vault, () => {
        move(vault, 'concept/x', 'concept/moved')
        commit(vault, 'chore: 메인에서 문서 이동')
        writeDoc(vault, 'concept/x', { id: 'NEW-DOC' })
        commit(vault, 'chore: 메인에서 같은 경로에 새 문서 작성')
      })
    },
  },
  sideFeedDeletion: {
    name: '사이드 브랜치의 피드가 문서를 지우고 같은 브랜치에서 같은 경로를 새 문서로 만들어도 삭제 직전 id를 싣는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'OLD' })
      writeDoc(vault, 'concept/other')
      commit(vault, 'chore: 기준 문서')
      const main = git(vault, ['branch', '--show-current'])
      git(vault, ['switch', '-q', '-c', 'side'])
      remove(vault, 'concept/x')
      const removal = feed(vault, '사이드에서 x를 지우는 소식', 'OLD')
      writeDoc(vault, 'concept/x', { id: 'NEW' })
      commit(vault, 'chore: 같은 경로에 새 문서 작성')
      git(vault, ['switch', '-q', main])
      writeDoc(vault, 'concept/other', { id: 'OTHER' })
      commit(vault, 'chore: 메인에서 다른 문서 갱신')
      merge(vault, 'side')
      return [removal]
    },
  },
  moveBeforeId: {
    name: 'S7 id를 부여하기 전에 이동한 옛 경로만 가리키면 드랍한다',
    seed(vault) {
      writeDoc(vault, 'concept/old')
      const old = feed(vault, 'id를 부여하기 전 소식')
      move(vault, 'concept/old', 'concept/current')
      commit(vault, 'chore: id 없이 이동')
      writeDoc(vault, 'concept/current', { id: 'CURRENT' })
      commit(vault, 'chore: 새 경로에 id 부여')
      return [old]
    },
  },
  feedDeletion: {
    name: 'S8 피드 커밋 자신이 문서를 삭제하면 재생성 전 OLD를 싣는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'OLD' })
      commit(vault, 'chore: 옛 문서 작성')
      remove(vault, 'concept/x')
      const deleted = feed(vault, '문서 삭제 소식', 'OLD')
      writeDoc(vault, 'concept/x', { id: 'NEW' })
      commit(vault, 'chore: 같은 경로에 새 문서 작성')
      return [deleted]
    },
  },
  noIdAtDeletion: {
    name: '계약 #4 id가 없던 문서를 피드 이후 삭제하면 해당 피드를 드랍한다',
    seed(vault) {
      writeDoc(vault, 'concept/x')
      const before = feed(vault, 'id가 없는 문서 소식')
      remove(vault, 'concept/x')
      commit(vault, 'chore: id 없이 삭제')
      return [before]
    },
  },
  idAtDeletion: {
    name: '계약 #10 삭제 전 정정한 id를 삭제 이전 피드에 싣는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'AT-FEED' })
      const before = feed(vault, '삭제 이전의 소식', 'BEFORE-DELETE')
      writeDoc(vault, 'concept/x', { id: 'BEFORE-DELETE' })
      commit(vault, 'chore: 삭제 전에 id 정정')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 정정한 문서 삭제')
      return [before]
    },
  },
  repeatDeletion: {
    name: '반복 삭제에서 첫 삭제 직전의 id를 싣는다',
    seed(vault) {
      writeDoc(vault, 'concept/x', { id: 'FIRST' })
      const before = feed(vault, '첫 번째 문서의 소식', 'FIRST')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 첫 번째 삭제')
      writeDoc(vault, 'concept/x', { id: 'SECOND' })
      commit(vault, 'chore: 같은 경로에 두 번째 문서 작성')
      remove(vault, 'concept/x')
      commit(vault, 'chore: 두 번째 삭제')
      return [before]
    },
  },
  typeChange: {
    name: '파일을 심볼릭 링크로 바꾼 T 피드도 경로를 기록한다 (기존 동작 회귀)',
    seed(vault) {
      const doc = writeDoc(vault, 'concept/x', { id: 'DOCUMENT' })
      commit(vault, 'chore: 일반 파일 작성')
      unlinkSync(doc)
      symlinkSync('target.txt', doc)
      const toggled = feed(vault, '일반 파일을 링크로 교체', 'DOCUMENT')
      unlinkSync(doc)
      writeDoc(vault, 'concept/x', { id: 'DOCUMENT' })
      commit(vault, 'chore: 링크를 일반 파일로 복원')
      update(vault, 'concept/x')
      commit(vault, 'chore: 복원한 파일 갱신')
      return [toggled]
    },
  },
  quotedPath: {
    name: '한글·공백·따옴표·탭이 든 Git 경로에서 id를 읽는다 (기존 동작 회귀)',
    seed(vault) {
      const rel = 'concept/한글 "인용"\t공백'
      writeDoc(vault, rel, { id: 'QUOTED', title: '인용 경로' })
      return [feed(vault, '인용된 경로의 피드', 'QUOTED')]
    },
  },
  lineSeparatorPath: {
    name: '줄 구분 문자(U+2028·U+2029)가 든 경로에서도 id를 읽는다',
    seed(vault) {
      // 제목은 파일명에서 만들지 않는다. 구분 문자가 frontmatter 줄을 가르면 문서 자체가 깨진다.
      writeDoc(vault, 'concept/줄\u{2028}바꿈', { id: 'LINE-SEPARATOR', title: '줄 구분' })
      writeDoc(vault, 'concept/문단\u{2029}나눔', { id: 'PARAGRAPH-SEPARATOR', title: '문단 구분' })
      // 칩 순서는 경로의 바이트 순서다. 문단 경로가 줄 경로보다 앞선다.
      return [feed(vault, '줄 구분 문자가 든 경로의 피드', 'PARAGRAPH-SEPARATOR', 'LINE-SEPARATOR')]
    },
  },
  newlinePath: {
    name: '개행이 든 경로의 id는 NUL 구분 일괄 읽기로 읽는다',
    seed(vault) {
      writeDoc(vault, 'concept/개행\n경로', { id: 'NEWLINE', title: '개행 경로' })
      commit(vault, 'chore: 개행이 든 경로 문서 작성')
      update(vault, 'concept/개행\n경로')
      return [feed(vault, '개행이 든 경로의 피드', 'NEWLINE')]
    },
  },
  feedMove: {
    name: '피드 커밋이 이동 자체라면 출발 경로와 도착 경로의 id를 한 칩으로 합친다 (기존 동작 회귀)',
    seed(vault) {
      writeDoc(vault, 'concept/old', { id: 'MOVED' })
      commit(vault, 'chore: 이동할 문서 작성')
      move(vault, 'concept/old', 'concept/current')
      return [feed(vault, '문서 이동 소식', 'MOVED')]
    },
  },
} satisfies Record<string, Scenario>
