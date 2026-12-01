/**
 * 해외 등록대기 인입 — 국내여행 상품 차단 SSOT.
 * REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: 국내 패키지·골프·당일 수집 금지 — manifest
 */

/** 해외 목적·항공사 증거가 있으면 국내로 보지 않음 (제주항공 보홀, 부산출발 괌). */
// REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: 대청도≠중국 청도 — manifest
const OVERSEAS_EVIDENCE_RE =
  /괌|보홀|사이판|팔라우|세부|보라카이|방콕|푸켓|치앙마이|나트랑|달랏|다낭|하노이|호치민|푸꾸옥|대만|타이페이|홍콩|마카오|오사카|도쿄|후쿠오카|오키나와|삿포로|홋카이도|교토|고베|아와지|시모노세키|중국|베이징|상해|(?<![가-힣])청도(?![가-힣])|장가계|계림|양삭|리장|쿤밍|연태|(?<![가-힣])위해(?![가-힣])|백두|몽골|베트남|태국|필리핀|인도네시아|발리|싱가포르|말레이|코타키나발루|유럽|스페인|포르투갈|이탈리아|프랑스|독일|스위스|그리스|튀르키|터키|이집트|두바이|호주|뉴질랜드|하와이|미국|캐나다|중남미|칸쿤|아프리카|사파리|인도|네팔|몰디브|스리랑카|라오스|캄보디아|앙코르|시엠립|일본|대련|여순|울란바토르|Bangkok|Guam|Bohol|Tokyo|Osaka|Fukuoka|Jeju\s*Air(?!\s*\d일)/i

/** 항공사·지방출발 표기 — 국내 판별 haystack에서 제거 */
const AIRLINE_OR_LOCAL_DEP_NOISE_RE =
  /제주\s*항공|진에어|아시아나(?:항공)?|대한항공|트리니티|티웨이|에어서울|에어부산|부산출발|대구출발|청주출발|김해출발|인천출발|김포출발|\[부산출발\]|\[대구출발\]|\[청주출발\]/gi

/** 해외 낱말이 들어간 국내 지명(남해 독일마을) — 해외 증거 판정 전에 지운다 */
// REGRESSION-FREEZE[domestic-pending-exclude-1127]: 남해 독일마을은 해외 증거가 아니다 — manifest
// REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 백두대간(수목원)≠백두산 — manifest
const DOMESTIC_FALSE_OVERSEAS_RE = /독일\s*마을?|백두\s*대간/g

/** 국내 여행·국내 골프·도서 당일 등 */
// REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: 화천·충북·백령·대청도 당일 — manifest
const DOMESTIC_KOREA_RE =
  /국내\s*여행|국내\s*패키지|국내\s*관광|국내여행|대한민국|(?:강원|충북|충남|전남|전북|경북|경남|경기)\s*[가-힣]{0,6}\s*골프|강원\s*\/|충북\s*\/|거문도|울릉도|백령도|대청도|화천|옥천|보은|법주사|청남대|파로호|평화의\s*댐|충북웰니스|대청호|계족산|화진포|청간정|능파대|온돌민박|KTX\s*#|제주도|(?<![가-힣])제주\s*[1234]일|(?<![가-힣])제주(?![가-힣A-Za-z])\s*(?:로얄|시그니처|프리미엄)|강원\s*고성|고성\s*1일|제천\s*골프|원주\s*골프|홍성\s*골프|아산\s*골프|여수\s*골프|세레니티\s*C\.?C|이븐데일|동강시스타|웰리힐리|서산수\s*골프|경도\s*CC|(?:옥천|청주|보은|대전)\s*\/|(?:옥천|청주|보은)\s*2일|청주\s*\/\s*대전|(?:청주|대전)\s*당일|내나라\s*여행|\[KTX\]|(?:남해|순천|여수|거제|밀양|영주|안동|봉화|산청|영암|진도|해남|목포|완도|강진|정읍|통영|경주|전주|담양|보성|하동|구례)\s*\/\s*(?:남해|순천|여수|거제|밀양|영주|안동|봉화|산청|영암|진도|해남|목포|완도|강진|정읍|통영|경주|전주|담양|보성|하동|구례)|(?:산청|영암|진도|남해|순천|밀양|봉화)\s*(?:당일|[1-4]일)/i

/**
 * 해외 인입 대상이 아닌 국내여행(패키지·당일·국내 골프)이면 true.
 * 지방출발·제주항공만으로 국내 판정하지 않음.
 */
