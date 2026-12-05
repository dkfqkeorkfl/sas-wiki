---
title: 피드 누락과 연결 오류를 진단할 때 확인할 이력 경계
tags: [follow-up, feeds, document-id, git]
status: waiting
trigger: 피드에서 문서 연결이 사라지거나 조회와 산출물의 결과가 어긋날 때
decided: 2026-12-05
---

# 피드 누락과 연결 오류를 진단할 때 확인할 이력 경계

## 문서 id 해석

- 사이드 브랜치에서 피드를 발행한 뒤 같은 경로를 지우고 다시 만들면, 병합 결과의 첫 부모 이력에 중간 삭제가 빠질 수 있다. 이 경우 과거 피드가 새 id를 읽을 수 있다. 피드 커밋 자체가 경로를 지운 경우에는 그 커밋의 실제 부모를 읽는다. [피드 문서 id 해석](../../../scripts/lib/feedDocIds.ts), [README 「id 를 고쳐야 할 때」](../../../README.md)
- 한 PR 브랜치에서 경로를 추가한 뒤 옮겨서 병합의 첫 부모 이력에 중간 경로가 드러나지 않으면, 그 경로에서 문서 id를 읽지 못할 수 있다. id 부여 전에 피드를 발행하고 문서를 옮겨서 옛 경로의 마지막 파일에 id가 없는 경우도 같다. 다른 경로에서도 id를 읽지 못하면 피드가 빠진다. 문서 집행 테스트의 `dropped-feed` 보고와 해당 커밋의 경로 변경을 대조한다. [피드 항목 조립](../../../scripts/lib/gitWalk.ts), [문서 집행](../../../harness/wiki-documents/documentIntegrity.ts)
- 사이드 브랜치의 경로별 조회가 `--literal-pathspecs`를 사용해도, 한때 같은 이름의 디렉터리가 있었으면 그 아래 파일의 변경이 경로 이력 후보로 들어올 수 있다. 이 유형의 연결 문제는 피드 시점과 마지막 조회 시점의 경로 유형부터 확인한다. [경로별 Git 조회](../../../scripts/lib/feedDocIds.ts), [Git 경로 지정 규칙](https://git-scm.com/docs/gitglossary)
- `git cat-file --batch`가 `missing`을 반환하면 경로가 없든 커밋을 해석할 수 없든 해당 참조를 id 없음으로 처리한다. 개행이 든 경로가 있으면 코드가 요청과 응답을 NUL로 구분하는 `-Z`를 붙인다. 이 경우 Git 2.42 이상이 필요하다. [파일 읽기 분기](../../../scripts/lib/feedDocIds.ts), [Git cat-file](https://git-scm.com/docs/git-cat-file), [Git 2.42 릴리스 노트](https://raw.githubusercontent.com/git/git/v2.42.0/Documentation/RelNotes/2.42.0.txt)

## 응답 세대와 커서

- 라이브 조회는 페이지 계산 뒤 `sourceCommit`용 HEAD를 읽는다. `--out`은 이력을 열 때 읽은 HEAD를 페이로드에 싣고 페이지 순회에서도 HEAD를 해석한다. 조회나 생성 도중 HEAD가 움직였다면 항목의 이력과 `sourceCommit`이 어긋날 수 있다. 세대 불일치는 같은 리비전에서 다시 조회·생성해 비교한다. [라이브 조회](../../../scripts/feeds.ts), [산출물 생성](../../../scripts/lib/generator.ts)
- 커서가 커밋으로 해석되지만 현재 HEAD에서 도달할 수 없으면 두 경로 모두 커서 조상으로 이어 읽는다. 라이브는 그 조상의 피드를 조회 중에 해석하고, `--out`은 현재 HEAD에서 미리 수집한 항목만 사용하므로 결과가 달라질 수 있다. 정상적으로 도달 가능한 커서도 페이지 사이에 병합이 들어오면 일부 항목을 건너뛸 수 있다. [README 「feeds 반환값」](../../../README.md), [커서 재개 지점](../../../scripts/lib/feedCursor.ts), [산출물 생성](../../../scripts/lib/generator.ts)
- 초기 커밋이 없는 저장소에서는 라이브 조회와 `--out` 모두 `rev-parse HEAD`에서 실패한다. `generatedAt`이 epoch인 빈 페이지는 HEAD가 있고 응답 항목이 0개인 경우에 해당한다. [라이브 조회](../../../scripts/feeds.ts), [산출물 생성](../../../scripts/lib/generator.ts)
