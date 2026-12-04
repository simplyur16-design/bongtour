import { describe, expect, it, vi } from 'vitest'
import {
  ICN_TERMINAL_AUDIT_LOG_KEY,
  auditIcnTerminalClaims,
  logIcnTerminalClaimAudit,
} from '@/lib/icn-terminal-claim-audit'

describe('auditIcnTerminalClaims', () => {
  it('지방·김포 출발 상품의 인천 터미널 문구를 departure_terminal_mismatch 로 센다', () => {
    const busan = auditIcnTerminalClaims({
      id: 'p-busan',
      originCode: 'B1',
      title: '[부산출발] 오사카 3일',
      departureAirportLabel: 'busan',
      meetingTexts: ['인천공항 제1터미널 출발 예정 · 제주항공 체크인 L, M 구역.'],
    })
    expect(busan.counts.departure_terminal_mismatch).toBeGreaterThan(0)
    expect(busan.counts.unverified_checkin_zone).toBeGreaterThan(0)

    const gmp = auditIcnTerminalClaims({
      id: 'p-gmp',
      originCode: 'G1',
      title: '[김포출발] 상해 4일',
      departureAirportLabel: null,
      meetingTexts: ['인천공항 제2터미널 출발 예정 · 아시아나항공 체크인 G, H, J 구역.'],
    })
    expect(gmp.counts.departure_terminal_mismatch).toBeGreaterThan(0)
  })

  it('[부산출발] 제목에 김포出 이 있어도 부산으로 보고, 인천 터미널이면 mismatch', () => {
    const r = auditIcnTerminalClaims({
      id: 'p-busan-gmp-mention',
      title: '[부산출발] [대한항공+김포出] 북경 4일',
      departureAirportLabel: 'busan',
      meetingTexts: ['인천공항 제2터미널 출발 예정 · 대한항공 체크인 A, B, C, D 구역.'],
    })
    expect(r.counts.departure_terminal_mismatch).toBeGreaterThan(0)
  })

  it('항공사 공식 터미널과 다른 제N터미널 문구는 airline_terminal_mismatch', () => {
    const r = auditIcnTerminalClaims({
      id: 'p-mix',
      airline: '제주항공',
      carriers: ['제주항공'],
      meetingTexts: ['인천공항 제2터미널 출발 예정 · 제주항공'],
    })
    expect(r.counts.airline_terminal_mismatch).toBeGreaterThan(0)
    expect(r.counts.departure_terminal_mismatch).toBe(0)
  })

  it('이슈가 있을 때만 로그 키 icn-terminal-claim-audit 로 남긴다', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {})
    logIcnTerminalClaimAudit(
      auditIcnTerminalClaims({ id: 'p-ok', airline: '대한항공', meetingTexts: ['안내 없음'] }),
      'test',
    )
    expect(spy).not.toHaveBeenCalled()
    logIcnTerminalClaimAudit(
      auditIcnTerminalClaims({
        id: 'p-bad',
        meetingTexts: ['인천공항 제1터미널 출발 예정 · 진에어 체크인 F 구역.'],
        carriers: ['진에어'],
      }),
      'test',
    )
    expect(spy).toHaveBeenCalled()
    const line = String(spy.mock.calls[0]?.[0] ?? '')
    const json = String(spy.mock.calls[0]?.[1] ?? '')
    expect(line).toContain(ICN_TERMINAL_AUDIT_LOG_KEY)
    expect(json).toContain('unverified_checkin_zone')
    spy.mockRestore()
  })
})
