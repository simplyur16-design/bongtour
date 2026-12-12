"""
02:00 가격 창 전용 파이썬 실행기 — 사장님 2026-12-12 11:19 「02:00에 브라우저 수집 막히는 것 고쳐」.

Node(lib/price-window-humanlike.ts runPythonInPriceWindow)가 02:00 창 안에서만
  python -m scripts.calendar_e2e_common.price_window_run <원래 모듈> <원래 인자...>
로 띄운다. BONGTOUR_PRICE_WINDOW_CHILD_PACING=1 일 때만 아래 규칙을 켜고 원래 모듈을 __main__ 으로 실행한다.

공급사 호스트 요청(requests 의 모든 전송·리다이렉트 포함, Playwright 의 page.goto):
  - 동시 1(잠금), 요청 사이 5초 이상(부모가 준 8~20초 무작위, 5초 아래로는 못 내림)
  - 403·429 → 즉시 종료 97(부모가 그 공급사 전체를 멈춤). 공급사 전체 멈춤은 403·429 만.
    Playwright 는 문서·xhr·fetch 응답의 403·429 를 보면 즉시 종료 97.
  - 연결 실패·시간 초과·5xx·빈 200(requests) → 즉시 종료 98(부모가 그 상품만 건너뜀, 공급사는 다음 상품 계속)
    (사장님 2026-12-12 11:19 「상품 하나 오류로 공급사 전체 멈추지 말고 그 상품만 건너뛰게 해」)
  - 재시도 0: requests HTTPAdapter max_retries 를 0 으로 고정하고, 실패하면 바로 끝나므로 스크립트 안 재시도 루프도 다시 보내지 못한다.
IP·프록시·UA 변경 없음.
"""
from __future__ import annotations

import asyncio
import os
import random
import runpy
import sys
import threading
import time
from urllib.parse import urlparse

PACING_ENV = "BONGTOUR_PRICE_WINDOW_CHILD_PACING"
GAP_MIN_ENV = "BONGTOUR_PRICE_WINDOW_GAP_MIN_MS"
GAP_MAX_ENV = "BONGTOUR_PRICE_WINDOW_GAP_MAX_MS"
MIN_GAP_FLOOR_MS = 5000
STOP_EXIT = 97
NETWORK_EXIT = 98

SUPPLIER_HOST_SUFFIXES = (
    "modetour.com",
    "modetour.co.kr",
    "hanatour.com",
    "ybtour.co.kr",
    "verygoodtour.com",
    "lottetour.com",
    "kyowontour.com",
    "naeiltour.co.kr",
    "hanjintravel.com",
)

# 테스트에서 바꿔 끼우는 곳
_sleep = time.sleep
_monotonic = time.monotonic
_exit = os._exit
_random = random.uniform

_lock = threading.RLock()
_state = {"last": None}


def is_supplier_host(host: str | None) -> bool:
    h = (host or "").strip().lower().rstrip(".")
    if not h:
        return False
    return any(h == s or h.endswith("." + s) for s in SUPPLIER_HOST_SUFFIXES)


def _int_env(name: str, fallback: int) -> int:
    try:
        return int(os.environ.get(name, "") or fallback)
    except ValueError:
        return fallback


def gap_seconds() -> float:
    lo = max(MIN_GAP_FLOOR_MS, _int_env(GAP_MIN_ENV, 8000))
    hi = max(lo, _int_env(GAP_MAX_ENV, 20000))
    return _random(lo, hi) / 1000.0


def _wait_needed() -> float:
    last = _state["last"]
    if last is None:
        return 0.0
    return max(0.0, last + gap_seconds() - _monotonic())


def stop(reason: str, host: str, code: int) -> None:
    tag = "skip" if code == NETWORK_EXIT else "stop"
    try:
        sys.stderr.write(f"[price-window-child-{tag}] {reason} {host}\n")
        sys.stderr.flush()
        sys.stdout.flush()
    finally:
        _exit(code)


def install_requests() -> bool:
    try:
        import requests
        from requests.adapters import HTTPAdapter
    except ImportError:
        return False

    orig_init = HTTPAdapter.__init__
    orig_send = HTTPAdapter.send

    def init(self, *args, **kwargs):
        if len(args) >= 3:
            args = tuple(args[:2]) + (0,) + tuple(args[3:])
        else:
            kwargs["max_retries"] = 0
        orig_init(self, *args, **kwargs)

    def send(self, request, *args, **kwargs):
        host = urlparse(request.url or "").hostname
        if not is_supplier_host(host):
            return orig_send(self, request, *args, **kwargs)
        with _lock:
            wait = _wait_needed()
            if wait > 0:
                _sleep(wait)
            try:
                res = orig_send(self, request, *args, **kwargs)
            except (requests.exceptions.RequestException, OSError) as e:
                _state["last"] = _monotonic()
                stop("network_error", str(host), NETWORK_EXIT)
                raise e  # _exit 를 바꿔 끼운 테스트용
            _state["last"] = _monotonic()
        status = int(getattr(res, "status_code", 0) or 0)
        if status == 403:
            stop("http_403", str(host), STOP_EXIT)
        elif status == 429:
            stop("http_429", str(host), STOP_EXIT)
        elif status >= 500:
            stop("http_5xx", str(host), NETWORK_EXIT)
        elif status == 200 and not (res.content or b"").strip():
            stop("empty_body", str(host), NETWORK_EXIT)
        return res

    HTTPAdapter.__init__ = init
    HTTPAdapter.send = send
    return True


def _on_response(response) -> None:
    try:
        host = urlparse(response.url or "").hostname
        if not is_supplier_host(host):
            return
        if response.request.resource_type not in ("document", "xhr", "fetch"):
            return
        if response.status == 403:
            stop("http_403", str(host), STOP_EXIT)
        elif response.status == 429:
            stop("http_429", str(host), STOP_EXIT)
    except Exception:  # noqa: BLE001 — 감시 실패로 수집을 깨지 않는다
        return


def install_playwright() -> bool:
    try:
        from playwright.async_api import Browser, Page
    except ImportError:
        return False

    orig_new_context = Browser.new_context
    orig_goto = Page.goto
    alock = {"lock": None}

    async def new_context(self, *args, **kwargs):
        ctx = await orig_new_context(self, *args, **kwargs)
        ctx.on("response", _on_response)
        return ctx

    async def goto(self, url, *args, **kwargs):
        host = urlparse(str(url or "")).hostname
        if not is_supplier_host(host):
            return await orig_goto(self, url, *args, **kwargs)
        if alock["lock"] is None:
            alock["lock"] = asyncio.Lock()
        async with alock["lock"]:
            wait = _wait_needed()
            if wait > 0:
                await asyncio.sleep(wait)
            try:
                return await orig_goto(self, url, *args, **kwargs)
            finally:
                _state["last"] = _monotonic()

    Browser.new_context = new_context
    Page.goto = goto
    return True


def install() -> None:
    install_requests()
    install_playwright()


def main(argv: list[str] | None = None) -> None:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args:
        sys.stderr.write("usage: python -m scripts.calendar_e2e_common.price_window_run <module> [args...]\n")
        sys.exit(2)
    module, rest = args[0], args[1:]
    if os.environ.get(PACING_ENV) == "1":
        install()
    sys.argv = [module] + rest
    runpy.run_module(module, run_name="__main__", alter_sys=True)


if __name__ == "__main__":
    main()
