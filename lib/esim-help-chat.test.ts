import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ADMIN_DRAFT_FAQ } from '@/lib/talktalk-draft/faq'
import { ESIM_AGENT_CHAT_LABEL } from '@/lib/talktalk-draft/esim-agent-chat'
import {
  ESIM_HELP_CATEGORIES,
  ESIM_HELP_CONTACT_CATEGORY,
  ESIM_HELP_TOPICS,
  esimHelpTopic,
  esimHelpTranscript,
  splitHelpAnswer,
  splitHelpQuestion,
  esimHelpCategoriesForContext,
} from '@/lib/esim-help-chat'
import { talktalkFaqAdminGroups } from '@/lib/talktalk-draft/faq'

describe('esim help chat', () => {
  it('답은 저장해 둔 FAQ·인증 문장이고, 버튼 이름은 고객센터다', () => {
    const refund = esimHelpTopic('refund')
    const stored = ADMIN_DRAFT_FAQ.find((item) => item.id === 'esim-refund')?.answer
    expect(refund?.lines[0]).toBe(stored)
    expect(esimHelpTopic('auth')?.lines.some((line) => line.includes('8985234'))).toBe(true)
    expect(esimHelpTopic('auth')?.lines.some((line) => line.includes('대만') && line.includes('홍콩'))).toBe(true)
    expect(esimHelpTopic('auth')?.lines.some((line) => line.includes('global.cmlink.com/en/real-name'))).toBe(true)
    expect(esimHelpTopic('auth')?.lines.some((line) => line.includes('마카오'))).toBe(false)
    expect(ESIM_HELP_TOPICS.map((topic) => topic.label)).toEqual([
      '아이폰 설치',
      '갤럭시 설치',
      'QR·수동 입력',
      '개통 시점',
      '데이터 안 됨',
      '핫스팟',
      '기기 호환',
      '여행자 인증',
      '사용량',
      '환불·취소',
    ])
    expect(ESIM_AGENT_CHAT_LABEL).toBe('고객센터')
    const widget = readFileSync('components/bongsim/esim/EsimHelpChat.tsx', 'utf8')
    expect(widget).not.toMatch(/유심사|카카오톡|kakao/i)
    expect(esimHelpTranscript(['QR'])).toContain('고객센터')
  })

  it('처음엔 중분류 6개, 분류마다 질문 3~6개, 답은 짧게 + 더 보기', () => {
    const labels = [...ESIM_HELP_CATEGORIES.map((c) => c.label), ESIM_HELP_CONTACT_CATEGORY.label]
    expect(labels).toEqual(['설치·개통', '데이터·핫스팟', '구매·결제', '취소·환불', '기기 호환', '상담 연결'])
    const stored = new Set(ADMIN_DRAFT_FAQ.map((item) => item.answer.trim()))
    for (const c of ESIM_HELP_CATEGORIES) {
      expect(c.questions.length).toBeGreaterThanOrEqual(3)
      expect(c.questions.length).toBeLessThanOrEqual(6)
      for (const item of c.questions) {
        expect(item.answer).not.toMatch(/유심사|usimsa/i)
        expect(item.question).not.toMatch(/유심사|usimsa/i)
        const { short } = splitHelpAnswer(item.answer)
        expect(short.length).toBeGreaterThan(0)
        expect(short.length).toBeLessThanOrEqual(140)
      }
    }
    const refund = ESIM_HELP_CATEGORIES.find((c) => c.id === 'refund')?.questions.find((item) => item.id === 'refund')
    expect(stored.has(refund?.answer ?? '')).toBe(true)
    const iphone = splitHelpAnswer(ESIM_HELP_CATEGORIES[0].questions[0].answer)
    expect(`${iphone.short}\n${iphone.rest}`).toMatch(/eSIM 발급받기/)
    expect(iphone.short.length).toBeGreaterThan(0)
    expect(iphone.rest.length).toBeGreaterThan(0)
    const widget = readFileSync('components/bongsim/esim/EsimHelpChat.tsx', 'utf8')
    expect(widget).toContain('더 보기')
    expect(widget).toContain('‹ 처음으로')
    expect(widget).toContain('data-esim-help-categories')
  })

  it('관리자 FAQ eSIM 탭도 같은 중분류로 나뉜다', () => {
    const esim = talktalkFaqAdminGroups().find((g) => g.id === 'esim')
    const subs = new Set(esim?.items.map((item) => item.subgroup))
    for (const label of ['설치·개통', '데이터·핫스팟', '구매·결제', '취소·환불', '기기 호환']) expect(subs.has(label)).toBe(true)
    expect(esim?.items.filter((item) => item.subgroup === '기타').length).toBe(0)
  })

  it('아이폰·갤럭시 답의 첫 문장 eSIM 발급받기를 버리지 않는다', () => {
    const iphone = splitHelpAnswer(ESIM_HELP_CATEGORIES[0].questions[0].answer)
    const galaxy = splitHelpAnswer(ESIM_HELP_CATEGORIES[0].questions[1].answer)
    expect(iphone.short.startsWith('eSIM 발급받기')).toBe(true)
    expect(galaxy.short.startsWith('eSIM 발급받기')).toBe(true)
  })

  it('여행자 인증 질문은 상품과 무관하게 항상 보인다', () => {
    const hidden = esimHelpCategoriesForContext({ showTravelerAuth: false })
    const shown = esimHelpCategoriesForContext({ showTravelerAuth: true })
    const hiddenIds = hidden.find((c) => c.id === 'install')?.questions.map((q) => q.id) ?? []
    const shownIds = shown.find((c) => c.id === 'install')?.questions.map((q) => q.id) ?? []
    expect(hiddenIds).toContain('auth')
    expect(shownIds).toContain('auth')
    expect(hiddenIds.length).toBeGreaterThanOrEqual(3)
    expect(hiddenIds.length).toBeLessThanOrEqual(6)
    const auth = shown.find((c) => c.id === 'install')?.questions.find((q) => q.id === 'auth')
    expect(auth?.answer).toMatch(/1\. /)
    expect(auth?.answer).toMatch(/ICCID 쉽게 확인하는 법/)
    expect(auth?.answer).toMatch(/8985234xxxxxxxxxxxx/)
    expect(auth?.answer).toMatch(/8985235xxxxxxxxxxxx/)
    expect(auth?.answer).toMatch(/90000xxxxxxxxxxxxxx/)
    expect(auth?.answer).toMatch(/global\.cmlink\.com\/en\/real-name/)
    expect(auth?.answer).toMatch(/\+ Add/)
    expect(auth?.answer).toMatch(/보호자/)
    expect(auth?.answer).toMatch(/날짜 차감/)
    expect(auth?.answer).not.toMatch(/유심사|usimsa/i)
    expect(auth?.answer).not.toMatch(/마카오/)
    const split = splitHelpQuestion(auth!)
    expect(split.short).toBe(
      "대만·홍콩에서 쓸 때 ICCID가 8985234로 시작하면 여행자 인증이 필요해요. ICCID는 바우처 하단 '구매정보'에서 확인할 수 있어요.",
    )
    expect(split.short.split(/\n/).length).toBeLessThanOrEqual(3)
    expect(split.expandLabel).toBe('인증 방법 보기')
    expect(split.rest).toMatch(/1\. /)
    expect(split.rest).toMatch(/5\. /)
    expect(split.rest).toMatch(/ICCID 쉽게 확인하는 법/)
  })

  it('환불·상담시간·추가 5문항 초안 문장을 쓴다', () => {
    const refund = ESIM_HELP_CATEGORIES.flatMap((c) => c.questions).find((q) => q.id === 'refund')
    expect(refund?.answer).toBe('eSIM 설치 전이면 환불되며, 처리는 고객센터에서 합니다')
    const added = Object.fromEntries(
      ESIM_HELP_CATEGORIES.flatMap((c) => c.questions)
        .filter((q) => ['qr-resend', 'topup', 'wifi', 'move', 'speed'].includes(q.id))
        .map((q) => [q.id, q]),
    )
    expect(added['qr-resend']?.question).toBe('QR을 다시 받을 수 있나요?')
    expect(added['qr-resend']?.answer).toBe('홈페이지 내 eSIM에서 다시 볼 수 있어요.')
    expect(added['topup']?.answer).toBe('충전은 되지 않아요. 더 필요하면 새 상품을 구매해 주세요.')
    expect(added['wifi']?.answer).toMatch(/보안되지 않은 네트워크/)
    expect(added['move']?.answer).toMatch(/같은 QR을 여러 기기에 반복 설치할 수 없습니다/)
    expect(added['speed']?.answer).toMatch(/상품별 고지 내용을 확인해 주세요/)
    const payFail = ESIM_HELP_CATEGORIES.flatMap((c) => c.questions).find((q) => q.id === 'pay-fail')
    expect(payFail?.question).toBe('결제가 실패했어요')
    expect(payFail?.answer).toContain('카드사에서 결제를 승인하지 않았어요. 카드 앱에서 해외결제 허용(차단 해제)과 한도를 확인한 뒤 다시 시도하시거나, 다른 카드로 결제해 주세요.')
    expect(payFail?.answer).toContain('화면에 오류코드가 있으면 그 코드를 고객센터에 알려 주세요.')
    expect(payFail?.answer).not.toMatch(/유심사|usimsa/i)

    for (const item of Object.values(added)) {
      expect(item.answer).not.toMatch(/유심사|usimsa/i)
      expect(item.answer).not.toMatch(/마카오/)
    }
    const widget = readFileSync('components/bongsim/esim/EsimHelpChat.tsx', 'utf8')
    expect(widget).toContain('parts.expandLabel')
  })
})

