/**
 * reg2 PR-1 — 기존 사진 판정 테스트 사례 재생 비교 도구(테스트 전용).
 * 기존 운영 판정은 ① evaluateAutoRegisterGate 사진 부분 ∪ ② evaluateRegistrationPhotos ∪ ③ heal 5단계 장소 검사였고,
 * reg2 judgeProductPhotos/judgePhoto/judgeCandidate 는 셋을 한 함수로 합친다. 같은 입력을 양쪽에 넣어 비교한다.
 * 운영 코드에서 import 하지 않는다(테스트 전용).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import { judgePhoto, judgeCandidate, judgeProductPhotos, reg2DestinationTerms, type PhotoMeta } from '@/lib/reg2/photo-standard'
import { mapLegacyReason } from '@/lib/reg2/reasons'
import { evaluateAutoRegisterGate } from '@/lib/register-auto-register-gate'
import { evaluateRegistrationPhotos } from '@/lib/register-photo-registration-gate'
import { autoHealRegisterProduct } from '@/lib/register-gate-v2-heal'
import { OFF_STANDARD_IMAGE_POLICY_FAILS } from '@/lib/photo-owner-standard-1211'

export type ReplayRecord = { fn: string; mod: string; test: string; args: unknown[]; out: any }
export type ReplayResult = { legacyOk: boolean; newOk: boolean; missing: string[]; extra: string[]; legacy: unknown; earlyReturn?: boolean }

export function revive(x: any): any {
  if (Array.isArray(x)) return x.map(revive)
  if (x && typeof x === 'object') {
    if (x.__usage) { const u = new PublicPhotoUsage(); for (const [k, owners] of x.__usage) for (const [pid, roles] of owners) for (const r of roles) u.add(pid, r, [k]); return u }
    if ('__buffer' in x) return Buffer.alloc(x.__buffer)
    if (x.__map) return new Map(revive(x.__map))
    if (x.__set) return new Set(revive(x.__set))
    const o: any = {}; for (const [k, v] of Object.entries(x)) o[k] = revive(v); return o
  }
  return x
}

const STATE = new Set(['photos_not_ready', 'heal_fix_unapplied', 'photo_review_pending'])
const PHOTO = (c: string) => { const m = mapLegacyReason(c); return m && String(m).startsWith('PHOTO_') ? m : null }
// 기존 운영 판정 = ① 자동 등록 판정 사진 부분 ∪ ② 등록 전 사진 판정 ∪ ③ heal 5단계 장소 검사. reg2 는 셋을 한 함수로.
export function legacyUnion(P: any, autoOut: any | null, regOut: any | null) {
  const auto = autoOut ?? evaluateAutoRegisterGate({ registrationStatus: 'pending', listingKind: null, productType: null, sportsThemeTag: null, departureCount: 1, futureDepartureCount: 1, itineraryDayCount: 1, hasBookablePrice: true, slug: P.slug ?? null, ...P } as any)
  const reg = regOut ?? evaluateRegistrationPhotos({ productId: P.id, destinationTerms: P.destinationTerms ?? reg2DestinationTerms(P), cover: P.bgImageUrl ? { url: P.bgImageUrl, externalId: P.bgImageExternalId ?? null, originalLink: P.bgImageSourceUrl ?? null, source: P.bgImageSource ?? null, placeLabel: P.bgImageRehostSearchLabel || P.bgImagePlaceName || null, isGenerated: P.bgImageIsGenerated ?? null } : null, schedule: P.schedule, usage: P.usage ?? new PublicPhotoUsage(), probes: P.probes ?? {} } as any)
  const fine = new Set<string>()
  for (const c of auto.reasons as string[]) if (!STATE.has(c) && PHOTO(c) && c !== 'day_photo_place_mismatch') fine.add(c)
  for (const b of reg.blocks) fine.add(b.reason)
  const rows = (() => { try { return JSON.parse(P.schedule ?? '[]') } catch { return [] } })()
  if (Array.isArray(rows) && rows.length) {
    const h = autoHealRegisterProduct({ title: P.title, destination: P.destination, primaryDestination: P.primaryDestination, schedule: P.schedule, bgImageUrl: P.bgImageUrl, bgImagePlaceName: P.bgImagePlaceName ?? null, bgImageCityName: P.bgImageCityName ?? null, country: P.country ?? P.countryKey ?? null, countryKey: P.countryKey ?? null, slug: P.slug ?? null, photoPool: [] } as never)
    for (const x of h.holds) if (x.reason === 'day_photo_place_mismatch') fine.add(/비어 있고/.test(x.detail) ? 'photo_needed' : 'day_photo_place_mismatch')
  }
  if ((auto.reasons as string[]).includes('photo_needed')) fine.add('photo_needed')
  return { fine, earlyReturn: (auto.reasons as string[]).includes('photos_not_ready') || (auto.reasons as string[]).includes('photo_needed') }
}
const ALIAS: Record<string, string[]> = { photo_over_bytes: ['cover_over_card_bytes', 'day_photo_over_detail_bytes'], photo_not_measured: ['cover_not_measured', 'day_photo_not_measured'], photo_low_res: ['photo_low_res', 'day_photo_low_res'], photo_in_product_duplicate: ['photo_in_product_duplicate', 'cover_day_duplicate'], cover_low_res: ['photo_low_res'] }
/**
 * 2026-12-11 ②③ (사장님 22:48 "게이트 기준 밖 검사 빼"): 운영 판정은 사장님 사진 기준 다섯 가지만 본다.
 * 해상도·용량·측정 실패 사유와, 해상도·측정 못 함·허용 출처 목록만으로 난 정책 실패는 운영 판정에서 빠졌으므로
 * 기록된 옛 출력과 reg2 출력 양쪽에서 같은 사유를 빼고 비교한다(그 밖의 사유는 그대로 — 느슨해짐 0 비교는 유지).
 */
