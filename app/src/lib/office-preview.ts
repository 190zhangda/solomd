/**
 * office-preview.ts — Fullscreen preview overlay for Word / Excel / PDF.
 *
 * Clicking a .docx / .xlsx / .xls / .csv / .pdf in the file tree (or a link
 * to one) opens this overlay instead of converting the document into a
 * Markdown tab: the file is *viewed*, never written back as .md.
 *
 *   - .pdf            → pdf.js, page-by-page canvas rendering
 *   - .docx           → mammoth → styled HTML document flow
 *   - .xlsx/.xls/.csv → SheetJS → one <table> per sheet, with sheet tabs
 *
 * Parsers are dynamically imported so the main bundle stays lean and a
 * failed/chunked load only affects the overlay (source stays readable in a
 * plain error notice). "Open with system default app" stays available as a
 * header action — preview does not remove the escape hatch.
 */

import { invoke } from '@tauri-apps/api/core';
import { openPath as openWithSystemDefault } from '@tauri-apps/plugin-opener';

// ── Public interface ────────────────────────────────────────────────

export type OfficePreviewKind = 'pdf' | 'docx' | 'sheet';

export interface OfficePreviewStrings {
  close: string;
  openExternal: string;
  loading: string;
  failed: string;
  pageOf: string; // "{n} / {total}" pattern — caller localises with numbers
  sheet: string;
}

// ── Extensions this module handles (mirrored by useFiles routing) ───

export function officePreviewKindFor(ext: string): OfficePreviewKind | null {
  const e = (ext || '').toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (e === 'docx') return 'docx';
  if (e === 'xlsx' || e === 'xls' || e === 'csv') return 'sheet';
  return null;
}

// ── Style injection (namespaced op-* to avoid clashes) ──────────────

let styleInjected = false;
const CSS = `
.op-backdrop {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: rgba(0, 0, 0, 0.82);
  display: flex;
  flex-direction: column;
  backdrop-filter: blur(4px);
}
.op-header {
  height: 44px;
  flex: 0 0 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  background: linear-gradient(to bottom, rgba(0,0,0,0.6), transparent);
}
.op-header-title {
  font-family: var(--font-ui, sans-serif);
  font-size: 13px;
  color: rgba(255, 255, 255, 0.85);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}
.op-actions { display: flex; align-items: center; gap: 8px; }
.op-btn {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.25);
  background: transparent;
  color: rgba(255,255,255,0.85);
  cursor: pointer;
}
.op-btn:hover { background: rgba(255,255,255,0.15); color: #fff; }
.op-close {
  font-size: 22px;
  line-height: 1;
  color: rgba(255, 255, 255, 0.7);
  background: transparent;
  border: none;
  cursor: pointer;
  width: 36px;
  height: 36px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.op-close:hover { background: rgba(255,255,255,0.15); color: #fff; }
.op-body {
  flex: 1;
  overflow: auto;
  padding: 16px 24px 32px;
}
.op-page {
  background: #fff;
  color: #111;
  margin: 0 auto 16px;
  box-shadow: 0 4px 24px rgba(0,0,0,0.4);
  border-radius: 4px;
  display: block;
}
.op-doc {
  background: #fff;
  color: #111;
  max-width: 860px;
  margin: 0 auto;
  padding: 48px 56px;
  box-shadow: 0 4px 24px rgba(0,0,0,0.4);
  border-radius: 4px;
  font-family: Georgia, 'Times New Roman', var(--font-serif, serif);
  font-size: 15px;
  line-height: 1.75;
}
.op-doc img { max-width: 100%; height: auto; }
.op-doc h1, .op-doc h2, .op-doc h3 { line-height: 1.3; margin: 1.2em 0 0.6em; }
.op-doc h1 { font-size: 1.7em; }
.op-doc h2 { font-size: 1.4em; }
.op-doc h3 { font-size: 1.15em; }
.op-doc table { border-collapse: collapse; margin: 1em 0; max-width: 100%; }
.op-doc th, .op-doc td {
  border: 1px solid #ccc;
  padding: 6px 10px;
  font-size: 0.92em;
}
.op-doc blockquote {
  margin: 1em 0;
  padding: 4px 16px;
  border-left: 3px solid #bbb;
  color: #444;
}
.op-sheetbar { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 auto 14px; max-width: 1100px; }
.op-sheetbtn {
  font-size: 12px;
  padding: 3px 12px;
  border-radius: 999px;
  border: 1px solid rgba(255,255,255,0.3);
  background: rgba(255,255,255,0.08);
  color: rgba(255,255,255,0.85);
  cursor: pointer;
}
.op-sheetbtn.is-active { background: #fff; color: #111; border-color: #fff; }
.op-sheetwrap { max-width: 1100px; margin: 0 auto; }
.op-sheet {
  border-collapse: collapse;
  background: #fff;
  color: #111;
  font-size: 12.5px;
  box-shadow: 0 4px 24px rgba(0,0,0,0.4);
  border-radius: 4px;
}
.op-sheet th, .op-sheet td {
  border: 1px solid #d8d8d8;
  padding: 4px 9px;
  white-space: nowrap;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.op-sheet th { background: #f2f2f2; font-weight: 600; }
.op-status {
  max-width: 640px;
  margin: 80px auto;
  text-align: center;
  color: rgba(255,255,255,0.85);
  font-family: var(--font-ui, sans-serif);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
}
.op-pager {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: center;
  margin: 0 auto 16px;
}
`;

