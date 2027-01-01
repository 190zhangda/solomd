import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(SRC, rel), 'utf8');
}

/**
 * The two Morz theme packages (清屿 Qingyu and 壁纸引擎 Wallpaper Engine)
 * ship as built-in SoloMD themes, plus an opt-in Obsidian-flavoured chrome.
 */
test('built-in themes: the two Morz packages are registered as SoloMD themes', () => {
  const typesTs = read('types.ts');
  for (const theme of ['qingyu', 'qingyu-dark', 'wallpaper', 'wallpaper-dark']) {
    assert.ok(typesTs.includes(`'${theme}'`), `${theme} must be a Theme id`);
  }

  const themesTs = read('lib/themes.ts');
  assert.match(themesTs, /Qingyu/);
  assert.match(themesTs, /Wallpaper Engine/);
  // Light/dark pairs need their own family entry, or mermaid + the CM theme
  // would pick the wrong half for the dark variants.
  for (const theme of ['qingyu', 'wallpaper', 'qingyu-dark', 'wallpaper-dark']) {
    assert.match(themesTs, new RegExp(`case '${theme}':`));
  }

  const settingsTs = read('stores/settings.ts');
  assert.match(settingsTs, /'qingyu'/);
  assert.match(settingsTs, /'wallpaper'/);
});

test('built-in themes: palettes are defined for all four variants', () => {
  const mainCss = read('styles/main.css');
  for (const theme of ['qingyu', 'qingyu-dark', 'wallpaper', 'wallpaper-dark']) {
    assert.ok(
      mainCss.includes(`:root[data-theme="${theme}"]`),
      `:root[data-theme="${theme}"] palette is missing`,
    );
  }
});

test('built-in themes: the Obsidian style layer is imported and self-contained', () => {
  const mainCss = read('styles/main.css');
  assert.match(mainCss, /@import "\.\/obsidian-style\.css";/);

  const style = read('styles/obsidian-style.css');
  assert.match(style, /:root\[data-ui="obsidian"\]/);
  // SoloMD exposes no `data-color-mode` attribute — the dark variants are
  // separate theme names, so the sheet must not key off a missing attribute.
  assert.ok(!style.includes('data-color-mode'));
});

test('built-in themes: the uiStyle switch is persisted and applied', () => {
  const settingsTs = read('stores/settings.ts');
  assert.match(settingsTs, /uiStyle:/);
  assert.match(settingsTs, /setUiStyle/);

  const appVue = read('App.vue');
  assert.match(appVue, /data-ui/);

  const panel = read('components/SettingsPanel.vue');
  assert.match(panel, /setUiStyle/);
});
