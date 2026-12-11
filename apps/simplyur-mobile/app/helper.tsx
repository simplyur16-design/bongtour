import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SyIcon, type SyIconName } from '@/src/components/ui/SyIcon';
import { IconButton } from '@/src/components/ui/SyUi';
import { BRAND, type SimplyurLocale } from '@/src/constants/simplyur';
import { SY, SY_RADIUS } from '@/src/constants/theme';
import { fp } from '@/src/constants/typography';
import { askSimplyurHelper, type HelperTurn } from '@/src/helper/api';
import { getHelperDeviceId } from '@/src/helper/device-id';
import {
  HELPER_MAX_QUESTION_CHARS,
  helperActionLabel,
  helperActionRoute,
  helperBotName,
  helperIntent,
  helperMenu,
  helperStepForMenu,
  helperSubmenu,
  helperSupportHours,
  helperSupportLabel,
  helperUi,
  nextHelperFailCount,
  shouldShowHelperFallback,
  type HelperExpression,
  type HelperMenuItem,
} from '@/src/helper/faq';
import { useI18n } from '@/src/i18n/I18nContext';

const FACES: Record<HelperExpression, number> = {
  hello: require('../assets/images/helper/ur-helper-hello.png'),
  think: require('../assets/images/helper/ur-helper-think.png'),
  guide: require('../assets/images/helper/ur-helper-guide.png'),
  sorry: require('../assets/images/helper/ur-helper-sorry.png'),
  done: require('../assets/images/helper/ur-helper-done.png'),
};

type Item =
  | { kind: 'bot'; text: string; face: HelperExpression }
  | { kind: 'user'; text: string }
  | { kind: 'menu'; items: HelperMenuItem[] }
  | { kind: 'related'; items: HelperMenuItem[] }
  | { kind: 'platform'; iphone: string; android: string; extra: string[] }
  | { kind: 'answer'; intentId: string }
  | { kind: 'ai'; text: string; faqIds: string[] }
  | { kind: 'ask' }
  | { kind: 'fallback' };

/**
 * Simplyur Helper — FAQ basic Q&A first, then AI answers grounded on the same FAQ.
 * Errors / no match / 2 unresolved turns → Customer Center link (in-app, BRAND.supportContactUrl).
 * REGRESSION-FREEZE[simplyur-esim-helper-bot-1211]: helper screen — manifest
 */