export function isRegisterIngestDomesticKoreaProduct(
  titleOrHaystack: string | null | undefined,
  destination?: string | null,
  countryKey?: string | null,
  /** 공급사 코드·일정 구간·항공 구간 — 주면 detectDomesticKoreaProduct 공통 판정까지 쓴다(국가 태그 오류 대응) */
  extra?: Omit<DomesticKoreaProductSignals, 'title' | 'destination' | 'countryKey'>,
): boolean {
  // REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: countryKey korea 차단 — manifest
  if (String(countryKey ?? '').trim().toLowerCase() === 'korea') return true
  if (extra) {
    // REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 추가 신호가 있으면 공통 판정 SSOT — manifest
    if (detectDomesticKoreaProduct({ ...extra, title: titleOrHaystack, destination, countryKey }).domestic) return true
  }
  const raw = `${String(titleOrHaystack ?? '')}\n${String(destination ?? '')}`.trim()
  if (!raw) return false
  // REGRESSION-FREEZE[domestic-pending-exclude-1127]: 하나투어 국내(내나라여행·[KTX]·남도 지명/지명) 등록대기 제외 — manifest
  if (OVERSEAS_EVIDENCE_RE.test(raw.replace(DOMESTIC_FALSE_OVERSEAS_RE, ' '))) return false
  const cleaned = raw.replace(AIRLINE_OR_LOCAL_DEP_NOISE_RE, ' ')
  return DOMESTIC_KOREA_RE.test(cleaned) || DOMESTIC_PLACE_DAYS_RE.test(cleaned)
}

export const REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON = 'domestic_korea_rejected' as const

/*
 * ── 국내 상품 공통 판정 (사장님 2026-12-01 21:42·21:43 '국내상품은 취급하지 않는다' / '국내상품은 아예 가져오지 못하게하라') ──
 * REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 국가 태그가 틀려도 일정 구간·항공·공급사 코드로 국내 차단 — manifest
 * 판정 순서: countryKey korea·travelScope domestic → 일정 구간(출발·도착 도시 모두 국내) → 공급사 국내 상품 코드
 * → 제목 해외 증거면 해외 유지 → 항공 구간(모든 구간이 국내 공항, 국제선 없음) → 제목 국내 지명.
 * 출발지만 국내인 해외 상품([부산출발]·[청주출발]·제주항공·제주 경유)은 해외로 남긴다.
 */

/** 국내 시·군·주요 섬(접미사 시·군·공항 등을 뗀 이름). 해외 지명과 겹치는 청도(칭다오)·광주(광저우)·고성(중국 고성)은 넣지 않는다. */
const KOREA_PLACE_NAMES = new Set(
  (
    '서울 인천 김포 부산 김해 대구 대전 울산 세종 제주 서귀포 수원 성남 고양 용인 부천 안산 안양 남양주 화성 평택 의정부 시흥 파주 광명 군포 하남 오산 이천 안성 의왕 양주 구리 포천 동두천 과천 여주 양평 가평 연천 ' +
    '춘천 원주 강릉 동해 태백 속초 삼척 홍천 횡성 영월 평창 정선 철원 화천 양구 인제 양양 ' +
    '청주 충주 제천 보은 옥천 영동 증평 진천 괴산 음성 단양 천안 공주 보령 아산 서산 논산 계룡 당진 금산 부여 서천 청양 홍성 예산 태안 ' +
    '전주 군산 익산 정읍 남원 김제 완주 진안 무주 장수 임실 순창 고창 부안 목포 여수 순천 나주 광양 담양 곡성 구례 고흥 보성 화순 장흥 강진 해남 영암 무안 함평 영광 장성 완도 진도 신안 ' +
    '포항 경주 김천 안동 구미 영주 영천 상주 문경 경산 군위 의성 청송 영양 영덕 고령 성주 칠곡 예천 봉화 울진 울릉 ' +
    '창원 진주 통영 사천 밀양 거제 양산 의령 함안 창녕 남해 하동 산청 함양 거창 합천 강화 옹진 백령도 대청도 거문도 울릉도 청산도 흑산도 홍도 우도'
  ).split(/\s+/),
)

/** 국내 공항 코드·이름 */
const KOREA_AIRPORT_CODE_RE = /^(ICN|GMP|PUS|CJU|TAE|CJJ|KWJ|RSU|USN|KPO|KUV|WJU|YNY|HIN|MWX)$/i

