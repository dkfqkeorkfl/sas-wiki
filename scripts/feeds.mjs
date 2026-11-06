#!/usr/bin/env node
// 부모 저장소(sas-webfront) 개발 서버가 이 경로를 자식 프로세스로 띄운다.
// 부모가 `.ts` 경로로 옮기면 지운다.
import { main } from './feeds.ts'

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
