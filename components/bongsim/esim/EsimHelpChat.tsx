'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ESIM_AGENT_CHAT_LABEL,
  ESIM_AGENT_CHAT_URL,
  ESIM_HELP_NO_ORDERS,
  ESIM_HELP_LOGIN_PROMPT,
  ESIM_HELP_LOGIN_URL,
  ESIM_HELP_MY_ORDERS_URL,
  ESIM_HELP_PICK_ORDER,
  ESIM_HELP_PASTE_NOTICE,
  buildAgentHandoffSummary,
  helpOrderDate,
  helpOrderStatusLine,
  helpOrderTitle,
  type HelpOrder,
  ESIM_HELP_CHAT_CONTEXT_ID,
  ESIM_HELP_CONTACT_CATEGORY,
  ESIM_HELP_GREETING,
  esimHelpCategoriesForContext,
  esimHelpCategory,
  esimHelpTranscript,
  splitHelpQuestion,
  type ChatMood,
  type EsimHelpChatContext,
} from '@/lib/esim-help-chat'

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

function readHelpChatContext(): EsimHelpChatContext {
  if (typeof document === 'undefined') return {}
  const el = document.getElementById(ESIM_HELP_CHAT_CONTEXT_ID)
  if (!el?.textContent) return {}
  try {
    return JSON.parse(el.textContent) as EsimHelpChatContext
  } catch {
    return {}
  }
}

