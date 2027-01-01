import { invoke } from '@tauri-apps/api/core';
import { useSettingsStore } from '../stores/settings';

type SettingsStore = ReturnType<typeof useSettingsStore>;

/** OneDrive access tokens live about an hour; renew well before that. */
const TOKEN_MAX_AGE_MS = 45 * 60_000;

/** Errors that mean the refresh token itself is dead and only signing in again helps. */
const DEAD_REFRESH_TOKEN_RE =
  /invalid_grant|invalid_client|unauthorized_client|interaction_required|login_required/i;

/** The `accessToken` argument the `cloud_api_*` sync commands take, as stored. */
export function cloudApiAccessToken(settings: SettingsStore): string {
  if (settings.cloudApiProvider === 'r2') {
    const endpoint = settings.cloudR2Endpoint.trim();
    const bucket = settings.cloudR2Bucket.trim();
    const accessKeyId = settings.cloudR2AccessKeyId.trim();
    const secretAccessKey = settings.cloudR2SecretAccessKey.trim();
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      return '';
    }
    return JSON.stringify({
      endpoint,
      bucket,
      access_key_id: accessKeyId,
      secret_access_key: secretAccessKey,
    });
  }
  return settings.cloudApiToken.trim();
}

/** The access token saved last by `storeCloudApiLogin`, so a hand edit can be told apart. */
let issuedAccessToken = '';

/** Whether an expired access token can renew itself instead of asking the user to sign in again. */
export function hasOneDriveRefreshToken(settings: SettingsStore): boolean {
  return (
    settings.cloudApiProvider === 'onedrive' &&
    !!settings.cloudApiRefreshToken.trim() &&
    !!settings.cloudApiToken.trim()
  );
}

/** Whether the stored access token is one this module saved, not something typed into the field. */
export function isCloudApiTokenIssued(settings: SettingsStore): boolean {
  return issuedAccessToken !== '' && settings.cloudApiToken.trim() === issuedAccessToken;
}

/**
 * Remember a OneDrive login obtained by device-code authorization or by a
 * refresh, so the next sync starts from a token that is known to be fresh.
 * OneDrive replaces the refresh token on every use, so `refreshToken` must be
 * the newest one.
 */
export function storeCloudApiLogin(
  settings: SettingsStore,
  login: { accessToken: string; refreshToken?: string | null },
): void {
  settings.cloudApiToken = login.accessToken;
  settings.cloudApiTokenObtainedAt = Date.now();
  // Only OneDrive can renew; a refresh token from another provider would only fail there.
  settings.cloudApiRefreshToken =
    settings.cloudApiProvider === 'onedrive' ? login.refreshToken?.trim() || '' : '';
  issuedAccessToken = login.accessToken;
  settings.persist();
}

/** Forget the saved OneDrive login, e.g. after the token was replaced by hand. */
export function clearCloudApiRefreshToken(settings: SettingsStore): void {
  if (!settings.cloudApiRefreshToken && !settings.cloudApiTokenObtainedAt) return;
  settings.cloudApiRefreshToken = '';
  settings.cloudApiTokenObtainedAt = 0;
  issuedAccessToken = '';
  settings.persist();
}

let inflight: Promise<string> | null = null;

/**
 * The `accessToken` argument for a cloud API push or pull. For OneDrive with a
 * saved refresh token, an access token older than 45 minutes is exchanged for a
 * fresh one first. Concurrent callers share one request.
 *
 * When the refresh fails the stored access token is returned unchanged, so the
 * sync call reports the auth problem with its usual handling.
 */
export function freshCloudApiAccessToken(settings: SettingsStore): Promise<string> {
  if (!hasOneDriveRefreshToken(settings)) {
    return Promise.resolve(cloudApiAccessToken(settings));
  }
  const age = Date.now() - settings.cloudApiTokenObtainedAt;
  const due = !(settings.cloudApiTokenObtainedAt > 0) || age >= TOKEN_MAX_AGE_MS;
  if (!due) {
    return Promise.resolve(cloudApiAccessToken(settings));
  }
  if (!inflight) {
    inflight = refreshOneDriveAccessToken(settings).finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

async function refreshOneDriveAccessToken(settings: SettingsStore): Promise<string> {
  try {
    const res = await invoke<{
      access_token?: string | null;
      refresh_token?: string | null;
    }>('cloud_api_refresh_onedrive_token', {
      clientId: settings.cloudApiClientId || '',
      clientSecret: settings.cloudApiClientSecret || '',
      refreshToken: settings.cloudApiRefreshToken,
    });
    if (res?.access_token) {
      storeCloudApiLogin(settings, {
        accessToken: res.access_token,
        // A response without a new one leaves the current refresh token valid.
        refreshToken: res.refresh_token ?? settings.cloudApiRefreshToken,
      });
      return res.access_token;
    }
  } catch (e) {
    if (DEAD_REFRESH_TOKEN_RE.test(String((e as Error)?.message ?? e))) {
      // Drop it so the sync call reports the expired access token with its
      // usual re-auth guidance instead of retrying a dead refresh token forever.
      clearCloudApiRefreshToken(settings);
    }
  }
  return cloudApiAccessToken(settings);
}
