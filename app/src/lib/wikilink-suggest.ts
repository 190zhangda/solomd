/**
 * Shared candidate list for the `[[` wikilink picker.
 *
 * Both editors build their suggestions from here — the CodeMirror source in
 * `cm-wikilink.ts` and the native textarea picker (`plain-ac`) in Editor.vue —
 * so they cannot disagree about which notes and headings a query offers.
 *
 * Obsidian behaviour: `[[` lists notes, and a `#` after the note swaps that
 * list for the note's headings (`[[Note#`, `[[Note#frag`, `[[#Heading` for a
 * same-file anchor). Heading text comes from the Rust workspace index, which
 * pre-extracts every note's outline, so no file has to be read.
 */
import type { IndexEntry } from '../stores/workspaceIndex';

export interface WikilinkSuggestion {
  /** Primary row text: the note stem, or `#Heading` for a heading row. */
  label: string;
  /** Secondary text: the note title, or — when the target is ambiguous —
   *  the note a heading belongs to. */
  detail?: string;
  /** What replaces the text after `[[`: a closed `target]]` fragment. */
  insert: string;
  kind: 'note' | 'heading';
}

const MAX_ROWS = 30;
/** How many candidate notes contribute headings while the target is ambiguous. */
const MAX_HEADING_NOTES = 3;

/** Heading text the way a link spells it: closing `#`s dropped. Mirrors the
 *  matcher `extractHeadingSection` uses, so an accepted row always resolves. */
export function normalizeHeadingText(raw: string): string {
  return (raw || '').replace(/#+\s*$/, '').trim();
}

/** ATX headings of `markdown` in document order, fenced code skipped. */
export function extractMarkdownHeadings(markdown: string): string[] {
  const out: string[] = [];
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of lines) {
    const fm = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fm) {
      const marker = fm[1];
      const rest = fm[2];
      if (!fenceChar) {
        if (marker[0] !== '`' || !rest.includes('`')) {
          fenceChar = marker[0];
          fenceLen = marker.length;
          continue;
        }
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*$/.test(rest)) {
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }
    if (fenceChar) continue;
    const hm = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (hm) {
      const text = normalizeHeadingText(hm[2]);
      if (text) out.push(text);
    }
  }
  return out;
}

function aliasesOf(e: IndexEntry): string[] {
  const fm = e.frontmatter;
  if (!fm) return [];
  const raw = fm['aliases'] ?? fm['alias'];
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string');
  return [];
}

/** 0 = no match. Higher ranks first. Same order `isResolved` accepts targets in. */
function noteScore(e: IndexEntry, query: string): number {
  const stem = e.stem.toLowerCase();
  const title = (e.title || '').toLowerCase();
  const path = e.path.replace(/\\/g, '/').toLowerCase();
  // `[[folder/note]]` is an Obsidian vault path; tolerate a typed `.md` too.
  const pathNoExt = path.replace(/\.(md|markdown)$/i, '');
  const q = query.replace(/\.(md|markdown)$/i, '');
  if (!q) return 1;
  if (stem === query) return 100;
  if (title === query) return 96;
  if (aliasesOf(e).some((a) => a.trim().toLowerCase() === query)) return 94;
  if (pathNoExt === q || pathNoExt.endsWith('/' + q)) return 92;
  if (stem.startsWith(q)) return 90;
  if (title.startsWith(query)) return 80;
  if (stem.includes(q)) return 60;
  if (title.includes(query)) return 50;
  if (pathNoExt.includes(q)) return 40;
  return 0;
}

function rankNotes(entries: readonly IndexEntry[], query: string): IndexEntry[] {
  if (!query) {
    // Nothing typed yet: most recently modified notes first.
    return entries
      .slice()
      .sort((a, b) => b.mtime - a.mtime || a.stem.localeCompare(b.stem))
      .slice(0, MAX_ROWS);
  }
  return entries
    .map((e) => ({ e, score: noteScore(e, query) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.e.stem.localeCompare(b.e.stem))
    .slice(0, MAX_ROWS)
    .map((r) => r.e);
}

function noteRows(entries: readonly IndexEntry[], query: string): WikilinkSuggestion[] {
  return rankNotes(entries, query).map((e) => ({
    label: e.stem,
    detail: e.title && e.title !== e.stem ? e.title : undefined,
    insert: `${e.stem}]]`,
    kind: 'note' as const,
  }));
}

/**
 * Suggestions for the text typed after `[[`.
 *
 * `currentHeadings` supplies the edited note's own outline for the same-file
 * form `[[#Heading` (the index cannot say which note is being edited).
 */
export function wikilinkSuggestions(
  entries: readonly IndexEntry[],
  query: string,
  opts: { currentHeadings?: readonly string[] } = {},
): WikilinkSuggestion[] {
  const hashIdx = query.indexOf('#');
  if (hashIdx < 0) return noteRows(entries, query.trim());

  const target = query.slice(0, hashIdx).trim();
  const frag = query.slice(hashIdx + 1).trim();
  // `[[Note#^blockid` addresses a block, not a heading — nothing to offer here.
  if (frag.startsWith('^')) return [];
  const fragLc = frag.toLowerCase();
  const matchesFrag = (h: string) => !fragLc || h.toLowerCase().includes(fragLc);

  if (!target) {
    const own = (opts.currentHeadings || []).map(normalizeHeadingText).filter(Boolean);
    return own
      .filter((h, i) => own.indexOf(h) === i && matchesFrag(h))
      .slice(0, MAX_ROWS)
      .map((h) => ({ label: `#${h}`, insert: `#${h}]]`, kind: 'heading' as const }));
  }

  const notes = rankNotes(entries, target).slice(0, MAX_HEADING_NOTES);
  const out: WikilinkSuggestion[] = [];
  for (const n of notes) {
    const seen = new Set<string>();
    for (const raw of n.headings || []) {
      const h = normalizeHeadingText(raw);
      if (!h || seen.has(h) || !matchesFrag(h)) continue;
      seen.add(h);
      out.push({
        label: `#${h}`,
        // Name the note only when the typed target still fits several notes.
        detail: notes.length > 1 ? n.stem : undefined,
        insert: `${n.stem}#${h}]]`,
        kind: 'heading',
      });
    }
  }
  return out.slice(0, MAX_ROWS);
}