export default function EsimHelpChat() {
  const [open, setOpen] = useState(false)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [questionId, setQuestionId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [orders, setOrders] = useState<HelpOrder[] | null>(null)
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null)
  const [email, setEmail] = useState('')
  const emailRef = useRef('')
  const [pickedNo, setPickedNo] = useState<string | null>(null)
  const [copiedAgent, setCopiedAgent] = useState(false)
  const [copiedTranscript, setCopiedTranscript] = useState(false)
  const [chatContext, setChatContext] = useState<EsimHelpChatContext>({})
  useEffect(() => {
    setChatContext(readHelpChatContext())
  }, [])
  const categories = esimHelpCategoriesForContext(chatContext)
  const category = categoryId ? esimHelpCategory(categoryId, chatContext) : null
  const isContact = categoryId === ESIM_HELP_CONTACT_CATEGORY.id
  const question = category && questionId ? category.questions.find((item) => item.id === questionId) ?? null : null
  const parts = question ? splitHelpQuestion(question) : null
  const picked = orders ? orders.find((o) => o.order_number === pickedNo) ?? (orders.length === 1 ? orders[0] : null) : null
  const orderLine = picked && isContact ? helpOrderStatusLine(picked) : null
  const mood: ChatMood = orderLine ? 'sorry' : question ? 'help' : isContact ? 'think' : 'hello'
  const inquiry = [category?.label, question?.question].filter(Boolean).join(' > ')
  const summary = buildAgentHandoffSummary({ order: picked, email: email || emailRef.current, inquiry })
  const transcript = esimHelpTranscript(
    [category?.label, question?.question, question?.preview, question?.answer, picked ? summary : null].filter((item): item is string => Boolean(item)),
  )

  function goHome() {
    setCategoryId(null)
    setQuestionId(null)
    setExpanded(false)
  }

  function goCategory(id: string) {
    setCategoryId(id)
    setQuestionId(null)
    setExpanded(false)
  }

  useEffect(() => {
    if (!open || loggedIn !== null) return
    let alive = true
    void (async () => {
      try {
        const res = await fetch('/api/bongsim/mypage/orders', { cache: 'no-store' })
        if (!alive) return
        if (res.status === 401) {
          setLoggedIn(false)
          return
        }
        const body = (await res.json().catch(() => null)) as { orders?: HelpOrder[] } | null
        setOrders(body?.orders ?? [])
        setLoggedIn(true)
        const sess = (await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => null)) as {
          user?: { email?: string | null }
        } | null
        const em = sess?.user?.email?.trim() ?? ''; if (alive) { emailRef.current = em; setEmail(em) }
      } catch {
        if (alive) setLoggedIn(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [open, loggedIn])

  async function openAgentChat() {
    let handoffEmail = email || emailRef.current
    if (!handoffEmail) {
      const sess = (await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => null)) as {
        user?: { email?: string | null }
      } | null
      handoffEmail = sess?.user?.email?.trim() ?? ''
      emailRef.current = handoffEmail
      if (handoffEmail) setEmail(handoffEmail)
    }
    const handoff = buildAgentHandoffSummary({ order: picked, email: handoffEmail, inquiry })
    window.open(ESIM_AGENT_CHAT_URL, '_blank', 'noopener,noreferrer')
    try {
      await navigator.clipboard.writeText(handoff)
      setCopiedAgent(true)
    } catch {
      setCopiedAgent(false)
    }
  }

  async function copyTranscript() {
    try {
      await navigator.clipboard.writeText(transcript)
      setCopiedTranscript(true)
    } catch {
      setCopiedTranscript(false)
    }
  }

  return (
    <div className="pointer-events-none fixed bottom-[5rem] right-3 z-50 flex flex-col items-end gap-2 lg:bottom-4 lg:right-4">
      {open ? (
        <section
          className="pointer-events-auto flex max-h-[min(62vh,420px)] w-[min(100vw-1.5rem,20rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          aria-label="봉실장"
          data-esim-help-panel
        >
          <header className="flex items-center gap-1.5 border-b border-slate-100 px-2.5 py-1.5">
            <img src="/images/bongtour-logo.webp" alt="봉투어" className="h-5 w-auto" />
            <Face mood={mood} className="h-7 w-7" />
            <p className="flex-1 text-[13px] font-bold text-slate-900">봉실장</p>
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
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2 text-[13px] leading-snug text-slate-800">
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
                  {[...categories, ESIM_HELP_CONTACT_CATEGORY].map((item) => (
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
                <p className="ml-auto w-fit max-w-[85%] rounded-xl bg-[#2f8fc7] px-2.5 py-1.5 text-[12px] text-white">{question.question}</p>
                <div className="rounded-xl bg-sky-50 px-2.5 py-1.5">
                  <p className="whitespace-pre-line">{parts.short}</p>
                  {parts.rest && expanded ? <p className="mt-2 whitespace-pre-line">{parts.rest}</p> : null}
                  {parts.rest ? (
                    <button
                      type="button"
                      className="mt-1 text-xs font-semibold text-[#2f8fc7]"
                      onClick={() => setExpanded((value) => !value)}
                      aria-expanded={expanded}
                    >
                      {expanded ? '접기' : parts.expandLabel || '더 보기'}
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
            {isContact ? (
              <div className="space-y-2" data-esim-help-orders>
                {loggedIn === false ? (
                  <>
                    <p className="rounded-xl bg-sky-50 px-3 py-2">{ESIM_HELP_LOGIN_PROMPT}</p>
                    <a href={ESIM_HELP_LOGIN_URL} className="block rounded-lg bg-slate-900 py-2 text-center text-sm font-semibold text-white">
                      로그인하고 내 주문 보기
                    </a>
                  </>
                ) : null}
                {loggedIn && orders && orders.length === 0 ? <p className="rounded-xl bg-sky-50 px-3 py-2">{ESIM_HELP_NO_ORDERS}</p> : null}
                {loggedIn && orders && orders.length > 1 && !picked ? (
                  <>
                    <p className="rounded-xl bg-sky-50 px-3 py-2">{ESIM_HELP_PICK_ORDER}</p>
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {orders.slice(0, 5).map((o) => (
                        <li key={o.order_number}>
                          <button type="button" className="w-full px-3 py-2 text-left text-sm" onClick={() => setPickedNo(o.order_number ?? null)}>
                            {helpOrderTitle(o)}
                            <span className="block text-xs text-slate-500">{helpOrderDate(o.created_at)} · {o.display_status}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                {picked ? (
                  <div className="rounded-xl bg-sky-50 px-3 py-2">
                    <p className="font-semibold">{helpOrderTitle(picked)}</p>
                    <p className="whitespace-pre-line">{orderLine}</p>
                    <a href={ESIM_HELP_MY_ORDERS_URL} className="mt-1 inline-block text-xs font-semibold text-[#2f8fc7]">내 eSIM 열기 ›</a>
                    {orders && orders.length > 1 ? (
                      <button type="button" className="ml-3 text-xs font-semibold text-[#2f8fc7]" onClick={() => setPickedNo(null)}>다른 주문 고르기</button>
                    ) : null}
                  </div>
                ) : null}
                <p className="text-xs text-slate-500">아래 {ESIM_AGENT_CHAT_LABEL}를 누르면 {picked ? '주문 정보가 복사돼요' : '상담 내용이 복사돼요'}. 상담창에 붙여넣어 주세요.</p>
              </div>
            ) : null}
            {copiedAgent || copiedTranscript ? <p className="text-xs font-semibold text-[#2f8fc7]">{ESIM_HELP_PASTE_NOTICE}</p> : null}
          </div>
          <footer className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-2 py-1.5">
            <button type="button" className="inline-flex h-8 flex-1 items-center justify-center rounded-md bg-[#2f8fc7] px-2 text-[11px] font-semibold text-white" onClick={() => void openAgentChat()}>
              {ESIM_AGENT_CHAT_LABEL}
            </button>
            <button
              type="button"
              className="inline-flex h-8 flex-1 items-center justify-center rounded-md bg-[#f2c94c] px-2 text-[11px] font-semibold text-slate-900"
              onClick={() => void copyTranscript()}
            >
              {copiedTranscript ? '복사함' : '상담 내용 복사'}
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
