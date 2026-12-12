/**
 * 해외 목록 나라 칸 이름 교정(사장님 2026-12-12 15:44 「터키·튀르키예, 묶음 이름, 브루나이 상품까지 이번에 같이 고쳐」).
 * - countryAlias: 저장 나라가 트리 나라의 다른 이름(예: 터키)이면 트리 나라 이름(튀르키예)으로 — 메가메뉴 머리글 튀르키예 묶음과 같은 칸.
 * - countryGroupName: 여러 나라 묶음 칸(트리 이름이 'A · B')에 저장된 나라가 이은 이름(중남미 · 카리브, 북유럽-발트, 북유럽 · 발트 발틱3국, africa-browse-countries)이면
 *   그 칸의 짧은 묶음 이름(중남미·북유럽·아프리카)으로. 한 나라 이름(예: 말레이시아)으로는 바꾸지 않는다.
 * - destinationName: 나라가 빈 상품의 목적지 칸이 일정 도시와 다른 말(호텔·'나이트' 등)을 이어 붙인 이름이면 일정 도시 이름만 남긴다.
 * 저장된 칸·트리·일정 도시만 본다(공급사 요청 0, 짐작 0).
 * REGRESSION-FREEZE[country-name-canonical-1212]
 */
import { OVERSEAS_LOCATION_TREE_CLEAN } from '@/lib/overseas-location-tree'
import { koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'

export const COUNTRY_NAME_ITEMS = ['countryAlias', 'countryGroupName', 'destinationName'] as const
export type CountryNameItem = (typeof COUNTRY_NAME_ITEMS)[number]

export type CountryNameInput = {
  country?: string | null
  countryKey?: string | null
  primaryDestination?: string | null
  destination?: string | null
  itineraryDays?: ReadonlyArray<{ city?: string | null }> | null
}

export type CountryNameFix = { item: CountryNameItem; data: Record<string, string>; evidence: string }

const t = (v: string | null | undefined) => String(v ?? '').trim()
const singleCountryNames = new Set(Object.values(PLACE_DICT_COUNTRIES))

function nodes() {
  return OVERSEAS_LOCATION_TREE_CLEAN.flatMap((g) => g.countries)
}

/**
 * 나라 이름 하나를 트리 나라 이름으로(예: 터키 → 튀르키예). 트리 나라의 다른 이름(aliases)과 정확히 같을 때만, 묶음 칸('A · B')은 바꾸지 않는다.
 * 7곳 공통 등록 경로(planParse2Geo)가 Product 나라·목적지 칸을 만들 때 쓴다 — 사장님 12/12 15:55 「파셔에서 가져올때 튀르키예로해야지」.
 */
export function canonicalCountryName(v: string): string
export function canonicalCountryName(v: string | null | undefined): string | null | undefined
export function canonicalCountryName(v: string | null | undefined): string | null | undefined {
  const raw = t(v)
  if (!raw) return v
  const node = nodes().find((c) => (c.aliases ?? []).includes(raw) && raw !== c.countryLabel && !/·/.test(c.countryLabel))
  return node ? node.countryLabel : v
}

/** 저장 나라 → 고칠 값. 고칠 것이 없으면 [] */
export function planCountryNameFixes(p: CountryNameInput): CountryNameFix[] {
  const out: CountryNameFix[] = []
  const raw = t(p.country)
  const key = t(p.countryKey)
  if (raw) {
    const alias = nodes().find((c) => (c.aliases ?? []).includes(raw) && raw !== c.countryLabel && !/·/.test(c.countryLabel) && (!key || key === c.countryKey))
    if (alias) {
      out.push({ item: 'countryAlias', data: { country: alias.countryLabel }, evidence: `country ${raw} = 트리 ${alias.countryKey} 의 다른 이름 → ${alias.countryLabel}` })
    } else if (key) {
      const node = nodes().find((c) => c.countryKey === key)
      const short = t(node?.aliases?.[0])
      const display = koreanCountryLabelFromBrowseSlug(raw) ?? raw
      if (node && /·/.test(node.countryLabel) && short && !/[·/\-]/.test(short) && !singleCountryNames.has(short) && display !== short && /[·\-]/.test(display)) {
        out.push({ item: 'countryGroupName', data: { country: short }, evidence: `country ${raw}(화면 ${display}) · countryKey ${key}(트리 ${node.countryLabel}) → 묶음 이름 ${short}` })
      }
    }
  }
  if (!raw) {
    const pd = t(p.primaryDestination)
    const tokens = pd.split('·').map((s) => s.trim()).filter(Boolean)
    if (tokens.length >= 2) {
      const cities = new Set(
        (p.itineraryDays ?? []).flatMap((d) => t(d.city).split(/\s+-\s+|·/).map((s) => s.trim())).filter(Boolean),
      )
      const keep = tokens.filter((x) => cities.has(x))
      if (keep.length > 0 && keep.length < tokens.length) {
        const v = keep.join(' · ')
        const data: Record<string, string> = { primaryDestination: v }
        if (t(p.destination) === pd) data.destination = v
        out.push({ item: 'destinationName', data, evidence: `primaryDestination ${pd} → 일정 도시만 ${v} (일정 도시 ${[...cities].join('/')})` })
      }
    }
  }
  return out
}
