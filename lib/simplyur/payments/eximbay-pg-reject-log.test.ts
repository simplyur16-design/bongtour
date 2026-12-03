import { describe, expect, it } from "vitest";
import {
  buildEximbayConfirmRejectLastError,
  EXIMBAY_CONFIRM_REJECT_KIND,
  eximbayConfirmRejectLogFields,
  isEximbaySensitiveResponseKey,
  sanitizeEximbayResponseRecord,
} from "@/lib/simplyur/payments/eximbay-pg-reject-log";
import { parseEximbayPayerAuthFromLastError } from "@/lib/simplyur/payments/eximbay-payer-auth-store";

describe("sanitizeEximbayResponseRecord", () => {
  it("redacts fgkey, signatures, keys, and card fields; keeps rescode/resmsg/transaction_id", () => {
    const out = sanitizeEximbayResponseRecord({
      rescode: "VE00",
      resmsg: "Invalid fgkey",
      transaction_id: "TXN_SAFE_001",
      mid: "PLACEHOLDER_MID",
      currency: "USD",
      amount: "12.00",
      fgkey: "0E9BE04BA239A519E68171F26B68604ADA0A85C8350DBF5C8C0FCCF98461DB09",
      sign: "SHOULD_NOT_APPEAR_AS_VALUE",
      signature: "SIG_SECRET",
      signkey: "KEY_SECRET",
      api_key: "test_SHOULD_NOT_STORE",
      card_number: "4000000000000002",
      card_number1: "4000",
      card_number4: "0002",
      cvv: "123",
      card_holder: "TESTP",
    });
    expect(out).not.toBeNull();
    expect(out!.rescode).toBe("VE00");
    expect(out!.resmsg).toBe("Invalid fgkey");
    expect(out!.transaction_id).toBe("TXN_SAFE_001");
    expect(out!.currency).toBe("USD");
    expect(out!.amount).toBe("12.00");
    expect(out!.fgkey).toBe("[redacted]");
    expect(out!.sign).toBe("[redacted]");
    expect(out!.signature).toBe("[redacted]");
    expect(out!.signkey).toBe("[redacted]");
    expect(out!.api_key).toBe("[redacted]");
    expect(out!.card_number).toBe("[redacted]");
    expect(out!.card_number1).toBe("[redacted]");
    expect(out!.card_number4).toBe("[redacted]");
    expect(out!.cvv).toBe("[redacted]");
    expect(out!.card_holder).toBe("[redacted]");
    const dumped = JSON.stringify(out);
    expect(dumped).not.toContain("0E9BE04BA239A519");
    expect(dumped).not.toContain("SHOULD_NOT_APPEAR_AS_VALUE");
    expect(dumped).not.toContain("SIG_SECRET");
    expect(dumped).not.toContain("KEY_SECRET");
    expect(dumped).not.toContain("test_SHOULD_NOT_STORE");
    expect(dumped).not.toContain("4000000000000002");
  });

  it("masks PAN-like digits inside otherwise allowed string fields", () => {
    const out = sanitizeEximbayResponseRecord({
      resmsg: "declined for 4000 0000 0000 0002",
    });
    expect(String(out!.resmsg)).not.toMatch(/4000 0000 0000 0002/);
    expect(String(out!.resmsg)).toContain("[redacted]");
  });

  it("treats known secret keys as sensitive", () => {
    expect(isEximbaySensitiveResponseKey("fgkey")).toBe(true);
    expect(isEximbaySensitiveResponseKey("FGKey")).toBe(true);
    expect(isEximbaySensitiveResponseKey("card_number")).toBe(true);
    expect(isEximbaySensitiveResponseKey("rescode")).toBe(false);
    expect(isEximbaySensitiveResponseKey("resmsg")).toBe(false);
    expect(isEximbaySensitiveResponseKey("transaction_id")).toBe(false);
    expect(isEximbaySensitiveResponseKey("amount")).toBe(false);
  });
});

describe("buildEximbayConfirmRejectLastError", () => {
  it("stores code/message/transaction_id and a sanitized response; preserves payer_auth_id", () => {
    const payload = buildEximbayConfirmRejectLastError({
      reason: "eximbay_confirm_failed",
      rescode: "X000",
      resmsg: "Card payment fail",
      httpStatus: 200,
      payerAuthId: "PAUTH_KEEP_ME",
      raw: {
        rescode: "X000",
        resmsg: "Card payment fail",
        transaction_id: "EXIM_TX_99",
        fgkey: "FFFFEEEE",
        card_number: "5122969999999996",
      },
    });
    expect(payload.kind).toBe(EXIMBAY_CONFIRM_REJECT_KIND);
    expect(payload.code).toBe("X000");
    expect(payload.message).toBe("Card payment fail");
    expect(payload.transaction_id).toBe("EXIM_TX_99");
    expect(payload.payer_auth_id).toBe("PAUTH_KEEP_ME");
    expect(payload.response?.fgkey).toBe("[redacted]");
    expect(payload.response?.card_number).toBe("[redacted]");
    const dumped = JSON.stringify(payload);
    expect(dumped).not.toContain("FFFFEEEE");
    expect(dumped).not.toContain("5122969999999996");
    expect(parseEximbayPayerAuthFromLastError(payload)).toBe("PAUTH_KEEP_ME");

    const log = JSON.stringify(eximbayConfirmRejectLogFields(payload));
    expect(log).not.toContain("FFFFEEEE");
    expect(log).not.toContain("5122969999999996");
    expect(log).toContain("X000");
  });
});