export const OFF_STANDARD_LEGACY_REASONS = new Set<string>([
  'cover_not_measured', 'cover_over_card_bytes', 'day_photo_not_measured', 'day_photo_over_detail_bytes', 'day_photo_low_res',
  'photo_not_measured', 'photo_over_bytes', 'photo_low_res', 'cover_low_res',
])
const OFF_POLICY = OFF_STANDARD_IMAGE_POLICY_FAILS as ReadonlySet<string>
/** 2026-12-11 ③: 후보 거르기(evaluateAutofillCandidate)에서 빠진 사장님 기준 밖 사유 */
export const OFF_STANDARD_CANDIDATE_REASONS = new Set<string>(['low_res', 'portrait_orientation', 'missing_attribution'])
function policyDetailsAllOff(detail: readonly string[], prefix: RegExp): boolean {
  const codes = detail.filter((d) => prefix.test(d)).map((d) => d.replace(prefix, '')).filter((c) => /^(L\d|T\d)-/.test(c))
  return codes.length > 0 && codes.every((c) => OFF_POLICY.has(c))
}
/** 기록된 옛 출력에서 사장님 기준 밖 사유를 뺀 모양(운영 판정이 지금 내야 하는 것) */
export function ownerStandardLegacyOut(fn: string, out: any): any {
  if (!out || typeof out !== 'object') return out
  if (fn === 'evaluateAutoRegisterGate') {
    const detail: string[] = Array.isArray(out.detail) ? out.detail : []
    const reasons = (out.reasons as string[]).filter((c) => {
      if (OFF_STANDARD_LEGACY_REASONS.has(c)) return false
      if (c === 'cover_policy_failed' && policyDetailsAllOff(detail, /^cover:/)) return false
      if (c === 'day_photo_policy_failed' && policyDetailsAllOff(detail, /^day[^:]*:/)) return false
      return true
    })
    return { ...out, ok: reasons.length === 0, reasons }
  }
  if (fn === 'evaluateRegistrationPhotos') {
    const blocks = (out.blocks as any[]).filter((b) => !OFF_STANDARD_LEGACY_REASONS.has(b.reason))
    return { ...out, ok: blocks.length === 0, blocks }
  }
  return out
}
export function compareProduct(P: any, autoOut: any | null, regOut: any | null) {
  const L = legacyUnion(P, autoOut, regOut)
  const nj = judgeProductPhotos({ id: P.id, title: P.title ?? null, destination: P.destination ?? null, primaryDestination: P.primaryDestination ?? null, schedule: P.schedule ?? null, countryKey: P.countryKey ?? null, country: P.country ?? null,
    bgImageUrl: P.bgImageUrl ?? null, bgImageSource: P.bgImageSource ?? null, bgImageIsGenerated: P.bgImageIsGenerated ?? null, bgImageSourceUrl: P.bgImageSourceUrl ?? null, bgImageExternalId: P.bgImageExternalId ?? null, bgImageRehostSearchLabel: P.bgImageRehostSearchLabel ?? null,
    bgImagePlaceName: P.bgImagePlaceName ?? null, bgImageCityName: P.bgImageCityName ?? null, probes: P.probes ?? {}, legacyHealExtras: { slug: P.slug ?? null }, ...(P.destinationTerms ? { destinationTerms: P.destinationTerms } : {}) })
  // 2026-12-11 ②③: reg2 쪽도 사장님 기준 밖 사유(해상도·용량·측정 실패, 정책 실패 중 T1-RES·T1-RES-UNKNOWN·L2-OTHER-SOURCE)는 빼고 본다
  // (reg2 는 운영에 연결돼 있지 않음 — 비교 기준만 운영 판정과 맞춤)
  const ownerFail = (f: any) => !OFF_STANDARD_LEGACY_REASONS.has(f.legacy) && !(/policy_failed$/.test(f.legacy) && OFF_POLICY.has(String(f.detail ?? '').replace(/^[^:]*:/, '')))
  const allFails: any[] = [...nj.slots.flatMap((s: any) => (s.judgement.ok ? [] : s.judgement.fails)), ...nj.productFails]
  const N = new Set<string>([...allFails.filter(ownerFail).map((f: any) => f.legacy), ...(nj.missing.length ? ['photo_needed'] : [])])
  const newOk = N.size === 0
  const missing = [...L.fine].filter((c) => !N.has(c) && !(ALIAS[c] ?? []).some((a) => N.has(a)))
  const extra = [...N].filter((c) => !L.fine.has(c) && !Object.entries(ALIAS).some(([k, v]) => L.fine.has(k) && v.includes(c)))
  return { legacyOk: L.fine.size === 0, newOk, missing, extra, legacy: [...L.fine], earlyReturn: L.earlyReturn, newSlots: nj.slots.filter((s: any) => !s.judgement.ok).map((s: any) => `${s.kind}${s.day ?? ''}:` + s.judgement.fails.map((f: any) => f.legacy + (f.legacy.match(/other_place|person_photo|irrelevant_subject|not_photo/) ? `(${f.detail.slice(0, 70)})` : '')).join('+')) }
}
/** 기록 1건을 기존(①∪②∪③)·reg2 양쪽으로 돌린 결과 */
export function replayRecord(r: ReplayRecord): ReplayResult {
  const a = revive(r.args), o = r.out
  let res: any
    if (r.fn === 'evaluateRegistrationPhotos') {
      const inp = a[0]
      const P = { id: inp.productId, title: null, destination: inp.destinationTerms?.[0] ?? null, primaryDestination: null, destinationTerms: inp.destinationTerms, schedule: inp.schedule,
        bgImageUrl: inp.cover?.url ?? null, bgImageSource: inp.cover?.source ?? null, bgImageSourceUrl: inp.cover?.originalLink ?? null, bgImageExternalId: inp.cover?.externalId ?? null,
        bgImagePlaceName: inp.cover?.placeLabel ?? null, bgImageRehostSearchLabel: inp.cover?.placeLabel ?? null, bgImageIsGenerated: inp.cover?.isGenerated ?? null, probes: inp.probes, usage: inp.usage }
      res = compareProduct(P, null, ownerStandardLegacyOut(r.fn, o))
    } else if (r.fn === 'evaluateAutofillCandidate') {
      const j = judgeCandidate(a[0])
      // 2026-12-11 ③: 후보 거르기도 사장님 기준만 — 해상도·세로·id/작가 기록 없음은 기록된 옛 출력과 reg2 양쪽에서 빼고 비교
      const oReasons = (o.reasons as string[]).filter((x) => !OFF_STANDARD_CANDIDATE_REASONS.has(x))
      const jFails = j.ok ? [] : j.fails.filter((f: any) => !OFF_STANDARD_CANDIDATE_REASONS.has(f.legacy))
      const jReasons = [...j.legacyReasons].filter((x: string) => !OFF_STANDARD_CANDIDATE_REASONS.has(x))
      const same = JSON.stringify([...jReasons].sort()) === JSON.stringify([...oReasons].sort())
      const extra = [...new Set<string>(jFails.filter((f: any) => !oReasons.includes(f.legacy)).map((f: any) => f.legacy))]
      res = { legacyOk: oReasons.length === 0, newOk: jFails.length === 0, missing: same ? [] : ['reasons differ'], extra, legacy: oReasons }
    } else if (r.fn === 'evaluateStoredPhotoSize') {
      const { kind, bytes, width } = a[0]
      const m: PhotoMeta = { kind, day: kind === 'cover' ? null : 1, url: 'https://x/p.jpg', bytes: bytes ?? null, width: width ?? null, source: 'Pixabay', originalLink: 'https://pixabay.com/photos/x-1/', locked: false }
      const j = judgePhoto(m, { productId: 'p', title: null, destination: null, primaryDestination: null, schedule: null, rows: [] })
      const map: Record<string, string[]> = { not_measured: ['cover_not_measured', 'day_photo_not_measured'], low_res: ['photo_low_res', 'day_photo_low_res'], over_bytes: ['cover_over_card_bytes', 'day_photo_over_detail_bytes'] }
      const leg = j.ok ? [] : j.fails.map((f: any) => f.legacy)
      const missing = (o as string[]).filter((x) => !map[x].some((y) => leg.includes(y)))
      const sizeNew = leg.filter((x: string) => Object.values(map).flat().includes(x))
      const extra = sizeNew.filter((x: string) => !(o as string[]).some((k) => map[k].includes(x)))
      res = { legacyOk: (o as string[]).length === 0, newOk: sizeNew.length === 0, missing, extra, legacy: o }
    } else if (r.fn === 'checkDayPhotoPolicy') {
      // 단위 입력(상품 맥락 없음) → 그 사진 한 장만 든 1일 상품으로 만들어 기존 ①∪②∪③ 과 reg2 를 같은 입력으로 비교
      const q = a[0]
      const url = q.url ?? 'https://x/p.jpg'
      const row = { day: 1, title: '1일차', routeText: '', imageUrl: url, imageManualSelected: q.manual === true, imageSource: { cityMatch: 'meta', source: q.source ?? null, originalLink: q.originalLink ?? null, photographer: q.photographer ?? null, license: q.license ?? null, isGenerated: q.isGenerated ?? null, prompt: q.prompt ?? null } }
      const P = { id: 'p', title: null, destination: null, primaryDestination: null, schedule: JSON.stringify([row]), bgImageUrl: null, probes: { [url]: { bytes: q.bytes ?? null, width: q.width ?? null } } }
      res = { ...compareProduct(P, null, null), policyLegacy: o.reasons }
    } else if (r.fn === 'evaluateAutoRegisterGate') {
      const P = { id: 'p', ...a[0] }
      res = compareProduct(P, ownerStandardLegacyOut(r.fn, o), null)
    }
  if (!res) throw new Error('unsupported fn ' + r.fn)
  res.extra = [...res.extra].sort()
  return res
}

/** 기존을 다시 돌린 출력(기록 충실도 확인용) */
export function rerunLegacy(r: ReplayRecord): unknown {
  const a = revive(r.args)
  switch (r.fn) {
    case 'evaluateRegistrationPhotos': return evaluateRegistrationPhotos(a[0])
    case 'evaluateAutoRegisterGate': return evaluateAutoRegisterGate(a[0])
    default: return undefined
  }
}

/**
 * 기록 충실도 비교용. lib/register-auto-register-gate.test.ts 는 register-pre-photo-verify 를 vi.mock 으로 바꿔
 * 사진 외(키워드) 사유만 달라지므로, 자동 등록 판정은 사진 사유(10종 PHOTO_*)만 비교한다.
 */
export function legacyPhotoPart(fn: string, out: any): unknown {
  if (fn === 'evaluateAutoRegisterGate') return (out.reasons as string[]).filter((c) => PHOTO(c) || STATE.has(c)).sort()
  return out
}
