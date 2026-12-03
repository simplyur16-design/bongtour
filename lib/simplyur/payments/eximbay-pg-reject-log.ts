/**
 * Persist / log Eximbay confirm rejects without card numbers, keys, signatures, or fgkey.
 * last_error keeps payer_auth_id when already stored so complete-pa retries still work.
 */
import { getPgPool } from "@/lib/bongsim/db/pool";

export const EXIMBAY_CONFIRM_REJECT_KIND = "eximbay_confirm_reject" as const;

export const EXIMBAY_PG_REJECT_CODE_MAX = 32;
export const EXIMBAY_PG_REJECT_MESSAGE_MAX = 200;
export const EXIMBAY_PG_REJECT_ID_MAX = 64;
export const EXIMBAY_PG_REJECT_STRING_MAX = 200;
export const EXIMBAY_PG_REJECT_DEPTH_MAX = 6;
export const EXIMBAY_PG_REJECT_KEYS_MAX = 40;

const REDACTED = "[redacted]";

/** Field names that must never be stored or logged (value replaced with [redacted]). */
const SENSITIVE_KEY_RE =
  /(?:^|[_-])(?:fgkey|sign(?:ature|key)?|hash(?:key)?|secret|password|passphrase|authorization|api[_-]?key|access[_-]?token|auth[_-]?token|card(?:[_-]?number|_?no|_?num)?\d*|pan|cvv|cvc|cvc2|cavv|track[12]?|expiry|exp(?:_?month|_?year|_?date)?|card[_-]?holder)(?:$|[_-])/i;

const SENSITIVE_KEY_EXACT =
  /^(?:fgkey|sign|signature|signkey|hash|secret|password|authorization|apikey|api_key|access_token|auth_token|card|cardnumber|card_number|card_no|card_num|card_number1|card_number4|pan|cvv|cvc|cvc2|cavv|track1|track2|expiry|expmonth|expyear|expdate|card_holder|cardholder)$/i;

/** 13–19 digit sequences (with optional spaces/dashes) look like PANs. */
const CARD_NUMBER_RE = /(?:\d[ -]*?){13,19}/g;

export type EximbayConfirmRejectLastError = {
  kind: typeof EXIMBAY_CONFIRM_REJECT_KIND;
  code: string | null;
  message: string | null;
  at: string;
  reason: string;
  http_status: number | null;
  transaction_id: string | null;
  payer_auth_id?: string;
  response: Record<string, unknown> | null;
};

export function clipPgRejectText(
  value: string | null | undefined,
  max: number,
): string | null {
  const t = (value ?? "").trim();
  if (!t) return null;
  const noCard = t.replace(CARD_NUMBER_RE, REDACTED);
  return noCard.slice(0, max);
}

export function isEximbaySensitiveResponseKey(key: string): boolean {
  const k = key.trim();
  if (!k) return false;
  if (SENSITIVE_KEY_EXACT.test(k)) return true;
  return SENSITIVE_KEY_RE.test(k);
}

export function sanitizeEximbayResponseValue(
  value: unknown,
  depth = 0,
): unknown {
  if (depth > EXIMBAY_PG_REJECT_DEPTH_MAX) return REDACTED;
  if (value == null) return value;
  if (typeof value === "string") {
    return clipPgRejectText(value, EXIMBAY_PG_REJECT_STRING_MAX);
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((v) => sanitizeEximbayResponseValue(v, depth + 1));
  }
  if (typeof value === "object") {
    return sanitizeEximbayResponseRecord(value as Record<string, unknown>, depth);
  }
  return null;
}

export function sanitizeEximbayResponseRecord(
  raw: Record<string, unknown> | null | undefined,
  depth = 0,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (n >= EXIMBAY_PG_REJECT_KEYS_MAX) break;
    n += 1;
    if (isEximbaySensitiveResponseKey(key)) {
      out[key] = REDACTED;
      continue;
    }
    out[key] = sanitizeEximbayResponseValue(value, depth + 1);
  }
  return out;
}

export function buildEximbayConfirmRejectLastError(input: {
  reason: string;
  rescode?: string | null;
  resmsg?: string | null;
  httpStatus?: number | null;
  transactionId?: string | null;
  payerAuthId?: string | null;
  raw?: Record<string, unknown> | null;
}): EximbayConfirmRejectLastError {
  const response = input.raw ? sanitizeEximbayResponseRecord(input.raw) : null;
  const txFromRaw =
    response && typeof response.transaction_id === "string"
      ? response.transaction_id
      : response && typeof response.transid === "string"
        ? response.transid
        : null;
  const payerAuth = clipPgRejectText(input.payerAuthId, EXIMBAY_PG_REJECT_ID_MAX);
  const payload: EximbayConfirmRejectLastError = {
    kind: EXIMBAY_CONFIRM_REJECT_KIND,
    code: clipPgRejectText(input.rescode, EXIMBAY_PG_REJECT_CODE_MAX),
    message: clipPgRejectText(input.resmsg, EXIMBAY_PG_REJECT_MESSAGE_MAX),
    at: new Date().toISOString(),
    reason: clipPgRejectText(input.reason, EXIMBAY_PG_REJECT_STRING_MAX) ?? "eximbay_confirm_failed",
    http_status: typeof input.httpStatus === "number" ? input.httpStatus : null,
    transaction_id:
      clipPgRejectText(input.transactionId, EXIMBAY_PG_REJECT_ID_MAX) ??
      (typeof txFromRaw === "string" ? txFromRaw.slice(0, EXIMBAY_PG_REJECT_ID_MAX) : null),
    response,
  };
  if (payerAuth) payload.payer_auth_id = payerAuth;
  return payload;
}

/** Safe subset for console.warn — same redaction as last_error. */
export function eximbayConfirmRejectLogFields(
  payload: EximbayConfirmRejectLastError,
): Record<string, unknown> {
  return {
    reason: payload.reason,
    rescode: payload.code,
    resmsg: payload.message,
    http_status: payload.http_status,
    transaction_id: payload.transaction_id,
    response: payload.response,
  };
}

export async function recordEximbayConfirmRejectLastError(
  paymentAttemptId: string,
  payload: EximbayConfirmRejectLastError,
): Promise<{ ok: true } | { ok: false; reason: "db_unconfigured" | "unknown_attempt" | "db_error" }> {
  const pool = getPgPool();
  if (!pool) return { ok: false, reason: "db_unconfigured" };
  const id = paymentAttemptId.trim();
  if (!id) return { ok: false, reason: "unknown_attempt" };

  try {
    const r = await pool.query(
      `UPDATE bongsim_payment_attempt
       SET last_error = $2::jsonb, updated_at = now()
       WHERE payment_attempt_id = $1::uuid
         AND status NOT IN ('captured', 'refunded', 'cancelled')`,
      [id, JSON.stringify(payload)],
    );
    if ((r.rowCount ?? 0) < 1) return { ok: false, reason: "unknown_attempt" };
    return { ok: true };
  } catch {
    return { ok: false, reason: "db_error" };
  }
}