function normalizeKoreaPlaceToken(raw: string | null | undefined): string {
  let s = String(raw ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  s = s.replace(/\s*(?:국제\s*)?(?:공항|역|항|여객터미널|터미널)(?:\s*(?:출발|도착|미팅))?$/u, '').trim()
  if (/^[가-힣]{2,4}(?:시|군)$/u.test(s) && KOREA_PLACE_NAMES.has(s.slice(0, -1))) s = s.slice(0, -1)
  return s
}

/** 출발·도착 도시 한 칸이 국내 지명(시·군·공항 코드)인지 */
export function isKoreaPlaceToken(raw: string | null | undefined): boolean {
  const t = normalizeKoreaPlaceToken(raw)
  if (!t) return false
  if (KOREA_AIRPORT_CODE_RE.test(t)) return true
  return KOREA_PLACE_NAMES.has(t)
}

/** 일정 원문의 'A - B' 구간 문자열에서 국내 전용 여부: 구간이 1개 이상이고 모든 구간의 양 끝이 국내 */
export function isDomesticKoreaRouteSegments(segments: Array<string | null | undefined>): boolean {
  const segs = segments
    .map((s) => String(s ?? '').trim())
    .filter((s) => /\s[-–→]\s/.test(s))
  if (segs.length < 1) return false
  for (const seg of segs) {
    const ends = seg.split(/\s[-–→]\s/)
    if (ends.length !== 2) return false
    if (!ends.every((e) => isKoreaPlaceToken(e))) return false
  }
  return true
}

/** 항공 구간이 1개 이상이고 모든 구간의 출발·도착이 국내(국내선만, 국제선 없음) */
export function isDomesticKoreaFlightLegs(
  legs: Array<{ departureCity?: string | null; arrivalCity?: string | null } | null | undefined>,
): boolean {
  const rows = legs.filter(
    (l): l is { departureCity?: string | null; arrivalCity?: string | null } =>
      Boolean(l && (String(l.departureCity ?? '').trim() || String(l.arrivalCity ?? '').trim())),
  )
  if (rows.length < 1) return false
  return rows.every((l) => isKoreaPlaceToken(l.departureCity) && isKoreaPlaceToken(l.arrivalCity))
}

/** 공급사 국내 상품 코드: 하나투어 AK…(AKP 국내 패키지), 참좋은여행 KP…(국내 에어텔). 모두투어 AKP는 캄보디아라 제외. */
export function isDomesticKoreaSupplierCode(
  originSource: string | null | undefined,
  originCode: string | null | undefined,
  originUrl?: string | null,
): boolean {
  const src = String(originSource ?? '').trim().toLowerCase()
  let code = String(originCode ?? '').trim()
  if (!code && originUrl) {
    const m = String(originUrl).match(/[?&](?:pkgCd|ProCode|proCode|prodCd)=([A-Za-z0-9-]+)/)
    code = m?.[1] ?? ''
  }
  if (!code) return false
  if (src === 'hanatour') return /^AK[A-Z]/i.test(code)
  if (src === 'verygoodtour') return /^KP[A-Z]/i.test(code)
  return false
}

/** 일정 JSON(Product.schedule)에서 공급사 원문 구간 문자열('서울 - 태백시')만 뽑는다 */
export function extractRouteSegmentsFromScheduleJson(scheduleJson: string | null | undefined): string[] {
  const raw = String(scheduleJson ?? '')
  if (!raw) return []
  const out: string[] = []
  const re = /"(?:text|name)":"([^"]{1,40}\s[-–→]\s[^"]{1,40})"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) out.push(m[1]!)
  return out
}

/** 제목 '태백 당일'·'양양 1일' 같은 국내 지명+일수 (해외 증거가 없을 때만 쓴다) */
const DOMESTIC_PLACE_DAYS_RE =
  /(?<![가-힣])(?:태백|양양|정선|평창|속초|강릉|삼척|영월|단양|안동|경주|전주|군산|목포|통영|남원|담양|순천|여수|거제|남해|하동|구례|산청|영암|진도|해남|완도|강진|보성|고창|부안|무주|문경|영주|봉화|울진|영덕|포항|태안|보령|부여|공주|홍천|인제|철원|화천|양구|춘천|가평|양평|울릉|청송|합천|함양|거창|밀양|제천|충주|괴산)\s*(?:당일|[1-4]\s*일|[0-3]\s*박\s*[1-4]\s*일)/u

export type DomesticKoreaProductSignals = {
  title?: string | null
  destination?: string | null
  primaryDestination?: string | null
  countryKey?: string | null
  travelScope?: string | null
  originSource?: string | null
  originCode?: string | null
  originUrl?: string | null
  /** 일정 원문 출발·도착 구간('서울 - 태백시') */
  routeSegments?: Array<string | null | undefined>
  /** Product.schedule JSON 문자열 — 구간을 직접 뽑는다 */
  scheduleJson?: string | null
  /** 항공 구간 출발·도착 도시 */
  flightLegs?: Array<{ departureCity?: string | null; arrivalCity?: string | null } | null | undefined>
}

