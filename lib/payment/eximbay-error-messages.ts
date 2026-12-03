/**
 * Display-only map from Eximbay rescode to a customer message (KO/EN).
 * Does not change payment request, signature, or provider settings.
 *
 * Official sources (retrieved 2026-12-03):
 * - https://developer.eximbay.com/eximbay/api_sdk/code-error.html
 * - https://developer.eximbay.com/eng/eximbay/api_sdk/code-error.html
 */

export const EXIMBAY_ERROR_DOC_URL_KO =
  "https://developer.eximbay.com/eximbay/api_sdk/code-error.html";
export const EXIMBAY_ERROR_DOC_URL_EN =
  "https://developer.eximbay.com/eng/eximbay/api_sdk/code-error.html";

/** 사장님 12/03 19:46 지정 문구 — 글자 그대로 쓴다. */
export const EXIMBAY_X000_MESSAGE_KO =
  "카드사에서 결제를 승인하지 않았어요. 카드 앱에서 해외결제 허용(차단 해제)과 한도를 확인한 뒤 다시 시도하시거나, 다른 카드로 결제해 주세요.";

export const EXIMBAY_X000_MESSAGE_EN =
  "Your card issuer did not approve this payment. In your card app, allow overseas payments (turn off any block) and check your limit, then try again, or pay with a different card.";

export const EXIMBAY_GENERIC_MESSAGE_KO =
  "결제가 완료되지 않았어요. 잠시 후 다시 시도하시거나 다른 카드로 결제해 주세요. 계속 실패하면 고객센터로 문의해 주세요.";

export const EXIMBAY_GENERIC_MESSAGE_EN =
  "The payment was not completed. Please try again in a moment or use a different card. If it still fails, contact customer support.";

/** 사이트에 이미 쓰는 고객센터 경로·이메일. 고객 문구에 공급사 이름을 넣지 않는다. */
export const EXIMBAY_CUSTOMER_SUPPORT = {
  ko: {
    href: "/travel/esim/help/customer-support",
    label: "고객센터",
  },
  en: {
    href: "mailto:bongtour24@naver.com",
    label: "bongtour24@naver.com",
  },
} as const;

export type EximbayCustomerLocale = "ko" | "en";

export type EximbayErrorMessageEntry = {
  /** Official developer doc used to write this message. */
  sourceUrl: string;
  officialMessage: string;
  officialDescription: string;
  ko: string;
  en: string;
};

function doc(officialMessage: string, officialDescription: string, ko: string, en: string): EximbayErrorMessageEntry {
  return {
    sourceUrl: EXIMBAY_ERROR_DOC_URL_EN,
    officialMessage,
    officialDescription,
    ko,
    en,
  };
}

function wallet(nameKo: string, nameEn: string, officialMessage: string, officialDescription: string): EximbayErrorMessageEntry {
  return doc(
    officialMessage,
    officialDescription,
    `${nameKo}에서 결제를 승인하지 않았어요. 다시 시도하시거나 다른 결제 수단으로 결제해 주세요.`,
    `${nameEn} did not approve this payment. Please try again or use a different payment method.`,
  );
}

function commError(officialMessage: string, officialDescription: string): EximbayErrorMessageEntry {
  return doc(
    officialMessage,
    officialDescription,
    "결제 연결에 문제가 생겼어요. 잠시 후 다시 시도해 주세요. 계속 실패하면 고객센터로 문의해 주세요.",
    "There was a problem connecting to the payment service. Please try again in a moment. If it still fails, contact customer support.",
  );
}

/**
 * Customer-facing codes only, each taken from Eximbay's official error-code page.
 * Technical merchant/system codes are omitted and fall back to the generic message.
 */
