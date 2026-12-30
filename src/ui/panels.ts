import { h, icon, clear } from '../dom';
import { monaco } from '../monaco';
import { ws } from '../workspace';
import { createTerminal } from './terminal';
import { formatBytesSafe } from '../fs';

export type PanelTab = 'errors' | 'output' | 'console' | 'terminal';

// ---------- Output ----------
const outputLines: { time: Date; text: string; kind: string }[] = [];
const outputListeners = new Set<() => void>();
export function log(text: string, kind: 'info' | 'ok' | 'warn' | 'error' = 'info') {
  outputLines.push({ time: new Date(), text, kind });
  if (outputLines.length > 2000) outputLines.shift();
  outputListeners.forEach((f) => f());
}

// ---------- Console ----------
export interface ConsoleEntry { level: string; text: string; count: number }
const consoleEntries: ConsoleEntry[] = [];
const consoleListeners = new Set<() => void>();
export function consoleWrite(level: string, text: string) {
  const last = consoleEntries.at(-1);
  if (last && last.level === level && last.text === text) last.count++;
  else consoleEntries.push({ level, text, count: 1 });
  if (consoleEntries.length > 5000) consoleEntries.shift();
  consoleListeners.forEach((f) => f());
}
export function consoleClear() {
  consoleEntries.length = 0;
  consoleListeners.forEach((f) => f());
}
export const consoleCounts = () => ({
  errors: consoleEntries.filter((e) => e.level === 'error').reduce((a, e) => a + e.count, 0),
});

// ---------- Errors ----------
export function markerCounts() {
  const markers = monaco.editor.getModelMarkers({}).filter((m) => ws.pathOf(m.resource) !== null);
  return {
    errors: markers.filter((m) => m.severity === monaco.MarkerSeverity.Error).length,
    warnings: markers.filter((m) => m.severity === monaco.MarkerSeverity.Warning).length,
    markers,
  };
}

let markerSub: monaco.IDisposable | null = null;

