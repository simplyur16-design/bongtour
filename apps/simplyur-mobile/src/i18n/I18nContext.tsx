import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  SIMPLYUR_LOCALES,
  type SimplyurLocale,
} from '@/src/constants/simplyur';
import { loadPersistedLocale, persistLocale } from '@/src/lib/locale-store';
import en from '@/src/i18n/messages/en.json';
import ja from '@/src/i18n/messages/ja.json';
import zh from '@/src/i18n/messages/zh.json';
import zhTW from '@/src/i18n/messages/zh-TW.json';
import vi from '@/src/i18n/messages/vi.json';
import fr from '@/src/i18n/messages/fr.json';
import es from '@/src/i18n/messages/es.json';

export type Messages = typeof en;

const BUNDLE: Record<SimplyurLocale, Messages> = {
  en,
  ja,
  zh,
  'zh-TW': zhTW,
  vi,
  fr,
  es,
};

type Ctx = {
  locale: SimplyurLocale;
  messages: Messages;
  setLocale: (l: SimplyurLocale) => void;
  t: (path: string) => string;
  ready: boolean;
};

const I18nContext = createContext<Ctx | null>(null);

function lookup(messages: Messages, path: string): string {
  const parts = path.split('.');
  let cur: unknown = messages;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return path;
    cur = (cur as Record<string, unknown>)[p];
  }
  return typeof cur === 'string' ? cur : path;
}

/**
 * REGRESSION-FREEZE[simplyur-mobile-p1-account-settings]: locale persistence — manifest
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<SimplyurLocale>(DEFAULT_LOCALE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await loadPersistedLocale();
      if (!cancelled) {
        setLocaleState(stored);
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setLocale = useCallback((next: SimplyurLocale) => {
    setLocaleState(next);
    void persistLocale(next);
  }, []);

  const messages = BUNDLE[locale];
  const value = useMemo(
    () => ({
      locale,
      messages,
      setLocale,
      t: (path: string) => lookup(messages, path),
      ready,
    }),
    [locale, messages, setLocale, ready],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside provider');
  return ctx;
}

export { SIMPLYUR_LOCALES, LOCALE_LABELS };