function injectStyles() {
  if (styleInjected) return;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  styleInjected = true;
}

// ── Overlay lifecycle ───────────────────────────────────────────────

interface ActivePreview {
  backdrop: HTMLDivElement;
  body: HTMLDivElement;
  keyHandler: (e: KeyboardEvent) => void;
}

let active: ActivePreview | null = null;

export function isOfficePreviewOpen(): boolean {
  return active !== null;
}

export function closeOfficePreview(): void {
  if (!active) return;
  const { backdrop, keyHandler } = active;
  window.removeEventListener('keydown', keyHandler, true);
  backdrop.remove();
  active = null;
}

function baseOverlay(
  title: string,
  strings: OfficePreviewStrings,
): { backdrop: HTMLDivElement; body: HTMLDivElement } {
  if (active) closeOfficePreview();
  injectStyles();

  const backdrop = document.createElement('div');
  backdrop.className = 'op-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-label', title);

  const header = document.createElement('div');
  header.className = 'op-header';
  const titleEl = document.createElement('span');
  titleEl.className = 'op-header-title';
  titleEl.textContent = title;

  const actions = document.createElement('div');
  actions.className = 'op-actions';

  const extBtn = document.createElement('button');
  extBtn.className = 'op-btn';
  extBtn.textContent = strings.openExternal;
  extBtn.title = strings.openExternal;
  extBtn.addEventListener('click', () => {
    // path was captured by the caller through a closure over openExternal
    void openWithSystemDefault(externalTarget);
  });

  const closeBtn = document.createElement('button');
  closeBtn.className = 'op-close';
  closeBtn.setAttribute('aria-label', strings.close);
  closeBtn.textContent = '\u00d7';
  closeBtn.addEventListener('click', () => closeOfficePreview());

  actions.appendChild(extBtn);
  actions.appendChild(closeBtn);
  header.appendChild(titleEl);
  header.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'op-body';

  backdrop.appendChild(header);
  backdrop.appendChild(body);
  document.body.appendChild(backdrop);

  const keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeOfficePreview();
    }
  };
  window.addEventListener('keydown', keyHandler, true);

  // Click on empty body padding does not close (document flows are long and a
  // stray click would lose position); the × button and Escape are the exits.
  active = { backdrop, body, keyHandler };
  return { backdrop, body };
}

/** The path the currently-open overlay is previewing (for open-external). */
let externalTarget = '';

function setStatus(body: HTMLDivElement, text: string) {
  body.innerHTML = '';
  const status = document.createElement('div');
  status.className = 'op-status';
  status.textContent = text;
  body.appendChild(status);
}

