// Outline view: the structure of the active file.
import type * as Monaco from 'monaco-editor';
import { h, icon, clear, debounce } from '../dom';
import { ws } from '../workspace';
import { navigationTree, type NavItem } from '../monaco';

const KIND_ICON: Record<string, [string, string]> = {
  class: ['symbol-class', 'c-orange'], interface: ['symbol-interface', 'c-blue'], function: ['symbol-method', 'c-purple'],
  method: ['symbol-method', 'c-purple'], 'local function': ['symbol-method', 'c-purple'],
  property: ['symbol-property', 'c-blue'], getter: ['symbol-property', 'c-blue'], setter: ['symbol-property', 'c-blue'],
  var: ['symbol-variable', 'c-blue'], let: ['symbol-variable', 'c-blue'], const: ['symbol-constant', 'c-blue'], 'local var': ['symbol-variable', 'c-blue'],
  enum: ['symbol-enum', 'c-orange'], 'enum member': ['symbol-enum-member', 'c-blue'], type: ['symbol-parameter', 'c-green'], module: ['symbol-namespace', 'c-yellow'],
  heading: ['symbol-string', 'c-accent'], selector: ['symbol-ruler', 'c-yellow'], element: ['symbol-field', 'c-orange'], def: ['symbol-method', 'c-purple'],
};

/** Lightweight outlines for languages without a language service in the browser. */
function regexOutline(m: Monaco.editor.ITextModel): NavItem[] {
  const text = m.getValue();
  const lang = m.getLanguageId();
  const out: NavItem[] = [];
  const push = (text: string, kind: string, start: number, level = 0) => {
    const item = { text, kind, start, end: start + text.length, children: [] as NavItem[] };
    (item as any).level = level;
    out.push(item);
  };
  if (lang === 'markdown') for (const x of text.matchAll(/^(#{1,6})\s+(.+)$/gm)) push(x[2].trim(), 'heading', x.index!, x[1].length);
  else if (lang === 'python') for (const x of text.matchAll(/^(\s*)(class|def|async def)\s+([A-Za-z_]\w*)/gm)) push(x[3], x[2] === 'class' ? 'class' : 'def', x.index! + x[1].length, x[1].length);
  else if (lang === 'css' || lang === 'scss' || lang === 'less') for (const x of text.matchAll(/(^|})\s*([^{}@/][^{}]*?|@media[^{]*)\s*\{/gm)) push(x[2].trim().replace(/\s+/g, ' '), 'selector', x.index! + x[0].indexOf(x[2]));
  else if (lang === 'html') for (const x of text.matchAll(/<(\w[\w-]*)\b[^>]*\bid=["']([^"']+)["']/g)) push(`${x[1]}#${x[2]}`, 'element', x.index!);
  // Nest by level (markdown headings, python indentation)
  const roots: NavItem[] = [], stack: NavItem[] = [];
  for (const it of out) {
    const lv = (it as any).level ?? 0;
    while (stack.length && ((stack.at(-1) as any).level ?? 0) >= lv) stack.pop();
    (stack.length ? stack.at(-1)!.children : roots).push(it);
    stack.push(it);
  }
  return roots;
}

export function createOutline(reveal: (offset: number) => void) {
  const filter = h('input', { class: 'input search small', placeholder: 'Filter symbols', spellcheck: 'false' });
  const list = h('div', { class: 'outline-list', role: 'tree' });
  const empty = h('div', { class: 'muted pane-empty' });
  const el = h('div', { class: 'pane-body outline' }, h('div', { class: 'pane-search' }, filter), empty, list);
  let items: NavItem[] = [];
  const collapsed = new Set<string>();
  let version = 0;

  async function refresh() {
    const path = ws.active;
    const m = path ? ws.model(path) : null;
    const v = ++version;
    if (!m) { items = []; draw('Open a file to see its outline.'); return; }
    try { items = (await navigationTree(m)) ?? regexOutline(m); } catch { items = regexOutline(m); }
    if (v !== version) return;
    draw(items.length ? '' : 'No symbols found in this file.');
  }

  function draw(message = '') {
    clear(list);
    empty.textContent = message;
    empty.hidden = !message;
    const q = filter.value.toLowerCase();
    const matches = (n: NavItem): boolean => !q || n.text.toLowerCase().includes(q) || n.children.some(matches);
    const walk = (nodes: NavItem[], depth: number, prefix: string) => {
      for (const n of nodes) {
        if (!matches(n)) continue;
        const key = `${prefix}/${n.text}`;
        const open = q ? true : !collapsed.has(key);
        const [ic, color] = (Object.hasOwn(KIND_ICON, n.kind) ? KIND_ICON[n.kind] : n.kind === 'constructor' ? KIND_ICON.method : null) ?? ['symbol-misc', 'c-blue'];
        list.append(h('div', { class: 'outline-row', style: `padding-left:${8 + depth * 14}px`, title: `${n.text} (${n.kind})`, onclick: () => reveal(n.start) },
          n.children.length ? h('span', { class: 'twisty', onclick: (e: Event) => { e.stopPropagation(); open ? collapsed.add(key) : collapsed.delete(key); draw(); } }, icon(open ? 'chevron-down' : 'chevron-right')) : h('span', { class: 'twisty' }),
          icon(ic, color), h('span', { class: 'outline-name' }, n.text), h('span', { class: 'muted outline-kind' }, n.kind)));
        if (open) walk(n.children, depth + 1, key);
      }
    };
    walk(items, 0, '');
  }
  filter.addEventListener('input', () => draw(empty.hidden ? '' : empty.textContent ?? ''));
  const refreshSoon = debounce(() => { if (!el.hidden) void refresh(); }, 500);
  ws.on('active', () => void refresh());
  ws.on('dirty', refreshSoon);
  return { el, refresh, focus: () => filter.focus() };
}