export default function HelperScreen() {
  const { locale, t } = useI18n();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const [items, setItems] = useState<Item[]>(() => [
    { kind: 'bot', text: helperUi('welcome', locale), face: 'hello' },
    { kind: 'menu', items: helperMenu(locale) },
  ]);
  const [failCount, setFailCount] = useState(0);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<HelperTurn[]>([]);

  useEffect(() => {
    const id = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(id);
  }, [items, busy]);

  const push = (...next: Item[]) => setItems((prev) => [...prev, ...next]);
  const lastIndex = items.length - 1;

  function showAnswer(intentIds: string[]) {
    push(...intentIds.map((intentId) => ({ kind: 'answer', intentId }) as Item), { kind: 'ask' });
  }

  function onMenu(item: HelperMenuItem) {
    push({ kind: 'user', text: item.label });
    const step = helperStepForMenu(item.id);
    if (step.kind === 'platform') {
      push(
        { kind: 'bot', text: helperUi('platform_ask', locale), face: 'think' },
        { kind: 'platform', iphone: step.iphone, android: step.android, extra: step.extra },
      );
    } else if (step.kind === 'submenu') {
      push({ kind: 'menu', items: helperSubmenu(locale) });
    } else {
      showAnswer(step.intentIds);
    }
  }

  function onPlatform(label: string, intentId: string, extra: string[]) {
    push({ kind: 'user', text: label }, { kind: 'answer', intentId });
    if (extra.length) push({ kind: 'related', items: extra.map((id) => toMenuItem(id)).filter(isItem) });
    push({ kind: 'ask' });
  }

  function toMenuItem(id: string): HelperMenuItem | null {
    const it = helperIntent(id, locale);
    return it ? { id: it.id, icon: it.icon, label: it.text.label } : null;
  }

  function onRelated(item: HelperMenuItem) {
    push({ kind: 'user', text: item.label });
    showAnswer([item.id]);
  }

  function onResolved() {
    setFailCount(nextHelperFailCount(failCount, 'resolved'));
    push({ kind: 'user', text: helperUi('btn_resolved', locale) }, { kind: 'bot', text: helperUi('thanks', locale), face: 'done' });
  }

  function onUnresolved() {
    const n = nextHelperFailCount(failCount, 'fail');
    setFailCount(n);
    push({ kind: 'user', text: helperUi('btn_unresolved', locale) });
    if (shouldShowHelperFallback(n)) push({ kind: 'fallback' });
    else push({ kind: 'menu', items: helperMenu(locale) });
  }

  function onBackMenu() {
    push({ kind: 'user', text: helperUi('btn_back_menu', locale) }, { kind: 'menu', items: helperMenu(locale) });
  }

  async function onSend() {
    const q = question.trim();
    if (!q || busy) return;
    if (q.length > HELPER_MAX_QUESTION_CHARS) {
      push({ kind: 'bot', text: t('helper.tooLong'), face: 'sorry' });
      return;
    }
    setQuestion('');
    push({ kind: 'user', text: q });
    setBusy(true);
    const deviceId = await getHelperDeviceId();
    const reply = await askSimplyurHelper({ question: q, locale, deviceId, history });
    setBusy(false);
    if (reply.ok) {
      setHistory((h) => [...h, { role: 'user', text: q }, { role: 'helper', text: reply.answer }].slice(-4) as HelperTurn[]);
      push({ kind: 'ai', text: reply.answer, faqIds: reply.faqIds }, { kind: 'ask' });
    } else {
      setFailCount(nextHelperFailCount(failCount, 'fail'));
      push({ kind: 'fallback' });
    }
  }

  function openSupport() {
    router.push({
      pathname: '/in-app-web',
      params: { path: BRAND.supportContactUrl, title: helperSupportLabel(locale) },
    });
  }

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <IconButton name="back" label={t('helper.back')} onPress={() => router.back()} />
        <Image source={FACES.hello} style={styles.headerFace} accessible={false} />
        <View style={styles.headerText}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {helperBotName(locale)}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {t('helper.subtitle')}
          </Text>
        </View>
      </View>

      <ScrollView ref={scrollRef} style={styles.flex} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {items.map((item, i) => {
          const active = i === lastIndex && !busy;
          switch (item.kind) {
            case 'bot':
              return <BotBubble key={i} face={item.face} text={item.text} />;
            case 'user':
              return (
                <View key={i} style={styles.userRow}>
                  <Text style={styles.userBubble}>{item.text}</Text>
                </View>
              );
            case 'menu':
              return (
                <View key={i} style={styles.chips}>
                  {item.items.map((m) => (
                    <Chip key={m.id} icon={m.icon} label={m.label} disabled={!active} onPress={() => onMenu(m)} />
                  ))}
                </View>
              );
            case 'related':
              return (
                <View key={i} style={styles.chips}>
                  {item.items.map((m) => (
                    <Chip key={m.id} icon={m.icon} label={m.label} onPress={() => onRelated(m)} />
                  ))}
                </View>
              );
            case 'platform':
              return (
                <View key={i} style={styles.chips}>
                  <Chip
                    icon="phone"
                    label={helperUi('platform_iphone', locale)}
                    disabled={!active}
                    onPress={() => onPlatform(helperUi('platform_iphone', locale), item.iphone, item.extra)}
                  />
                  <Chip
                    icon="phone"
                    label={helperUi('platform_android', locale)}
                    disabled={!active}
                    onPress={() => onPlatform(helperUi('platform_android', locale), item.android, item.extra)}
                  />
                </View>
              );
            case 'answer':
              return <AnswerCard key={i} intentId={item.intentId} locale={locale} />;
            case 'ai': {
              const related = item.faqIds.map(toMenuItem).filter(isItem);
              return (
                <View key={i} style={styles.aiBlock}>
                  <BotBubble face="guide" text={item.text} note={t('helper.aiNote')} />
                  {related.length ? (
                    <>
                      <Text style={styles.relatedTitle}>{t('helper.related')}</Text>
                      <View style={styles.chips}>
                        {related.map((m) => (
                          <Chip key={m.id} icon={m.icon} label={m.label} onPress={() => onRelated(m)} />
                        ))}
                      </View>
                    </>
                  ) : null}
                </View>
              );
            }
            case 'ask':
              return active ? (
                <View key={i} style={styles.askBlock}>
                  <Text style={styles.askText}>{helperUi('ask_more', locale)}</Text>
                  <View style={styles.chips}>
                    <Chip icon="check" label={helperUi('btn_resolved', locale)} onPress={onResolved} />
                    <Chip icon="help" label={helperUi('btn_unresolved', locale)} onPress={onUnresolved} />
                    <Chip icon="home" label={helperUi('btn_back_menu', locale)} onPress={onBackMenu} />
                  </View>
                </View>
              ) : null;
            case 'fallback':
              return (
                <View key={i} style={styles.fallback}>
                  <BotBubble face="sorry" text={helperUi('fallback', locale)} />
                  <Pressable style={styles.supportBtn} onPress={openSupport} accessibilityRole="button">
                    <SyIcon name="headset" size={18} color="#fff" strokeWidth={1.9} />
                    <Text style={styles.supportBtnText}>{helperSupportLabel(locale)}</Text>
                  </Pressable>
                  <Text style={styles.hours}>{helperSupportHours(locale)}</Text>
                  {active ? (
                    <View style={styles.chips}>
                      <Chip icon="home" label={helperUi('btn_back_menu', locale)} onPress={onBackMenu} />
                    </View>
                  ) : null}
                </View>
              );
            default:
              return null;
          }
        })}
        {busy ? (
          <View style={styles.thinking}>
            <Image source={FACES.think} style={styles.face} accessible={false} />
            <ActivityIndicator color={SY.primary} />
            <Text style={styles.thinkingText}>{t('helper.thinking')}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.inputBar, { paddingBottom: insets.bottom + 10 }]}>
        <TextInput
          style={styles.input}
          value={question}
          onChangeText={setQuestion}
          placeholder={t('helper.inputPlaceholder')}
          placeholderTextColor={SY.ink3}
          maxLength={HELPER_MAX_QUESTION_CHARS}
          editable={!busy}
          returnKeyType="send"
          onSubmitEditing={() => void onSend()}
        />
        <Pressable
          style={[styles.sendBtn, (!question.trim() || busy) && styles.sendBtnOff]}
          onPress={() => void onSend()}
          disabled={!question.trim() || busy}
          accessibilityRole="button"
          accessibilityLabel={t('helper.send')}>
          <SyIcon name="chev" size={20} color="#fff" strokeWidth={2.2} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );

}

