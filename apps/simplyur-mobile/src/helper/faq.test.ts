import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SIMPLYUR_LOCALES, toServerLocale } from '../constants/simplyur';
import {
  HELPER_FALLBACK_AFTER,
  helperIntent,
  helperMenu,
  helperStepForMenu,
  helperSubmenu,
  helperSupportLabel,
  helperUi,
  nextHelperFailCount,
  shouldShowHelperFallback,
} from './faq';

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const flatKeys = (o: unknown, p = ''): string[] =>
  o && typeof o === 'object' && !Array.isArray(o)
    ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flatKeys(v, `${p}${k}.`))
    : [p];

describe('helper FAQ flow (basic Q&A)', () => {
  it('has 9 menu buttons and every locale has labels', () => {
    for (const loc of SIMPLYUR_LOCALES) {
      const menu = helperMenu(loc);
      expect(menu.map((m) => m.id)).toEqual(['install', 'activate', 'nodata', 'hotspot', 'device', 'usage', 'refund', 'order', 'more']);
      expect(menu.every((m) => m.label.length > 0)).toBe(true);
    }
  });

  it('install / nodata ask for the platform; more opens the submenu; others answer directly', () => {
    expect(helperStepForMenu('install')).toMatchObject({ kind: 'platform', iphone: 'install_iphone', android: 'install_android' });
    expect(helperStepForMenu('nodata')).toMatchObject({ kind: 'platform', iphone: 'nodata_iphone', android: 'nodata_android' });
    expect(helperStepForMenu('more')).toEqual({ kind: 'submenu' });
    expect(helperStepForMenu('hotspot')).toEqual({ kind: 'answer', intentIds: ['hotspot'] });
    expect(helperSubmenu('en').map((m) => m.id)).toEqual(['dual_sim', 'remove', 'outside_korea', 'change_device', 'topup']);
  });

  it('every answer exists in all 7 app locales with steps or intro', () => {
    const ids = ['install_iphone', 'install_android', 'install_fail', 'activate', 'nodata_iphone', 'nodata_android', 'hotspot', 'device', 'usage', 'refund', 'order', 'dual_sim', 'remove', 'outside_korea', 'change_device', 'topup'];
    for (const loc of SIMPLYUR_LOCALES) {
      for (const id of ids) {
        const it = helperIntent(id, loc);
        expect(it, `${loc}/${id}`).not.toBeNull();
        expect(it!.text.intro.length).toBeGreaterThan(0);
      }
    }
  });

  it('hotspot answer carries the approved wording', () => {
    expect(helperIntent('hotspot', 'en')!.text.intro).toContain('Hotspot works (may be limited by carrier policy)');
    expect(helperIntent('hotspot', 'fr')!.text.intro).toContain('Partage de connexion possible');
  });

  it('fallback after 2 failed turns; resolved resets', () => {
    expect(HELPER_FALLBACK_AFTER).toBe(2);
    let n = nextHelperFailCount(0, 'fail');
    expect(shouldShowHelperFallback(n)).toBe(false);
    n = nextHelperFailCount(n, 'fail');
    expect(shouldShowHelperFallback(n)).toBe(true);
    expect(nextHelperFailCount(n, 'resolved')).toBe(0);
  });

  it('support button label exists per locale and no UI text names the supplier', () => {
    for (const loc of SIMPLYUR_LOCALES) {
      expect(helperSupportLabel(loc).length).toBeGreaterThan(0);
      expect(helperUi('fallback', loc).length).toBeGreaterThan(0);
    }
    const faq = read('src/helper/esim-faq.json');
    expect(faq).not.toMatch(/유심사|usimsa|usim-sa/i);
    expect(faq).not.toContain('"internal"');
    for (const f of ['app/helper.tsx', 'src/helper/faq.ts', 'src/helper/api.ts']) {
      expect(read(f)).not.toMatch(/유심사|usimsa|Linking\.openURL/i);
    }
  });

  it('app and server FAQ copies are identical', () => {
    expect(read('src/helper/esim-faq.json')).toBe(readFileSync(join(ROOT, '..', '..', 'lib/simplyur/helper/esim-faq.json'), 'utf8'));
  });
});

describe('fr / es app locales', () => {
  it('SIMPLYUR_LOCALES has 7 and fr/es map to en for the server', () => {
    expect([...SIMPLYUR_LOCALES]).toEqual(['en', 'ja', 'zh', 'zh-TW', 'vi', 'fr', 'es']);
    expect(toServerLocale('fr')).toBe('en');
    expect(toServerLocale('es')).toBe('en');
    expect(toServerLocale('ja')).toBe('ja');
  });

  it('fr/es message files have the same keys as en (guide section excluded) and the helper section', () => {
    const load = (l: string) => JSON.parse(read(`src/i18n/messages/${l}.json`)) as Record<string, unknown>;
    const strip = (o: Record<string, unknown>) => {
      const { guide: _g, ...rest } = o;
      return flatKeys(rest).sort();
    };
    const en = strip(load('en'));
    for (const l of ['fr', 'es']) expect(strip(load(l))).toEqual(en);
    for (const l of ['en', 'ja', 'zh', 'zh-TW', 'vi', 'fr', 'es']) {
      const h = (load(l).helper ?? {}) as Record<string, string>;
      expect(Object.keys(h).sort(), l).toEqual(Object.keys((load('en').helper ?? {}) as object).sort());
      expect(Object.values(h).every((v) => v.length > 0)).toBe(true);
      expect(JSON.stringify(load(l))).not.toMatch(/유심사|usimsa/i);
    }
  });
});
