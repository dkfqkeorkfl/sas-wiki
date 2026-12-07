---
title: 피드 조회·생성 경로의 비용과 구현 정리
tags: [follow-up, feeds, summary, refactoring]
status: waiting
trigger: summary·feeds 생성 비용을 줄이거나 피드 조회·억제·문서 집행 코드를 손볼 때
decided: 2026-12-05
updated: 2026-12-08
---

# 피드 조회·생성 경로의 비용과 구현 정리

## 조회·생성 비용

- summary 응답과 산출물 생성에서 `parseVault`가 피드 이력을 전량 읽는다. 공개 summary가 사용하는 값은 문서, 태그, 트리, 세대 정보와 갱신 시각이다. summary 생성 비용을 줄일 때 이 경로에서 피드 수집을 분리할 수 있는지 확인한다. 문서 집행은 전체 피드를 검사하고 `dropped-feed`를 보고하므로 그 경로의 결과와 진단을 함께 대조한다. [summary 응답](../../../scripts/lib/summaryEndpoint.ts), [summary 생성](../../../scripts/lib/generator.ts), [공통 파싱](../../../scripts/lib/parseVault.ts), [문서 집행](../../../harness/wiki-documents/documentIntegrity.ts)
- 라이브 조회는 페이지에 피드 후보가 하나라도 있으면 HEAD의 첫 부모 이력 전체를 `git log --name-status`로 한 번 읽어 색인을 만든다. 이 비용은 `--count`와 무관하게 이력 크기에 비례한다. 이 출력은 나눠 읽지 않으므로 Git 러너의 stdout 버퍼 상한(64 MiB)을 넘으면 조회가 실패한다. 실데이터 규모에서의 시간과 출력 크기는 측정하지 않았다(미검증). [첫 부모 이력 색인](../../../scripts/lib/feedDocIds.ts), [Git 러너](../../../scripts/lib/git.ts)
- `--out`은 커서 창을 계산하기 전에 이력의 모든 `feed:` 커밋을 해석한다. 전량 수집 함수의 주석은 억제를 창 밖까지 맞추고 문서 집행이 드랍된 피드를 전수 보고하려면 전량이 필요하다고 밝힌다. 생성 비용이 문제가 되면 이 전제가 `--out`에도 필요한지부터 확인한다. [산출물 생성](../../../scripts/lib/generator.ts), [전량 수집](../../../scripts/lib/gitWalk.ts)
- 사이드 피드는 갈라진 뒤 병합 전의 삭제 후보마다 공통 조상을 찾으려고 `git merge-base`를 따로 실행한다. 경로 존재 확인은 `git cat-file --batch-check` 한 번으로 묶지만 `merge-base`는 묶지 않는다. 그래서 병합 전에 같은 경로를 많이 지운 사이드 피드는 그 횟수만큼 Git 실행이 는다. 실제 규모의 영향은 측정하지 않았다(미검증). [사이드 피드 해석](../../../scripts/lib/feedDocIds.ts)
- 사이드 피드의 기록이 다른 문서의 것으로 걸러지면 피드에서 병합 커밋까지의 사이드 줄기를 경로마다 `git log --name-status`로 읽는다. 이름이 정확히 같은 기록을 출력에서 고르므로 첫 일치에서 멈추지 못하고 범위 전체의 출력을 한 번에 받는다. 같은 경로의 사이드 피드 N건이 이 조회로 가면 범위가 겹쳐 출력 합이 N²에 비례해 늘 수 있고, 한 번의 출력이 Git 러너의 stdout 버퍼 상한(64 MiB)을 넘으면 오류가 그대로 전달돼 해석이 실패한다. 우선순위는 낮고 실제 규모의 영향은 측정하지 않았다(미검증). [사이드 줄기 대체 조회](../../../scripts/lib/feedDocIds.ts), [Git 러너](../../../scripts/lib/git.ts)
- 본문을 읽는 `git cat-file --batch`는 출력 버퍼를 넘기면 요청을 나눠 재시도한다. 하나의 blob 응답이 한도를 넘으면 더 나눌 수 없어 실패한다. 공통 조상의 경로 존재만 확인하는 `--batch-check`는 출력 초과 때 배치를 다시 나누지 않는다. [본문 일괄 조회와 경로 존재 확인](../../../scripts/lib/feedDocIds.ts), [Git 러너](../../../scripts/lib/git.ts)
- 테스트용 오라클은 첫 부모 이력 위의 피드에서도 경로마다 HEAD까지의 삭제 이력을 `git log`로 따로 읽는다. 테스트 지원 코드에 한정된 비용이다. [피드 문서 id 오라클](../../../scripts/test-utils/feedDocIdOracle.ts)

