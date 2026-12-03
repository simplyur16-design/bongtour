import { NextResponse } from "next/server";
import { jsonWithLeakGuard } from "@/lib/public-response-guard";
import { auth } from "@/auth";
import { getPgPool } from "@/lib/bongsim/db/pool";
import { countryDisplayFromPlanNameKr } from "@/lib/bongsim/mypage-esim-display";
import { pickPrimaryVerificationIccid } from "@/lib/bongsim/esim/iccid-verification";
import { isActiveBongsimTopupStatus } from "@/lib/bongsim/fulfillment/active-topup-status";
import { getRefundEligibility } from "@/lib/bongsim/refund/refund-eligibility";

export const dynamic = "force-dynamic";

type TopupRow = {
  topup_id: string;
  status: string;
  qr_code_img_url: string | null;
  smdp: string | null;
  activate_code: string | null;
  iccid: string | null;
};

export async function GET() {
  const session = await auth();
  const email = session?.user?.email?.trim().toLowerCase() ?? "";
  const userId = ((session?.user as { id?: string } | undefined)?.id ?? "").trim();
  if (!email && !userId) {
    return jsonWithLeakGuard({ error: "unauthorized", orders: [] }, "bongsim.mypage.orders.list", { status: 401 });
  }

  const pool = getPgPool();
  if (!pool) {
    return jsonWithLeakGuard({ error: "db_unconfigured", orders: [] }, "bongsim.mypage.orders.list", { status: 503 });
  }

  try {
    const r = await pool.query<{
      order_id: string;
      order_number: string;
      status: string;
      grand_total_krw: string;
      created_at: Date;
      plan_name: string | null;
      option_label: string | null;
      allowance_label: string | null;
      topups: TopupRow[] | null;
    }>(
      `SELECT
         o.order_id::text AS order_id,
         o.order_number,
         o.status,
         o.grand_total_krw::text AS grand_total_krw,
         o.created_at,
         (SELECT l.snapshot->>'plan_name' FROM bongsim_order_line l WHERE l.order_id = o.order_id ORDER BY l.created_at ASC LIMIT 1) AS plan_name,
         (SELECT l.snapshot->>'option_label' FROM bongsim_order_line l WHERE l.order_id = o.order_id ORDER BY l.created_at ASC LIMIT 1) AS option_label,
         (SELECT l.snapshot->>'allowance_label' FROM bongsim_order_line l WHERE l.order_id = o.order_id ORDER BY l.created_at ASC LIMIT 1) AS allowance_label,
         COALESCE(
           (SELECT json_agg(json_build_object(
               'topup_id', t.topup_id,
               'status', t.status,
               'qr_code_img_url', t.qr_code_img_url,
               'smdp', t.smdp,
               'activate_code', t.activate_code,
               'iccid', t.iccid
             ) ORDER BY t.created_at)
             FROM bongsim_fulfillment_topup t
            WHERE t.order_id = o.order_id AND t.supplier_id = 'usimsa'
              AND t.status NOT IN ('canceled', 'failed')),
           '[]'::json
         ) AS topups
       FROM bongsim_order o
       WHERE ($1::text <> '' AND lower(trim(o.buyer_email)) = lower(trim($1)))
          OR ($2::text <> '' AND (o.consents->>'bongtour_user_id') = $2)
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [email, userId],
    );

    const ordersBase = r.rows.map((row) => {
      const planName = row.plan_name?.trim() || "—";
      const { flag, countryLabel } = countryDisplayFromPlanNameKr(planName);
      const topups = (Array.isArray(row.topups) ? row.topups : []).filter((t) =>
        isActiveBongsimTopupStatus(String(t.status ?? "")),
      );
      const primaryQr = topups.find((t) => (t.qr_code_img_url ?? "").trim().length > 0)?.qr_code_img_url ?? null;
      const primarySmdp = topups.find((t) => (t.smdp ?? "").trim().length > 0)?.smdp?.trim() ?? null;
      const primaryActivateCode =
        topups.find((t) => (t.activate_code ?? "").trim().length > 0)?.activate_code?.trim() ?? null;
      const canEsimActions =
        row.status === "delivered" && Boolean(primaryQr || primarySmdp || primaryActivateCode);
      const travelerVerificationIccid = pickPrimaryVerificationIccid(topups);

      return {
        order_id: row.order_id,
        order_number: row.order_number,
        status: row.status,
        display_status: mapDisplayStatus(row.status, topups),
        grand_total_krw: row.grand_total_krw,
        created_at: row.created_at.toISOString(),
        plan_name: planName,
        option_label: row.option_label?.trim() || "",
        allowance_label: row.allowance_label?.trim() || "",
        country_flag: flag,
        country_label: countryLabel,
        topups: topups.map(({ topup_id, status, qr_code_img_url, smdp, activate_code, iccid }) => ({
          topup_id,
          status,
          qr_code_img_url,
          smdp,
          activate_code,
          iccid: iccid?.trim() || null,
        })),
        qr_code_img_url: primaryQr,
        sm_dp_plus_address: primarySmdp,
        activation_code: primaryActivateCode,
        can_show_qr: canEsimActions,
        can_check_usage: canEsimActions,
        requires_traveler_verification: travelerVerificationIccid !== null,
        traveler_verification_iccid: travelerVerificationIccid,
      };
    });

    const orders = await Promise.all(
      ordersBase.map(async (o) => {
        const refundElig = await getRefundEligibility(o.order_id, { skipUsageCheck: true });
        return {
          ...o,
          cancel_eligible: refundElig.eligible,
          cancel_block_reason: refundElig.eligible ? null : refundElig.message,
        };
      }),
    );

    if (orders.length > 0) {
      const ids = orders.map((o) => o.order_id);
      const vr = await pool.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM bongsim_order o
         WHERE o.order_id = ANY($1::uuid[])
           AND (
             ($2::text <> '' AND lower(trim(o.buyer_email)) = lower(trim($2)))
             OR ($3::text <> '' AND (o.consents->>'bongtour_user_id') = $3)
           )`,
        [ids, email, userId],
      );
      if (Number.parseInt(vr.rows[0]?.c ?? "0", 10) !== orders.length) {
        console.error("[bongsim/mypage/orders] scope verification failed");
        return jsonWithLeakGuard({ error: "internal_scope_violation", orders: [] }, "bongsim.mypage.orders.list", {
          status: 500,
        });
      }
    }

    return jsonWithLeakGuard({ orders }, "bongsim.mypage.orders.list");
  } catch (e) {
    console.error("[bongsim/mypage/orders]", e);
    return jsonWithLeakGuard({ error: "db_error", orders: [] }, "bongsim.mypage.orders.list", { status: 500 });
  }
}

function mapDisplayStatus(orderStatus: string, topups: TopupRow[]): string {
  if (orderStatus === "awaiting_payment") return "주문완료";
  if (orderStatus === "paid") return "결제완료";
  if (orderStatus === "delivered") {
    const hasIccidLike = topups.some((t) => t.status === "iccid_ready" || t.status === "delivered");
    if (hasIccidLike) return "사용중";
    return "발송완료";
  }
  if (orderStatus === "failed") return "실패";
  if (orderStatus === "cancelled") return "취소";
  if (orderStatus === "refunded") return "취소";
  if (orderStatus === "refund_requested") return "환불 처리중";
  return orderStatus;
}