function setFailed(body: HTMLDivElement, strings: OfficePreviewStrings, detail: string) {
  setStatus(body, `${strings.failed}\n${detail}`);
}

// ── File bytes ──────────────────────────────────────────────────────

async function readBytes(path: string): Promise<Uint8Array> {
  const raw = await invoke<ArrayBuffer | Uint8Array | number[]>('read_binary_file', { path });
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return new Uint8Array(raw);
}

// ── PDF rendering (pdf.js, lazy) ────────────────────────────────────

async function renderPdf(
  body: HTMLDivElement,
  bytes: Uint8Array,
  strings: OfficePreviewStrings,
): Promise<void> {
  setStatus(body, strings.loading);
  const pdfjs = await import('pdfjs-dist');
  // Vite serves the worker as an asset; a dedicated worker URL keeps
  // pdf.js off the main thread for parsing.
  const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
  (pdfjs as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc = workerUrl;

  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  setStatus(body, '');

  const pager = document.createElement('div');
  pager.className = 'op-pager';
  const pageLabel = document.createElement('span');
  pageLabel.className = 'op-btn';
  pageLabel.style.cursor = 'default';
  pageLabel.textContent = strings.pageOf
    .replace('{n}', '1')
    .replace('{total}', String(doc.numPages));
  const prevBtn = document.createElement('button');
  prevBtn.className = 'op-btn';
  prevBtn.textContent = '\u2191';
  const nextBtn = document.createElement('button');
  nextBtn.className = 'op-btn';
  nextBtn.textContent = '\u2193';
  pager.appendChild(prevBtn);
  pager.appendChild(pageLabel);
  pager.appendChild(nextBtn);
  body.appendChild(pager);

  // Render pages lazily: only pages near the viewport mount canvases, so a
  // 500-page file opens instantly and streams.
  const container = document.createElement('div');
  body.appendChild(container);

  const scaleFor = () => Math.min(2, Math.max(0.75, (window.innerWidth - 96) / 792));
  const rendered = new Set<number>();
  const renderPage = async (n: number) => {
    if (rendered.has(n)) return;
    rendered.add(n);
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: scaleFor() });
    const canvas = document.createElement('canvas');
    canvas.className = 'op-page';
    canvas.width = Math.ceil(viewport.width * window.devicePixelRatio || 1);
    canvas.height = Math.ceil(viewport.height * (window.devicePixelRatio || 1));
    canvas.style.width = `${Math.ceil(viewport.width)}px`;
    canvas.dataset.page = String(n);
    container.appendChild(canvas);
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
  };

  // Initial render: first page immediately, next few in the background.
  await renderPage(1);
  for (let n = 2; n <= Math.min(doc.numPages, 5); n += 1) void renderPage(n);

  const current = () => {
    const canvases = Array.from(container.querySelectorAll('canvas'));
    let best = 1;
    let bestDist = Number.POSITIVE_INFINITY;
    const mid = body.getBoundingClientRect().top + body.clientHeight / 2;
    for (const c of canvases) {
      const r = c.getBoundingClientRect();
      const dist = Math.abs(r.top + r.height / 2 - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = Number(c.dataset.page || 1);
      }
    }
    return best;
  };
  const updateLabel = () => {
    pageLabel.textContent = strings.pageOf
      .replace('{n}', String(current()))
      .replace('{total}', String(doc.numPages));
  };
  const step = (delta: number) => {
    const target = Math.min(doc.numPages, Math.max(1, current() + delta));
    const el = container.querySelector<HTMLCanvasElement>(`canvas[data-page="${target}"]`);
    if (el) {
      el.scrollIntoView({ block: 'start' });
    } else {
      void renderPage(target).then(() => {
        container.querySelector<HTMLCanvasElement>(`canvas[data-page="${target}"]`)
          ?.scrollIntoView({ block: 'start' });
      });
    }
  };
  prevBtn.addEventListener('click', () => step(-1));
  nextBtn.addEventListener('click', () => step(1));
  body.addEventListener('scroll', updateLabel, { passive: true });
}

// ── DOCX rendering (mammoth, lazy) ──────────────────────────────────

