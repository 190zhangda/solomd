import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IndexEntry } from '../stores/workspaceIndex';
import { extractMarkdownHeadings, normalizeHeadingText, wikilinkSuggestions } from './wikilink-suggest';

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

const entries: IndexEntry[] = [
  entry({
    path: '/v/aaa.md',
    stem: 'aaa',
    mtime: 10,
    title: 'AAA 总览',
    headings: ['简介', '安装步骤', '常见问题 ##', '进阶'],
  }),
  entry({
    path: '/v/notes/bbb.md',
    stem: 'bbb',
    mtime: 30,
    frontmatter: { aliases: ['别名乙'] },
    headings: [],
  }),
  entry({ path: '/v/ccc.md', stem: 'ccc', mtime: 20, headings: ['第一章'] }),
];

test('an empty query lists notes, most recently modified first', () => {
  const r = wikilinkSuggestions(entries, '');
  assert.deepEqual(
    r.map((x) => [x.label, x.insert, x.kind]),
    [
      ['bbb', 'bbb]]', 'note'],
      ['ccc', 'ccc]]', 'note'],
      ['aaa', 'aaa]]', 'note'],
    ],
  );
  assert.equal(r[2].detail, 'AAA 总览');
});

test('a note query matches stem, title, alias and path', () => {
  assert.deepEqual(wikilinkSuggestions(entries, 'aa').map((x) => x.label), ['aaa']);
  assert.deepEqual(wikilinkSuggestions(entries, '总览').map((x) => x.label), ['aaa']);
  assert.deepEqual(wikilinkSuggestions(entries, '别名乙').map((x) => x.label), ['bbb']);
  assert.deepEqual(wikilinkSuggestions(entries, 'notes/bbb').map((x) => x.label), ['bbb']);
  assert.deepEqual(wikilinkSuggestions(entries, 'zzz'), []);
});

test('[[note# swaps the list for that note headings', () => {
  const r = wikilinkSuggestions(entries, 'aaa#');
  assert.deepEqual(
    r.map((x) => [x.label, x.insert]),
    [
      ['#简介', 'aaa#简介]]'],
      ['#安装步骤', 'aaa#安装步骤]]'],
      ['#常见问题', 'aaa#常见问题]]'],
      ['#进阶', 'aaa#进阶]]'],
    ],
  );
  assert.ok(r.every((x) => x.kind === 'heading'));
});

test('[[note#frag filters headings, case-insensitively', () => {
  assert.deepEqual(wikilinkSuggestions(entries, 'aaa#安装').map((x) => x.insert), ['aaa#安装步骤]]']);
  assert.deepEqual(wikilinkSuggestions(entries, 'aaa#不存在'), []);
});

test('an ambiguous target names the note on every heading row', () => {
  const many = entries.concat([entry({ path: '/v/aab.md', stem: 'aab', mtime: 1, headings: ['简介'] })]);
  const r = wikilinkSuggestions(many, 'aa#');
  assert.equal(r.length, 5);
  assert.ok(r.every((x) => typeof x.detail === 'string'), 'every row names its note');
});

test('[[#heading offers the edited note outline and no target', () => {
  const r = wikilinkSuggestions(entries, '#', { currentHeadings: ['我', '你', '我'] });
  assert.deepEqual(
    r.map((x) => x.insert),
    ['#我]]', '#你]]'],
  );
});

test('block references are not offered as headings', () => {
  assert.deepEqual(wikilinkSuggestions(entries, 'aaa#^id'), []);
});

test('heading extraction skips fences and drops closing hashes', () => {
  const md = '# 一\n\n```\n# 不是标题\n```\n\n## 二 ##\n### C#\n#### 有#号#';
  assert.deepEqual(extractMarkdownHeadings(md), ['一', '二', 'C', '有#号']);
  assert.equal(normalizeHeadingText('常见问题 ##'), '常见问题');
});
