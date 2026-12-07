/**
 * 교원투어 목록 찾기: 메가메뉴 클릭 이동은 본문이 빈 화면으로 오는 일이 있어(12/7 확인),
 * 메뉴 <a href> 목록 주소를 먼저 직접 연다. 열리지 않으면 기존 클릭 흐름(대체 경로)으로 간다.
 * REGRESSION-FREEZE[register-listing-discover-kyowontour-menu-navigate]: 직접 열기 실패 시 클릭 이동 대체 경로 유지 — _click_mega_menu_country
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildKyowontourListUrl } from '@/lib/register-listing-discover-kyowontour'

function pythonBin(root: string): string {
  const venvPy = resolve(root, '.venv', 'Scripts', 'python.exe')
  if (existsSync(venvPy)) return venvPy
  return (['python3', 'python'] as const).find((bin) => spawnSync(bin, ['--version'], { encoding: 'utf8' }).status === 0) ?? 'python3'
}

function runPy(code: string): string {
  const root = process.cwd()
  return execFileSync(pythonBin(root), ['-c', code], { cwd: root, env: { ...process.env, PYTHONPATH: root }, encoding: 'utf8' })
}

describe('교원투어 목록 직접 열기', () => {
  it('목록 주소 규칙이 buildKyowontourListUrl 기준(HOME)과 일치한다', () => {
    const src = readFileSync(new URL('../scripts/listing_discover_kyowontour/main.py', import.meta.url), 'utf8')
    const home = /^HOME = "([^"]+)"/m.exec(src)?.[1]
    assert.equal(home, buildKyowontourListUrl('스페인'))
    const out = runPy(
      [
        'from scripts.listing_discover_kyowontour import main as m',
        `base = ${JSON.stringify(buildKyowontourListUrl('x'))}`,
        'assert m.HOME == base',
        'assert m._menu_list_url("/display/masterMain?menuCode=M510201") == base + "display/masterMain?menuCode=M510201"',
        'assert m._menu_list_url("https://www.kyowontour.com/display/regionMain?menuCode=M5103") == "https://www.kyowontour.com/display/regionMain?menuCode=M5103"',
        'assert m._menu_list_url("https://evil.example/display/masterMain?menuCode=M1") == ""',
        'assert m._menu_list_url("#") == "" and m._menu_list_url("") == ""',
        'assert m._menu_list_url("javascript:void(0)") == ""',
        'assert m._menu_list_url("/membership/join") == ""',
        'print("ok")',
      ].join('\n'),
    )
    assert.match(out, /ok/)
  })

  it('직접 열기가 되면 클릭하지 않고, 실패하면 기존 클릭 흐름으로 대체한다', () => {
    const out = runPy(
      [
        'import asyncio',
        'from scripts.listing_discover_kyowontour import main as m',
        'LIST = "https://www.kyowontour.com/display/masterMain?menuCode=M510201"',
        'class P:',
        '    def __init__(self, goto_ok, body):',
        '        self.url = m.HOME; self.goto_ok = goto_ok; self.body = body; self.gotos = []; self.clicked = False',
        '    async def evaluate(self, script, arg=None):',
        '        if "el.click()" in script:',
        '            self.clicked = True; self.url = LIST; return LIST',
        '        if "document.body ? document.body.innerText.length" in script:',
        '            return self.body',
        '        if "return el ?" in script:',
        '            return "/display/masterMain?menuCode=M510201"',
        '        return [{"tag": "A", "href": "/display/masterMain?menuCode=M510201"}]',
        '    async def goto(self, url, **k):',
        '        self.gotos.append(url)',
        '        if not self.goto_ok: raise RuntimeError("goto fail")',
        '        self.url = url',
        '    async def wait_for_url(self, *a, **k): return None',
        '    async def wait_for_timeout(self, ms): return None',
        'async def run():',
        '    ok = P(True, 5000)',
        '    assert await m._click_mega_menu_country(ok, "베트남") is True',
        '    assert ok.gotos == [LIST] and ok.clicked is False',
        '    fail = P(False, 5000)',
        '    assert await m._click_mega_menu_country(fail, "베트남") is True',
        '    assert fail.gotos == [LIST] and fail.clicked is True',
        '    empty = P(True, 0)',
        '    assert await m._click_mega_menu_country(empty, "베트남") is True',
        '    assert empty.gotos == [LIST] and empty.clicked is True',
        'asyncio.run(run())',
        'print("ok")',
      ].join('\n'),
    )
    assert.match(out, /ok/)
  })

  it('메뉴 클릭 흐름과 freeze 표식이 그대로 남아 있다', () => {
    const src = readFileSync(new URL('../scripts/listing_discover_kyowontour/main.py', import.meta.url), 'utf8')
    for (const t of [
      'REGRESSION-FREEZE[register-listing-discover-kyowontour-menu-navigate]',
      'async def _click_mega_menu_country',
      'left_home',
      'el.click()',
      '_open_mega_menu_country_direct',
      'GOTO_TIMEOUT_MS = 48000',
    ]) {
      assert.ok(src.includes(t), t)
    }
  })

  it('슬롯 directListUrl 이 있으면 홈을 거치지 않고 그 주소만 열고, 없으면 기존 홈 흐름을 탄다', () => {
    const out = runPy(
      [
        'import asyncio',
        'from scripts.listing_discover_kyowontour import main as m',
        'LIST = "https://www.kyowontour.com/display/masterMain?menuCode=M510201"',
        'class W:',
        '    async def wheel(self, a, b): return None',
        'class T:',
        '    def __init__(self, n): self.n = n',
        '    async def count(self): return self.n',
        'class P:',
        '    def __init__(self, goto_ok=True):',
        '        self.url = ""; self.gotos = []; self.goto_ok = goto_ok; self.mouse = W()',
        '    def is_closed(self): return False',
        '    def on(self, *a, **k): return None',
        '    def remove_listener(self, *a, **k): return None',
        '    async def goto(self, url, **k):',
        '        self.gotos.append(url)',
        '        if not self.goto_ok: raise RuntimeError("x")',
        '        self.url = url',
        '    async def wait_for_timeout(self, ms): return None',
        '    async def content(self): return "<html><script></script></html>"',
        '    def get_by_text(self, t, exact=False): return T(3)',
        'async def noop(*a, **k): return None',
        'async def listing(page): return ["https://www.kyowontour.com/goods/goodsEventDetail?tourCode=EWP000000000XX01"]',
        'm._close_stale_detail_pages = noop; m._dismiss_home_overlay = noop; m._browse_country_listing_products = listing',
        'async def run():',
        '    p = P()',
        '    r = await m._browse_overseas(p, "베트남", [], "PKG", LIST)',
        '    assert p.gotos == [LIST] and len(r) == 1',
        '    bad = P(goto_ok=False)',
        '    r2 = await m._browse_overseas(bad, "베트남", [], "PKG", LIST)',
        '    assert bad.gotos == [LIST] and r2 == []',
        '    ext = P()',
        '    assert m._menu_list_url("https://evil.example/display/masterMain?menuCode=M1") == ""',
        'asyncio.run(run())',
        'print("ok")',
      ].join('\n'),
    )
    assert.match(out, /ok/)
  })

  it('교원 목록은 노쇼핑·노옵션 필터를 누르지 않고 전부를 순서대로 본다 (사장님 2026-12-07 11:45 "전부다야", 교원 한정)', () => {
    const src = readFileSync(new URL('../scripts/listing_discover_kyowontour/main.py', import.meta.url), 'utf8')
    // 사유: 사장님 2026-12-07 11:45 "전부다야" — 쇼핑·옵션 유무는 상품 칸으로만 기록한다. 함수·freeze 표식은 남기고 호출만 뺀다.
    assert.equal(src.includes('await _prefer_listing_no_shop_option_filters(page)'), false)
    assert.ok(src.includes('async def _prefer_listing_no_shop_option_filters'))
    assert.ok(src.includes('사장님 2026-12-07 11:45 "전부다야"'))
    // 다른 공급사 파일은 그대로(필터·우선 정렬 유지)
    const hana = readFileSync(new URL('../scripts/listing_discover_hanatour/main.py', import.meta.url), 'utf8')
    assert.match(hana, /REGRESSION-FREEZE\[register-pre-photo-ingest-no-option-no-shopping\]/)
    const out = runPy(
      [
        'import asyncio, os',
        'from scripts.listing_discover_kyowontour import main as m',
        'class P:',
        '    async def evaluate(self, script, arg=None): return [2, 0, 1]',
        'async def run():',
        '    os.environ.pop("KYOWON_PREFER_NO_SHOP_OPTION", None)',
        '    assert await m._depart_picker_priority_indices(P(), 3) == [0, 1, 2]',
        '    os.environ["KYOWON_PREFER_NO_SHOP_OPTION"] = "1"',
        '    assert await m._depart_picker_priority_indices(P(), 3) == [2, 0, 1]',
        'asyncio.run(run())',
        'print("ok")',
      ].join('\n'),
    )
    assert.match(out, /ok/)
  })
})
