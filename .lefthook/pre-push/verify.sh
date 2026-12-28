#!/bin/sh
# push 직전 검사. 작업 트리 전체를 본다(커밋 단위의 정확성은 CI 가 본다). 하나라도 실패하면 push 를 멈춘다.
# sas-devc 의 .lefthook/pre-push/verify.sh 를 따른다. 다른 점: 하네스 패키지가 없어 lint:harness:docs 를 두지 않고,
# 테스트 게이트의 test:strict 는 하네스 자체 회귀(harness-self)를 넣지 않으며, 실패하면 안내를 띄운다.

# 서브모듈 등에서 넘어온 GIT_DIR 같은 변수가, 테스트가 만드는 임시 Git 저장소를 건드리지 않게 한다.
pre_push_git_env_names=$(git rev-parse --local-env-vars) || exit 1
for pre_push_git_env_name in $pre_push_git_env_names; do
  unset "$pre_push_git_env_name" || exit 1
done
unset pre_push_git_env_names pre_push_git_env_name

# `sh -e` 는 && 로 이은 줄 중간의 실패로는 멈추지 않으므로 체인을 { } 로 묶어 그 실패를 받는다.
{
  pnpm run typecheck </dev/null \
    && pnpm run lint:strict \
    && pnpm run format:check \
    && pnpm run knip \
    && pnpm run dup:report \
    && pnpm run secretlint \
    && pnpm run test:strict
} || {
  echo '[wiki] pre-push: 타입·린트·포맷·미사용 코드·중복·시크릿·테스트+커버리지 검사가 실패해 push를 멈췄습니다. 위 사유를 고친 뒤 다시 push하세요.' >&2
  exit 1
}
