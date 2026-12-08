// 제목 id 공개 모듈. 제목 평문을 id 로 바꾸는 규칙을 한 곳에 둔다.
//
// - 소비자와 문서 검사기가 import 하는 공개 표면이다. 계약 파일(contract.json)의 modules 가 이 파일과
//   내보내기 이름을 싣는다.
// - 요청마다 뜨는 조회 경로(summary·feeds·wiki 와 parse·derive·parseVault)에서 import 하지 않는다. 제목 id
//   패키지가 조회 CLI 의 기동 비용에 얹히기 때문이며, ESLint 금지 zone 과 테스트가 이를 막는다.
// - 중복 접미사는 한 문서 안의 같은 제목을 화면에서 구분하는 중복 방어용이다. `createSlugger` 는 같은 제목이
//   반복되면 `-1` 부터 차례로 붙이고, 접미사를 붙인 id 가 이미 쓰였으면 다음 번호로 넘어간다. 링크 대상
//   판정은 접미사 없는 기본 id(`slug`)를 쓴다.
// - 규칙의 정의는 github-slugger 2.0.0 의 동작이다. GitHub 렌더와의 완전한 일치는 보장하지 않는다
//   (이 저장소의 위키 제목 전수가 같은 값을 내는지는 테스트로 확인한다).
import GithubSlugger, { slug as packageSlug } from 'github-slugger'

export interface HeadingSlugger {
  slug(text: string): string
}

/**
 * 제목 평문의 기본 id. 상태가 없어 같은 입력은 항상 같은 값이다(중복 접미사 없음).
 * 입력은 마크다운 원문이 아니라 제목 평문이다. 빈 제목이나 지워지는 문자로만 된 제목은 빈 id 를 돌려주므로
 * 유효한 링크 대상인지는 호출자가 확인한다.
 */
export function slug(text: string): string {
  return packageSlug(text)
}

/** 중복을 접미사로 피하는 id 생성기. 인스턴스마다 처음부터 시작한다. */
export function createSlugger(): HeadingSlugger {
  const slugger = new GithubSlugger()
  return { slug: (text) => slugger.slug(text) }
}
