"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import EsimHelpChat from "@/components/bongsim/esim/EsimHelpChat";

type TopupUi = {
  topup_id: string;
  status: string;
  qr_code_img_url: string | null;
  smdp: string | null;
  activate_code: string | null;
  iccid: string | null;
};

export type OrderRow = {
  order_id: string;
  order_number: string;
  status: string;
  display_status: string;
  grand_total_krw: string;
  created_at: string;
  plan_name: string;
  option_label: string;
  allowance_label: string;
  country_flag: string;
  country_label: string;
  topups: TopupUi[];
  qr_code_img_url: string | null;
  sm_dp_plus_address: string | null;
  activation_code: string | null;
  can_show_qr: boolean;
  can_check_usage: boolean;
  requires_traveler_verification: boolean;
  traveler_verification_iccid: string | null;
  cancel_eligible: boolean;
  cancel_block_reason: string | null;
};

type UsageResponse = {
  total_used_mb: number;
  unlimited: boolean;
  cap_mb: number | null;
  cap_scope?: "daily" | "total" | "none";
  allowance_label: string;
  history: { date: string; usageMb: number }[];
  error?: string;
};

function formatKrw(raw: string): string {
  const v = Number.parseInt(raw, 10);
  if (!Number.isFinite(v)) return raw;
  return `${v.toLocaleString("ko-KR")}원`;
}

function mbToGbOneDecimal(mb: number): string {
  return (mb / 1024).toFixed(1);
}

function badgeClass(display: string): string {
  if (display === "주문완료") return "bg-slate-500 text-white";
  if (display === "결제완료") return "bg-teal-600 text-white";
  if (display === "발송완료") return "bg-emerald-600 text-white";
  if (display === "사용중") return "bg-cyan-600 text-white";
  if (display === "실패") return "bg-red-600 text-white";
  if (display === "취소") return "bg-amber-500 text-slate-900";
  if (display === "환불 처리중") return "bg-amber-400 text-slate-900";
  return "bg-slate-400 text-white";
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void onCopy()}
      className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
    >
      {copied ? "복사됨" : label}
    </button>
  );
}

