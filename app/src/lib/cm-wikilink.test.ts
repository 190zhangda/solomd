import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, Transaction } from '@codemirror/state';
import type { ViewUpdate, EditorView } from '@codemirror/view';
import type { Completion, CompletionResult } from '@codemirror/autocomplete';
import type { IndexEntry } from '../stores/workspaceIndex';

const storage = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
};
g.window = {
  localStorage: g.localStorage,
  matchMedia: () => ({ matches: false, addEventListener: () => {} }),
};
// The trigger waits a frame before it starts a query.
g.requestAnimationFrame = (cb: () => void): number => setTimeout(cb, 0) as unknown as number;

const { createPinia, setActivePinia } = await import('pinia');
const { EditorView } = await import('@codemirror/view');
const { autocompletion, CompletionContext, completionStatus } = await import('@codemirror/autocomplete');
const { useWorkspaceIndexStore } = await import('../stores/workspaceIndex');
const { wikilinkComplete, wikilinkTriggerExtension } = await import('./cm-wikilink');

const entry = (e: Pick<IndexEntry, 'path' | 'stem' | 'mtime' | 'headings'> & Partial<IndexEntry>): IndexEntry => ({
  name: `${e.stem}.md`,
  size: 1,
  frontmatter: null,
  tags: [],
  summary: '',
  title: null,
  wikilinks: [],
  ...e,
});

/** An editor state wired as Editor.vue wires the real one. */
function makeState(doc: string, trigger = wikilinkTriggerExtension()): EditorState {
  setActivePinia(createPinia());
  useWorkspaceIndexStore().entries = [
    entry({ path: '/v/aaa.md', stem: 'aaa', mtime: 10, headings: ['简介', '安装步骤'] }),
    entry({ path: '/v/bbb.md', stem: 'bbb', mtime: 30, headings: ['第一章'] }),
  ];
  return EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [
      // Nothing here wakes on typing by itself (`activateOnTyping: false`, #108).
      autocompletion({ override: [wikilinkComplete], activateOnTyping: false }),
      trigger,
    ],
  });
}

function complete(doc: string, explicit = true): CompletionResult | null {
  const state = makeState(doc);
  return wikilinkComplete(new CompletionContext(state, doc.length, explicit));
}

test('the source offers notes for [[ and a query, and is silent when not asked', () => {
  assert.equal(complete('[[', false), null, 'an empty [[ is only shown when asked explicitly');
  assert.deepEqual(complete('text [[')?.options.map((o) => o.label), ['bbb', 'aaa']);
  assert.deepEqual(complete('[[bb')?.options.map((o) => o.label), ['bbb']);
  assert.equal(complete('[[zzz'), null);
  assert.equal(complete('plain text'), null);
  assert.equal(complete('[[closed]] and [[open', false), null, 'nothing is offered unasked once a query is typed');
});

test('[[note# swaps the list for that note headings', () => {
  const result = complete('see [[aaa#');
  assert.ok(result);
  assert.equal(result.from, 6, 'rows replace the text after the [[');
  assert.deepEqual(
    result.options.map((o) => [o.label, o.detail, o.type]),
    [
      ['#简介', undefined, 'heading'],
      ['#安装步骤', undefined, 'heading'],
    ],
  );
  assert.deepEqual(complete('[[aaa#安装')?.options.map((o) => o.label), ['#安装步骤']);
  assert.equal(complete('[[aaa#不存在'), null);
  assert.equal(complete('[[aaa#^block'), null, 'block ids are not headings');
});

test('[[# offers the outline of the note being edited', () => {
  const doc = '# 甲\n\n## 乙\n\n正文 [[';
  assert.deepEqual(complete(doc)?.options.map((o) => o.label), ['bbb', 'aaa'], 'without the # it is still the note list');
  assert.deepEqual(complete(`${doc}#`)?.options.map((o) => o.label), ['#甲', '#乙']);
  assert.deepEqual(complete(`${doc}#乙`)?.options.map((o) => o.label), ['#乙']);
  assert.equal(complete(`${doc}#丙`), null, 'a heading the note does not have');
});

test('accepting a row writes the closed link and leaves the cursor after it', () => {
  const doc = 'see [[aaa#';
  const state = makeState(doc);
  const result = wikilinkComplete(new CompletionContext(state, doc.length, true));
  assert.ok(result);
  const writes: Array<{ changes: { from: number; to: number; insert: string }; anchor: number }> = [];
  const view = {
    dispatch(spec: { changes: { from: number; to: number; insert: string }; selection: { anchor: number } }) {
      writes.push({ changes: spec.changes, anchor: spec.selection.anchor });
    },
  } as unknown as EditorView;
  const apply = (option: Completion) =>
    (option.apply as (v: EditorView, c: Completion, from: number, to: number) => void)(
      view,
      option,
      result.from,
      doc.length,
    );
  apply(result.options[1]);
  apply(result.options[0]);
  assert.deepEqual(writes, [
    { changes: { from: 6, to: 10, insert: 'aaa#安装步骤]]' }, anchor: 6 + 'aaa#安装步骤]]'.length },
    { changes: { from: 6, to: 10, insert: 'aaa#简介]]' }, anchor: 6 + 'aaa#简介]]'.length },
  ]);
});

