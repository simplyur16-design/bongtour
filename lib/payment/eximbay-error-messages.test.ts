import { describe, expect, it } from "vitest";
import {
  EXIMBAY_CUSTOMER_ERROR_MESSAGES,
  EXIMBAY_CUSTOMER_SUPPORT,
  EXIMBAY_ERROR_DOC_URL_EN,
  EXIMBAY_ERROR_DOC_URL_KO,
  EXIMBAY_GENERIC_MESSAGE_EN,
  EXIMBAY_GENERIC_MESSAGE_KO,
  EXIMBAY_X000_MESSAGE_EN,
  EXIMBAY_X000_MESSAGE_KO,
  appendEximbayRescodeToResumeHref,
  getEximbayCustomerErrorView,
  normalizeEximbayRescode,
} from "@/lib/payment/eximbay-error-messages";

const FORBIDDEN = /유심사|usimsa/i;

describe("eximbay customer error messages", () => {
  it("uses the exact X000 Korean wording and a natural English version", () => {
    expect(EXIMBAY_X000_MESSAGE_KO).toBe(
      "카드사에서 결제를 승인하지 않았어요. 카드 앱에서 해외결제 허용(차단 해제)과 한도를 확인한 뒤 다시 시도하시거나, 다른 카드로 결제해 주세요.",
    );
    const ko = getEximbayCustomerErrorView("x000", "ko");
    const en = getEximbayCustomerErrorView("X000", "en");
    expect(ko.known).toBe(true);
    expect(ko.message).toBe(EXIMBAY_X000_MESSAGE_KO);
    expect(ko.codeLabel).toBe("오류코드 X000");
    expect(en.message).toBe(EXIMBAY_X000_MESSAGE_EN);
    expect(en.codeLabel).toBe("Error code X000");
    expect(en.message).toMatch(/card issuer/i);
    expect(en.message).toMatch(/overseas payments/i);
  });

  it("falls back to a general message and support link for unknown or missing codes", () => {
    const unknown = getEximbayCustomerErrorView("ZZ99", "ko");
    expect(unknown.known).toBe(false);
    expect(unknown.message).toBe(EXIMBAY_GENERIC_MESSAGE_KO);
    expect(unknown.codeLabel).toBe("오류코드 ZZ99");
    expect(unknown.support).toEqual(EXIMBAY_CUSTOMER_SUPPORT.ko);

    const missing = getEximbayCustomerErrorView("", "en");
    expect(missing.code).toBeNull();
    expect(missing.codeLabel).toBeNull();
    expect(missing.message).toBe(EXIMBAY_GENERIC_MESSAGE_EN);
    expect(missing.support.href).toBe("mailto:bongtour24@naver.com");
  });

  it("keeps official sources and does not invent unverified codes", () => {
    expect(EXIMBAY_ERROR_DOC_URL_KO).toContain("developer.eximbay.com");
    expect(EXIMBAY_ERROR_DOC_URL_EN).toContain("/eng/eximbay/api_sdk/code-error.html");
    for (const [code, entry] of Object.entries(EXIMBAY_CUSTOMER_ERROR_MESSAGES)) {
      expect(code).toMatch(/^[A-Z0-9]{3,5}$/);
      expect(entry.sourceUrl).toBe(EXIMBAY_ERROR_DOC_URL_EN);
      expect(entry.officialMessage.length).toBeGreaterThan(0);
      expect(entry.officialDescription.length).toBeGreaterThan(0);
      expect(entry.ko).not.toMatch(FORBIDDEN);
      expect(entry.en).not.toMatch(FORBIDDEN);
    }
    expect(EXIMBAY_CUSTOMER_ERROR_MESSAGES.PC07?.ko).toMatch(/국내에서 발급된 카드/);
    expect(EXIMBAY_CUSTOMER_ERROR_MESSAGES.VE00).toBeUndefined();
    expect(EXIMBAY_CUSTOMER_ERROR_MESSAGES.EX00).toBeUndefined();
  });

  it("never uses supplier names in customer wording or support labels", () => {
    const blob = [
      EXIMBAY_X000_MESSAGE_KO,
      EXIMBAY_X000_MESSAGE_EN,
      EXIMBAY_GENERIC_MESSAGE_KO,
      EXIMBAY_GENERIC_MESSAGE_EN,
      EXIMBAY_CUSTOMER_SUPPORT.ko.label,
      EXIMBAY_CUSTOMER_SUPPORT.ko.href,
      EXIMBAY_CUSTOMER_SUPPORT.en.label,
      ...Object.values(EXIMBAY_CUSTOMER_ERROR_MESSAGES).flatMap((e) => [e.ko, e.en]),
    ].join("\n");
    expect(blob).not.toMatch(FORBIDDEN);
  });

  it("maps TL03 to the official Korean weekly amount limit, not the EN-doc typo", () => {
    const ko = getEximbayCustomerErrorView("TL03", "ko");
    const en = getEximbayCustomerErrorView("TL03", "en");
    expect(ko.known).toBe(true);
    expect(ko.message).toContain("주간 결제 금액 한도");
    expect(ko.message).not.toContain("하루 결제 횟수");
    expect(en.message).toMatch(/weekly amount limit/i);
    expect(en.message).not.toMatch(/daily transaction-count/i);
  });

  it("copies rescode onto the checkout resume URL without changing a success code", () => {
    expect(normalizeEximbayRescode(" x000 ")).toBe("X000");
    expect(
      appendEximbayRescodeToResumeHref(
        "/simplyur/en/checkout?optionApiId=plan-1&failed=1",
        "X000",
      ),
    ).toBe("/simplyur/en/checkout?optionApiId=plan-1&failed=1&rescode=X000");
    expect(appendEximbayRescodeToResumeHref("/simplyur/en/checkout?failed=1", "0000")).toBe(
      "/simplyur/en/checkout?failed=1",
    );
  });
});