function ManualInstallField({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  return (
    <div className="mt-3 text-left">
      <p className="text-xs font-medium text-slate-600">{label}</p>
      <p className="mt-1 break-all rounded-lg bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800">
        {value}
      </p>
      <CopyButton text={value} label={copyLabel} />
    </div>
  );
}

function MaskedInstallField({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="mt-3 text-left">
      <p className="text-xs font-medium text-slate-600">{label}</p>
      <p className="mt-1 break-all rounded-lg bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800">
        {revealed ? value : "••••••••"}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          onClick={() => setRevealed((v) => !v)}
        >
          {revealed ? "숨기기" : "코드 보기"}
        </button>
        {revealed ? <CopyButton text={value} label={copyLabel} /> : null}
      </div>
    </div>
  );
}


function canDownloadQr(url: string): boolean {
  if (!url) return false;
  if (url.startsWith("data:")) return true;
  try {
    const parsed = new URL(url, typeof window === "undefined" ? "https://bongtour.com" : window.location.href);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

function QrSaveButton({ url, filename }: { url: string; filename: string }) {
  const downloadable = canDownloadQr(url);
  const onSave = () => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  if (downloadable) {
    return (
      <button
        type="button"
        className="mt-2 inline-flex min-h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800"
        onClick={onSave}
      >
        QR 저장
      </button>
    );
  }
  return (
    <div className="mt-2 text-center">
      <p className="text-xs font-medium text-slate-600">QR 저장</p>
      <p className="mt-0.5 text-xs text-slate-500">길게 눌러 저장하세요</p>
    </div>
  );
}

function ManualInstallBlock({ order }: { order: OrderRow }) {
  const [open, setOpen] = useState(false);
  const installables = order.topups.filter((t) => t.smdp || t.activate_code || t.iccid || t.qr_code_img_url);
  const rows = installables.length ? installables : [
    {
      topup_id: "order",
      status: "",
      qr_code_img_url: order.qr_code_img_url,
      smdp: order.sm_dp_plus_address,
      activate_code: order.activation_code,
      iccid: orderIccids(order)[0] ?? null,
    },
  ];
  const hasManual = rows.some((t) => t.smdp || t.activate_code || t.iccid);
  if (!hasManual && !orderIccids(order).length) return null;
  return (
    <div className="mt-3">
      <button
        type="button"
        className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>수동 설치 보기</span>
        <span className="text-xs font-semibold text-teal-800">{open ? "접기" : "더보기"}</span>
      </button>
      {open ? (
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          {rows.map((t) => (
            <div key={t.topup_id} className="border-t border-slate-200 first:border-t-0 first:pt-0 pt-3">
              {t.smdp ? <ManualInstallField label="SM-DP+ 주소" value={t.smdp} copyLabel="주소 복사" /> : null}
              {t.activate_code ? (
                <MaskedInstallField label="활성화 코드" value={t.activate_code} copyLabel="코드 복사" />
              ) : null}
              {t.iccid ? <ManualInstallField label="ICCID" value={t.iccid} copyLabel="ICCID 복사" /> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function orderIccids(order: OrderRow): string[] {
  const values = order.topups.map((t) => t.iccid?.trim() ?? "").filter(Boolean);
  if (order.traveler_verification_iccid?.trim() && !values.includes(order.traveler_verification_iccid.trim())) {
    values.push(order.traveler_verification_iccid.trim());
  }
  return [...new Set(values)];
}

import MypagePageHeading from '@/components/mypage/MypagePageHeading'
import { EsimTravelerVerificationCallout } from "@/components/bongsim/esim/EsimTravelerVerificationCallout";
import { EsimMypageUsimsaCsLinks } from "@/components/bongsim/EsimMypageUsimsaCsLinks";
import { OrderCompleteRefundActions } from "@/components/bongsim/order-complete/OrderCompleteRefundActions";


function OrderManageFold({
  order,
  onUsage,
  onRefunded,
  onOpenQr,
}: {
  order: OrderRow;
  onUsage: () => void;
  onRefunded: () => void;
  onOpenQr: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <button
        type="button"
        className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>주문 관리</span>
        <span className="text-xs font-semibold text-teal-800">{open ? "접기" : "더보기"}</span>
      </button>
      {open ? (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-xs text-slate-500">주문일</dt>
              <dd className="font-medium text-slate-800">
                {new Date(order.created_at).toLocaleDateString("ko-KR", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">결제금액</dt>
              <dd className="font-medium text-teal-800">{formatKrw(order.grand_total_krw)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">주문번호</dt>
              <dd className="font-mono text-xs text-slate-700">{order.order_number}</dd>
            </div>
            {order.option_label ? (
              <div className="col-span-2">
                <dt className="text-xs text-slate-500">옵션</dt>
                <dd className="text-xs text-slate-700">{order.option_label}</dd>
              </div>
            ) : null}
          </dl>
          <div className="flex flex-wrap gap-2">
            {order.can_show_qr && order.topups.filter((t) => t.qr_code_img_url || t.smdp || t.activate_code).length > 1 ? (
              <button
                type="button"
                className="rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm font-semibold text-teal-900"
                onClick={onOpenQr}
              >
                QR·설치정보 보기
              </button>
            ) : null}
            {order.can_check_usage ? (
              <button
                type="button"
                className="rounded-xl border border-teal-200 bg-teal-50/80 px-3 py-2 text-sm font-semibold text-teal-900"
                onClick={onUsage}
              >
                데이터 사용량 확인
              </button>
            ) : null}
          </div>
          {order.requires_traveler_verification && order.traveler_verification_iccid ? (
            <EsimTravelerVerificationCallout iccid={order.traveler_verification_iccid} />
          ) : null}
          <OrderCompleteRefundActions
            orderId={order.order_id}
            cancelEligible={order.cancel_eligible}
            cancelBlockReason={order.cancel_block_reason}
            orderStatus={order.status}
            showHeading
            onSuccess={onRefunded}
          />
        </div>
      ) : null}
    </div>
  );
}

export default function MyEsimOrdersClient({ previewOrders }: { previewOrders?: OrderRow[] } = {}) {
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [qrModal, setQrModal] = useState<OrderRow | null>(null);
  const [usageFor, setUsageFor] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [usageErr, setUsageErr] = useState<string | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const res = await fetch("/api/bongsim/mypage/orders", { cache: "no-store" });
      const j = (await res.json()) as { orders?: OrderRow[]; error?: string };
      if (res.status === 401) {
        setErr("로그인이 필요합니다.");
        setRows([]);
        return;
      }
      if (!res.ok) throw new Error(j.error ?? "목록을 불러오지 못했습니다.");
      setRows(
        (j.orders ?? []).map((o) => ({
          ...o,
          topups: Array.isArray(o.topups) ? o.topups : [],
        })),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "오류");
    }
  }, []);

  useEffect(() => {
    if (previewOrders) {
      setRows(previewOrders);
      return;
    }
    void load();
  }, [load, previewOrders]);

  const maxDaily = useMemo(() => {
    if (!usage?.history?.length) return 1;
    return Math.max(1, ...usage.history.map((h) => h.usageMb));
  }, [usage]);

  const openUsage = async (orderId: string) => {
    setUsageFor(orderId);
    setUsage(null);
    setUsageErr(null);
    setUsageLoading(true);
    try {
      const res = await fetch(`/api/bongsim/mypage/usage?orderId=${encodeURIComponent(orderId)}`, {
        cache: "no-store",
      });
      const j = (await res.json()) as UsageResponse & { error?: string; user_message?: string };
      if (!res.ok) {
        const generic = "사용량 조회에 실패했습니다. 잠시 후 다시 시도해주세요.";
        const um = typeof j.user_message === "string" && j.user_message.trim() ? j.user_message.trim() : null;
        throw new Error(j.error === "no_topup" ? "아직 발급 정보가 없습니다." : um ?? generic);
      }
      setUsage(j);
    } catch (e) {
      setUsageErr(e instanceof Error ? e.message : "오류");
    } finally {
      setUsageLoading(false);
    }
  };

  return (
    <div className="text-[#1F1B2D]">
      <MypagePageHeading
        title="내 eSIM 주문내역"
        description="eSIM 설치 전이면 환불되며, 처리는 고객센터에서 합니다"
      />

      {err ? <p className="text-sm text-red-600">{err}</p> : null}

      <div className="mt-8 space-y-4">
        {rows.map((o) => (
          <article
            key={o.order_id}
            data-esim-order-card
            className="rounded-2xl border border-teal-100/90 bg-white/95 p-3 shadow-sm backdrop-blur-sm sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="text-2xl leading-none" aria-hidden>
                  {o.country_flag}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{o.country_label}</p>
                  <p className="truncate text-xs text-slate-600" title={o.plan_name}>
                    {o.plan_name}
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass(o.display_status)}`}
              >
                {o.display_status}
              </span>
            </div>

            {o.can_show_qr && o.qr_code_img_url ? (
              <div className="mt-3 flex flex-col items-center rounded-xl border border-teal-100 bg-white p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- 외부 eSIM QR URL 동적 도메인 */}
                <img
                  src={o.qr_code_img_url}
                  alt="eSIM QR"
                  className="h-40 w-40 object-contain"
                />
                <QrSaveButton url={o.qr_code_img_url} filename={`esim-qr-${o.order_number || o.order_id}.png`} />
              </div>
            ) : o.can_show_qr ? (
              <button
                type="button"
                className="mt-3 w-full rounded-xl border border-teal-200 bg-teal-50/80 px-4 py-2 text-sm font-semibold text-teal-900"
                onClick={() => setQrModal(o)}
              >
                QR코드 보기
              </button>
            ) : null}

            <ManualInstallBlock order={o} />

            <OrderManageFold order={o} onUsage={() => void openUsage(o.order_id)} onRefunded={() => void load()} onOpenQr={() => setQrModal(o)} />
          </article>
        ))}

        {rows.length === 0 && !err ? (
          <p className="rounded-2xl border border-dashed border-teal-200 bg-white/60 py-12 text-center text-sm text-slate-500">
            아직 eSIM 주문 내역이 없습니다.
          </p>
        ) : null}
      </div>

      <section
        className="mt-10 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-6 sm:px-6"
        aria-labelledby="esim-mypage-usimsa-cs-heading"
      >
        <h2 id="esim-mypage-usimsa-cs-heading" className="text-base font-bold text-slate-900">
          고객센터
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
          챗봇·고객센터 24시간 운영. eSIM 설치·사용 중 문제가 있으면 아래 고객센터를 이용해 주세요.
        </p>
        <EsimMypageUsimsaCsLinks className="mt-4" showHeading={false} />
      </section>

      {qrModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal
          onClick={() => setQrModal(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-teal-100 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">eSIM QR</h2>
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                onClick={() => setQrModal(null)}
              >
                닫기
              </button>
            </div>
            {(() => {
              const units =
                qrModal.topups?.filter((t) => t.qr_code_img_url || t.smdp || t.activate_code || t.iccid) ?? [];
              const list =
                units.length > 0
                  ? units
                  : qrModal.qr_code_img_url || qrModal.sm_dp_plus_address || qrModal.activation_code || qrModal.traveler_verification_iccid
                    ? [
                        {
                          topup_id: "primary",
                          status: "delivered",
                          qr_code_img_url: qrModal.qr_code_img_url,
                          smdp: qrModal.sm_dp_plus_address,
                          activate_code: qrModal.activation_code,
                          iccid: qrModal.traveler_verification_iccid,
                        },
                      ]
                    : [];
              const multi = list.length > 1;
              return (
                <div className="mt-4 space-y-5">
                  {list.map((u, i) => (
                    <div key={u.topup_id} className="rounded-xl border border-teal-100 bg-slate-50/60 p-3">
                      {multi ? (
                        <p className="mb-2 text-sm font-semibold text-slate-800">
                          eSIM {i + 1}/{list.length}
                        </p>
                      ) : null}
                      {u.qr_code_img_url ? (
                        <div className="flex justify-center rounded-xl bg-white p-3">
                          {/* eslint-disable-next-line @next/next/no-img-element -- 외부 eSIM QR URL 동적 도메인 */}
                          <img
                            src={u.qr_code_img_url}
                            alt={`eSIM QR ${i + 1}`}
                            loading="eager"
                            decoding="async"
                            className="max-h-[min(50vh,280px)] w-full max-w-[280px] object-contain"
                          />
                        </div>
                      ) : null}
                      {u.smdp || u.activate_code ? (
                        <div className="mt-3 rounded-xl border border-teal-100 bg-teal-50/40 p-3">
                          <p className="text-xs font-semibold text-teal-900">수동 설치</p>
                          {u.smdp ? (
                            <ManualInstallField label="SM-DP+ 주소" value={u.smdp} copyLabel="주소 복사" />
                          ) : null}
                          {u.activate_code ? (
                            <MaskedInstallField
                              label="활성화 코드"
                              value={u.activate_code}
                              copyLabel="코드 복사"
                            />
                          ) : null}
                          {u.iccid ? (
                            <ManualInstallField label="ICCID" value={u.iccid} copyLabel="ICCID 복사" />
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                  <p className="text-center text-xs text-slate-500">
                    {multi
                      ? "각 QR을 기기마다 따로 스캔해 설치해 주세요."
                      : "설치 앱에서 QR을 스캔해 주세요."}
                  </p>
                </div>
              );
            })()}
          </div>
        </div>
      ) : null}

      {usageFor ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal
          onClick={() => {
            setUsageFor(null);
            setUsage(null);
          }}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-teal-100 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">데이터 사용량</h2>
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                onClick={() => {
                  setUsageFor(null);
                  setUsage(null);
                }}
              >
                닫기
              </button>
            </div>

            {usageLoading ? <p className="mt-6 text-sm text-slate-500">불러오는 중…</p> : null}
            {usageErr ? <p className="mt-4 text-sm text-red-600">{usageErr}</p> : null}

            {usage ? (
              <div className="mt-4 space-y-5">
                <div>
                  {usage.unlimited ? (
                    <p className="text-sm font-medium text-slate-800">
                      {usage.cap_scope === "none" ? "오늘 " : ""}사용량: <span className="text-teal-700">{mbToGbOneDecimal(usage.total_used_mb)}GB</span>
                      <span className="text-slate-500"> (무제한)</span>
                    </p>
                  ) : (
                    <p className="text-sm text-slate-700">
                      {usage.cap_scope === "daily" ? "오늘 사용량" : "사용량"}{" "}
                      <span className="font-semibold text-teal-800">{mbToGbOneDecimal(usage.total_used_mb)}GB</span>
                      {usage.cap_mb != null ? (
                        <>
                          {" "}
                          / {usage.cap_scope === "daily" ? "하루" : "총"} <span className="font-medium">{mbToGbOneDecimal(usage.cap_mb)}GB</span>
                        </>
                      ) : (
                        <span className="text-slate-500"> (플랜 용량 정보 없음)</span>
                      )}
                    </p>
                  )}
                  <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-teal-500 to-cyan-500 transition-all"
                      style={{
                        width: usage.unlimited
                          ? "100%"
                          : usage.cap_mb != null && usage.cap_mb > 0
                            ? `${Math.min(100, (usage.total_used_mb / usage.cap_mb) * 100)}%`
                            : "0%",
                      }}
                    />
                  </div>
                  {usage.allowance_label ? (
                    <p className="mt-1 text-xs text-slate-500">플랜: {usage.allowance_label}</p>
                  ) : null}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900">일별 사용량</h3>
                  {usage.history.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">일별 기록이 없습니다.</p>
                  ) : (
                    <div className="mt-3 flex h-40 items-end gap-0.5 border-b border-slate-200 px-0.5 pb-0.5">
                      {usage.history.map((h) => {
                        const barH = Math.max(4, Math.round((h.usageMb / maxDaily) * 120));
                        return (
                          <div
                            key={h.date}
                            className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
                            title={`${h.date}: ${h.usageMb.toFixed(1)}MB`}
                          >
                            <div
                              className="w-full max-w-[18px] rounded-t-md bg-gradient-to-t from-teal-500 to-cyan-400"
                              style={{ height: barH }}
                            />
                            <span className="max-w-full truncate text-[9px] text-slate-400">
                              {h.date.slice(5).replace("-", "/")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      <EsimHelpChat />
    </div>
  );
}
