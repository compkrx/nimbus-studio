import { h, icon, clear, fuzzy } from '../dom';
import * as commands from '../commands';
import { ws } from '../workspace';
import { fileIcon, basename, dirname } from '../fs';

interface Item { label: string; detail?: string; hint?: string; icon?: [string, string]; run: () => void }

const recentCommands: string[] = JSON.parse(localStorage.getItem('nimbus:recent-cmds') || '[]');

export function openPalette(initial = '', onLine?: (line: number) => void) {
  document.querySelector('.palette-backdrop')?.remove();
  const input = h('input', { class: 'palette-input', value: initial, spellcheck: 'false', 'aria-label': 'Search' });
  const list = h('div', { class: 'palette-list', role: 'listbox' });
  const box = h('div', { class: 'palette' }, input, list);
  const backdrop = h('div', { class: 'palette-backdrop' }, box);
  backdrop.addEventListener('mousedown', (e) => e.target === backdrop && close());
  document.body.append(backdrop);
  let items: Item[] = [];
  let sel = 0;

  function compute() {
    const v = input.value;
    if (v.startsWith('>')) {
      const q = v.slice(1).trim();
      const cmds = commands.all().filter((c) => !c.enabled || c.enabled());
      items = cmds
        .map((c) => ({ c, s: fuzzy(q, `${c.category ? c.category + ': ' : ''}${c.title}`) }))
        .filter((x) => x.s >= 0)
        .sort((a, b) => (q ? b.s - a.s : (idx(a.c.id) - idx(b.c.id)) || a.c.title.localeCompare(b.c.title)))
        .map(({ c }) => ({
          label: `${c.category ? c.category + ': ' : ''}${c.title}`,
          hint: commands.shortcutText(c),
          detail: !q && recentCommands.includes(c.id) ? 'recently used' : undefined,
          run: () => { remember(c.id); commands.run(c.id); },
        }));
    } else if (v.startsWith(':')) {
      const n = parseInt(v.slice(1), 10);
      const count = ws.active ? ws.model(ws.active)?.getLineCount() ?? 0 : 0;
      items = [{ label: Number.isFinite(n) ? `Go to line ${n}` : `Type a line number between 1 and ${count}`, run: () => Number.isFinite(n) && onLine?.(n) }];
    } else {
      const q = v.trim();
      const scored = ws.files.map((f) => ({ f, s: Math.max(fuzzy(q, basename(f)) * 2, fuzzy(q, f)) })).filter((x) => x.s >= 0);
      scored.sort((a, b) => (q ? b.s - a.s : (ws.tabs.includes(b.f) ? 1 : 0) - (ws.tabs.includes(a.f) ? 1 : 0)));
      items = scored.slice(0, 100).map(({ f }) => ({
        label: basename(f), detail: dirname(f), icon: fileIcon(f) as [string, string],
        hint: ws.tabs.includes(f) ? 'open' : undefined,
        run: () => ws.openFile(f),
      }));
      if (!items.length) items = [{ label: 'No matching files', run: () => {} }];
    }
    sel = 0;
    draw();
  }
  const idx = (id: string) => { const i = recentCommands.indexOf(id); return i < 0 ? 999 : i; };
  function remember(id: string) {
    const i = recentCommands.indexOf(id);
    if (i >= 0) recentCommands.splice(i, 1);
    recentCommands.unshift(id);
    localStorage.setItem('nimbus:recent-cmds', JSON.stringify(recentCommands.slice(0, 10)));
  }
  function draw() {
    clear(list);
    items.forEach((it, i) => {
      const row = h('div', { class: `palette-item ${i === sel ? 'selected' : ''}`, role: 'option', 'aria-selected': String(i === sel) },
        it.icon ? icon(it.icon[0], it.icon[1]) : null,
        h('span', { class: 'palette-label' }, it.label),
        it.detail ? h('span', { class: 'palette-detail' }, it.detail) : null,
        it.hint ? h('kbd', {}, it.hint) : null);
      row.addEventListener('mousedown', (e) => { e.preventDefault(); sel = i; accept(); });
      row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; draw(); } });
      list.append(row);
    });
    list.children[sel]?.scrollIntoView({ block: 'nearest' });
  }
  function accept() { const it = items[sel]; close(); it?.run(); }
  function close() { backdrop.remove(); }
  input.addEventListener('input', compute);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); accept(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  compute();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