## 구현 정리 후보

우선순위는 낮다. 해당 코드를 손볼 때 함께 본다.

- 라이브 조회와 `--out`에서 억제 목록을 읽는 파일 경로를 각각 푼다. 파일 읽기와 스키마 검증은 `loadIgnoreFeedsAt`을 공유한다. 억제 옵션을 손볼 때 경로 해석도 이 모듈에서 공유할 수 있는지 확인한다. 상대 경로는 vault 기준이고 절대 경로는 그대로 사용하며, 옵션을 생략하면 억제를 적용하지 않는 동작을 양쪽에서 대조한다. [라이브 조회](../../../scripts/feeds.ts), [산출물 생성](../../../scripts/lib/generator.ts), [억제 목록 처리](../../../scripts/lib/ignore.ts)
- `--out`의 HEAD 조회를 정리할 때는 반환값과 페이로드의 `sourceCommit`이 쓰이는 곳을 먼저 확인한다. 조회 시점과 세대가 어긋나는 조건은 [[feed-history-limits]]에 있다.
- 문서 집행은 `parseVault`가 피드를 파싱한 뒤 드랍·억제 집계용으로 커밋 로그를 다시 읽어 `parseCommitForFeed`로 다시 파싱한다. [문서 집행](../../../harness/wiki-documents/documentIntegrity.ts)
- `dropped-feed` 진단은 `inspectVault`가 성공한 뒤 문서 집행 테스트에서 출력된다. 문서 보고서를 먼저 준비한다. 실패 판정은 커밋 규약 → 문서 제외(허용치 0) → 본문·링크 위반 → 피드 억제 목록 → 산출물 스키마 → 불변식 순이고, 보고서 쓰기 실패는 마지막에 반영한다. [집행 순서](../../../harness/wiki-documents/documentIntegrity.ts), [드랍 진단 출력](../../../harness/enforce/__tests__/wikiDocuments.guard.test.ts)
- 드랍 집계는 억제를 적용하기 전의 항목과 대조한다. 그래서 억제 목록에 있으면서 문서 id도 읽지 못한 피드는 드랍으로 보고되고, 진단 출력에 커밋 원문 제목이 남는다. 검사 보고서 파일에는 드랍 목록이 들어가지 않는다. [문서 집행](../../../harness/wiki-documents/documentIntegrity.ts), [드랍 집계](../../../harness/wiki-documents/droppedFeeds.ts)

## 산출물에 실리는 원문

CI가 올리는 prod feeds 산출물에는 draft 문서를 가리키는 피드의 제목과 본문도 들어 있다. 피드는 draft를 판정하지 않고, 숨김은 소비자가 prod summary와 문서 id를 대조해 맡는다([[upstream-consumer-migration]]). secretlint는 빌드 전에 작업 트리를 검사하며 `cache/`는 gitignore 대상이다. 그래서 산출물에 실리는 과거 커밋 메시지 원문은 시크릿 검사를 거치지 않는다. 산출물의 공개 범위를 넓히거나 릴리스 자동화를 붙일 때 이 점을 확인한다. [CI 워크플로](../../../.github/workflows/ci.yml), [README 「누가 이걸 소비하나」](../../../README.md)
