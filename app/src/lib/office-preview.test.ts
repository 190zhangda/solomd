/**
 * Regression tests for the Word / Excel / PDF in-app preview overlay
 * (no .md conversion): extension routing, openPath wiring, and the DOM
 * scrubbing applied to mammoth's generated HTML.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('office preview routing: pdf/docx/xlsx/xls/csv map to kinds, everything else falls through', async () => {
  const { officePreviewKindFor } = await import('./office-preview.ts');
  assert.equal(officePreviewKindFor('pdf'), 'pdf');
  assert.equal(officePreviewKindFor('PDF'), 'pdf');
  assert.equal(officePreviewKindFor('docx'), 'docx');
  assert.equal(officePreviewKindFor('doc'), null, 'legacy .doc is not handled (binary Word 97)');
  assert.equal(officePreviewKindFor('xlsx'), 'sheet');
  assert.equal(officePreviewKindFor('xls'), 'sheet');
  assert.equal(officePreviewKindFor('csv'), 'sheet');
  assert.equal(officePreviewKindFor('pptx'), null);
  assert.equal(officePreviewKindFor('md'), null);
  assert.equal(officePreviewKindFor(''), null);
});

test('useFiles routes office/pdf extensions to openOfficePreview before the converter', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'composables', 'useFiles.ts'), 'utf8');
  // The interception sits in openPath and runs before the textpack/converter chain.
  const intercept = src.indexOf('openOfficePreview(path, officePreviewStrings())');
  assert.ok(intercept > 0, 'openPath must call openOfficePreview');
  const converter = src.indexOf('CONVERT_BUILTIN.has(ext)');
  assert.ok(converter > intercept, 'converter branch must come after the preview interception');
  // recent-files + opened-event bookkeeping mirrors the image overlay path
  const window1 = src.slice(intercept, intercept + 400);
  assert.match(window1, /pushRecent/);
  assert.match(window1, /solomd:file-opened/);
});

test('mammoth HTML is scrubbed of inline event handlers before insertion', () => {
  const src = fs.readFileSync(path.join(HERE, 'office-preview.ts'), 'utf8');
  assert.match(src, /\^on/i, 'scrub regex present');
  assert.match(src, /removeAttribute\(attr\.name\)/);
  // The sheet renderer disables in-cell editing.
  assert.match(src, /editable:\s*false/);
});