export const EXIMBAY_CUSTOMER_ERROR_MESSAGES: Readonly<Record<string, EximbayErrorMessageEntry>> = {
  X000: doc(
    "Card payment fail",
    "Declined by the cross-border card-issuing bank (please refer to the resmsg)",
    EXIMBAY_X000_MESSAGE_KO,
    EXIMBAY_X000_MESSAGE_EN,
  ),
  X003: wallet("알리페이", "Alipay", "Alipay payment fail", "Alipay payment declined"),
  X006: wallet("페이팔", "PayPal", "Paypal payment fail", "Paypal payment declined"),
  X017: wallet("텐페이", "Tenpay", "Tenpay payment fail", "Tenpay payment declined"),
  X023: wallet("이컨텍스트", "Econtext", "Econtext payment fail", "Econtext payment declined"),
  X025: wallet("롯데유팝", "Lotte Upop", "LotteUpop payment fail", "LotteUpop payment declined"),
  X026: wallet("몰페이", "Molpay", "Molpay payment fail", "Molpay payment declined"),
  X033: wallet("삼성유팝", "Samsung Upop", "SamSungUpop payment fail", "SamSungUpop payment declined"),
  X035: wallet("위챗", "WeChat", "Wechat payment fail", "Wechat payment declined"),
  X037: wallet("비씨유팝", "BC Upop", "BcUpop payment fail", "BcUpop payment declined"),
  X039: wallet("차이나피엔알", "ChinaPnR", "ChinaPnR payment fail", "ChinaPnR payment declined"),
  X041: wallet("신한유팝", "Shinhan Upop", "ShinHanUpop payment fail", "ShinHanUpop payment declined"),
  X042: wallet("카카오페이", "KakaoPay", "KakaoPay payment fail", "KakaoPay payment declined"),
  X048: wallet("토스", "Toss", "Toss payment fail", "Toss payment declined"),
  X049: wallet("페이팔", "PayPal", "Paypal payment fail", "Paypal payment declined"),
  X050: wallet("베스트페이", "BestPay", "BestPay payment fail", "BestPay payment declined"),
  X051: wallet("얀덱스", "Yandex", "Yandex payment fail", "Yandex payment declined"),
  X052: doc(
    "SettleBank payment fail",
    "Incorrect page callback (not related to the settle bank transaction decline)",
    "결제 결과가 올바르게 전달되지 않았어요. 다시 시도해 주세요. 계속 실패하면 고객센터로 문의해 주세요.",
    "The payment result was not delivered correctly. Please try again. If it still fails, contact customer support.",
  ),
  X053: wallet("엔티티", "NTT", "NTT payment fail", "NTT payment declined"),
  X054: wallet("페이코", "PAYCO", "PAYCO payment fail", "PAYCO payment declined"),
  X055: wallet("알리페이플러스", "Alipay+", "Alipayplus payment fail", "Alipayplus payment declined"),
  X056: wallet("스마일페이", "SmilePay", "SmilePay payment fail", "SmilePay payment declined"),
  X059: wallet("네이버페이", "Naver Pay", "NaverPay payment fail", "NaverPay payment declined"),
  X060: wallet("사이버소스", "Cybersource", "Cybs payment fail", "Cybs payment declined"),
  X070: wallet("클라르나", "Klarna", "Klarna payment fail", "Klarna payment declined"),
  // Official doc lists GrabPay, ShopeePay, JkoPay, and PayPay under the same code.
  X071: doc(
    "GrabPay / Shopeepay / Jkopay / Paypay payment fail",
    "GrabPay, Shopeepay, Jkopay, or Paypay payment declined",
    "선택한 결제 수단에서 결제를 승인하지 않았어요. 다시 시도하시거나 다른 결제 수단으로 결제해 주세요.",
    "The selected payment method did not approve this payment. Please try again or use a different payment method.",
  ),
  X072: wallet("페이페이", "PayPay", "Paypay payment fail", "Paypay payment declined"),
  X073: wallet("유니피페이", "Unifipay", "Unifipay payment fail", "Unifipay payment declined"),
  XXXX: doc(
    "Cancellation of transaction",
    "Transaction cancelled by customer",
    "결제가 취소되었어요. 다시 결제를 진행해 주세요.",
    "The payment was cancelled. Please try the payment again when you are ready.",
  ),

  HE00: doc(
    "Invalid card number",
    "Invalid card number",
    "카드 번호가 올바르지 않아요. 카드 번호를 확인한 뒤 다시 시도해 주세요.",
    "The card number is not valid. Please check the number and try again.",
  ),
  HE01: doc(
    "Invalid expiry date",
    "Invalid expiry date",
    "카드 유효기간이 올바르지 않아요. 유효기간을 확인한 뒤 다시 시도해 주세요.",
    "The card expiry date is not valid. Please check the date and try again.",
  ),
  HE02: doc(
    "Invalid cvc",
    "Invalid cvc",
    "카드 CVC(CVV) 번호가 올바르지 않아요. 숫자를 확인한 뒤 다시 시도해 주세요.",
    "The card CVC (CVV) is not valid. Please check the number and try again.",
  ),
  HE07: doc(
    "Invalid email",
    "Email validation error",
    "이메일 주소가 올바르지 않아요. 이메일을 확인한 뒤 다시 시도해 주세요.",
    "The email address is not valid. Please check it and try again.",
  ),
  HE09: doc(
    "Invalid 3DS data",
    "Missing 3DS authentication data or 3DS version error",
    "카드 추가 인증(3DS) 정보가 올바르지 않아요. 인증을 마친 뒤 다시 시도해 주세요.",
    "Card authentication (3-D Secure) information was missing or incorrect. Please complete authentication and try again.",
  ),
  HE10: doc(
    "Invalid card bin",
    "Unauthorized Card BIN",
    "이 카드는 이 결제에 사용할 수 없어요. 다른 카드로 결제해 주세요.",
    "This card cannot be used for this payment. Please pay with a different card.",
  ),
  HE11: doc(
    "Passkey authentication not completed",
    "Passkey authentication not completed",
    "패스키 인증이 완료되지 않았어요. 인증을 마친 뒤 다시 시도해 주세요.",
    "Passkey authentication was not completed. Please finish authentication and try again.",
  ),
  HE12: doc(
    "Passkey not supported card",
    "Passkey not supported card",
    "이 카드는 패스키 인증을 지원하지 않아요. 다른 카드로 결제해 주세요.",
    "This card does not support passkey authentication. Please pay with a different card.",
  ),

  PC04: doc(
    "Not supprot payment method",
    "Payment methods not available (request currency, payment method need to be verified)",
    "이 결제 수단은 지금 사용할 수 없어요. 다른 결제 수단으로 시도해 주세요.",
    "This payment method is not available right now. Please try a different payment method.",
  ),
  PC05: doc(
    "Not supprot card",
    "For cross-border merchants, only Kookmin Card, BC Card, and Shinhan Card are available",
    "이 해외결제에는 국민·비씨·신한카드만 사용할 수 있어요. 해당 카드나 다른 결제 수단으로 시도해 주세요.",
    "For this cross-border payment, only Kookmin, BC, and Shinhan cards can be used. Please try one of those cards or another payment method.",
  ),
  PC07: doc(
    "Credit cards issued in korea cannot be used",
    "Korean local cards cannot be used for cross-border payments",
    "국내에서 발급된 카드는 이 해외결제에 사용할 수 없어요. 다른 카드로 결제해 주세요.",
    "Cards issued in Korea cannot be used for this cross-border payment. Please pay with a different card.",
  ),
  PC08: doc(
    "Minimum amount error",
    "Requests for authorization amounts smaller than the minimum required amount will be declined",
    "결제 금액이 최소 승인 금액보다 작아 결제가 거절되었어요. 다른 상품을 고르거나 고객센터로 문의해 주세요.",
    "The payment amount is below the minimum that can be authorized. Please choose another plan or contact customer support.",
  ),
  PC14: doc(
    "Not support debit card",
    "Nonghyup debit card is not supported(RM)",
    "농협 체크카드는 이 결제에 사용할 수 없어요. 다른 카드로 결제해 주세요.",
    "Nonghyup debit cards cannot be used for this payment. Please pay with a different card.",
  ),
  PC38: doc(
    "This card can not be used.",
    "Business credit card is not supported",
    "법인카드는 이 결제에 사용할 수 없어요. 다른 카드로 결제해 주세요.",
    "Business credit cards cannot be used for this payment. Please pay with a different card.",
  ),
  PC40: doc(
    "Card company and card number mismatch",
    "The credit card company entered by the customer does not match the card number",
    "선택한 카드사와 카드 번호가 일치하지 않아요. 카드 정보를 확인한 뒤 다시 시도해 주세요.",
    "The card brand you selected does not match the card number. Please check the details and try again.",
  ),
  PC42: doc(
    "Not Support Domestic Personal Card",
    "Local persoanl card is not supported",
    "국내 개인 카드는 이 결제에 사용할 수 없어요. 다른 카드로 결제해 주세요.",
    "Domestic personal cards cannot be used for this payment. Please pay with a different card.",
  ),
  PC43: doc(
    "Not support card",
    "Cards other than VISA, MASTER, and JCB cannot be used for DCC local currency payments",
    "이 결제에는 Visa, Mastercard, JCB 카드만 사용할 수 있어요. 다른 카드로 결제해 주세요.",
    "Only Visa, Mastercard, and JCB cards can be used for this payment. Please pay with a different card.",
  ),
  PC45: doc(
    "Not support card",
    "Russian-issued cards cannot be used",
    "러시아에서 발급된 카드는 이 결제에 사용할 수 없어요. 다른 카드로 결제해 주세요.",
    "Cards issued in Russia cannot be used for this payment. Please pay with a different card.",
  ),

  TL00: doc(
    "Decline",
    "Decline: Exceeds the per-transaction amount limit",
    "한 건 결제 한도를 넘어서 결제가 거절되었어요. 한도를 확인한 뒤 다시 시도하시거나 다른 카드로 결제해 주세요.",
    "This payment exceeds the per-transaction amount limit. Please check the limit and try again, or pay with a different card.",
  ),
  TL01: doc(
    "Decline",
    "Decline: exceeds the daily transaction amount limit per card",
    "이 카드의 하루 결제 금액 한도를 넘어서 결제가 거절되었어요. 한도를 확인한 뒤 다시 시도하시거나 다른 카드로 결제해 주세요.",
    "This payment exceeds the daily amount limit for this card. Please check the limit and try again, or pay with a different card.",
  ),
  TL02: doc(
    "Decline",
    "Decline: exceeds number of daily transaction limit per card",
    "이 카드의 하루 결제 횟수 한도를 넘어서 결제가 거절되었어요. 다른 카드로 결제해 주세요.",
    "This payment exceeds the daily transaction-count limit for this card. Please pay with a different card.",
  ),
  TL03: doc(
    "Decline",
    "Decline: Exceeds the weekly transaction amount limit per card",
    "이 카드의 주간 결제 금액 한도를 넘어서 결제가 거절되었어요. 한도를 확인한 뒤 다시 시도하시거나 다른 카드로 결제해 주세요.",
    "This payment exceeds the weekly amount limit for this card. Please check the limit and try again, or pay with a different card.",
  ),
  TL04: doc(
    "Decline",
    "Decline: Exceeds the weekly transaction count limit per card",
    "이 카드의 주간 결제 횟수 한도를 넘어서 결제가 거절되었어요. 다른 카드로 결제해 주세요.",
    "This payment exceeds the weekly transaction-count limit for this card. Please pay with a different card.",
  ),
  TL05: doc(
    "Decline",
    "Decline: Exceeds the monthly transaction amount limit per card",
    "이 카드의 월 결제 금액 한도를 넘어서 결제가 거절되었어요. 한도를 확인한 뒤 다시 시도하시거나 다른 카드로 결제해 주세요.",
    "This payment exceeds the monthly amount limit for this card. Please check the limit and try again, or pay with a different card.",
  ),
  TL06: doc(
    "Decline",
    "Decline: Exceeds the monthly transaction count limit per card",
    "이 카드의 월 결제 횟수 한도를 넘어서 결제가 거절되었어요. 다른 카드로 결제해 주세요.",
    "This payment exceeds the monthly transaction-count limit for this card. Please pay with a different card.",
  ),
  TL11: doc(
    "Decline",
    "Decline: exceeds the daily transaction amount limit per IP",
    "오늘 이 환경에서 결제할 수 있는 금액 한도를 넘었어요. 잠시 후 다시 시도하시거나 고객센터로 문의해 주세요.",
    "The daily payment amount limit for this connection has been exceeded. Please try again later or contact customer support.",
  ),
  TL12: doc(
    "Decline",
    "Decline: Exceeds the daily transaction count limit per IP",
    "오늘 이 환경에서 결제할 수 있는 횟수 한도를 넘었어요. 잠시 후 다시 시도하시거나 고객센터로 문의해 주세요.",
    "The daily payment count limit for this connection has been exceeded. Please try again later or contact customer support.",
  ),
  TL13: doc(
    "Decline",
    "Decline: Exceeds the weekly transaction amount limit per IP",
    "이번 주 이 환경에서 결제할 수 있는 금액 한도를 넘었어요. 잠시 후 다시 시도하시거나 고객센터로 문의해 주세요.",
    "The weekly payment amount limit for this connection has been exceeded. Please try again later or contact customer support.",
  ),
  TL14: doc(
    "Decline",
    "Decline: Exceeds the weekly transaction count limit per IP",
    "이번 주 이 환경에서 결제할 수 있는 횟수 한도를 넘었어요. 잠시 후 다시 시도하시거나 고객센터로 문의해 주세요.",
    "The weekly payment count limit for this connection has been exceeded. Please try again later or contact customer support.",
  ),
  TL15: doc(
    "Decline",
    "Decline: Exceeds the monthlyy transaction amount limit per IP",
    "이번 달 이 환경에서 결제할 수 있는 금액 한도를 넘었어요. 잠시 후 다시 시도하시거나 고객센터로 문의해 주세요.",
    "The monthly payment amount limit for this connection has been exceeded. Please try again later or contact customer support.",
  ),
  TL16: doc(
    "Decline",
    "Decline: Exceeds the monthlyy transaction count limit per IP",
    "이번 달 이 환경에서 결제할 수 있는 횟수 한도를 넘었어요. 잠시 후 다시 시도하시거나 고객센터로 문의해 주세요.",
    "The monthly payment count limit for this connection has been exceeded. Please try again later or contact customer support.",
  ),

  TS01: doc(
    "Decline - 3DS",
    "3DS authentification failure (3D-not enrolled)",
    "카드 추가 인증(3DS)에 실패했어요. 카드가 추가 인증을 지원하는지 확인한 뒤 다시 시도하시거나, 다른 카드로 결제해 주세요.",
    "Card authentication (3-D Secure) failed because this card is not enrolled. Please check whether the card supports authentication, or pay with a different card.",
  ),
  TS02: doc(
    "Decline - 3DS",
    "3DS authentification failure (Cardholder Authentication Unavailable)",
    "카드 추가 인증(3DS)을 지금 진행할 수 없어요. 잠시 후 다시 시도하시거나 다른 카드로 결제해 주세요.",
    "Card authentication (3-D Secure) is not available right now. Please try again later or pay with a different card.",
  ),
  TS03: doc(
    "Decline - 3DS",
    "3DS authentification failure (Error)",
    "카드 추가 인증(3DS) 중에 오류가 났어요. 다시 시도하시거나 다른 카드로 결제해 주세요.",
    "There was an error during card authentication (3-D Secure). Please try again or pay with a different card.",
  ),
  TS21: doc(
    "Decline - 3DS",
    "3DS authentification failure (Authentication is not completed)",
    "카드 추가 인증(3DS)이 완료되지 않았어요. 인증을 마친 뒤 다시 시도해 주세요.",
    "Card authentication (3-D Secure) was not completed. Please finish authentication and try again.",
  ),
  TS22: doc(
    "Decline - 3DS",
    '3DS authentification failure (Customer was presented with the authentication screen however either clicked the "exit" option or was unable to provide the correct password)',
    "카드 추가 인증(3DS)이 완료되지 않았어요. 인증 화면에서 나가셨거나 비밀번호가 맞지 않았을 수 있어요. 다시 시도해 주세요.",
    "Card authentication (3-D Secure) was not completed. You may have left the authentication screen, or the password may have been incorrect. Please try again.",
  ),

  W998: doc(
    "Expired payment request",
    "The payment request has expired (10min)",
    "결제 요청 시간이 만료되었어요. 처음부터 다시 시도해 주세요.",
    "The payment request has expired. Please start the payment again.",
  ),

  EE00: commError("Connect Error", "Communication connection error between payment service providers"),
  EE01: commError("Write Error", "Communication errors occurred between payment service providers during the write process"),
  EE02: commError("Read Error", "Communication errors occurred between payment service providers during the read process"),
  EE99: commError("Communication Error", "Undefined communication errors occurred between payment service providers"),
  EM00: commError(
    "Internal server error occurred",
    "Request can’t be processed due to server disconnection. Please try again later",
  ),
  IE00: commError("Connect Error", "GW Communication connection error"),
  IE01: commError("Write Error", "GW Communication errors occurred during the write process"),
  IE02: commError("Read Error", "GW Communication errors occurred during the read process"),
  IE03: commError("Communication Error", "An internal communication error occurred between Pods"),
  IE99: commError("Communication Error", "Undefined communication errors occurred"),
};

