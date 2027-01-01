/**
 * #979 / #980 — Single source of truth for cloud sync backend eligibility
 * across `useGithubSync.ts` (auto/triggered push) and `FileTree.vue`
 * (pre-rename local + remote guards).
 *
 * Key invariants:
 * 1. `cloudVaultDir` has no separate `enabled` toggle; `cloudVaultAutoSync`
 *    IS its enable flag. `forceAll` (from rename-guard or conflict modal)
 *    MUST NEVER push to a disabled `cloudVaultDir` (`cloudVaultAutoSync === false`).
 * 2. Pre-rename local unsynced checks and remote freshness checks MUST target
 *    the exact same set of active backend keys (`webdav`, `local_vault`,
 *    `cloud_api_<provider>`).
 */

export interface CloudSyncPolicySettings {
  webdavEnabled: boolean;
  webdavAutoSync: boolean;
  webdavUrl: string;
  cloudVaultAutoSync: boolean;
  cloudVaultDir: string;
  cloudVaultEncrypted: boolean;
  cloudVaultPassphrase: string;
  cloudApiAutoSync: boolean;
  cloudApiProvider: string;
  cloudApiToken: string;
  cloudApiSyncMode: string;
  cloudApiEncrypted: boolean;
  cloudApiPassphrase: string;
  cloudR2Endpoint: string;
  cloudR2Bucket: string;
  cloudR2AccessKeyId: string;
  cloudR2SecretAccessKey: string;
}

export function resolveEffectiveCloudApiToken(s: Pick<
  CloudSyncPolicySettings,
  | 'cloudApiProvider'
  | 'cloudApiToken'
  | 'cloudR2Endpoint'
  | 'cloudR2Bucket'
  | 'cloudR2AccessKeyId'
  | 'cloudR2SecretAccessKey'
>): string {
  if (s.cloudApiProvider === 'r2') {
    const endpoint = s.cloudR2Endpoint.trim();
    const bucket = s.cloudR2Bucket.trim();
    const access_key_id = s.cloudR2AccessKeyId.trim();
    const secret_access_key = s.cloudR2SecretAccessKey.trim();
    return endpoint && bucket && access_key_id && secret_access_key
      ? JSON.stringify({ endpoint, bucket, access_key_id, secret_access_key })
      : '';
  }
  return s.cloudApiToken.trim();
}

export function resolveCloudPushTargets(
  s: CloudSyncPolicySettings,
  opts?: { forceAll?: boolean },
): {
  webdav: boolean;
  cloudVault: boolean;
  cloudApi: boolean;
  effectiveApiToken: string;
} {
  const forceAll = Boolean(opts?.forceAll);
  const effectiveApiToken = resolveEffectiveCloudApiToken(s);

  const webdav = Boolean(
    s.webdavEnabled && s.webdavUrl.trim() && (s.webdavAutoSync || forceAll),
  );
  // #980 — Never hijack a disabled `cloudVaultDir` even when `forceAll` is true.
  const cloudVault = Boolean(
    s.cloudVaultAutoSync &&
      s.cloudVaultDir.trim() &&
      (!s.cloudVaultEncrypted || s.cloudVaultPassphrase.trim()),
  );
  const cloudApiPassReady =
    (s.cloudApiSyncMode === 'folder' && !s.cloudApiEncrypted) ||
    Boolean(s.cloudApiPassphrase.trim());
  const cloudApi = Boolean(
    effectiveApiToken &&
      cloudApiPassReady &&
      (s.cloudApiAutoSync || (forceAll && !webdav && !cloudVault)),
  );

  return { webdav, cloudVault, cloudApi, effectiveApiToken };
}

export function resolveRenameGuardBackends(
  s: CloudSyncPolicySettings,
): {
  webdav: boolean;
  cloudVault: boolean;
  cloudApi: boolean;
  effectiveApiToken: string;
  backendKeys: string[];
} {
  const effectiveApiToken = resolveEffectiveCloudApiToken(s);
  const webdav = Boolean(s.webdavEnabled && s.webdavUrl.trim());
  const cloudVault = Boolean(s.cloudVaultAutoSync && s.cloudVaultDir.trim());
  const cloudApi = Boolean(
    effectiveApiToken && s.cloudApiSyncMode !== 'bundle' && s.cloudApiAutoSync,
  );
  const backendKeys: string[] = [];
  if (webdav) backendKeys.push('webdav');
  if (cloudVault) backendKeys.push('local_vault');
  if (cloudApi) {
    const provider = (s.cloudApiProvider || '').trim().toLowerCase();
    backendKeys.push(provider ? `cloud_api_${provider}` : 'cloud_api');
  }
  return { webdav, cloudVault, cloudApi, effectiveApiToken, backendKeys };
}
