import { test } from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
};
type InvokeCall = { cmd: string; args: Record<string, unknown> };
let calls: InvokeCall[] = [];
let reply: (call: InvokeCall) => unknown = () => ({});
g.window = {
  localStorage: g.localStorage,
  matchMedia: () => ({ matches: false, addEventListener: () => {} }),
  __TAURI_INTERNALS__: {
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      const call = { cmd, args };
      calls.push(call);
      return reply(call);
    },
  },
};
const { createPinia, setActivePinia } = await import('pinia');
const { useSettingsStore } = await import('../stores/settings');
const { freshCloudApiAccessToken, storeCloudApiLogin } = await import('./cloud-api-token');

function onedrive() {
  setActivePinia(createPinia());
  const settings = useSettingsStore();
  settings.cloudApiProvider = 'onedrive';
  return settings;
}

/** Older than the 45 minutes after which a token is renewed. */
const STALE = Date.now() - 46 * 60_000;

test('a fresh OneDrive token and other providers are passed through without a request', async () => {
  const fresh = onedrive();
  storeCloudApiLogin(fresh, { accessToken: 'at-1', refreshToken: 'rt-1' });
  calls = [];
  assert.equal(await freshCloudApiAccessToken(fresh), 'at-1');

  const other = onedrive();
  other.cloudApiProvider = 'baidu';
  other.cloudApiToken = 'at-baidu';
  other.cloudApiRefreshToken = 'rt-1';
  other.cloudApiTokenObtainedAt = 1;
  assert.equal(await freshCloudApiAccessToken(other), 'at-baidu');
  assert.deepEqual(calls, []);
});

test('a stale OneDrive token is renewed and the rotated refresh token is stored', async () => {
  const settings = onedrive();
  storeCloudApiLogin(settings, { accessToken: 'at-1', refreshToken: 'rt-1' });
  settings.cloudApiTokenObtainedAt = STALE;
  calls = [];
  reply = () => ({ access_token: 'at-2', refresh_token: 'rt-2' });

  assert.equal(await freshCloudApiAccessToken(settings), 'at-2');
  assert.deepEqual(
    calls.map((c) => [c.cmd, c.args.refreshToken]),
    [['cloud_api_refresh_onedrive_token', 'rt-1']],
  );
  assert.equal(settings.cloudApiToken, 'at-2');
  assert.equal(settings.cloudApiRefreshToken, 'rt-2');
  assert.ok(Date.now() - settings.cloudApiTokenObtainedAt < 5_000);
  assert.match(storage.get('solomd.settings.v1') ?? '', /"cloudApiRefreshToken":"rt-2"/);

  // Fresh now: the next sync starts without another request.
  calls = [];
  assert.equal(await freshCloudApiAccessToken(settings), 'at-2');
  assert.deepEqual(calls, []);
});

test('a dead refresh token is dropped and the sync call gets the stored token', async () => {
  const settings = onedrive();
  storeCloudApiLogin(settings, { accessToken: 'at-1', refreshToken: 'rt-1' });
  settings.cloudApiTokenObtainedAt = 1;
  reply = () => {
    throw '刷新 OneDrive Token 失败 (invalid_grant): AADSTS700082';
  };

  assert.equal(await freshCloudApiAccessToken(settings), 'at-1');
  assert.equal(settings.cloudApiRefreshToken, '');
  calls = [];
  assert.equal(await freshCloudApiAccessToken(settings), 'at-1');
  assert.deepEqual(calls, []);
});

test('a transient refresh failure keeps the refresh token for the next sync', async () => {
  const settings = onedrive();
  storeCloudApiLogin(settings, { accessToken: 'at-1', refreshToken: 'rt-1' });
  settings.cloudApiTokenObtainedAt = 1;
  reply = () => {
    throw new Error('network down');
  };

  assert.equal(await freshCloudApiAccessToken(settings), 'at-1');
  assert.equal(settings.cloudApiRefreshToken, 'rt-1');
});

test('only OneDrive keeps a refresh token', () => {
  setActivePinia(createPinia());
  const settings = useSettingsStore();
  settings.cloudApiProvider = 'gdrive';
  storeCloudApiLogin(settings, { accessToken: 'at-g', refreshToken: 'rt-g' });
  assert.equal(settings.cloudApiToken, 'at-g');
  assert.equal(settings.cloudApiRefreshToken, '');
  assert.ok(settings.cloudApiTokenObtainedAt > 0);
});

test('concurrent syncs share one refresh request', async () => {
  const settings = onedrive();
  storeCloudApiLogin(settings, { accessToken: 'at-1', refreshToken: 'rt-1' });
  settings.cloudApiTokenObtainedAt = 1;
  calls = [];
  reply = () =>
    new Promise((resolve) => setTimeout(() => resolve({ access_token: 'at-2', refresh_token: 'rt-2' }), 20));

  const [a, b] = await Promise.all([freshCloudApiAccessToken(settings), freshCloudApiAccessToken(settings)]);
  assert.deepEqual([a, b], ['at-2', 'at-2']);
  assert.equal(calls.length, 1);
});
