/**
 * 내일투어 등록 상품명·항공 추출 가드.
 * REGRESSION-FREEZE[naeiltour-register-product-title]: manifest
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import assert from 'node:assert/strict'
import { normalizeNaeiltourRegisterListingTitle } from '@/lib/naeiltour-register-product-title'
import { buildNaeiltourFlightStructuredFromHtml } from '@/lib/naeiltour-register-api-detail'
import { resolveNaeiltourRegisterDestination } from '@/lib/naeiltour-register-api-parse'

assert.equal(normalizeNaeiltourRegisterListingTitle('싱가폴 마리나베이샌즈 금까기'), '싱가폴 마리나베이샌즈')
assert.equal(normalizeNaeiltourRegisterListingTitle('진짜 유럽 9일'), '유럽 9일')
assert.equal(normalizeNaeiltourRegisterListingTitle('프랑크푸르트 진짜 금까기'), '프랑크푸르트')

const destItaly = resolveNaeiltourRegisterDestination('이태리 금까기', '유럽 왕복항공권 포함')
assert.equal(destItaly.destination, '이탈리아')
const destSpain = resolveNaeiltourRegisterDestination('스페인 9일', '유럽 왕복항공권')
assert.equal(destSpain.destination, '스페인')

const airtelHay = `
<div class="airline"><p class="btxt">항공사</p><p class="stxt">싱가폴항공</p></div>
<p class="stxt"><strong>2026년 06월 30일(화)</strong>[11:05~16:35] - SQ611</p>
<p class="stxt"><strong>2026년 07월 04일(토)</strong>[02:30~09:50] - SQ612</p>
`
const fs = buildNaeiltourFlightStructuredFromHtml(airtelHay, null, null)
assert.ok(fs, 'airtel sample flight structured')
assert.match(fs!.airlineName ?? '', /싱가폴/)
assert.equal(fs!.outbound?.flightNo, 'SQ611')
assert.equal(fs!.inbound?.flightNo, 'SQ612')
assert.equal(fs!.outbound?.departureTime, '11:05')
assert.equal(fs!.inbound?.departureTime, '02:30')

console.log('verify-naeiltour-register-product-title: ok')