function AnswerCard({ intentId, locale }: { intentId: string; locale: SimplyurLocale }) {
  const it = helperIntent(intentId, locale);
  if (!it) return null;
  return (
    <View style={styles.answerRow}>
      <Image source={FACES[it.expression]} style={styles.face} accessible={false} />
      <View style={styles.answerCard}>
        <View style={styles.answerHead}>
          <SyIcon name={it.icon} size={18} color={SY.primary} strokeWidth={1.75} />
          <Text style={styles.answerTitle}>{it.text.label}</Text>
        </View>
        <Text style={styles.answerIntro}>{it.text.intro}</Text>
        {it.text.steps?.map((s, n) => (
          <View key={n} style={styles.stepRow}>
            <Text style={styles.stepNum}>{n + 1}</Text>
            <Text style={styles.stepText}>{s}</Text>
          </View>
        ))}
        {it.text.note ? <Text style={styles.answerNote}>{it.text.note}</Text> : null}
        {it.actions.map((a) => (
          <Pressable key={a} onPress={() => router.push(helperActionRoute(a))} accessibilityRole="link">
            <Text style={styles.actionLink}>{helperActionLabel(a, locale)} →</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function isItem(x: HelperMenuItem | null): x is HelperMenuItem {
  return !!x;
}

function BotBubble({ face, text, note }: { face: HelperExpression; text: string; note?: string }) {
  return (
    <View style={styles.botRow}>
      <Image source={FACES[face]} style={styles.face} accessible={false} />
      <View style={styles.botBubble}>
        <Text style={styles.botText}>{text}</Text>
        {note ? <Text style={styles.botNote}>{note}</Text> : null}
      </View>
    </View>
  );
}

function Chip({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: SyIconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.chip, disabled && styles.chipOff]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button">
      <SyIcon name={icon} size={16} color={disabled ? SY.ink3 : SY.primary} strokeWidth={1.75} />
      <Text style={[styles.chipText, disabled && styles.chipTextOff]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SY.bg },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: SY.line,
    backgroundColor: SY.bg,
  },
  headerFace: { width: 40, height: 40 },
  headerText: { flex: 1 },
  headerTitle: { fontSize: 17, ...fp('700'), color: SY.ink },
  headerSub: { fontSize: 12.5, ...fp('400'), color: SY.ink2 },
  body: { padding: 16, gap: 12 },
  botRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  face: { width: 36, height: 36 },
  botBubble: {
    flex: 1,
    backgroundColor: SY.surface,
    borderWidth: 1,
    borderColor: SY.line,
    borderRadius: SY_RADIUS.card,
    borderTopLeftRadius: 6,
    padding: 12,
    gap: 6,
  },
  botText: { fontSize: 14.5, lineHeight: 21, ...fp('400'), color: SY.ink },
  botNote: { fontSize: 11.5, ...fp('600'), color: SY.ink3 },
  userRow: { alignItems: 'flex-end' },
  userBubble: {
    maxWidth: '80%',
    backgroundColor: SY.primary,
    color: '#fff',
    fontSize: 14.5,
    lineHeight: 20,
    ...fp('600'),
    borderRadius: SY_RADIUS.card,
    borderTopRightRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingLeft: 44 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: SY.primaryTint,
    borderWidth: 1,
    borderColor: SY.primaryTintBorder,
    borderRadius: SY_RADIUS.chip,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  chipOff: { backgroundColor: SY.sage, borderColor: SY.line },
  chipText: { fontSize: 13.5, ...fp('600'), color: SY.primaryDark },
  chipTextOff: { color: SY.ink3 },
  answerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  answerCard: {
    flex: 1,
    backgroundColor: SY.surface,
    borderWidth: 1,
    borderColor: SY.line,
    borderRadius: SY_RADIUS.card,
    borderTopLeftRadius: 6,
    padding: 14,
    gap: 8,
  },
  answerHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  answerTitle: { flex: 1, fontSize: 15, ...fp('700'), color: SY.ink },
  answerIntro: { fontSize: 14, lineHeight: 20, ...fp('400'), color: SY.ink },
  stepRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  stepNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: SY.primaryTint,
    color: SY.primaryDark,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 20,
    ...fp('700'),
    overflow: 'hidden',
  },
  stepText: { flex: 1, fontSize: 13.5, lineHeight: 20, ...fp('400'), color: SY.ink2 },
  answerNote: {
    fontSize: 12.5,
    lineHeight: 18,
    ...fp('400'),
    color: SY.warnText,
    backgroundColor: SY.warnTint,
    borderRadius: 10,
    padding: 10,
    overflow: 'hidden',
  },
  actionLink: { fontSize: 13.5, ...fp('700'), color: SY.primary, paddingTop: 2 },
  aiBlock: { gap: 8 },
  relatedTitle: { fontSize: 12, ...fp('700'), color: SY.ink3, paddingLeft: 44 },
  askBlock: { gap: 8 },
  askText: { fontSize: 13.5, ...fp('700'), color: SY.ink2, paddingLeft: 44 },
  fallback: { gap: 10 },
  supportBtn: {
    marginLeft: 44,
    height: 50,
    borderRadius: SY_RADIUS.button,
    backgroundColor: SY.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  supportBtnText: { fontSize: 15, ...fp('700'), color: '#fff' },
  hours: { fontSize: 12, ...fp('400'), color: SY.ink3, paddingLeft: 44, textAlign: 'center' },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  thinkingText: { fontSize: 13, ...fp('400'), color: SY.ink2 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: SY.line,
    backgroundColor: SY.surface,
  },
  input: {
    flex: 1,
    height: 46,
    borderRadius: SY_RADIUS.input,
    borderWidth: 1,
    borderColor: SY.line,
    backgroundColor: SY.bg,
    paddingHorizontal: 12,
    fontSize: 15,
    ...fp('400'),
    color: SY.ink,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: SY_RADIUS.button,
    backgroundColor: SY.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnOff: { backgroundColor: SY.ink3 },
});
