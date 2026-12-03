/**
 * 다국가 요금화면 모바일 — 메타 행·포함국가 박스를 접는 토글 문구.
 * 상품명에 「N개국」이 있으면 그 숫자를 쓰고, 없으면 목록 개수를 쓴다.
 * (유럽 42개국 상품의 안내 목록은 33개로 통일돼 있어, 제목과 맞추려면 상품명 숫자를 우선한다.)
 */

export function regionPackIncludedCountryCount(opts: {
  planName?: string | null;
  listedCount?: number;
}): number | null {
  const fromName = opts.planName?.match(/(\d+)\s*개국/);
  if (fromName) {
    const n = Number(fromName[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (opts.listedCount != null && opts.listedCount > 0) return opts.listedCount;
  return null;
}

export function regionPackIncludedCountriesToggleLabel(opts: {
  planName?: string | null;
  listedCount?: number;
  open: boolean;
}): string {
  const n = regionPackIncludedCountryCount(opts);
  // 짧은 표기 — 모바일 제목(유럽 42개국)과 한 줄에 나란히 들어가게.
  if (n != null) return opts.open ? `포함 ${n}개국 접기` : `포함 ${n}개국 보기`;
  return opts.open ? "포함 국가 접기" : "포함 국가 보기";
}
