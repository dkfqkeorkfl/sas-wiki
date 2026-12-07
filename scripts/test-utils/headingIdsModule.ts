// 공개 제목 id 모듈(`scripts/lib/headingIds.ts`)을 테스트가 늦게 불러 쓰게 하는 도우미.
//
// 모듈을 정적 import 하면 모듈이 없거나 표면이 틀릴 때 파일 전체가 수집 오류로 사라져 러너 요약이 실패
// 케이스 없이 끝난다. 그래서 동적 import 로 불러 오류를 붙들어 두었다가, 케이스가 모듈을 쓰는 순간 던져
// 케이스마다 실패하게 한다.
import { fileURLToPath } from 'node:url'

/** 이 도우미를 쓰는 테스트가 기대하는 slugger 표면. 모듈의 타입 선언이 아니라 테스트가 요구하는 계약이다. */
interface HeadingSlugger {
  slug: (text: string) => string
}

interface HeadingIdsModule {
  createSlugger: () => HeadingSlugger
  slug: (text: string) => string
}

const MODULE_PATH = fileURLToPath(new URL('../lib/headingIds.ts', import.meta.url))

/** 제목 id 비교에 쓸 ATX 제목의 평문을 모은다. */
export function collectHeadingTexts(body: string): string[] {
  return Array.from(body.matchAll(/^#{1,6}[ \t]+(\S[^\r\n]*)/gmu), ([, text = '']) => text.trim())
}

function assertHeadingIdsModule(value: unknown): asserts value is HeadingIdsModule {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('slug' in value) ||
    typeof value.slug !== 'function' ||
    !('createSlugger' in value) ||
    typeof value.createSlugger !== 'function'
  ) {
    throw new TypeError(`${MODULE_PATH} 가 slug·createSlugger 함수를 내보내지 않는다`)
  }
}

/**
 * 공개 모듈을 불러 접근자를 돌려준다. 접근자는 모듈 표면을 주되, 불러오기가 실패했으면 그 오류를 던진다.
 * 불러오기 자체는 던지지 않는다.
 */
export async function loadHeadingIds(): Promise<() => HeadingIdsModule> {
  try {
    const loaded: unknown = await import(MODULE_PATH)
    assertHeadingIdsModule(loaded)
    return () => loaded
  } catch (error: unknown) {
    return () => {
      throw error
    }
  }
}
