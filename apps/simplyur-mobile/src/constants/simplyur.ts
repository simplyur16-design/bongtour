import { SIMPLYUR_PALETTE } from './palette';

/** Sync with BONGTOUR/lib/simplyur/constants.ts — foreign visitors to Korea only */
export const SIMPLYUR_AUDIENCE = 'foreign-visitors-korea-esim' as const;

export const SIMPLYUR_LOCALES = ['en', 'ja', 'zh', 'zh-TW', 'vi', 'fr', 'es'] as const;
export type SimplyurLocale = (typeof SIMPLYUR_LOCALES)[number];

/** Locales the bongtour.com server/web pages know. App-only UI locales (fr, es — owner 2026-12-11) use English content from the server. */
export type SimplyurServerLocale = 'en' | 'ja' | 'zh' | 'zh-TW' | 'vi';

export function toServerLocale(locale: SimplyurLocale): SimplyurServerLocale {
  return locale === 'fr' || locale === 'es' ? 'en' : locale;
}

export const DEFAULT_LOCALE: SimplyurLocale = 'en';
export const DEFAULT_COUNTRY = 'kr' as const;

/**
 * Buy → in-app Eximbay checkout WebView (mobile UI).
 * Override: EXPO_PUBLIC_SIMPLYUR_CHECKOUT_ENABLED=0 to disable.
 * REGRESSION-FREEZE[simplyur-mobile-inapp-eximbay-checkout]: in-app pay flag — manifest
 */
export function isSimplyurCheckoutEnabled(): boolean {
  const raw = (process.env.EXPO_PUBLIC_SIMPLYUR_CHECKOUT_ENABLED ?? '1').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

/** @deprecated use isSimplyurCheckoutEnabled() */
export const SIMPLYUR_CHECKOUT_ENABLED = true;

export const LOCALE_LABELS: Record<SimplyurLocale, string> = {
  en: 'English',
  ja: '日本語',
  zh: '简体中文',
  'zh-TW': '繁體中文',
  vi: 'Tiếng Việt',
  fr: 'Français',
  es: 'Español',
};

/** Compact home/header chip — full label stays in the language modal. */
export const LOCALE_SHORT_LABELS: Record<SimplyurLocale, string> = {
  en: 'EN',
  ja: 'JA',
  zh: '简',
  'zh-TW': '繁',
  vi: 'VI',
  fr: 'FR',
  es: 'ES',
};

export const BRAND = {
  name: 'simplyur',
  audience: SIMPLYUR_AUDIENCE,
  parent: 'Bong Tour Co., Ltd.',
  palette: SIMPLYUR_PALETTE,
  /** Store listing / App Store Connect — ASO SSOT: apps/simplyur-mobile/store-listing/aso/listing.json */
  // REGRESSION-FREEZE[simplyur-aso-listing]: store listing char limits + locale SSOT — manifest
  privacyPolicyPath: '/simplyur/en/legal/privacy',
  supportEmail: 'bongtour24@naver.com',
  /**
   * '고객센터 연결링크' target (owner 11/20 20:43). Same page as lib/bongsim/constants
   * USIMSA_CX_CONTACT_URL — UI shows only the 고객센터 label, never the supplier name.
   */
  supportContactUrl: 'https://www.usimsa.com/board/contact-channel/',
} as const;

export function getApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  // Release builds hit production; local Expo / __DEV__ defaults to host loopback.
  // Android emulator cannot reach the host via localhost — use 10.0.2.2.
  // REGRESSION-FREEZE[simplyur-mobile-api-base-bongtour]: production host bongtour.com — manifest
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    // CI vitest에는 react-native가 없다. 개발 런타임에서만 로드한다.
    const { Platform } = require('react-native') as { Platform: { OS: string } };
    if (Platform.OS === 'android') return 'http://10.0.2.2:3000';
    return 'http://localhost:3000';
  }
  return 'https://bongtour.com';
}

export function simplyurWebLegalUrl(
  locale: SimplyurLocale,
  doc: 'terms' | 'privacy' | 'refund',
): string {
  return `${getApiBaseUrl()}/simplyur/${locale}/legal/${doc}`;
}
