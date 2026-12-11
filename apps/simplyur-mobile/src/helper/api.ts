import type { SimplyurLocale } from '@/src/constants/simplyur';
import { getApiBaseUrl } from '@/src/constants/simplyur';

export type HelperTurn = { role: 'user' | 'helper'; text: string };
export type HelperReply = { ok: true; faqIds: string[]; answer: string } | { ok: false; code: string };

/** POST /api/simplyur/helper — any error or non-ok reply means "show the support link". */
export async function askSimplyurHelper(input: {
  question: string;
  locale: SimplyurLocale;
  deviceId: string;
  history: HelperTurn[];
}): Promise<HelperReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${getApiBaseUrl().replace(/\/+$/, '')}/api/simplyur/helper`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as
      | { ok?: boolean; faqIds?: unknown; answer?: unknown; code?: unknown }
      | null;
    if (
      res.ok &&
      json?.ok === true &&
      Array.isArray(json.faqIds) &&
      json.faqIds.length > 0 &&
      typeof json.answer === 'string' &&
      json.answer.trim()
    ) {
      return { ok: true, faqIds: json.faqIds.filter((x): x is string => typeof x === 'string'), answer: json.answer };
    }
    return { ok: false, code: typeof json?.code === 'string' ? json.code : `http_${res.status}` };
  } catch {
    return { ok: false, code: 'network' };
  } finally {
    clearTimeout(timer);
  }
}