export type DomesticKoreaDecision = {
  domestic: boolean
  /** country_key_korea | route_all_korea | flight_domestic_only | supplier_code_korea | title_domestic | null */
  reason: string | null
}

/**
 * 국내 상품 공통 판정 SSOT — 수집·등록대기 생성·자가힐링·자동등록 경로가 모두 이 함수를 쓴다.
 * countryKey가 해외로 잘못 붙어 있어도(예: 싱가포르·중국) 일정·항공·코드·제목이 국내면 국내로 본다.
 */
export function detectDomesticKoreaProduct(s: DomesticKoreaProductSignals): DomesticKoreaDecision {
  const ck = String(s.countryKey ?? '').trim().toLowerCase()
  if (ck === 'korea' || ck === 'kr' || ck === 'south-korea') return { domestic: true, reason: 'country_key_korea' }
  if (String(s.travelScope ?? '').trim().toLowerCase() === 'domestic') {
    return { domestic: true, reason: 'country_key_korea' }
  }
  const hay = [s.title, s.destination, s.primaryDestination]
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .join('\n')
  // 일정 원문 구간이 모두 국내(해외 도시 구간 0)이면 제목에 해외 낱말이 섞여도 국내 — 해외 상품은 '인천 - 다낭'처럼 해외 끝점이 있다
  const segs = [
    ...(s.routeSegments ?? []),
    ...extractRouteSegmentsFromScheduleJson(s.scheduleJson),
  ]
  if (isDomesticKoreaRouteSegments(segs)) return { domestic: true, reason: 'route_all_korea' }
  // 공급사 국내 상품 코드(하나투어 AK…·참좋은여행 KP…)
  if (isDomesticKoreaSupplierCode(s.originSource, s.originCode, s.originUrl)) {
    return { domestic: true, reason: 'supplier_code_korea' }
  }
  const overseasTitle = hay ? OVERSEAS_EVIDENCE_RE.test(hay.replace(DOMESTIC_FALSE_OVERSEAS_RE, ' ')) : false
  if (overseasTitle) return { domestic: false, reason: null }
  if (s.flightLegs && isDomesticKoreaFlightLegs(s.flightLegs)) {
    return { domestic: true, reason: 'flight_domestic_only' }
  }
  if (hay) {
    if (isRegisterIngestDomesticKoreaProduct(hay)) return { domestic: true, reason: 'title_domestic' }
    if (DOMESTIC_PLACE_DAYS_RE.test(hay.replace(AIRLINE_OR_LOCAL_DEP_NOISE_RE, ' '))) {
      return { domestic: true, reason: 'title_domestic' }
    }
  }
  return { domestic: false, reason: null }
}

/** 저장 직전 게이트: Product create/update data(평문 객체)로 국내 여부 판정 */
export function detectDomesticKoreaProductWriteData(
  data: Record<string, unknown>,
  extra?: Pick<DomesticKoreaProductSignals, 'flightLegs' | 'routeSegments' | 'originCode'>,
): DomesticKoreaDecision {
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  return detectDomesticKoreaProduct({
    title: str(data.title) ?? str(data.originalTitle),
    destination: str(data.destination),
    primaryDestination: str(data.primaryDestination),
    countryKey: str(data.countryKey),
    travelScope: str(data.travelScope),
    originSource: str(data.originSource),
    originCode: extra?.originCode ?? str(data.originCode),
    originUrl: str(data.originUrl),
    scheduleJson: str(data.schedule),
    routeSegments: extra?.routeSegments,
    flightLegs: extra?.flightLegs,
  })
}

/** 공급사 사실 번들(scheduleDays)의 출발·도착 도시 칸·원문 구간 줄을 'A - B' 구간 문자열로 모은다 */
export function registerFactBundleRouteSegments(
  bundle:
    | {
        scheduleDays?: Array<{
          cities?: string[] | null
          supplierTimeline?: string[] | null
          places?: string[] | null
        }> | null
      }
    | null
    | undefined,
): string[] {
  const out: string[] = []
  for (const d of bundle?.scheduleDays ?? []) {
    const cities = (d.cities ?? []).map((c) => String(c ?? '').trim()).filter(Boolean)
    for (let i = 0; i + 1 < cities.length; i++) out.push(`${cities[i]} - ${cities[i + 1]}`)
    for (const line of [...(d.supplierTimeline ?? []), ...(d.places ?? [])]) {
      const t = String(line ?? '').trim()
      if (/\s[-–→]\s/.test(t) && t.length <= 80) out.push(t)
    }
  }
  return out
}
