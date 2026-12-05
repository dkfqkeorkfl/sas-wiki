---
title: 피드 누락과 연결 오류를 진단할 때 확인할 이력 경계
tags: [follow-up, feeds, document-id, git]
status: waiting
trigger: 피드에서 문서 연결이 사라지거나 조회와 산출물의 결과가 어긋날 때
decided: 2026-12-05
---

# 피드 누락과 연결 오류를 진단할 때 확인할 이력 경계

## 문서 id 해석

사이드 브랜치 피드가 첫 부모 이력의 삭제와 기록을 가리는 규칙은 [[feed-document-resolution]]에 있다. 그 규칙은 첫 부모 이력에 남은 삭제·기록과 공통 조상의 경로 존재만 보므로 사이드 줄기 안의 삭제는 알지 못한다. 아래 모서리는 코드 주석에 풀리지 않는 경우로 적혀 있다. [사이드 피드 해석](../../../scripts/lib/feedDocIds.ts), [사이드 피드 시나리오](../../../scripts/test-utils/feedDocIdScenarios.ts)

- 사이드 브랜치에서 피드를 발행한 뒤 같은 경로를 지우고 다시 만들어 병합하면, 첫 부모 이력에는 병합 커밋의 기록만 남고 중간 삭제가 빠진다. 이 경우 과거 피드가 새 문서의 id를 읽는다. 피드 커밋 자체가 경로를 지운 경우에는 그 커밋의 첫 부모를 읽으므로 해당하지 않는다. [README 「id 를 고쳐야 할 때」](../../../README.md)
- 갈라지기 전부터 있던 경로를 사이드가 지웠다가 다른 문서로 다시 만들어 피드를 내고, 메인도 병합 전에 그 경로를 지웠다면, 메인의 삭제 커밋과 피드의 공통 조상에 경로가 살아 있으므로 그 삭제를 센다. 피드는 메인 쪽 문서의 id를 읽는다.
- 사이드 줄기에서 새로 생겨 병합 결과에 들어오지 못한 문서는 병합 커밋이 그 경로를 아예 기록하지 않는 경우에만 사이드 줄기에서 id를 읽는다. 첫 부모 이력에 그 경로의 기록이 하나도 없으면(한 PR 브랜치에서 만들고 옮긴 문서 등) 그 참조는 id 없음이다. id 부여 전에 피드를 발행하고 문서를 옮겨서 옛 경로의 마지막 파일에 id가 없는 경우도 같다. 다른 경로에서도 id를 읽지 못하면 피드가 빠진다. 문서 집행 테스트의 `dropped-feed` 보고와 해당 커밋의 경로 변경을 대조한다. [피드 항목 조립](../../../scripts/lib/gitWalk.ts), [문서 집행](../../../harness/wiki-documents/documentIntegrity.ts)
- 공통 조상이 여럿인 병합(criss-cross)에서는 Git이 고른 공통 조상 하나만 쓴다.
- 경로별 `git log` 조회는 `--literal-pathspecs`를 써도 같은 이름의 디렉터리 아래 파일 변경을 후보로 잡는다. 메인이 갈라진 뒤 같은 이름의 폴더에 쓴 이력은 공통 조상 확인에서 사이드 문서의 이력이 아니라고 걸러지므로, 그 피드는 사이드 문서의 id를 싣는다. 갈라지기 전부터 있던 폴더의 이력은 걸러지지 않는다. 이때 `git cat-file --batch`가 tree를 돌려주고 그 참조만 id 없음이 되며 다른 참조와 피드는 계속 처리된다. 그 피드에 다른 문서 id가 없으면 피드가 빠진다. 첫 부모 이력 위의 피드는 파일 단위 변경 색인을 쓰므로 이 경로로 tree를 받지 않는다고 본다(코드에서 추론). [경로별 Git 조회와 응답 해석](../../../scripts/lib/feedDocIds.ts), [Git 경로 지정 규칙](https://git-scm.com/docs/gitglossary)
- `git cat-file --batch`가 `missing`을 반환하면 경로가 없든 커밋을 해석할 수 없든 해당 참조를 id 없음으로 처리한다. 크기 불일치, 잘린 응답, 남는 데이터는 오류로 중단한다. [응답 해석](../../../scripts/lib/feedDocIds.ts), [Git cat-file](https://git-scm.com/docs/git-cat-file)

## Git 환경 요건

- 개행이 든 경로가 있으면 코드가 요청과 응답을 NUL로 구분하는 `-Z`를 `git cat-file --batch`와 `--batch-check`에 붙인다. 이 옵션은 Git 2.42 이상이 필요하고, 낮은 Git에서는 그 호출이 실패해 조회·생성·문서 집행이 중단된다. 이 저장소의 테스트도 개행이 든 경로 시나리오를 직접 만들어 실행하므로 테스트 환경에 Git 2.42 이상이 필요하다. [블롭 일괄 조회](../../../scripts/lib/feedDocIds.ts), [Git 2.42 릴리스 노트](https://raw.githubusercontent.com/git/git/v2.42.0/Documentation/RelNotes/2.42.0.txt)
- 개인 설정 `diff.orderFile`이 변경 경로 순서를 바꾸지 않도록 피드 이력 명령에 `-O/dev/null`을 붙인다. 계약 테스트가 칩 순서 유지를 고정한다. 이 테스트가 도는 컨테이너의 Git은 Linux 2.51.1이고, Windows 호스트의 Git에서는 미검증이다([[windows-host-verification]]). [피드 이력 옵션](../../../scripts/lib/git.ts), [칩 순서 계약 테스트](../../../scripts/__tests__/feedDocIdResolution.contract.test.ts)

## 라이브 조회와 산출물 생성의 이력 검사

- 라이브 조회는 Git 가용성만 확인하고 얕은·부분 클론을 거부하지 않는다. `--out`은 이력을 열 때 얕은·부분 클론을 거부한다. 2026-12-05 이 저장소를 `--depth 3`으로 클론해 실행했을 때 라이브는 exit 0으로 빈 `items`와 `nextCursor: null`(이력 끝 신호)을 냈고 `--out`은 얕은 히스토리 오류로 exit 1이었다. 부분 클론의 라이브 동작은 실행하지 않았다. 이 비대칭은 main에도 있다. main의 라이브 조회도 가용성만 확인했고 `--out`은 `parseVault`를 거쳐 같은 검사를 했다. README 「클론 요건」도 라이브 feeds가 얕은·부분 클론을 검출하지 않는다고 적고, 전체 클론 보장을 호출하는 쪽에 맡긴다. [라이브 조회](../../../scripts/feeds.ts), [이력 열기와 무결성 검사](../../../scripts/lib/gitWalk.ts), [README 「클론 요건」](../../../README.md)

## 응답 세대와 커서

- 라이브 조회는 페이지 계산 뒤 `sourceCommit`용 HEAD를 읽는다. `--out`은 이력을 열 때 읽은 HEAD를 페이로드에 싣고 페이지 순회에서도 HEAD를 해석한다. 조회나 생성 도중 HEAD가 움직였다면 항목의 이력과 `sourceCommit`이 어긋날 수 있다. 세대 불일치는 같은 리비전에서 다시 조회·생성해 비교한다. [라이브 조회](../../../scripts/feeds.ts), [산출물 생성](../../../scripts/lib/generator.ts)
- 커서가 커밋으로 해석되지만 현재 HEAD에서 도달할 수 없으면 두 경로 모두 커서 조상으로 이어 읽는다. 라이브는 그 조상의 피드를 조회 중에 해석하고, `--out`은 현재 HEAD에서 미리 수집한 항목만 사용하므로 결과가 달라질 수 있다. 정상적으로 도달 가능한 커서도 페이지 사이에 병합이 들어오면 일부 항목을 건너뛸 수 있다. [README 「feeds 반환값」](../../../README.md), [커서 재개 지점](../../../scripts/lib/feedCursor.ts), [산출물 생성](../../../scripts/lib/generator.ts)
- 초기 커밋이 없는 저장소에서는 라이브 조회와 `--out` 모두 `rev-parse HEAD`에서 실패한다. `generatedAt`이 epoch인 빈 페이지는 HEAD가 있고 응답 항목이 0개인 경우에 해당한다. [라이브 조회](../../../scripts/feeds.ts), [산출물 생성](../../../scripts/lib/generator.ts)