async function renderDocx(
  body: HTMLDivElement,
  bytes: Uint8Array,
  strings: OfficePreviewStrings,
): Promise<void> {
  setStatus(body, strings.loading);
  const mammoth = await import('mammoth');
  // mammoth's type surface asks for a Node Buffer; at runtime any
  // ArrayBufferView works. Bridge via the same memory without a copy.
  const asBuffer = bytes.slice() as Uint8Array & { buffer: ArrayBuffer };
  const { value: html } = await mammoth.convertToHtml(
    { buffer: asBuffer as unknown as Buffer },
    { convertImage: mammoth.images.imgElement(async (image) => {
        const buf = await image.readAsBase64String();
        return { src: `data:${image.contentType};base64,${buf}` };
      }) },
  );
  const docEl = document.createElement('div');
  docEl.className = 'op-doc';
  // mammoth output is generated from the document itself; Office HTML has no
  // script surface. Still scrub event handler attributes defensively.
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
    }
  });
  docEl.appendChild(tpl.content);
  setStatus(body, '');
  body.appendChild(docEl);
}

// ── Spreadsheet rendering (SheetJS, lazy) ───────────────────────────

async function renderSheet(
  body: HTMLDivElement,
  bytes: Uint8Array,
  fileName: string,
  strings: OfficePreviewStrings,
): Promise<void> {
  setStatus(body, strings.loading);
  const XLSX = await import('xlsx');
  const wb = XLSX.read(bytes.slice().buffer as ArrayBuffer, { type: 'array' });
  setStatus(body, '');

  if (wb.SheetNames.length > 1) {
    const bar = document.createElement('div');
    bar.className = 'op-sheetbar';
    const wrap = document.createElement('div');
    wrap.className = 'op-sheetwrap';
    body.appendChild(bar);
    body.appendChild(wrap);
    const show = (name: string) => {
      for (const b of Array.from(bar.children)) {
        (b as HTMLElement).classList.toggle('is-active', b.textContent === name);
      }
      const sheet = wb.Sheets[name];
      const html = XLSX.utils.sheet_to_html(sheet, { editable: false });
      wrap.innerHTML = '';
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const table = tpl.content.querySelector('table');
      if (table) {
        table.className = 'op-sheet';
        wrap.appendChild(table);
      } else {
        wrap.textContent = strings.sheet + ': ' + name;
      }
    };
    wb.SheetNames.forEach((name, i) => {
      const btn = document.createElement('button');
      btn.className = 'op-sheetbtn' + (i === 0 ? ' is-active' : '');
      btn.textContent = name;
      btn.addEventListener('click', () => show(name));
      bar.appendChild(btn);
    });
    show(wb.SheetNames[0]);
  } else {
    const wrap = document.createElement('div');
    wrap.className = 'op-sheetwrap';
    const html = XLSX.utils.sheet_to_html(wb.Sheets[wb.SheetNames[0]], { editable: false });
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const table = tpl.content.querySelector('table');
    if (table) {
      table.className = 'op-sheet';
      wrap.appendChild(table);
    }
    body.appendChild(wrap);
  }
  void fileName;
}

// ── Entry point ─────────────────────────────────────────────────────

/**
 * Open a fullscreen preview of a Word / Excel / PDF file. Returns false when
 * the extension is not handled, so callers can fall through to other flows.
 */
export async function openOfficePreview(
  path: string,
  strings: OfficePreviewStrings,
): Promise<boolean> {
  const fileName = path.split(/[\\/]/).pop() ?? path;
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const kind = officePreviewKindFor(ext);
  if (!kind) return false;

  externalTarget = path;
  const { body } = baseOverlay(fileName, strings);

  try {
    const bytes = await readBytes(path);
    if (kind === 'pdf') await renderPdf(body, bytes, strings);
    else if (kind === 'docx') await renderDocx(body, bytes, strings);
    else await renderSheet(body, bytes, fileName, strings);
  } catch (e) {
    console.error('office preview failed', e);
    setFailed(body, strings, String(e));
    return true;
  }
  return true;
}
