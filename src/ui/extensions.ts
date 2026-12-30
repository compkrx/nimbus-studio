// Extensions view: every optional built-in feature and color theme, switchable in one place.
import { h, icon, clear } from '../dom';
import { settings, updateSettings, type Settings } from '../settings';
import { THEMES } from '../themes';

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
interface Feature { key: BoolKey; name: string; icon: string; color: string; desc: string; tags: string }

const FEATURES: Feature[] = [
  { key: 'liveReload', name: 'Live Reload', icon: 'refresh', color: 'c-green', desc: 'Re-runs the preview whenever you save a file.', tags: 'preview run web' },
  { key: 'autoSave', name: 'Auto Save', icon: 'save', color: 'c-blue', desc: 'Saves files a moment after you stop typing.', tags: 'files' },
  { key: 'formatOnSave', name: 'Format on Save', icon: 'symbol-ruler', color: 'c-purple', desc: 'Formats TypeScript, JavaScript, HTML, CSS and JSON when you save.', tags: 'prettier formatter' },
  { key: 'stickyScroll', name: 'Sticky Scroll', icon: 'pinned', color: 'c-orange', desc: 'Keeps the enclosing function, class or block pinned at the top while you scroll.', tags: 'editor' },
  { key: 'bracketColors', name: 'Bracket Pair Colorizer', icon: 'bracket', color: 'c-yellow', desc: 'Colors matching brackets by depth and draws guides between them.', tags: 'editor rainbow' },
  { key: 'inlayHints', name: 'Inlay Hints', icon: 'symbol-parameter', color: 'c-blue', desc: 'Shows inferred types and parameter names inline in TypeScript and JavaScript.', tags: 'typescript types' },
  { key: 'linkedEditing', name: 'Auto Rename Tag', icon: 'symbol-field', color: 'c-orange', desc: 'Renames the matching HTML closing tag as you edit the opening one.', tags: 'html' },
  { key: 'ligatures', name: 'Font Ligatures', icon: 'text-size', color: 'c-pink', desc: 'Joins symbols such as => and !== into single glyphs (with Cascadia Code or Fira Code).', tags: 'font' },
  { key: 'smoothCaret', name: 'Smooth Caret', icon: 'move', color: 'c-accent', desc: 'Animates the cursor as it moves.', tags: 'cursor animation' },
  { key: 'minimap', name: 'Minimap', icon: 'map', color: 'c-green', desc: 'A zoomed-out view of the file beside the scroll bar.', tags: 'editor' },
  { key: 'wordWrap', name: 'Word Wrap', icon: 'word-wrap', color: 'c-blue', desc: 'Wraps long lines to the width of the editor.', tags: 'editor' },
  { key: 'saveBeforeRun', name: 'Save Before Run', icon: 'play', color: 'c-green', desc: 'Saves all files when you press Run.', tags: 'run' },
];
const ALWAYS_ON = [
  { name: 'TypeScript & JavaScript Language Features', icon: 'symbol-method', color: 'c-blue', desc: 'IntelliSense, errors, go to definition, rename and refactorings.' },
  { name: 'Emmet', icon: 'symbol-snippet', color: 'c-yellow', desc: 'Expand abbreviations like ul>li*3 in HTML and CSS with Tab.' },
  { name: 'Python (Pyodide)', icon: 'symbol-namespace', color: 'c-yellow', desc: 'Runs Python 3 with numpy and more, entirely in your browser.' },
  { name: 'npm Packages via esm.sh', icon: 'package', color: 'c-red', desc: 'Import any npm package by name. No install step.' },
  { name: 'Markdown Preview', icon: 'markdown', color: 'c-blue', desc: 'Renders .md files side by side as you type.' },
];

export function createExtensions(openThemePicker: () => void) {
  const search = h('input', { class: 'input search small', placeholder: 'Search Extensions', spellcheck: 'false' });
  const list = h('div', { class: 'ext-list' });
  const el = h('div', { class: 'pane-body extensions' }, h('div', { class: 'pane-search' }, search), list);
  const open = { features: true, themes: true, builtin: false };

  const section = (key: keyof typeof open, title: string, count: number, body: () => HTMLElement[]) => {
    list.append(h('div', { class: 'ext-section', onclick: () => { open[key] = !open[key]; draw(); } },
      icon(open[key] ? 'chevron-down' : 'chevron-right'), title, h('span', { class: 'badge' }, String(count))));
    if (open[key]) list.append(...body());
  };
  const card = (ic: string, color: string, name: string, desc: string, action: HTMLElement | null, on = true) =>
    h('div', { class: `ext-card ${on ? '' : 'off'}` },
      h('div', { class: 'ext-icon' }, icon(ic, color)),
      h('div', { class: 'ext-body' }, h('div', { class: 'ext-name' }, name), h('div', { class: 'ext-desc' }, desc),
        h('div', { class: 'ext-foot' }, h('span', { class: 'muted' }, 'Nimbus'), h('span', { class: 'spacer' }), action)));

  function draw() {
    clear(list);
    const q = search.value.toLowerCase();
    const has = (...s: string[]) => !q || s.some((x) => x.toLowerCase().includes(q));
    const feats = FEATURES.filter((f) => has(f.name, f.desc, f.tags));
    const themes = THEMES.filter((t) => has(t.label, 'theme color', t.kind));
    const builtin = ALWAYS_ON.filter((b) => has(b.name, b.desc));
    if (feats.length) section('features', 'Features', feats.length, () => feats.map((f) => {
      const on = settings[f.key];
      return card(f.icon, f.color, f.name, f.desc,
        h('button', { class: `btn small ${on ? '' : 'primary'}`, onclick: () => updateSettings({ [f.key]: !on } as Partial<Settings>) }, on ? 'Disable' : 'Enable'), on);
    }));
    if (themes.length) section('themes', 'Color Themes', themes.length, () => themes.map((t) => {
      const active = settings.theme === t.id;
      const swatch = h('div', { class: 'ext-swatch' }, ...['--editor', '--accent', '--sidebar', '--text'].map((v) => h('span', { style: `background:${t.vars[v]}` })));
      const c = card('symbol-color', 'c-pink', t.label, `${t.kind === 'dark' ? 'Dark' : 'Light'} color theme`,
        active ? h('span', { class: 'ext-active' }, icon('check'), ' Active') : h('button', { class: 'btn small primary', onclick: () => updateSettings({ theme: t.id }) }, 'Set Color Theme'));
      c.querySelector('.ext-icon')!.replaceChildren(swatch);
      return c;
    }));
    if (builtin.length) section('builtin', 'Built-in (always on)', builtin.length, () => builtin.map((b) => card(b.icon, b.color, b.name, b.desc, null)));
    if (!feats.length && !themes.length && !builtin.length) list.append(h('div', { class: 'muted pane-empty' }, 'No extensions match your search.'));
    list.append(h('button', { class: 'btn small ext-browse', onclick: openThemePicker }, icon('symbol-color'), ' Preview themes… (Ctrl+K Ctrl+T)'));
  }
  search.addEventListener('input', draw);
  draw();
  return { el, draw, focus: () => search.focus() };
}