// ---- Trigger -----------------------------------------------------------------

type FakeView = {
  state: EditorState;
  composing: boolean;
  dom: { isConnected: boolean };
  /** Queries the trigger started. */
  starts: number;
  dispatch(spec: unknown): void;
};

type DomHandler = (event: never, v: EditorView) => boolean;

/** Just enough of an EditorView for the trigger: a state, a composing flag and a dispatch to count. */
function setup(): { view: FakeView; handlers: Record<string, DomHandler> } {
  const trigger = wikilinkTriggerExtension();
  const view: FakeView = {
    state: makeState('', trigger),
    composing: false,
    dom: { isConnected: true },
    starts: 0,
    dispatch(spec) {
      view.state = (spec instanceof Transaction ? spec : view.state.update(spec as never)).state;
      view.starts += 1;
    },
  };
  return { view, handlers: domHandlers(trigger) };
}

/**
 * The trigger's DOM handlers. `EditorView.domEventHandlers` is a ViewPlugin,
 * so they sit on a node of the extension tree; only a node under
 * `Prec.highest` is accepted, which is what puts it ahead of the plugin that
 * runs the keymaps (and their Escape binding).
 */
function domHandlers(trigger: unknown): Record<string, DomHandler> {
  let found: Record<string, DomHandler> | null = null;
  const walk = (ext: unknown, highest: boolean): void => {
    if (!ext || typeof ext !== 'object') return;
    if (Array.isArray(ext)) {
      for (const item of ext) walk(item, highest);
      return;
    }
    const node = ext as { inner?: unknown; prec?: number; domEventHandlers?: Record<string, DomHandler> };
    if (node.domEventHandlers && 'compositionend' in node.domEventHandlers) {
      if (highest) found = node.domEventHandlers;
      return;
    }
    if (node.inner !== undefined) walk(node.inner, highest || node.prec === 0);
  };
  walk(trigger, false);
  assert.ok(found, 'the trigger registers its handlers with the highest precedence');
  return found;
}

/** Type `text` at the cursor as the given user event and let the deferred frame run. */
async function type(view: FakeView, text: string, event = 'input.type'): Promise<void> {
  const pos = view.state.selection.main.head;
  const tr = view.state.update({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
    annotations: Transaction.userEvent.of(event),
  });
  const listeners = tr.state.facet(EditorView.updateListener);
  assert.equal(listeners.length, 1, 'the trigger registers one update listener');
  view.state = tr.state;
  listeners[0]({ view, docChanged: tr.docChanged, transactions: [tr] } as unknown as ViewUpdate);
  await new Promise((resolve) => setTimeout(resolve, 15));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('typing [[ starts a query, which activateOnTyping: false never did by itself', async () => {
  const { view } = setup();
  await type(view, '[');
  assert.equal(completionStatus(view.state), null, 'a single bracket is nothing');
  await type(view, '[');
  assert.equal(completionStatus(view.state), 'pending', 'the second bracket opens the picker');

  const { view: plain } = setup();
  await type(plain, 'just typing');
  assert.equal(completionStatus(plain.state), null, 'ordinary typing never wakes completion');
  assert.equal(plain.starts, 0);
});

test('every keystroke inside the link re-asks, so the list follows the query', async () => {
  const { view } = setup();
  await type(view, '[[');
  await type(view, 'a');
  await type(view, 'a');
  await type(view, '#');
  assert.equal(view.starts, 4);
  const pos = view.state.selection.main.head;
  const result = wikilinkComplete(new CompletionContext(view.state, pos, true));
  assert.deepEqual(
    result?.options.map((o) => o.label),
    ['#简介', '#安装步骤'],
    'what the source returns for the text typed so far is what the list shows',
  );
});

test('a paste that ends in [[ is not a keystroke', async () => {
  const { view } = setup();
  await type(view, `${'x'.repeat(60)}[[`, 'input.paste');
  assert.equal(completionStatus(view.state), null);
});

test('an IME composition is left alone until it has ended', async () => {
  const { view, handlers } = setup();
  view.composing = true;
  await type(view, '[[笔');
  assert.equal(completionStatus(view.state), null, 'nothing starts mid-composition');

  view.composing = false;
  handlers.compositionend({ type: 'compositionend' } as never, view as unknown as EditorView);
  assert.equal(completionStatus(view.state), null, 'compositionend first waits for the view to settle');
  await sleep(80);
  assert.equal(completionStatus(view.state), 'pending', 'then the committed [[query opens the picker');
});

test('Escape closes the picker for that link until a # is typed', async () => {
  const { view, handlers } = setup();
  await type(view, '[[');
  await type(view, 'a');
  const before = view.starts;
  handlers.keydown({ key: 'Escape' } as never, view as unknown as EditorView);
  await type(view, 'a');
  assert.equal(view.starts, before, 'typing on after Escape does not reopen it');
  await type(view, '#');
  assert.equal(view.starts, before + 1, 'typing # (the heading list) does');
});