export function normalizeEximbayRescode(code?: string | null): string {
  return (code ?? "").trim().toUpperCase();
}

export function isEximbaySuccessRescode(code?: string | null): boolean {
  const normalized = normalizeEximbayRescode(code);
  return !normalized || normalized === "0000";
}

export type EximbayCustomerErrorView = {
  code: string | null;
  known: boolean;
  message: string;
  codeLabel: string | null;
  support: (typeof EXIMBAY_CUSTOMER_SUPPORT)[EximbayCustomerLocale];
  sourceUrl: string | null;
};

export function getEximbayCustomerErrorView(
  code: string | null | undefined,
  locale: EximbayCustomerLocale,
): EximbayCustomerErrorView {
  const normalized = normalizeEximbayRescode(code);
  const displayCode = normalized && normalized !== "0000" ? normalized : null;
  const entry = displayCode ? EXIMBAY_CUSTOMER_ERROR_MESSAGES[displayCode] : undefined;
  const generic = locale === "ko" ? EXIMBAY_GENERIC_MESSAGE_KO : EXIMBAY_GENERIC_MESSAGE_EN;
  const message = entry ? entry[locale] : generic;
  const codeLabel = displayCode
    ? locale === "ko"
      ? `오류코드 ${displayCode}`
      : `Error code ${displayCode}`
    : null;
  return {
    code: displayCode,
    known: Boolean(entry),
    message,
    codeLabel,
    support: EXIMBAY_CUSTOMER_SUPPORT[locale],
    sourceUrl: entry?.sourceUrl ?? null,
  };
}

/**
 * After Eximbay returns to return_url, copy rescode onto the checkout resume URL
 * so the order screen can show the same customer message. Display-only.
 */
export function appendEximbayRescodeToResumeHref(href: string, rescode: string | null | undefined): string {
  const code = normalizeEximbayRescode(rescode);
  if (!href.trim() || !code || code === "0000") return href;
  try {
    const absolute = href.startsWith("http://") || href.startsWith("https://");
    const url = absolute ? new URL(href) : new URL(href, "https://bongtour.com");
    url.searchParams.set("failed", "1");
    url.searchParams.set("rescode", code);
    if (absolute) return url.toString();
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    const joiner = href.includes("?") ? "&" : "?";
    return `${href}${joiner}failed=1&rescode=${encodeURIComponent(code)}`;
  }
}

export function eximbayCustomerLocaleFromSimplyur(locale: string | null | undefined): EximbayCustomerLocale {
  return locale === "ko" ? "ko" : "en";
}