import { buildAgentHandoffSummary } from '@/lib/esim-help-chat'

describe('esim help chat order handoff', () => {
  it('주문번호 입력칸 없이 내 주문을 읽고, 고객센터 요약엔 필요한 것만 담는다', () => {
    const widget = readFileSync('components/bongsim/esim/EsimHelpChat.tsx', 'utf8')
    expect(widget).not.toMatch(/orderNo|ESIM_HELP_ORDER_PROMPT/)
    expect(widget).toContain('/api/bongsim/mypage/orders')
    expect(widget).toContain('data-esim-help-orders')
    const text = buildAgentHandoffSummary({
      order: {
        order_number: 'BS-1',
        plan_name: '일본 3일',
        created_at: '2026-12-01T16:00:00Z',
        display_status: '결제완료',
        traveler_verification_iccid: '8982000000000000001',
      },
      email: 'a@b.co',
      inquiry: '설치·개통 > QR이 안 읽혀요',
    })
    expect(text).toContain('주문번호: BS-1')
    expect(text).toContain('결제일: 2026-12-02')
    expect(text).toContain('ICCID: 8982000000000000001')
    expect(text).toContain('이메일: a@b.co')
    expect(text).not.toMatch(/카드|paymentKey|비밀번호|token|LPA:/i)
  })

  it('비로그인·주문 미선택 안내와 고객센터·상담복사 상태를 구분한다', () => {
    const widget = readFileSync('components/bongsim/esim/EsimHelpChat.tsx', 'utf8')
    expect(widget).toContain("picked ? '주문 정보가 복사돼요' : '상담 내용이 복사돼요'")
    expect(widget).toContain('copiedAgent')
    expect(widget).toContain('copiedTranscript')
    expect(widget).toContain('setCopiedAgent')
    expect(widget).toContain('setCopiedTranscript')
    expect(widget).toContain("{copiedTranscript ? '복사함' : '상담 내용 복사'}")
    expect(widget).not.toMatch(/const \[copied, setCopied\]/)
  })
})
