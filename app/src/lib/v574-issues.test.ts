import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveCloudPushTargets,
  resolveRenameGuardBackends,
  type CloudSyncPolicySettings,
} from './sync-backend-policy.ts';
import { resolvePluginSandboxBaseUrl } from './plugin-v2.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..', '..');

function baseSyncSettings(overrides: Partial<CloudSyncPolicySettings> = {}): CloudSyncPolicySettings {
  return {
    webdavEnabled: false,
    webdavAutoSync: false,
    webdavUrl: '',
    cloudVaultAutoSync: false,
    cloudVaultDir: '',
    cloudVaultEncrypted: false,
    cloudVaultPassphrase: '',
    cloudApiAutoSync: false,
    cloudApiProvider: 'baidu',
    cloudApiToken: '',
    cloudApiSyncMode: 'folder',
    cloudApiEncrypted: false,
    cloudApiPassphrase: '',
    cloudR2Endpoint: '',
    cloudR2Bucket: '',
    cloudR2AccessKeyId: '',
    cloudR2SecretAccessKey: '',
    ...overrides,
  };
}

describe('v5.7.4 — #979 #980 sync policy & isolation, #981 WebView2/mobile sandbox & file logging, #982 live table cell formatting', () => {
  it('#979/#980: behavioral policy never pushes disabled cloudVaultDir even with forceAll=true', () => {
    // Scenario 1: Baidu auto-sync enabled + stale disabled OneDrive cloudVaultDir (#980 exact report)
    const baiduAndStaleOneDrive = baseSyncSettings({
      cloudApiAutoSync: true,
      cloudApiProvider: 'baidu',
      cloudApiToken: 'tok-baidu',
      cloudVaultAutoSync: false,
      cloudVaultDir: 'C:\\Users\\tuyan\\OneDrive\\SoloMD',
    });
    const targets1 = resolveCloudPushTargets(baiduAndStaleOneDrive, { forceAll: true });
    assert.equal(targets1.cloudApi, true);
    assert.equal(targets1.cloudVault, false, 'disabled cloudVaultDir must NEVER be pushed on forceAll');
    assert.equal(targets1.webdav, false);

    // Scenario 2: Manual WebDAV (webdavEnabled=true, webdavAutoSync=false) + stale disabled cloudVaultDir
    const manualWebdavAndStaleVault = baseSyncSettings({
      webdavEnabled: true,
      webdavAutoSync: false,
      webdavUrl: 'https://dav.example.com/dav',
      cloudVaultAutoSync: false,
      cloudVaultDir: 'C:\\Users\\alice\\OneDrive\\SoloMD',
    });
    const targets2 = resolveCloudPushTargets(manualWebdavAndStaleVault, { forceAll: true });
    assert.equal(targets2.webdav, true);
    assert.equal(targets2.cloudVault, false, 'manual WebDAV forceAll must NEVER hijack disabled cloudVaultDir');

    // Scenario 3: Stale disabled cloudVaultDir alone with NO auto-sync backends
    const staleVaultOnly = baseSyncSettings({
      cloudVaultAutoSync: false,
      cloudVaultDir: 'C:\\Users\\alice\\OneDrive\\SoloMD',
    });
    const targets3 = resolveCloudPushTargets(staleVaultOnly, { forceAll: true });
    assert.equal(targets3.cloudVault, false);

    // Scenario 4: Explicitly enabled cloudVaultAutoSync=true pushes normally
    const enabledVault = baseSyncSettings({
      cloudVaultAutoSync: true,
      cloudVaultDir: 'D:\\Cloud\\SoloMD',
    });
    assert.equal(resolveCloudPushTargets(enabledVault, { forceAll: false }).cloudVault, true);

    // Rename guard local & remote checks share the exact same active backendKeys
    const guard = resolveRenameGuardBackends(baiduAndStaleOneDrive);
    assert.deepEqual(guard.backendKeys, ['cloud_api_baidu']);
    assert.equal(guard.cloudVault, false);
    assert.equal(guard.cloudApi, true);

    // Disabled cloudApi (stale token with cloudApiAutoSync=false) is excluded from rename guard
    const disabledApi = baseSyncSettings({
      cloudApiAutoSync: false,
      cloudApiProvider: 'baidu',
      cloudApiToken: 'stale-token',
    });
    assert.deepEqual(resolveRenameGuardBackends(disabledApi).backendKeys, []);
  });

  it('#979/#980: Rust isolates local_base + pending-push per backend and archives legacy manifest.json', () => {
    const syncRs = readFileSync(join(APP, 'src-tauri', 'src', 'webdav_sync.rs'), 'utf8');
    assert.match(syncRs, /fn local_base_manifest_path_for_backend\(/);
    assert.match(syncRs, /fn read_local_base_manifest_for_backend\(/);
    assert.match(syncRs, /fn write_local_base_manifest_after_push_for_backend\(/);
    assert.match(syncRs, /fn write_local_base_manifest_after_pull_for_backend\(/);
    assert.match(syncRs, /fn clear_pending_local_push_for_backend\(/);
    assert.match(syncRs, /manifest\.legacy\.json/);
    assert.match(syncRs, /backends:\s*Option<Vec<String>>/);
    assert.match(syncRs, /issue_979_per_backend_local_base_isolation_prevents_new_file_loss/);

    const fileTree = readFileSync(join(APP, 'src', 'components', 'FileTree.vue'), 'utf8');
    assert.match(fileTree, /resolveRenameGuardBackends\(settings\)/);
    assert.match(fileTree, /backends:\s*guardBackends\.backendKeys/);

    const ghSync = readFileSync(join(APP, 'src', 'composables', 'useGithubSync.ts'), 'utf8');
    assert.match(ghSync, /resolveCloudPushTargets\(settings, \{ forceAll \}\)/);
  });

  it('#981: resolves isolated solomd-html sandbox URL on all Tauri platforms (desktop + mobile) and falls back only in plain browser', () => {
    assert.equal(
      resolvePluginSandboxBaseUrl(true, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
      'http://solomd-html.localhost/__plugin-sandbox',
    );
    assert.equal(
      resolvePluginSandboxBaseUrl(true, 'Mozilla/5.0 (Linux; Android 14; Pixel 8)'),
      'http://solomd-html.localhost/__plugin-sandbox',
    );
    assert.equal(
      resolvePluginSandboxBaseUrl(true, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'),
      'solomd-html://localhost/__plugin-sandbox',
    );
    assert.equal(
      resolvePluginSandboxBaseUrl(true, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'),
      'solomd-html://localhost/__plugin-sandbox',
    );
    assert.equal(
      resolvePluginSandboxBaseUrl(false, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
      '/plugin-sandbox.html',
    );
  });

  it('#981: hosts plugin v2 sandbox on solomd-html protocol with CSP violation reporting, safe placeholder order, and ordered file logging', () => {
    const html = readFileSync(join(APP, 'public', 'plugin-sandbox.html'), 'utf8');
    assert.ok(html.includes('<script src="/plugin-sandbox.js"></script>'));
    assert.ok(!/<script(?:\s[^>]*)?>[\s\S]*\S[\s\S]*<\/script>/i.test(html), 'must contain zero inline script bodies');
    assert.ok(html.includes("connect-src 'none'"));
    assert.ok(!html.includes("'unsafe-inline'"));
    assert.ok(!html.includes("'unsafe-eval'"));

    const sandboxJs = readFileSync(join(APP, 'public', 'plugin-sandbox.js'), 'utf8');
    assert.match(sandboxJs, /postPhase\("creating-worker"\)/);
    assert.match(sandboxJs, /postPhase\("worker-started"\)/);
    assert.match(sandboxJs, /securitypolicyviolation/);
    assert.match(sandboxJs, /v2-sandbox-error/);
    assert.match(sandboxJs, /type:\s*"v2-ready"/);
    assert.match(sandboxJs, /worker\.onerror/);
    assert.match(sandboxJs, /worker\.onmessageerror/);

    const htmlPreviewRs = readFileSync(join(APP, 'src-tauri', 'src', 'html_preview.rs'), 'utf8');
    assert.match(htmlPreviewRs, /token == "__plugin-sandbox"/);
    assert.match(htmlPreviewRs, /CSP_PLUGIN_SANDBOX/);
    assert.match(htmlPreviewRs, /connect-src 'none'/);
    assert.match(htmlPreviewRs, /worker-src blob:/);
    assert.match(htmlPreviewRs, /include_str!\("\.\.\/\.\.\/public\/plugin-sandbox\.js"\)/);

    const tauriConf = readFileSync(join(APP, 'src-tauri', 'tauri.conf.json'), 'utf8');
    assert.match(tauriConf, /script-src 'self' 'unsafe-inline' blob:;/);

    const pluginV2 = readFileSync(join(HERE, 'plugin-v2.ts'), 'utf8');
    assert.match(pluginV2, /resolvePluginSandboxBaseUrl\(\)/);
    assert.match(pluginV2, /options\.rpc\.onPhase\?\.\('iframe-mounted'\)/);
    assert.match(pluginV2, /options\.rpc\.onPhase\?\.\('iframe-loaded'\)/);
    assert.match(pluginV2, /options\.rpc\.onPhase\?\.\('iframe-ready'\)/);
    assert.match(pluginV2, /if \(started\) return;/);
    assert.doesNotMatch(pluginV2, /iframe\.srcdoc\s*=/);
    // __SOLOMD_USER_BLOB_URL__ must appear before __payload so Markdown content cannot collide
    const userUrlIdx = pluginV2.indexOf('var __userUrl = __SOLOMD_USER_BLOB_URL__;');
    const payloadIdx = pluginV2.indexOf('var __payload = ${payloadJson};');
    assert.ok(userUrlIdx > 0 && payloadIdx > userUrlIdx, '__userUrl placeholder must precede __payload');

    const diag = readFileSync(join(HERE, 'publish-diagnostics.ts'), 'utf8');
    assert.match(diag, /persistToAppLog/);
    assert.match(diag, /appendLocalLogLines\(/);

    const pipeline = readFileSync(join(HERE, 'publish-pipeline.ts'), 'utf8');
    assert.match(pipeline, /log\.persistToAppLog\(/);
    assert.match(pipeline, /onPhase:\s*\(phase\)/);

    const pv2 = readFileSync(join(APP, 'src', 'components', 'PluginsV2Section.vue'), 'utf8');
    assert.match(pv2, /log\.persistToAppLog\(/);
    assert.match(pv2, /status:\s*'cancelled'/);
    assert.match(pv2, /onPhase:\s*\(phase\)/);
  });

  it('#982: preserves styled inline Markdown + markers in editing table cells across CodeMirror and Windows plain-block editor, with safe Cmd+Click link handling', () => {
    const blocks = readFileSync(join(HERE, 'cm-live-blocks.ts'), 'utf8');
    assert.match(blocks, /wrap\.dataset\.tableMarkersApplied = '1';/);
    assert.match(blocks, /export function normalizeTableCellHtmlForCompare\(/);
    assert.match(blocks, /function restoreCellTextSelection\(/);
    assert.match(blocks, /isInsideMarker\(node\)/);
    assert.match(blocks, /const syncActiveCellStyledHtml = \(\) =>/);
    assert.match(blocks, /wrap\.dataset\.tableMarkersApplied === '1' \? formatTableCellWithMarkers\(rawText\) : null/);
    assert.match(blocks, /!target\.closest\('\.cm-live-table__cell--editing'\)/);
    assert.match(blocks, /openRenderedLink\(anchor, ev, adapter\.filePath\)/);

    // Windows plain-block editor parity check
    const editorVue = readFileSync(join(APP, 'src', 'components', 'Editor.vue'), 'utf8');
    assert.match(editorVue, /if \(target\?\.closest\?\.\('a'\) && !target\.closest\('\.cm-live-table__cell--editing'\)\) return;/);
    assert.match(editorVue, /filePath:\s*props\.tab\.filePath \?\? undefined/);
  });
});
