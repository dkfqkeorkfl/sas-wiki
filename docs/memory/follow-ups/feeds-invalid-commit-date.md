---
title: 손상된 커밋의 feeds 날짜 출력 확인
tags: [follow-up, feeds, git, schema]
status: open
trigger: 손상된 커밋에서 피드 날짜 오류가 보고되거나 입력 검증을 점검할 때
updated: 2026-12-03
---

# 손상된 커밋의 feeds 날짜 출력 확인

`git fsck`가 무효로 판정하는 커밋 객체에서 작성자 날짜가 깨지면 Git의 `%aI` 자리표시자가 피드의 `ts`에 그대로 나올 수 있다는 결함 후보다. 현재 코드에서 Git의 `%aI` 출력은 UTC 표기만 정규화해 `authorDate`에 담고, 피드 항목이 이를 `ts`로 전달한다. [Git 로그 파서](../../../scripts/lib/git.ts), [피드 커밋 파서](../../../scripts/lib/feed.ts), [피드 항목 생성](../../../scripts/lib/gitWalk.ts)

`1e95537`에서 공용 스키마 검증기에 RFC 3339 `date-time` 검사를 넣고 summary 스키마를 표준화했다. 현재 feeds 스키마의 `ts`는 비어 있지 않은 문자열만 요구하므로, 이 변경으로 다른 검사 단계가 문제를 잡는지는 미검증이다. [공용 스키마 검증기](../../../scripts/lib/schemaValidator.ts), [feeds 스키마](../../../scripts/schema/feeds.schema.json)

임시 저장소에서 무효 커밋이 실제로 `%aI`를 그대로 내보내는지 재현하고, 피드 생성부터 CLI 출력과 스키마 검사까지 도달하는 경로를 확인한다.
