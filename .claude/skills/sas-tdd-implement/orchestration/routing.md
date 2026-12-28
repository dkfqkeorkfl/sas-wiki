# 위임 경로와 모델·effort 기준

| 단계         | 1순위                                             | 2순위                           | 전달 가이드                                    | 비고                                                          |
| ------------ | ------------------------------------------------- | ------------------------------- | ---------------------------------------------- | ------------------------------------------------------------- |
| RED          | Codex `sas-tdd-guide` (`sas-codex-chat`)          | Claude `sas-tdd-guide`          | 해당 에이전트의 정의                           | RED 테스트와 GREEN 인계 사항                                  |
| GREEN: 단순  | 하이쿠 (즉석 범용 서브에이전트)                   | 없음                            | [green-guide.md](../delegation/green-guide.md) | 기계적·지시 명확·단순 반복. 실패하면 그 밖의 GREEN으로 재분류 |
| GREEN: 그 밖 | 솔, medium (`sas-codex-chat`)                     | `tdd-guide`                     | [green-guide.md](../delegation/green-guide.md) | 단순 코딩인지 애매한 경우도 포함. 대규모 수정이면 high까지    |
| REFACTOR     | Codex `sas-refactoring-master` (`sas-codex-chat`) | Claude `sas-refactoring-master` | 해당 에이전트의 정의                           | 수정 모드                                                     |

네임드 에이전트의 모델·effort는 각 정의를 따른다. GREEN의 `sas-codex-chat` 호출에는 `--model sol`, 위 기준의 `--effort`, `--sandbox :workspace`를 지정하고 `--sub-agent`는 쓰지 않는다.

## Codex 네임드 에이전트

- Claude Code에서는 `sas-codex-chat --sub-agent <이름> --sandbox :workspace`로 위임한다. Codex에서는 현재 세션의 서브에이전트로 위임하고 대체 경로는 Codex용 프로젝트 지침을 따른다.
- 세션과 담당자 식별자, 로그 경로를 기록한다. 담당자가 작업 불가를 보고하면 [SKILL.md](../SKILL.md)의 「결과 확인과 처리」를 따른다.
- `sas-codex-chat`의 결과가 `failed`·`timed_out`이거나, 스킬 절차대로 한 번 재개한 뒤에도 `needs_review`가 남으면 후순위 담당자에게 넘긴다.
- 후순위 담당자는 앞선 결과와 실제 변경을 검토해 활용할 결과를 이어받는다. 요청 범위 안에서 빠진 작업을 채우고 필요한 부분을 보완한다. 앞선 변경이 남아 있지 않으면 처음부터 진행한다.
