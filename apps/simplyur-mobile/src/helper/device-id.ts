import * as SecureStore from 'expo-secure-store';

const KEY = 'simplyur_helper_device_id';
let cached: string | null = null;

function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '');
  let s = '';
  for (let i = 0; i < 32; i += 1) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** Anonymous per-install id — only used for the helper's per-device rate limit. */
export async function getHelperDeviceId(): Promise<string> {
  if (cached) return cached;
  try {
    const stored = (await SecureStore.getItemAsync(KEY))?.trim();
    if (stored) {
      cached = stored;
      return stored;
    }
    const id = randomId();
    await SecureStore.setItemAsync(KEY, id);
    cached = id;
    return id;
  } catch {
    cached = cached ?? randomId();
    return cached;
  }
}
