'use client'

import { useState } from 'react'
import {
  ESIM_AGENT_CHAT_LABEL,
  ESIM_AGENT_CHAT_URL,
  ESIM_HELP_NO_ISSUE,
  ESIM_HELP_NO_ORDERS,
  ESIM_HELP_ORDER_PROMPT,
  ESIM_HELP_QR_READY,
  ESIM_HELP_CATEGORIES,
  ESIM_HELP_CONTACT_CATEGORY,
  ESIM_HELP_GREETING,
  esimHelpCategory,
  esimHelpTranscript,
  splitHelpAnswer,
  type ChatMood,
} from '@/lib/esim-help-chat'

type OrderHit = {
  order_number?: string
  display_status?: string
  can_show_qr?: boolean
}

function Face({ mood, className = 'h-9 w-9' }: { mood: ChatMood; className?: string }) {
  const mouth =
    mood === 'sorry' ? 'M8 16 q4 0 8-3' : mood === 'think' ? 'M9 16 h6' : 'M8 15 q4 4 8 0'
  return (
    <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden>
      <circle cx="16" cy="16" r="15" fill="#F2C94C" />
      <path d="M4 14c2-6 6-8 8-4" fill="#58B7E8" />
      <rect x="14" y="3" width="2" height="5" rx="1" fill="#E2B93A" />
      <rect x="18" y="3" width="2" height="5" rx="1" fill="#E2B93A" />
      <circle cx="12" cy="14" r="1.4" fill="#0F172A" />
      <circle cx="20" cy="14" r="1.4" fill="#0F172A" />
      <path d={mouth} fill="none" stroke="#0F172A" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M6 20h8l-2 4H8z" fill="#58B7E8" />
    </svg>
  )
}

