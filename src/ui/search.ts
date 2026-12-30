// Search view: find (and replace) across every file in the project.
import type * as Monaco from 'monaco-editor';
import { h, icon, clear, debounce } from '../dom';
import { ws } from '../workspace';
import { fileIcon, basename, dirname } from '../fs';
import { confirm, toast } from './dialog';

type Reveal = (path: string, range: Monaco.IRange) => void;

/** Turn "src/**, *.ts" style globs into one RegExp (empty -> null). */
function globs(text: string) {
  const parts = text.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const rx = parts.map((g) => {
    let r = g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*');
    if (!g.includes('/')) r = `(^|.*/)${r}`; // "*.ts" matches at any depth
    return `^${r}(/.*)?$`;
  });
  return new RegExp(rx.join('|'), 'i');
}

export function createSearch(reveal: Reveal) {
  const query = h('input', { class: 'input', placeholder: 'Search', spellcheck: 'false', 'aria-label': 'Search' });
  const replace = h('input', { class: 'input', placeholder: 'Replace', spellcheck: 'false', 'aria-label': 'Replace' });
  const toggle = (label: string, title: string) => h('button', { class: 'in-toggle', title, 'aria-pressed': 'false' }, label);
  const caseBtn = toggle('Aa', 'Match Case (Alt+C)');
  const wordBtn = toggle('ab', 'Match Whole Word (Alt+W)');
  wordBtn.style.textDecoration = 'underline';
  const regexBtn = toggle('.*', 'Use Regular Expression (Alt+R)');
  const replaceAllBtn = h('button', { class: 'icon-btn', title: 'Replace All (Ctrl+Alt+Enter)', disabled: true }, icon('replace-all'));
  const expandBtn = h('button', { class: 'icon-btn search-expand', title: 'Toggle Replace' }, icon('chevron-right'));
  const include = h('input', { class: 'input small', placeholder: 'e.g. *.ts, src/**', spellcheck: 'false' });
  const exclude = h('input', { class: 'input small', placeholder: 'e.g. *.min.js, vendor/**', spellcheck: 'false' });
  const detailsBtn = h('button', { class: 'icon-btn', title: 'Toggle Search Details' }, icon('ellipsis'));
  const details = h('div', { class: 'search-details', hidden: true },
    h('label', { class: 'muted small' }, 'files to include'), include,
    h('label', { class: 'muted small' }, 'files to exclude'), exclude);
  const summary = h('div', { class: 'muted small search-summary' });
  const results = h('div', { class: 'search-results', role: 'tree' });
  const replaceRow = h('div', { class: 'search-row', hidden: true }, h('div', { class: 'in-wrap' }, replace), replaceAllBtn);
  const el = h('div', { class: 'pane-body searchview' },
    h('div', { class: 'search-form' },
      expandBtn,
      h('div', { class: 'search-fields' },
        h('div', { class: 'search-row' }, h('div', { class: 'in-wrap' }, query, h('div', { class: 'in-toggles' }, caseBtn, wordBtn, regexBtn)), detailsBtn),
        replaceRow)),
    details, summary, results);

  const opts = { matchCase: false, word: false, regex: false };
  const flip = (b: HTMLButtonElement, k: keyof typeof opts) => {
    b.onclick = () => { opts[k] = !opts[k]; b.classList.toggle('on', opts[k]); b.setAttribute('aria-pressed', String(opts[k])); run(); };
  };
  flip(caseBtn, 'matchCase'); flip(wordBtn, 'word'); flip(regexBtn, 'regex');
  expandBtn.onclick = () => {
    replaceRow.hidden = !replaceRow.hidden;
    expandBtn.replaceChildren(icon(replaceRow.hidden ? 'chevron-right' : 'chevron-down'));
    draw();
    if (!replaceRow.hidden) replace.focus();
  };
  detailsBtn.onclick = () => { details.hidden = !details.hidden; };

  let hits: { path: string; matches: Monaco.editor.FindMatch[] }[] = [];
  const collapsed = new Set<string>();

  function find() {
    hits = [];
    const q = query.value;
    if (!q) return null;
    const inc = globs(include.value), exc = globs(exclude.value);
    const wordSep = opts.word ? '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?' : null;
    for (const path of ws.files) {
      if ((inc && !inc.test(path)) || (exc && exc.test(path))) continue;
      const m = ws.model(path);
      if (!m) continue;
      const found = m.findMatches(q, false, opts.regex, opts.matchCase, wordSep, true, 2000);
      if (found.length) hits.push({ path, matches: found });
    }
    return hits;
  }

  function preview(m: Monaco.editor.ITextModel, f: Monaco.editor.FindMatch) {
    const line = m.getLineContent(f.range.startLineNumber);
    const s = f.range.startColumn - 1;
    const e = f.range.startLineNumber === f.range.endLineNumber ? f.range.endColumn - 1 : line.length;
    const from = Math.max(0, s - 26);
    const before = (from ? '…' : '') + line.slice(from, s).trimStart();
    const matched = line.slice(s, e);
    const after = line.slice(e, e + 120);
    const rep = !replaceRow.hidden && replace.value !== '' ? replacement(f) : null;
    return h('span', { class: 'search-line' }, before,
      rep != null ? h('del', {}, matched) : h('mark', {}, matched),
      rep != null ? h('ins', {}, rep) : null, after);
  }

  function replacement(f: Monaco.editor.FindMatch) {
    if (!opts.regex || !f.matches) return replace.value;
    return replace.value.replace(/\$(\d+|&)/g, (_, g) => (g === '&' ? f.matches![0] : f.matches![Number(g)] ?? ''));
  }

  function draw() {
    clear(results);
    const total = hits.reduce((n, x) => n + x.matches.length, 0);
    replaceAllBtn.disabled = !total;
    summary.textContent = !query.value ? '' : total ? `${total} result${total === 1 ? '' : 's'} in ${hits.length} file${hits.length === 1 ? '' : 's'}` : 'No results found. Review your settings for configured exclusions.';
    for (const { path, matches } of hits) {
      const m = ws.model(path)!;
      const open = !collapsed.has(path);
      const [ic, color] = fileIcon(path);
      results.append(h('div', { class: 'search-file', title: path, onclick: () => { open ? collapsed.add(path) : collapsed.delete(path); draw(); } },
        icon(open ? 'chevron-down' : 'chevron-right'), icon(ic, color), h('span', {}, basename(path)), h('span', { class: 'muted search-dir' }, dirname(path)),
        !replaceRow.hidden ? h('button', { class: 'icon-btn', title: 'Replace All in File', onclick: (e: Event) => { e.stopPropagation(); replaceIn(path, matches); } }, icon('replace-all')) : null,
        h('span', { class: 'badge' }, String(matches.length))));
      if (!open) continue;
      for (const f of matches.slice(0, 300)) {
        results.append(h('div', { class: 'search-hit', title: `Line ${f.range.startLineNumber}`, onclick: () => reveal(path, f.range) },
          preview(m, f),
          !replaceRow.hidden ? h('button', { class: 'icon-btn', title: 'Replace', onclick: (e: Event) => { e.stopPropagation(); replaceIn(path, [f]); } }, icon('replace')) : null));
      }
      if (matches.length > 300) results.append(h('div', { class: 'muted small search-more' }, `…and ${matches.length - 300} more in this file`));
    }
  }

  /** Apply as undoable edits; files are left dirty (unsaved) so you can review, like most editors. */
  function replaceIn(path: string, matches: Monaco.editor.FindMatch[]) {
    const m = ws.model(path);
    if (!m) return 0;
    m.pushStackElement();
    m.pushEditOperations([], matches.map((f) => ({ range: f.range, text: replacement(f) })), () => null);
    m.pushStackElement();
    run();
    return matches.length;
  }

  async function replaceAll() {
    const total = hits.reduce((n, x) => n + x.matches.length, 0);
    if (!total) return;
    const ok = await confirm('Replace All', `Replace ${total} occurrence${total === 1 ? '' : 's'} across ${hits.length} file${hits.length === 1 ? '' : 's'} with "${replace.value}"? You can undo in each file.`, ['Replace', 'Cancel']);
    if (ok !== 'Replace') return;
    let n = 0;
    for (const { path, matches } of [...hits]) {
      const m = ws.model(path);
      if (!m) continue;
      m.pushStackElement();
      m.pushEditOperations([], matches.map((f) => ({ range: f.range, text: replacement(f) })), () => null);
      m.pushStackElement();
      n += matches.length;
    }
    toast(`Replaced ${n} occurrence${n === 1 ? '' : 's'}. Files are unsaved: review, then Save All (Ctrl+Shift+S).`, 'ok');
    run();
  }
  replaceAllBtn.onclick = () => void replaceAll();

  const run = debounce(() => {
    try { find(); } catch { hits = []; summary.textContent = 'Invalid regular expression'; clear(results); return; }
    draw();
  }, 180);
  for (const i of [query, include, exclude, replace]) i.addEventListener('input', i === replace ? () => draw() : run);
  el.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey) {
      const map: Record<string, HTMLButtonElement> = { c: caseBtn, w: wordBtn, r: regexBtn };
      const b = map[e.key.toLowerCase()];
      if (b) { e.preventDefault(); b.click(); }
    }
    if (e.key === 'Enter' && e.ctrlKey && e.altKey) { e.preventDefault(); void replaceAll(); }
    if (e.key === 'Enter' && e.target === query && hits[0]) reveal(hits[0].path, hits[0].matches[0].range);
  });
  ws.on('dirty', debounce(() => { if (query.value && !el.hidden) run(); }, 500));
  ws.on('tree', () => { if (query.value) run(); });

  return {
    el,
    focus(text?: string, withReplace = false) {
      if (text && !text.includes('\n')) query.value = text;
      if (withReplace && replaceRow.hidden) expandBtn.click();
      query.focus();
      query.select();
      run();
    },
  };
}
