/**
 * Simplyur Helper — basic Q&A from the reviewed eSIM FAQ (draft3, internal notes removed).
 * REGRESSION-FREEZE[simplyur-esim-helper-bot-1211]: FAQ-first helper, no supplier name in UI — manifest
 */
import type { SimplyurLocale } from '@/src/constants/simplyur';
import type { SyIconName } from '@/src/components/ui/SyIcon';
import FAQ from './esim-faq.json';

export type HelperIntentText = { label: string; intro: string; steps?: string[]; note?: string };
export type HelperAction = 'open_guide' | 'open_devices' | 'open_myesim' | 'open_plans';
export type HelperExpression = 'hello' | 'think' | 'guide' | 'sorry' | 'done';

type Localized = Record<string, string>;
type RawIntent = {
  id: string;
  parent?: string;
  platform?: string;
  expression: string;
  icon: string;
  actions: string[];
  text: Record<string, HelperIntentText>;
};
type RawNode = { type: string; buttons?: string[]; iphone?: string; android?: string; extra?: string[] };

const INTENTS = FAQ.intents as unknown as RawIntent[];
const NODES = FAQ.flow.nodes as unknown as Record<string, RawNode>;
const UI = FAQ.ui as unknown as Record<string, Localized>;

/** Failed turns (unresolved / AI no-match / error) before the support link is shown. */
export const HELPER_FALLBACK_AFTER = 2;
export const HELPER_MAX_QUESTION_CHARS = 300;

function pick(map: Localized | undefined, locale: SimplyurLocale): string {
  if (!map) return '';
  return map[locale] ?? map.en ?? '';
}

export function helperUi(key: string, locale: SimplyurLocale): string {
  return pick(UI[key], locale);
}

export function helperBotName(locale: SimplyurLocale): string {
  return pick(FAQ.botName as Localized, locale);
}

export function helperSupportLabel(locale: SimplyurLocale): string {
  return pick(FAQ.support.labelByLocale as Localized, locale);
}

export function helperSupportHours(locale: SimplyurLocale): string {
  return pick(FAQ.support.hoursByLocale as Localized, locale);
}

export type HelperMenuItem = { id: string; icon: SyIconName; label: string };

export function helperMenu(locale: SimplyurLocale): HelperMenuItem[] {
  return FAQ.menu.map((m) => ({ id: m.id, icon: m.icon as SyIconName, label: pick(m.label as Localized, locale) }));
}

export function helperSubmenu(locale: SimplyurLocale): HelperMenuItem[] {
  return (NODES.more?.buttons ?? [])
    .map((id) => helperIntent(id, locale))
    .filter((x): x is HelperIntentView => !!x)
    .map((x) => ({ id: x.id, icon: x.icon, label: x.text.label }));
}

export type HelperIntentView = {
  id: string;
  icon: SyIconName;
  expression: HelperExpression;
  actions: HelperAction[];
  text: HelperIntentText;
};

export function helperExpression(raw: string): HelperExpression {
  if (raw === 'hello' || raw === 'think' || raw === 'guide' || raw === 'sorry' || raw === 'done') return raw;
  return 'guide';
}

export function helperIntent(id: string, locale: SimplyurLocale): HelperIntentView | null {
  const it = INTENTS.find((i) => i.id === id);
  if (!it) return null;
  const text = it.text[locale] ?? it.text.en;
  if (!text) return null;
  return {
    id: it.id,
    icon: it.icon as SyIconName,
    expression: helperExpression(it.expression),
    actions: it.actions.filter((a): a is HelperAction =>
      a === 'open_guide' || a === 'open_devices' || a === 'open_myesim' || a === 'open_plans',
    ),
    text,
  };
}

/** What a menu tap leads to: an answer, a platform question, or the "more" submenu. */
export type HelperStep =
  | { kind: 'answer'; intentIds: string[] }
  | { kind: 'platform'; menuId: string; iphone: string; android: string; extra: string[] }
  | { kind: 'submenu' };

export function helperStepForMenu(menuId: string): HelperStep {
  const node = NODES[menuId];
  if (node?.type === 'platform_pick' && node.iphone && node.android) {
    return { kind: 'platform', menuId, iphone: node.iphone, android: node.android, extra: node.extra ?? [] };
  }
  if (node?.type === 'submenu') return { kind: 'submenu' };
  return { kind: 'answer', intentIds: [menuId] };
}

export function helperActionRoute(action: HelperAction): '/guide' | '/devices' | '/my-esim' | '/plans' {
  switch (action) {
    case 'open_guide':
      return '/guide';
    case 'open_devices':
      return '/devices';
    case 'open_myesim':
      return '/my-esim';
    default:
      return '/plans';
  }
}

export function helperActionLabel(action: HelperAction, locale: SimplyurLocale): string {
  return helperUi(action, locale);
}

/** A failed turn = "Not yet", AI no-match or any error. Resolved resets the count. */
export function nextHelperFailCount(prev: number, event: 'fail' | 'resolved'): number {
  return event === 'resolved' ? 0 : prev + 1;
}

export function shouldShowHelperFallback(failCount: number): boolean {
  return failCount >= HELPER_FALLBACK_AFTER;
}
