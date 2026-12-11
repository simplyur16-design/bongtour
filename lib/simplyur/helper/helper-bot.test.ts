import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import {
  HELPER_FAQ_IDS,
  HELPER_LOCALES,
  HELPER_MODEL,
  HELPER_RATE,
  answerHelperQuestion,
  buildHelperPrompt,
  containsForbidden,
  retrieveFaq,
  validateHelperOutput,
} from './helper-bot'

const root = path.resolve(__dirname, '../../..')
const serverFaq = readFileSync(path.join(root, 'lib/simplyur/helper/esim-faq.json'), 'utf8')
const appFaq = readFileSync(path.join(root, 'apps/simplyur-mobile/src/helper/esim-faq.json'), 'utf8')

describe('helper FAQ data', () => {
  it('server and app use the same reviewed FAQ copy', () => {
    expect(appFaq).toBe(serverFaq)
  })
  it('has 16 items with all 8 languages and no internal notes', () => {
    const doc = JSON.parse(serverFaq)
    expect(doc.internal).toBeUndefined()
    expect(doc.intents).toHaveLength(16)
    for (const it of doc.intents) for (const l of HELPER_LOCALES) expect(it.text[l]?.intro, `${it.id} ${l}`).toBeTruthy()
    expect(serverFaq).not.toMatch(/유심사|usimsa|초안|가칭/i)
  })
})

describe('retrieveFaq', () => {
  it('finds hotspot / refund / install items in several languages', () => {
    expect(retrieveFaq('Can I use hotspot?', 'en')).toContain('hotspot')
    expect(retrieveFaq('返金はできますか', 'ja')).toContain('refund')
    expect(retrieveFaq('Comment installer sur iPhone ?', 'fr')).toContain('install_iphone')
    expect(retrieveFaq('¿Puedo pedir un reembolso?', 'es')).toContain('refund')
  })
  it('returns at most 3 ids and nothing for empty or unrelated text', () => {
    expect(retrieveFaq('iphone data roaming not working', 'en').length).toBeLessThanOrEqual(3)
    expect(retrieveFaq('   ', 'en')).toEqual([])
    expect(retrieveFaq('zzzz qqqq', 'en')).toEqual([])
  })
})

describe('validateHelperOutput', () => {
  const ok = (o: unknown) => JSON.stringify(o)
  it('accepts an answer citing a provided id', () => {
    const r = validateHelperOutput(ok({ faq_ids: ['refund'], answer: 'Unused: full refund.', resolved_confidence: 'high' }), ['refund'], 'en')
    expect(r).toEqual({ ok: true, faqIds: ['refund'], answer: 'Unused: full refund.' })
  })
  it('drops no id / unknown id / unsure / NO_MATCH / bad JSON', () => {
    expect(validateHelperOutput(ok({ faq_ids: [], answer: 'x', resolved_confidence: 'high' }), ['refund'], 'en').ok).toBe(false)
    expect(validateHelperOutput(ok({ faq_ids: ['topup'], answer: 'x', resolved_confidence: 'high' }), ['refund'], 'en').ok).toBe(false)
    expect(validateHelperOutput(ok({ faq_ids: ['refund'], answer: 'x', resolved_confidence: 'low' }), ['refund'], 'en').ok).toBe(false)
    expect(validateHelperOutput(ok({ faq_ids: ['refund'], answer: 'NO_MATCH', resolved_confidence: 'high' }), ['refund'], 'en').ok).toBe(false)
    expect(validateHelperOutput('not json', ['refund'], 'en').ok).toBe(false)
  })
  it('drops supplier names, URLs and phone numbers', () => {
    for (const bad of ['유심사에 문의하세요', 'Ask usimsa', 'see https://example.com', 'go to www.test.net', 'call +82 2 1234 5678']) {
      expect(containsForbidden(bad)).toBe(true)
      expect(validateHelperOutput(ok({ faq_ids: ['refund'], answer: bad, resolved_confidence: 'high' }), ['refund'], 'en').ok).toBe(false)
    }
  })
  it('keeps the fixed hotspot wording', () => {
    const r = validateHelperOutput(ok({ faq_ids: ['hotspot'], answer: 'Turn on Personal Hotspot.', resolved_confidence: 'high' }), ['hotspot'], 'en')
    expect(r.ok && r.answer.startsWith('Hotspot works (may be limited by carrier policy)')).toBe(true)
  })
})

describe('answerHelperQuestion (Gemini mocked)', () => {
  it('sends only the matched FAQ items in the user language, never internal notes', async () => {
    const gen = vi.fn(async (_sys: string, prompt: string) => {
      const p = JSON.parse(prompt)
      expect(p.faq_items.length).toBeGreaterThan(0)
      expect(p.faq_items.length).toBeLessThanOrEqual(3)
      expect(prompt).not.toMatch(/internal|초안|가칭|정대리/)
      return JSON.stringify({ faq_ids: [p.faq_items[0].id], answer: p.faq_items[0].intro, resolved_confidence: 'high' })
    })
    const r = await answerHelperQuestion({ question: 'Remboursement possible ?', locale: 'fr' }, gen)
    expect(gen).toHaveBeenCalledTimes(1)
    expect(r.ok).toBe(true)
  })
  it('falls back without calling Gemini when nothing matches or the question is too long', async () => {
    const gen = vi.fn(async () => '{}')
    expect(await answerHelperQuestion({ question: 'zzzz qqqq', locale: 'en' }, gen)).toEqual({ ok: false, code: 'no_match' })
    expect(await answerHelperQuestion({ question: 'a'.repeat(301), locale: 'en' }, gen)).toEqual({ ok: false, code: 'invalid' })
    expect(gen).not.toHaveBeenCalled()
  })
  it('turns Gemini errors (429 etc.) into the fallback', async () => {
    const r = await answerHelperQuestion({ question: 'hotspot', locale: 'en' }, async () => {
      throw new Error('429 Too Many Requests')
    })
    expect(r).toEqual({ ok: false, code: 'unavailable' })
  })
  it('prompt contains only provided ids', () => {
    const p = JSON.parse(buildHelperPrompt('q', 'es', ['refund', 'order']))
    expect(p.faq_items.map((i: { id: string }) => i.id)).toEqual(['refund', 'order'])
    expect(HELPER_FAQ_IDS).toContain('refund')
  })
  it('model and limits follow the approved design', () => {
    expect(HELPER_MODEL).toBe('gemini-3.1-flash-lite')
    expect(HELPER_RATE).toMatchObject({ shortMax: 10, shortWindowMs: 600_000, dayMax: 30 })
  })
})