export function createBottomPanel(opts: { reveal: (path: string, line: number, col: number) => void; evaluate: (code: string) => boolean; onClose: () => void }) {
  let current: PanelTab = 'output';
  const tabs: Record<PanelTab, HTMLButtonElement> = {} as any;
  const body = h('div', { class: 'panel-body' });
  const tools = h('div', { class: 'panel-tools' });
  const tabBar = h('div', { class: 'panel-tabs', role: 'tablist' });
  const labels: Record<PanelTab, string> = { errors: 'Error List', output: 'Output', console: 'Console', terminal: 'Terminal' };
  for (const t of ['errors', 'output', 'console', 'terminal'] as PanelTab[]) {
    tabs[t] = h('button', { class: 'panel-tab', role: 'tab', onclick: () => show(t) }, labels[t]);
    tabBar.append(tabs[t]);
  }
  const el = h('div', { class: 'panel' },
    h('div', { class: 'panel-head' }, tabBar, tools,
      h('button', { class: 'icon-btn', title: 'Close Panel', onclick: opts.onClose }, icon('close'))),
    body);

  // ----- error list -----
  let showErrors = true, showWarnings = true, showInfo = false, onlyCurrent = false;
  const errorsView = h('div', { class: 'error-list' });
  function drawErrors() {
    const { errors, warnings, markers } = markerCounts();
    tabs.errors.replaceChildren(icon('error', errors ? 'c-red' : ''), ` Error List`, errors + warnings ? h('span', { class: 'badge' }, String(errors + warnings)) : '');
    if (current !== 'errors') return;
    clear(tools);
    tools.append(
      toggle('error', `${errors} Error${errors === 1 ? '' : 's'}`, showErrors, (v) => { showErrors = v; drawErrors(); }),
      toggle('warning', `${warnings} Warning${warnings === 1 ? '' : 's'}`, showWarnings, (v) => { showWarnings = v; drawErrors(); }),
      toggle('info', 'Messages', showInfo, (v) => { showInfo = v; drawErrors(); }),
      toggle('file', 'Current file only', onlyCurrent, (v) => { onlyCurrent = v; drawErrors(); }));
    clear(errorsView);
    const shown = markers.filter((m) => {
      const path = ws.pathOf(m.resource)!;
      if (onlyCurrent && path !== ws.active) return false;
      if (m.severity === monaco.MarkerSeverity.Error) return showErrors;
      if (m.severity === monaco.MarkerSeverity.Warning) return showWarnings;
      return showInfo;
    }).sort((a, b) => b.severity - a.severity);
    if (!shown.length) { errorsView.append(h('div', { class: 'panel-empty muted' }, icon('pass', 'c-green'), ' No problems found.')); return; }
    errorsView.append(h('div', { class: 'err-row head' }, h('span', {}, ''), h('span', {}, 'Code'), h('span', {}, 'Description'), h('span', {}, 'File'), h('span', {}, 'Line')));
    for (const m of shown) {
      const path = ws.pathOf(m.resource)!;
      const sev = m.severity === monaco.MarkerSeverity.Error ? ['error', 'c-red'] : m.severity === monaco.MarkerSeverity.Warning ? ['warning', 'c-yellow'] : ['info', 'c-blue'];
      const code = typeof m.code === 'object' ? m.code?.value : m.code;
      errorsView.append(h('div', { class: 'err-row', tabindex: 0, onclick: () => opts.reveal(path, m.startLineNumber, m.startColumn), onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && opts.reveal(path, m.startLineNumber, m.startColumn) },
        icon(sev[0], sev[1]), h('span', { class: 'muted' }, code ? `${m.owner === 'typescript' || m.owner === 'javascript' ? 'TS' : ''}${code}` : ''),
        h('span', { class: 'err-msg' }, m.message.split('\n')[0]), h('span', { class: 'muted' }, path), h('span', { class: 'muted' }, String(m.startLineNumber))));
    }
  }
  markerSub?.dispose();
  markerSub = monaco.editor.onDidChangeMarkers(() => drawErrors());
  outputListeners.clear();
  consoleListeners.clear();
  ws.on('active', () => onlyCurrent && drawErrors());

  // ----- output -----
  const outputView = h('div', { class: 'output mono' });
  function drawOutput() {
    if (current !== 'output') return;
    clear(tools);
    tools.append(h('button', { class: 'icon-btn', title: 'Clear Output', onclick: () => { outputLines.length = 0; drawOutput(); } }, icon('clear-all')));
    clear(outputView);
    for (const l of outputLines) outputView.append(h('div', { class: `out-line ${l.kind}` }, h('span', { class: 'muted' }, l.time.toLocaleTimeString() + '  '), l.text));
    outputView.scrollTop = outputView.scrollHeight;
  }
  outputListeners.add(drawOutput);

  // ----- console -----
  const consoleList = h('div', { class: 'console-list mono' });
  const history: string[] = [];
  let hi = 0;
  const input = h('input', { class: 'console-input mono', placeholder: 'Evaluate JavaScript in the running app…', spellcheck: 'false' });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) {
      const code = input.value;
      history.push(code); hi = history.length;
      consoleWrite('input', code);
      if (!opts.evaluate(code)) consoleWrite('warn', 'Nothing is running. Press F5 to start the app, then try again.');
      input.value = '';
    } else if (e.key === 'ArrowUp' && hi > 0) { input.value = history[--hi]; e.preventDefault(); }
    else if (e.key === 'ArrowDown') { input.value = history[++hi] ?? ''; hi = Math.min(hi, history.length); e.preventDefault(); }
  });
  const consoleView = h('div', { class: 'console' }, consoleList, h('div', { class: 'console-prompt' }, icon('chevron-right'), input));
  let consoleFilter = '';
  function drawConsole() {
    const { errors } = consoleCounts();
    tabs.console.replaceChildren(icon('terminal'), ' Console', errors ? h('span', { class: 'badge red' }, String(errors)) : '');
    if (current !== 'console') return;
    if (!tools.querySelector('.console-filter')) {
      clear(tools);
      const f = h('input', { class: 'input small console-filter', placeholder: 'Filter', value: consoleFilter });
      f.addEventListener('input', () => { consoleFilter = f.value.toLowerCase(); drawConsole(); });
      tools.append(f, h('button', { class: 'icon-btn', title: 'Clear Console', onclick: consoleClear }, icon('clear-all')));
    }
    const atBottom = consoleList.scrollHeight - consoleList.scrollTop - consoleList.clientHeight < 30;
    clear(consoleList);
    const shown = consoleEntries.filter((e) => !consoleFilter || e.text.toLowerCase().includes(consoleFilter));
    if (!consoleEntries.length) consoleList.append(h('div', { class: 'panel-empty muted' }, 'console.log output from your running app appears here.'));
    for (const e of shown) {
      const ic = { error: 'error', warn: 'warning', info: 'info', input: 'chevron-right', result: 'arrow-small-left', system: 'debug-restart' }[e.level];
      consoleList.append(h('div', { class: `con-line ${e.level}` },
        h('span', { class: 'con-icon' }, ic ? icon(ic) : null),
        h('pre', {}, linkify(e.text, opts.reveal)),
        e.count > 1 ? h('span', { class: 'badge' }, String(e.count)) : null));
    }
    if (atBottom) consoleList.scrollTop = consoleList.scrollHeight;
  }
  consoleListeners.add(drawConsole);

  const terminal = createTerminal();
  tabs.terminal.replaceChildren(icon('terminal-bash'), ' Terminal');

  function show(t: PanelTab) {
    current = t;
    for (const [k, b] of Object.entries(tabs)) { b.classList.toggle('active', k === t); b.setAttribute('aria-selected', String(k === t)); }
    clear(body);
    clear(tools);
    body.append(t === 'errors' ? errorsView : t === 'output' ? outputView : t === 'console' ? consoleView : terminal.el);
    drawErrors(); drawOutput(); drawConsole();
    if (t === 'console') requestAnimationFrame(() => input.focus());
    if (t === 'terminal') requestAnimationFrame(() => terminal.focus());
  }
  show('output');
  return { el, show, get current() { return current; } };
}

