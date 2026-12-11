/**
 * 라이브 게이트 스크립트 전용: 순차 발송 사이의 5~8초 대기만 건너뛴다(요청은 계속 한 번에 1개씩).
 * 이유: lib/supplier-sequential.ts 의 setSupplierSeqSleep 주석 참고 — CI freeze-shard(1) 이 12분 걸리던 원인(#259).
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import { setSupplierSeqSleep } from '../lib/supplier-sequential'

setSupplierSeqSleep(async () => undefined)