export default function EsimHelpChat() {
  const [open, setOpen] = useState(false)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [questionId, setQuestionId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [orderNo, setOrderNo] = useState('')
  const [orderLine, setOrderLine] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const category = categoryId ? esimHelpCategory(categoryId) : null
  const isContact = categoryId === ESIM_HELP_CONTACT_CATEGORY.id
  const question = category && questionId ? category.questions.find((item) => item.id === questionId) ?? null : null
  const parts = question ? splitHelpAnswer(question.answer) : null
  const mood: ChatMood = orderLine ? 'sorry' : question ? 'help' : isContact || orderNo ? 'think' : 'hello'
  const transcript = esimHelpTranscript(
    [category?.label, question?.question, question?.answer, orderLine].filter((item): item is string => Boolean(item)),
  )

  function goHome() {
    setCategoryId(null)
    setQuestionId(null)
    setExpanded(false)
    setOrderLine(null)
  }

  function goCategory(id: string) {
    setCategoryId(id)
    setQuestionId(null)
    setExpanded(false)
    setOrderLine(null)
  }

  async function lookupOrder() {
    const needle = orderNo.trim()
    if (!needle) return
    const res = await fetch('/api/bongsim/mypage/orders', { cache: 'no-store' })
    if (res.status === 401) {
      setOrderLine(ESIM_HELP_NO_ORDERS)
      return
    }
    const body = (await res.json().catch(() => null)) as { orders?: OrderHit[] } | null
    const orders = body?.orders ?? []
    if (orders.length === 0) {
      setOrderLine(ESIM_HELP_NO_ORDERS)
      return
    }
    const hit = orders.find((order) => String(order.order_number ?? '').trim() === needle)
    if (!hit) {
      setOrderLine(ESIM_HELP_NO_ORDERS)
      return
    }
    setOrderLine([hit.display_status, hit.can_show_qr ? ESIM_HELP_QR_READY : ESIM_HELP_NO_ISSUE].filter(Boolean).join('\n'))
  }

  async function copyTranscript() {
    try {
      await navigator.clipboard.writeText(transcript)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="pointer-events-none fixed bottom-[5rem] right-3 z-50 flex flex-col items-end gap-2 lg:bottom-4 lg:right-4">
      {open ? (
        <section
          className="pointer-events-auto flex max-h-[min(70vh,560px)] w-[min(100vw-2rem,22rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          aria-label="봉실장"
        >
          <header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            <img src="/images/bongtour-logo.webp" alt="봉투어" className="h-6 w-auto" />
            <Face mood={mood} />
            <p className="flex-1 text-sm font-bold text-slate-900">봉실장</p>
            <button
              type="button"
              className="rounded-full p-1 text-slate-500 hover:bg-slate-100"
              onClick={() => setOpen(false)}
              aria-label="상담 닫기"
            >
              <svg viewBox="0 0 20 20" className="h-5 w-5" aria-hidden>
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3 text-sm leading-relaxed text-slate-800">
            {categoryId ? (
              <button
                type="button"
                className="text-xs font-semibold text-[#2f8fc7]"
                onClick={() => (question ? goCategory(categoryId) : goHome())}
              >
                {question ? `‹ ${category?.label ?? ''}` : '‹ 처음으로'}
              </button>
            ) : null}
            {!categoryId ? (
              <>
                <p className="rounded-xl bg-sky-50 px-3 py-2">{ESIM_HELP_GREETING}</p>
                <div className="grid grid-cols-2 gap-2" data-esim-help-categories>
                  {[...ESIM_HELP_CATEGORIES, ESIM_HELP_CONTACT_CATEGORY].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-semibold text-slate-800 hover:border-[#2f8fc7]"
                      onClick={() => goCategory(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            {category && !question ? (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {category.questions.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-slate-800"
                      onClick={() => {
                        setQuestionId(item.id)
                        setExpanded(false)
                      }}
                    >
                      <span>{item.question}</span>
                      <span className="text-slate-400" aria-hidden>›</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {question && parts ? (
              <>
                <p className="ml-auto w-fit max-w-[85%] rounded-xl bg-[#2f8fc7] px-3 py-2 text-white">{question.question}</p>
                <div className="rounded-xl bg-sky-50 px-3 py-2">
                  <p>{parts.short}</p>
                  {parts.rest && expanded ? <p className="mt-2 whitespace-pre-line">{parts.rest}</p> : null}
                  {parts.rest ? (
                    <button
                      type="button"
                      className="mt-1 text-xs font-semibold text-[#2f8fc7]"
                      onClick={() => setExpanded((value) => !value)}
                      aria-expanded={expanded}
                    >
                      {expanded ? '접기' : '더 보기'}
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
            {isContact ? <p className="rounded-xl bg-sky-50 px-3 py-2">주문번호로 발급 상태를 확인하거나, 아래 {ESIM_AGENT_CHAT_LABEL}로 문의해 주세요.</p> : null}
            {orderLine ? <p className="whitespace-pre-line rounded-xl bg-sky-50 px-3 py-2">{orderLine}</p> : null}
            <label className="block text-xs text-slate-500">
              {ESIM_HELP_ORDER_PROMPT}
              <span className="mt-1 flex gap-2">
                <input
                  value={orderNo}
                  onChange={(event) => setOrderNo(event.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1 text-sm"
                  inputMode="text"
                  autoComplete="off"
                />
                <button type="button" className="rounded-lg bg-slate-900 px-2 py-1 text-xs font-semibold text-white" onClick={() => void lookupOrder()}>
                  조회
                </button>
              </span>
            </label>
          </div>
          <footer className="grid grid-cols-2 gap-2 border-t border-slate-100 p-3">
            <a
              href={ESIM_AGENT_CHAT_URL}
              className="rounded-lg bg-[#2f8fc7] py-2 text-center text-sm font-semibold text-white"
            >
              {ESIM_AGENT_CHAT_LABEL}
            </a>
            <button
              type="button"
              className="rounded-lg bg-[#f2c94c] py-2 text-sm font-semibold text-slate-900"
              onClick={() => void copyTranscript()}
            >
              {copied ? '복사함' : '상담 내용 복사'}
            </button>
          </footer>
        </section>
      ) : null}
      {/* REGRESSION-FREEZE[esim-help-chat-visible-1122]: 입구는 오른쪽 아래 작은 동그란 봉실장 얼굴 아이콘만 보이고(채널톡·카카오 상담 방식), 누르면 대화창이 열린다. 390에서는 하단 고정 막대 바로 위(bottom-[5rem], 12/03 본문 가림 줄임)에 둔다 — manifest */}
      <button
        type="button"
        data-esim-help-entry
        className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#2f8fc7] bg-white shadow-lg transition active:scale-95"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? '봉실장 상담 닫기' : 'eSIM 도움이 필요하세요? 봉실장 상담 열기'}
        title="eSIM 도움이 필요하세요?"
      >
        {open ? (
          <svg viewBox="0 0 20 20" className="h-6 w-6 text-slate-700" aria-hidden>
            <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : (
          <Face mood="hello" className="h-11 w-11" />
        )}
      </button>
    </div>
  )
}