/** Turn `File "main.py", line 8` and `(app.js:12)` into links that jump to the source. */
function linkify(text: string, reveal: (path: string, line: number, col: number) => void) {
  const re = /File "([^"]+)", line (\d+)|\(([\w./-]+\.(?:js|ts|mjs|tsx|jsx)):(\d+)\)/g;
  const out: (string | HTMLElement)[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const path = m[1] ?? m[3];
    const line = Number(m[2] ?? m[4]);
    const file = ws.files.find((f) => f === path || f.endsWith('/' + path));
    if (!file) continue;
    out.push(text.slice(last, m.index));
    out.push(h('a', { class: 'src-link', href: '#', onclick: (ev: Event) => { ev.preventDefault(); reveal(file, line, 1); } }, m[0]));
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function toggle(ic: string, label: string, on: boolean, set: (v: boolean) => void) {
  return h('button', { class: `chip ${on ? 'on' : ''}`, 'aria-pressed': String(on), onclick: () => set(!on) }, icon(ic), label);
}

// ---------- Properties ----------
export function createProperties() {
  const el = h('div', { class: 'pane-body props' });
  function draw() {
    clear(el);
    const p = ws.project;
    if (!p) return;
    const path = ws.selected;
    const rows: [string, string][] = [];
    let title = '';
    if (path && path in p.files && /\.(png|jpe?g|gif|webp|ico|bmp|avif)$/i.test(path)) {
      title = 'Image Properties';
      rows.push(['Name', path.split('/').pop()!], ['Full Path', path], ['Type', p.files[path].slice(5, p.files[path].indexOf(';')) || 'image'], ['Size', formatBytesSafe(p.files[path])]);
    } else if (path && path in p.files) {
      const m = ws.model(path);
      const text = m?.getValue() ?? p.files[path];
      title = 'File Properties';
      rows.push(['Name', path.split('/').pop()!], ['Full Path', path], ['Language', m?.getLanguageId() ?? ''],
        ['Size', `${new Blob([text]).size.toLocaleString()} bytes`], ['Lines', String(m?.getLineCount() ?? text.split('\n').length)],
        ['Status', ws.isDirty(path) ? 'Modified (unsaved)' : 'Saved'], ['End of Line', text.includes('\r\n') ? 'CRLF' : 'LF']);
    } else if (path && ws.isFolder(path)) {
      const count = ws.files.filter((f) => f.startsWith(path + '/')).length;
      title = 'Folder Properties';
      rows.push(['Name', path.split('/').pop()!], ['Full Path', path], ['Files', String(count)]);
    } else {
      const bytes = Object.values(p.files).reduce((a, t) => a + t.length, 0);
      title = 'Project Properties';
      rows.push(['Name', p.name], ['Location', p.source === 'disk' ? `Local folder (${p.handle?.name ?? ''})` : 'Browser storage'],
        ['Template', p.template], ['Files', String(Object.keys(p.files).length)], ['Folders', String(p.folders.length)],
        ['Size', `${bytes.toLocaleString()} chars`], ['Created', new Date(p.createdAt).toLocaleString()]);
    }
    el.append(h('div', { class: 'props-title' }, title),
      h('div', { class: 'prop-grid' }, rows.map(([k, v]) => [h('div', { class: 'prop-k' }, k), h('div', { class: 'prop-v', title: v }, v)])));
  }
  for (const ev of ['select', 'project', 'tree', 'dirty'] as const) ws.on(ev, draw);
  return { el, draw };
}
