/**
 * 다국가 요금화면 모바일 — 메타 행·포함국가 박스를 접는 토글 문구.
 * 상품명 「N개국」과 안내 목록 개수가 같으면 그 숫자를 쓰고,
 * 둘이 다르면(유럽 42개국 상품 vs 33개 안내 목록) 숫자를 생략해 「포함 국가 보기」만 쓴다.
 * 숫자가 하나만 있는 경우에는 그 숫자를 쓴다.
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
  const named = regionPackIncludedCountryCount({ planName: opts.planName });
  const listed = opts.listedCount != null && opts.listedCount > 0 ? opts.listedCount : null;
  // 상품명 숫자와 안내 목록 개수가 다르면 둘 다 쓰지 않는다(한 화면에 42와 33이 같이 보이는 것 방지).
  if (named != null && listed != null && named !== listed) {
    return opts.open ? "포함 국가 접기" : "포함 국가 보기";
  }
  const n = named ?? listed;
  if (n != null) return opts.open ? `포함 ${n}개국 접기` : `포함 ${n}개국 보기`;
  return opts.open ? "포함 국가 접기" : "포함 국가 보기";
}
