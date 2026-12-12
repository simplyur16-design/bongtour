"""price_window_run 단위 시험 — 네트워크 0(가짜 전송만). 실행: python3 -m unittest scripts.calendar_e2e_common.test_price_window_run"""
import unittest
from unittest import mock

from scripts.calendar_e2e_common import price_window_run as pwr


class _Exit(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class _Res:
    def __init__(self, status, content=b'{"ok":1}'):
        self.status_code = status
        self.content = content


class RequestsPacingTest(unittest.TestCase):
    def setUp(self):
        import requests
        from requests.adapters import HTTPAdapter

        self.requests = requests
        self.HTTPAdapter = HTTPAdapter
        self._orig = (HTTPAdapter.__init__, HTTPAdapter.send)
        self.sent = []
        self.statuses = []
        self.sleeps = []
        self.clock = [100.0]
        pwr._state["last"] = None

        def fake_send(adapter, request, *a, **k):
            self.sent.append(request.url)
            st = self.statuses.pop(0) if self.statuses else 200
            if isinstance(st, Exception):
                raise st
            return _Res(st)

        HTTPAdapter.send = fake_send
        self.patches = [
            mock.patch.object(pwr, "_sleep", side_effect=lambda s: self.sleeps.append(s)),
            mock.patch.object(pwr, "_monotonic", side_effect=lambda: self.clock[0]),
            mock.patch.object(pwr, "_exit", side_effect=lambda c: (_ for _ in ()).throw(_Exit(c))),
            mock.patch.object(pwr, "_random", side_effect=lambda lo, hi: lo),
            mock.patch.dict("os.environ", {pwr.GAP_MIN_ENV: "1000", pwr.GAP_MAX_ENV: "2000"}),
        ]
        for p in self.patches:
            p.start()
        pwr.install_requests()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.HTTPAdapter.__init__, self.HTTPAdapter.send = self._orig

    def _req(self, url):
        r = self.requests.Request("GET", url).prepare()
        return self.HTTPAdapter().send(r)

    def test_retries_forced_zero(self):
        a = self.HTTPAdapter(max_retries=5)
        self.assertEqual(a.max_retries.total, 0)

    def test_gap_at_least_5s_even_if_parent_asks_less(self):
        self._req("https://www.lottetour.com/a")
        self._req("https://www.lottetour.com/b")
        self.assertEqual(len(self.sent), 2)
        self.assertEqual(self.sleeps, [5.0])

    def test_non_supplier_not_paced(self):
        self._req("https://example.com/a")
        self._req("https://example.com/b")
        self.assertEqual(self.sleeps, [])

    def test_403_and_429_stop_immediately(self):
        for st, reason in ((403, "http_403"), (429, "http_429")):
            pwr._state["last"] = None
            self.statuses = [st]
            with self.assertRaises(_Exit) as cm:
                self._req("https://www.kyowontour.com/x")
            self.assertEqual(cm.exception.code, pwr.STOP_EXIT)

    def test_5xx_skips_product_only(self):
        for st in (500, 502, 503):
            pwr._state["last"] = None
            self.statuses = [st]
            with self.assertRaises(_Exit) as cm:
                self._req("https://www.kyowontour.com/x")
            self.assertEqual(cm.exception.code, pwr.NETWORK_EXIT)
            self.assertNotEqual(cm.exception.code, pwr.STOP_EXIT)

    def test_empty_200_skips_product_only(self):
        with mock.patch.object(_Res, "__init__", lambda self, status, content=b"  ": (setattr(self, "status_code", status), setattr(self, "content", content))[0]):
            self.statuses = [200]
            with self.assertRaises(_Exit) as cm:
                self._req("https://www.lottetour.com/x")
        self.assertEqual(cm.exception.code, pwr.NETWORK_EXIT)

    def test_skip_marker_and_stop_marker(self):
        buf = []
        with mock.patch.object(pwr.sys, "stderr") as err:
            err.write.side_effect = buf.append
            for reason, code in (("http_5xx", pwr.NETWORK_EXIT), ("empty_body", pwr.NETWORK_EXIT), ("http_429", pwr.STOP_EXIT)):
                with self.assertRaises(_Exit):
                    pwr.stop(reason, "www.ybtour.co.kr", code)
        self.assertEqual(buf, [
            "[price-window-child-skip] http_5xx www.ybtour.co.kr\n",
            "[price-window-child-skip] empty_body www.ybtour.co.kr\n",
            "[price-window-child-stop] http_429 www.ybtour.co.kr\n",
        ])

    def test_network_error_exits_98_without_retry(self):
        self.statuses = [self.requests.exceptions.ConnectionError("reset")]
        with self.assertRaises(_Exit) as cm:
            self._req("https://www.lottetour.com/x")
        self.assertEqual(cm.exception.code, pwr.NETWORK_EXIT)
        self.assertEqual(len(self.sent), 1)


class HostTest(unittest.TestCase):
    def test_supplier_hosts(self):
        self.assertTrue(pwr.is_supplier_host("www.ybtour.co.kr"))
        self.assertTrue(pwr.is_supplier_host("b2c-api.modetour.com"))
        self.assertFalse(pwr.is_supplier_host("example.com"))
        self.assertFalse(pwr.is_supplier_host("modetour.com.evil.net"))


if __name__ == "__main__":
    unittest.main()
