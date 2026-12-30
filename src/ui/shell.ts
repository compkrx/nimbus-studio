import { h, icon, clear, debounce } from '../dom';
import { monaco, setAmbientModules } from '../monaco';
import { bareImports, declaredModules } from '../packages';
import { ws } from '../workspace';
import * as commands from '../commands';
import { settings, updateSettings, onSettings } from '../settings';
import { fileIcon, basename, extname, saveProject } from '../fs';
import { marked } from 'marked';
import { listVersions } from '../history';
import { runPython, stopPython } from '../python';
import { timeAgo } from '../dom';
import { languageOf, isImagePath, formatBytesSafe } from '../fs';
import { build } from '../runner';
import { downloadZip, pickFolder, pickZip } from '../projects';
import { createShareLink, MAX_LINK } from '../share';
import { createExplorer, newFile, newFolder, rename, remove, reload, uploadFiles } from './explorer';
import { createBottomPanel, createProperties, consoleWrite, consoleClear, markerCounts, log, type PanelTab } from './panels';
import { openPalette } from './palette';
import { createScm } from './scm';
import { createSearch } from './search';
import { createOutline } from './outline';
import { createExtensions } from './extensions';
import { THEMES, themeById, applyThemeVars, monacoThemeName } from '../themes';
import { confirm, toast, contextMenu, showPanel, prompt } from './dialog';
import { logo, openGitHubDialog, type OpenFn } from './start';

type ViewId = 'explorer' | 'search' | 'scm' | 'outline' | 'run' | 'extensions';
interface Layout { side: boolean; view: ViewId; sideW: number; props: boolean; panel: boolean; preview: boolean; rightW: number; panelH: number; previewW: number }
const LAYOUT_KEY = 'nimbus:layout2'; // v2: activity bar + side bar layout
const DEFAULT_LAYOUT: Layout = { side: true, view: 'explorer', sideW: 270, props: false, panel: true, preview: false, rightW: 280, panelH: 220, previewW: 480 };

export function renderShell(root: HTMLElement, hooks: { onCloseProject: () => void; onOpen: OpenFn }) {
  clear(root);
  const mobileQuery = matchMedia('(max-width: 800px)');
  let layout: Layout = { ...DEFAULT_LAYOUT, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}'), preview: false };
  if (mobileQuery.matches) layout = { ...layout, side: false, props: false, panel: false };
  const saveLayout = debounce(() => localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)), 200);

  // ---------- editor ----------
  const editorHost = h('div', { class: 'editor-host' });
  const welcome = h('div', { class: 'editor-welcome' });
  const tabStrip = h('div', { class: 'tabs', role: 'tablist' });
  const breadcrumbs = h('div', { class: 'breadcrumbs' });
  const diffHost = h('div', { class: 'diff-host' });
  const diffTitle = h('span', { class: 'diff-title' });
  const diffActions = h('div', { class: 'pane-actions' });
  const diffView = h('div', { class: 'diff-view', hidden: true },
    h('div', { class: 'diff-head' }, icon('diff'), diffTitle, diffActions), diffHost);
  const imageView = h('div', { class: 'image-view', hidden: true });
  const editorGroup = h('div', { class: 'editor-group' }, tabStrip, breadcrumbs, editorHost, imageView, welcome, diffView);
  const editor = monaco.editor.create(editorHost, {
    model: null,
    theme: monacoThemeName(settings.theme),
    automaticLayout: true,
    fontSize: settings.fontSize,
    fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', Consolas, 'SF Mono', monospace",
    fontLigatures: true,
    minimap: { enabled: settings.minimap },
    wordWrap: settings.wordWrap ? 'on' : 'off',
    smoothScrolling: true,
    cursorSmoothCaretAnimation: 'on',
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: 'active' },
    stickyScroll: { enabled: true },
    renderWhitespace: 'selection',
    padding: { top: 8 },
    scrollBeyondLastLine: false,
    'semanticHighlighting.enabled': true,
  } as monaco.editor.IStandaloneEditorConstructionOptions);
  // Chords that Monaco would otherwise swallow while the editor has focus.
  editor.addAction({ id: 'nimbus.pickTheme', label: 'Preferences: Color Theme', keybindings: [monaco.KeyMod.chord(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyT)], run: () => { commands.run('view.theme'); } });
  const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>();
  let shownPath: string | null = null;

  function syncEditor() {
    if (shownPath && ws.model(shownPath)) viewStates.set(shownPath, editor.saveViewState());
    const path = ws.active;
    shownPath = path;
    const model = path ? ws.model(path) ?? null : null;
    editor.setModel(model);
    if (path && model) {
      const vs = viewStates.get(path);
      if (vs) editor.restoreViewState(vs);
      editor.focus();
    }
    const image = !!path && isImagePath(path);
    editorHost.hidden = !model;
    imageView.hidden = !image;
    welcome.hidden = !!model || image;
    breadcrumbs.hidden = !model && !image;
    if (image) drawImage(path!);
    drawBreadcrumbs();
    drawStatus();
    document.title = `${path ? basename(path) + ' — ' : ''}${ws.project?.name ?? ''} — Nimbus Studio`;
  }

  function drawImage(path: string) {
    const src = ws.project?.files[path] ?? '';
    const info = h('span', { class: 'muted' });
    let zoom = 1;
    const img = h('img', { src, alt: basename(path), draggable: false });
    img.onload = () => { info.textContent = `${img.naturalWidth} × ${img.naturalHeight} px · ${formatBytesSafe(src)}`; };
    const setZoom = (z: number) => { zoom = Math.max(0.1, Math.min(16, z)); img.style.transform = `scale(${zoom})`; zoomLabel.textContent = `${Math.round(zoom * 100)}%`; };
    const zoomLabel = h('span', { class: 'mono' }, '100%');
    const stage = h('div', { class: 'image-stage' }, img);
    stage.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); } }, { passive: false });
    imageView.replaceChildren(
      h('div', { class: 'image-bar' }, icon('file-media'), info, h('span', { class: 'spacer' }),
        h('button', { class: 'icon-btn', title: 'Zoom out', onclick: () => setZoom(zoom / 1.25) }, icon('zoom-out')), zoomLabel,
        h('button', { class: 'icon-btn', title: 'Zoom in', onclick: () => setZoom(zoom * 1.25) }, icon('zoom-in')),
        h('button', { class: 'icon-btn', title: 'Actual size', onclick: () => setZoom(1) }, icon('screen-normal')),
        h('button', { class: 'icon-btn', title: 'Copy as data URL', onclick: () => { void navigator.clipboard.writeText(src); toast('Data URL copied.', 'ok'); } }, icon('copy'))),
      stage);
  }

  function drawBreadcrumbs() {
    clear(breadcrumbs);
    const path = ws.active;
    if (!path) return;
    const parts = path.split('/');
    if (isImagePath(path)) breadcrumbs.hidden = false;
    breadcrumbs.append(h('span', { class: 'crumb' }, icon('project'), ws.project?.name ?? ''));
    parts.forEach((p, i) => {
      breadcrumbs.append(icon('chevron-right', 'crumb-sep'));
      const last = i === parts.length - 1;
      const [ic, color] = last ? fileIcon(path) : ['folder', 'c-folder'];
      breadcrumbs.append(h('span', { class: 'crumb', onclick: () => { if (!last) { const dir = parts.slice(0, i + 1).join('/'); ws.expanded.add(dir); ws.select(dir); } } }, icon(ic, color), p));
    });
    if (extname(path) === 'md') breadcrumbs.append(h('button', { class: 'crumb-action', title: 'Open Markdown Preview (Ctrl+Alt+V)', onclick: () => openMarkdownPreview(path) }, icon('open-preview'), 'Preview'));
  }

  function drawWelcome() {
    clear(welcome);
    const row = (id: string) => {
      const c = commands.get(id)!;
      return h('button', { class: 'welcome-row', onclick: () => commands.run(id) }, h('span', {}, c.title), h('kbd', {}, commands.shortcutText(c)));
    };
    welcome.append(h('div', { class: 'welcome-inner' },
      h('div', { class: 'welcome-logo' }, logo()),
      h('h2', {}, ws.project?.name ?? ''),
      h('div', { class: 'welcome-rows' }, row('view.quickOpen'), row('view.palette'), row('file.newFile'), row('build.run'), row('edit.findInFiles'))));
  }

  // ---------- diff view ----------
  let diffEditor: monaco.editor.IStandaloneDiffEditor | null = null;
  let diffOriginal: monaco.editor.ITextModel | null = null;
  let diffSideBySide = true;
  function closeDiff() {
    diffEditor?.setModel(null);
    diffOriginal?.dispose();
    diffOriginal = null;
    diffView.hidden = true;
    editor.focus();
  }
  /** Show `original` (read-only text) against the live model of `path` (editable). */
  function openDiff(path: string, original: string, label: string, actions: { label: string; icon: string; run: () => void }[] = []) {
    const model = ws.model(path);
    if (!model) return;
    ws.openFile(path);
    diffEditor ??= monaco.editor.createDiffEditor(diffHost, {
      automaticLayout: true, renderSideBySide: true, originalEditable: false, fontSize: settings.fontSize,
      minimap: { enabled: false }, scrollBeyondLastLine: false, useInlineViewWhenSpaceIsLimited: true,
    });
    diffOriginal?.dispose();
    diffOriginal = monaco.editor.createModel(original, languageOf(path));
    diffEditor.setModel({ original: diffOriginal, modified: model });
    diffTitle.replaceChildren(h('b', {}, basename(path)), h('span', { class: 'muted' }, `  ${label}  ↔  Current`));
    diffActions.replaceChildren(
      h('button', { class: 'icon-btn', title: 'Previous change', onclick: () => diffEditor?.goToDiff('previous') }, icon('arrow-up')),
      h('button', { class: 'icon-btn', title: 'Next change', onclick: () => diffEditor?.goToDiff('next') }, icon('arrow-down')),
      h('button', { class: 'icon-btn', title: 'Toggle inline / side-by-side', onclick: () => { diffSideBySide = !diffSideBySide; diffEditor?.updateOptions({ renderSideBySide: diffSideBySide }); } }, icon('split-horizontal')),
      ...actions.map((a) => h('button', { class: 'btn small-btn', onclick: a.run }, icon(a.icon), a.label)),
      h('button', { class: 'icon-btn', title: 'Close diff (Esc)', onclick: closeDiff }, icon('close')));
    diffView.hidden = false;
  }
  diffView.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDiff(); } });
  ws.on('active', () => { if (!diffView.hidden && diffEditor?.getModel()?.modified !== ws.model(ws.active ?? '')) closeDiff(); });

  function replaceContent(path: string, text: string) {
    const m = ws.model(path);
    if (!m) return;
    m.pushEditOperations([], [{ range: m.getFullModelRange(), text }], () => null); // keeps undo
  }

  function compareWithSaved() {
    const path = ws.active;
    if (!path || !ws.project) return;
    if (!ws.isDirty(path)) { toast('No unsaved changes in this file.'); return; }
    openDiff(path, ws.project.files[path] ?? '', 'Saved', [{ label: 'Revert', icon: 'discard', run: () => { ws.revert(path); closeDiff(); } }]);
  }

  async function showHistory(path = ws.active) {
    if (!path || !ws.project) { toast('Open a file to see its history.'); return; }
    const versions = await listVersions(ws.project.id, path);
    const current = ws.model(path)?.getValue() ?? '';
    const list = h('div', { class: 'history-list' });
    if (!versions.length) list.append(h('div', { class: 'muted' }, 'No history yet. A snapshot is kept every time you save this file.'));
    versions.forEach((v, i) => {
      const lines = v.content.split('\n').length;
      const delta = v.content.length - current.length;
      const same = v.content === current;
      list.append(h('div', { class: 'history-row' },
        icon(i === 0 ? 'circle-filled' : 'circle-outline', 'c-accent'),
        h('div', { class: 'history-text' },
          h('div', {}, new Date(v.ts).toLocaleString(), same ? h('span', { class: 'tag' }, 'matches current') : null),
          h('div', { class: 'muted small' }, `${timeAgo(v.ts)} · ${lines} lines · ${delta === 0 ? 'same size' : (delta > 0 ? '+' : '') + delta + ' chars vs current'}`)),
        h('button', { class: 'btn', disabled: same, onclick: () => { dispose(); openDiff(path, v.content, new Date(v.ts).toLocaleString(), [{ label: 'Restore', icon: 'history', run: () => { replaceContent(path, v.content); closeDiff(); ws.status('Restored version (Ctrl+Z to undo)', 'ok'); } }]); } }, 'Compare'),
        h('button', { class: 'btn', disabled: same, onclick: () => { replaceContent(path, v.content); dispose(); ws.status('Restored version (Ctrl+Z to undo)', 'ok'); } }, 'Restore')));
    });
    const dispose = showPanel(`Local History: ${basename(path)}`, list, true);
  }

  // ---------- tabs ----------
  let dragTab: string | null = null;
  function drawTabs() {
    clear(tabStrip);
    for (const path of ws.tabs) {
      const dirty = ws.isDirty(path);
      const [ic, color] = fileIcon(path);
      const dupe = ws.tabs.filter((t) => basename(t) === basename(path)).length > 1;
      const tab = h('div', { class: `tab ${path === ws.active ? 'active' : ''} ${dirty ? 'dirty' : ''}`, role: 'tab', 'aria-selected': String(path === ws.active), title: path, draggable: true },
        icon(ic, color),
        h('span', { class: 'tab-label' }, basename(path), dupe ? h('span', { class: 'tab-dir' }, path.split('/').slice(-2, -1)[0] ?? '') : null),
        h('button', { class: 'tab-close', title: 'Close (Alt+W)', 'aria-label': 'Close', onclick: (e: Event) => { e.stopPropagation(); void closeTab(path); } }, icon('close'), h('span', { class: 'tab-dot' })));
      tab.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); void closeTab(path); } });
      tab.addEventListener('click', () => ws.openFile(path));
      tab.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        contextMenu(e.clientX, e.clientY, [
          { label: 'Close', hint: 'Alt+W', run: () => closeTab(path) },
          { label: 'Close Others', run: () => closeMany(ws.tabs.filter((t) => t !== path)) },
          { label: 'Close Saved', run: () => closeMany(ws.tabs.filter((t) => !ws.isDirty(t))) },
          { label: 'Close All', run: () => closeMany([...ws.tabs]) },
          { separator: true },
          { label: 'Copy Path', icon: 'copy', run: () => navigator.clipboard.writeText(path) },
          { label: 'Reveal in Explorer', icon: 'list-tree', run: () => reveal(path) },
          { label: 'Open to the Side', icon: 'split-horizontal', run: () => openSplit(path) },
          { label: 'Rename…', icon: 'edit', run: () => rename(path) },
          { separator: true },
          { label: 'Compare with Saved', icon: 'diff', disabled: !ws.isDirty(path), run: () => { ws.openFile(path); compareWithSaved(); } },
          { label: 'Local History…', icon: 'history', run: () => showHistory(path) },
        ]);
      });
      tab.addEventListener('dragstart', (e) => { dragTab = path; e.dataTransfer!.effectAllowed = 'move'; });
      tab.addEventListener('dragover', (e) => { if (dragTab) { e.preventDefault(); tab.classList.add('drop'); } });
      tab.addEventListener('dragleave', () => tab.classList.remove('drop'));
      tab.addEventListener('drop', (e) => { e.preventDefault(); tab.classList.remove('drop'); if (dragTab) ws.moveTab(dragTab, ws.tabs.indexOf(path)); dragTab = null; });
      tabStrip.append(tab);
    }
    tabStrip.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  tabStrip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tabStrip.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  tabStrip.addEventListener('dblclick', (e) => e.target === tabStrip && newFile());

  const closedTabs: string[] = [];
  function reopenClosed() {
    while (closedTabs.length) {
      const p = closedTabs.pop()!;
      if (ws.project && p in ws.project.files && !ws.tabs.includes(p)) { ws.openFile(p); return; }
    }
    toast('No recently closed tabs.');
  }
  function cycleTab(dir: 1 | -1) {
    if (!ws.tabs.length) return;
    const i = ws.active ? ws.tabs.indexOf(ws.active) : -1;
    ws.openFile(ws.tabs[(i + dir + ws.tabs.length) % ws.tabs.length]);
  }

  async function closeTab(path: string) {
    if (ws.isDirty(path)) {
      const r = await confirm('Save changes?', `Do you want to save the changes you made to ${basename(path)}?`, ['Save', "Don't Save", 'Cancel']);
      if (r === 'Save') await ws.save(path);
      else if (r === "Don't Save") ws.revert(path);
      else return false;
    }
    viewStates.delete(path);
    closedTabs.push(path);
    if (closedTabs.length > 30) closedTabs.shift();
    ws.closeTab(path);
    return true;
  }
  async function closeMany(paths: string[]) {
    for (const p of paths) if (!(await closeTab(p))) return false;
    return true;
  }

  // ---------- preview ----------
  const iframe = h('iframe', { class: 'preview-frame', title: 'App preview', allow: 'clipboard-read; clipboard-write; fullscreen' });
  const previewUrl = h('span', { class: 'preview-url mono' }, 'Not running');
  let device: 'full' | 'tablet' | 'phone' = 'full';
  const deviceBtn = h('button', { class: 'icon-btn', title: 'Device size', onclick: () => {
    device = device === 'full' ? 'tablet' : device === 'tablet' ? 'phone' : 'full';
    frameWrap.dataset.device = device;
    deviceBtn.replaceChildren(icon(device === 'full' ? 'screen-full' : device === 'tablet' ? 'device-desktop' : 'device-mobile'));
  } }, icon('screen-full'));
  const frameWrap = h('div', { class: 'preview-wrap', dataset: { device } }, iframe);
  let currentUrl: string | null = null;
  const previewPane = h('div', { class: 'preview' },
    h('div', { class: 'pane-head' },
      h('span', { class: 'pane-title' }, icon('play-circle'), 'Preview'),
      previewUrl,
      h('div', { class: 'pane-actions' },
        deviceBtn,
        h('button', { class: 'icon-btn', title: 'Rebuild and reload (F5)', onclick: () => commands.run('build.run') }, icon('refresh')),
        h('button', { class: 'icon-btn', title: 'Open in new browser tab (Ctrl+F5)', onclick: () => currentUrl ? window.open(currentUrl, '_blank') : commands.run('build.runExternal') }, icon('link-external')),
        h('button', { class: 'icon-btn', title: 'Stop (Shift+F5)', onclick: () => commands.run('build.stop') }, icon('close')))),
    frameWrap);

  window.addEventListener('message', (e) => {
    if (e.source !== iframe.contentWindow || !e.data?.__nimbus) return;
    if (e.data.__nimbus === 'console') consoleWrite(e.data.level, (e.data.args as string[]).join(' '));
    else if (e.data.__nimbus === 'clear') consoleClear();
  });

  let building = false, rebuildQueued = false;
  const liveReload = debounce(async () => {
    if (!settings.liveReload || !currentUrl || !layout.preview) return;
    if (building) { rebuildQueued = true; return; }
    await runApp(false, true);
  }, 250);

  async function runApp(external = false, quiet = false) {
    if (building && !external) { rebuildQueued = true; return; }
    building = true;
    try { await runAppInner(external, quiet); } finally {
      building = false;
      if (rebuildQueued) { rebuildQueued = false; liveReload(); }
    }
  }

  async function confirmTrust() {
    const p = ws.project;
    if (!p || p.trusted !== false) return true;
    const r = await confirm('Run code from a share link?', `"${p.name}" was opened from a link someone shared. Running it executes its code on this site, where it could read or change your other Nimbus projects. Only run projects from people you trust.`, ['Run', 'Cancel'], true);
    if (r !== 'Run') return false;
    p.trusted = true;
    void saveProject(p);
    return true;
  }

  /** Which Python file Run should execute, if any: the active .py file, or main.py in a project without HTML. */
  function pythonEntry() {
    const a = ws.active;
    if (a?.endsWith('.py')) return a;
    if (ws.files.some((f) => /\.html?$/i.test(f))) return null;
    if (ws.files.some((f) => /\.(m?js|tsx?)$/.test(f) && !f.endsWith('.d.ts'))) return null;
    return ['main.py', 'app.py', '__main__.py'].find((f) => ws.files.includes(f)) ?? ws.files.find((f) => f.endsWith('.py')) ?? null;
  }

  async function runPythonProject(entry: string) {
    if (settings.saveBeforeRun) await ws.saveAll();
    const files: Record<string, string> = {};
    for (const f of ws.files) files[f] = settings.saveBeforeRun ? ws.project!.files[f] : ws.model(f)?.getValue() ?? ws.project!.files[f];
    log(`------ Python: running ${entry} ------`);
    consoleWrite('system', `python ${entry}  (${new Date().toLocaleTimeString()})`);
    show('console');
    ws.status('Starting Python…', 'busy');
    const r = await runPython(files, entry, {
      out: (level, text) => consoleWrite(level, text),
      status: (text) => ws.status(text, 'busy'),
    });
    if (r.ok) { log(`========== Python: exited normally — ${r.ms} ms ==========`, 'ok'); ws.status('Python program finished', 'ok'); }
    else if (r.ms) { log('========== Python: exited with an error (see Console) ==========', 'error'); ws.status('Python program failed', 'error'); }
  }

  async function runAppInner(external: boolean, quiet: boolean) {
    if (!(await confirmTrust())) return;
    const py = !external && !quiet ? pythonEntry() : null;
    if (py) return runPythonProject(py);
    mdPath = null;
    iframe.removeAttribute('sandbox');
    iframe.removeAttribute('srcdoc');
    const ext = external ? window.open('about:blank', '_blank') : null;
    ws.status('Building…', 'busy');
    try {
      const url = await build();
      if (!url) { ext?.close(); ws.status('Build failed', 'error'); show('output'); return; }
      ws.status('Running', 'ok');
      if (external && ext) { ext.location.href = url; return; }
      currentUrl = url;
      previewUrl.textContent = url.startsWith('blob:') ? `/${ws.files.includes('index.html') ? 'index.html' : '__nimbus_run__.html'} (blob)` : url.replace(/^.*\/preview\/[^/]+\//, '/').replace(/\?v=\d+$/, '');
      iframe.src = url;
      setLayout({ preview: true });
      if (!quiet && previewUrl.textContent.startsWith('/__nimbus_run__.html')) show('console');
    } catch (e) {
      ext?.close();
      log(String((e as Error).stack ?? e), 'error');
      ws.status('Build failed', 'error');
      show('output');
    }
  }

  // ---------- markdown preview ----------
  let mdPath: string | null = null;
  const mdCss = `body{font:15px/1.65 system-ui,sans-serif;max-width:820px;margin:0 auto;padding:28px 32px;color:#24242e;background:#fff}
    @media (prefers-color-scheme:dark){body{color:#dcdce6;background:#17171d}a{color:#9d8fff}code,pre{background:#ffffff10!important}th,td{border-color:#ffffff22!important}}
    h1,h2{border-bottom:1px solid #8883;padding-bottom:.3em}code{font:13px 'Cascadia Code',Consolas,monospace;background:#0000000d;padding:2px 5px;border-radius:4px}
    pre{background:#0000000d;padding:14px;border-radius:6px;overflow:auto}pre code{background:none;padding:0}img{max-width:100%}
    blockquote{margin:0;padding:0 1em;border-left:4px solid #7c6cff66;color:#888}table{border-collapse:collapse}th,td{border:1px solid #ddd;padding:6px 12px}a{color:#5b4be0}`;
  function renderMarkdown() {
    if (!mdPath) return;
    const m = ws.model(mdPath);
    if (!m) return;
    const body = marked.parse(m.getValue(), { async: false }) as string;
    iframe.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox'); // no scripts: shared projects can't run code here
    iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>${mdCss}</style></head><body>${body}</body></html>`;
  }
  const renderMarkdownSoon = debounce(renderMarkdown, 200);
  function openMarkdownPreview(path = ws.active) {
    if (!path || extname(path) !== 'md') { toast('Open a Markdown (.md) file first.'); return; }
    mdPath = path;
    currentUrl = null;
    previewUrl.textContent = `${path} (Markdown)`;
    renderMarkdown();
    setLayout({ preview: true });
  }

  // ---------- panels ----------
  const explorer = createExplorer();
  const properties = createProperties();
  const bottom = createBottomPanel({
    reveal: (path, line, col) => { ws.openFile(path); editor.revealPositionInCenter({ lineNumber: line, column: col }); editor.setPosition({ lineNumber: line, column: col }); editor.focus(); },
    evaluate: (code) => { if (!currentUrl || !iframe.contentWindow) return false; iframe.contentWindow.postMessage({ __nimbus: 'eval', code }, '*'); return true; },
    onClose: () => setLayout({ panel: false }),
  });
  function show(t: PanelTab) { setLayout({ panel: true }); bottom.show(t); }

  function paneHead(title: string, ic: string, close: () => void) {
    return h('div', { class: 'pane-head' }, h('span', { class: 'pane-title' }, icon(ic), title),
      h('div', { class: 'pane-actions' }, h('button', { class: 'icon-btn', title: `Hide ${title}`, onclick: close }, icon('close'))));
  }
  // ---------- activity bar + side bar ----------
  const scmBadge = h('span', { class: 'activity-badge', hidden: true });
  const scm = createScm({
    openDiff: (path, original, label, actions) => openDiff(path, original, label, actions),
    onCount: (n) => { scmBadge.textContent = String(n); scmBadge.hidden = !n; scmStatus.replaceChildren(icon('source-control'), n ? ` ${n}` : ''); scmStatus.title = n ? `${n} uncommitted change(s)` : 'Source Control: no changes'; },
  });
  const searchView = createSearch((path, range) => {
    ws.openFile(path);
    editor.setSelection(range);
    editor.revealRangeInCenterIfOutsideViewport(range);
    editor.focus();
  });
  const outline = createOutline((offset) => {
    const m = editor.getModel();
    if (!m) return;
    const pos = m.getPositionAt(offset);
    editor.setPosition(pos);
    editor.revealPositionInCenter(pos);
    editor.focus();
  });
  const extensions = createExtensions(() => pickTheme());

  // Run and Debug view
  const runEntry = h('div', { class: 'run-entry' });
  const runCheck = (k: 'liveReload' | 'saveBeforeRun' | 'autoSave', label: string) => {
    const box = h('input', { type: 'checkbox', checked: settings[k], onchange: () => updateSettings({ [k]: box.checked }) });
    offRunChecks.push(onSettings(() => { box.checked = settings[k]; }));
    return h('label', { class: 'run-check' }, box, label);
  };
  const offRunChecks: (() => void)[] = [];
  const runView = h('div', { class: 'pane-body runview' },
    h('button', { class: 'btn primary run-big', onclick: () => commands.run('build.run') }, icon('play'), ' Run and Preview'),
    h('div', { class: 'run-actions' },
      h('button', { class: 'btn small', onclick: () => commands.run('build.runExternal') }, icon('link-external'), ' New Tab'),
      h('button', { class: 'btn small', onclick: () => commands.run('build.stop') }, icon('debug-stop'), ' Stop'),
      h('button', { class: 'btn small', onclick: () => commands.run('view.console') }, icon('terminal'), ' Console')),
    h('div', { class: 'run-section' }, 'Entry point'), runEntry,
    h('div', { class: 'run-section' }, 'Options'),
    runCheck('liveReload', 'Live reload on save'), runCheck('autoSave', 'Auto save'), runCheck('saveBeforeRun', 'Save all before running'),
    h('div', { class: 'run-section' }, 'Shortcuts'),
    h('div', { class: 'run-keys' },
      h('span', {}, 'Run'), h('kbd', {}, 'F5'), h('span', {}, 'Stop'), h('kbd', {}, 'Shift+F5'),
      h('span', {}, 'Console'), h('kbd', {}, 'Ctrl+Shift+Y'), h('span', {}, 'Terminal'), h('kbd', {}, 'Ctrl+`')));
  function drawRunView() {
    const py = pythonEntry();
    const html = ws.files.find((f) => f === 'index.html') ?? ws.files.find((f) => /\.html?$/i.test(f));
    const entry = py ?? html ?? ws.files.find((f) => /(^|\/)(main|index)\.(tsx?|jsx?)$/.test(f));
    runEntry.replaceChildren(entry
      ? h('button', { class: 'btn-link run-file', onclick: () => ws.openFile(entry) }, icon(...(fileIcon(entry) as [string, string])), entry, h('span', { class: 'muted' }, py ? '  Python' : html ? '  Web page' : '  Script'))
      : h('span', { class: 'muted' }, 'No index.html, main.py or main.ts found.'));
  }

  const VIEWS: Record<ViewId, { title: string; icon: string; key: string; el: HTMLElement; onShow?: () => void; focus?: () => void }> = {
    explorer: { title: 'Explorer', icon: 'files', key: 'Ctrl+Shift+E', el: explorer.el, focus: () => explorer.focusTree() },
    search: { title: 'Search', icon: 'search', key: 'Ctrl+Shift+F', el: searchView.el, focus: () => searchView.focus() },
    scm: { title: 'Source Control', icon: 'source-control', key: 'Ctrl+Shift+G', el: scm.el, onShow: () => void scm.refresh(), focus: () => scm.focus() },
    outline: { title: 'Outline', icon: 'symbol-class', key: '', el: outline.el, onShow: () => void outline.refresh(), focus: () => outline.focus() },
    run: { title: 'Run and Debug', icon: 'debug-alt', key: 'Ctrl+Shift+D', el: runView, onShow: drawRunView },
    extensions: { title: 'Extensions', icon: 'extensions', key: 'Ctrl+Shift+X', el: extensions.el, onShow: () => extensions.draw(), focus: () => extensions.focus() },
  };
  const VIEW_IDS = Object.keys(VIEWS) as ViewId[];
  const activityButtons = new Map<ViewId, HTMLButtonElement>();
  for (const id of VIEW_IDS) {
    const v = VIEWS[id];
    const b = h('button', { class: 'activity-btn', title: `${v.title}${v.key ? ` (${v.key})` : ''}`, 'aria-label': v.title, onclick: () => toggleView(id) }, icon(v.icon));
    if (id === 'scm') b.append(scmBadge);
    activityButtons.set(id, b);
  }
  const manageBtn = h('button', { class: 'activity-btn', title: 'Manage', 'aria-label': 'Manage' }, icon('settings-gear'));
  manageBtn.onclick = () => {
    const r = manageBtn.getBoundingClientRect();
    contextMenu(r.right + 4, r.top - 150, [
      { label: 'Command Palette…', icon: 'symbol-event', run: () => openPalette('>') },
      { label: 'Settings', icon: 'settings', run: () => commands.run('tools.settings') },
      { label: 'Extensions', icon: 'extensions', run: () => showView('extensions') },
      { label: 'Keyboard Shortcuts', icon: 'keyboard', run: () => commands.run('tools.shortcuts') },
      { label: 'Color Theme', icon: 'symbol-color', run: () => pickTheme() },
    ]);
  };
  const activity = h('nav', { class: 'activitybar', 'aria-label': 'Views' },
    ...activityButtons.values(), h('span', { class: 'spacer' }),
    h('button', { class: 'activity-btn', title: 'Home', 'aria-label': 'Home', onclick: () => commands.run('file.closeProject') }, icon('home')),
    manageBtn);
  const sideTitle = h('span', { class: 'side-title' });
  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'side-head' }, sideTitle,
      h('div', { class: 'pane-actions' }, h('button', { class: 'icon-btn', title: 'Hide Side Bar (Ctrl+B)', onclick: () => setLayout({ side: false }) }, icon('close')))),
    h('div', { class: 'side-body' }, ...VIEW_IDS.map((id) => VIEWS[id].el)));
  function drawSide() {
    for (const id of VIEW_IDS) {
      VIEWS[id].el.hidden = id !== layout.view;
      activityButtons.get(id)!.classList.toggle('active', layout.side && id === layout.view);
    }
    sideTitle.textContent = layout.view === 'explorer' ? `Explorer` : VIEWS[layout.view].title;
  }
  function showView(id: ViewId, focus = true) {
    const changed = !layout.side || layout.view !== id;
    setLayout({ side: true, view: id });
    if (changed) VIEWS[id].onShow?.();
    if (focus) requestAnimationFrame(() => VIEWS[id].focus?.());
  }
  function toggleView(id: ViewId) {
    if (layout.side && layout.view === id) setLayout({ side: false });
    else showView(id);
  }
  const propsPane = h('div', { class: 'pane' }, paneHead('Properties', 'settings', () => setLayout({ props: false })), properties.el);

  // ---------- splitters ----------
  function splitter(dir: 'x' | 'y', key: 'rightW' | 'sideW' | 'panelH' | 'previewW', min: number, invert = false) {
    const s = h('div', { class: `splitter ${dir}`, role: 'separator' });
    s.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      s.setPointerCapture(e.pointerId);
      const start = dir === 'x' ? e.clientX : e.clientY;
      const initial = layout[key];
      document.body.classList.add(`resizing-${dir}`);
      const move = (ev: PointerEvent) => {
        const delta = (start - (dir === 'x' ? ev.clientX : ev.clientY)) * (invert ? -1 : 1);
        const max = (dir === 'x' ? innerWidth : innerHeight) * 0.75;
        layout[key] = Math.round(Math.max(min, Math.min(max, initial + delta)));
        applyLayout();
      };
      const up = () => { s.removeEventListener('pointermove', move); s.removeEventListener('pointerup', up); document.body.classList.remove(`resizing-${dir}`); saveLayout(); };
      s.addEventListener('pointermove', move);
      s.addEventListener('pointerup', up);
    });
    s.addEventListener('dblclick', () => { layout[key] = DEFAULT_LAYOUT[key]; applyLayout(); saveLayout(); });
    return s;
  }
  const previewSplit = splitter('x', 'previewW', 240);
  const panelSplit = splitter('y', 'panelH', 90);
  const rightSplit = splitter('x', 'rightW', 200);
  const sideSplit = splitter('x', 'sideW', 170, true);

  // ---------- split editor: a second view on the same models, so edits stay in sync ----------
  const splitHost = h('div', { class: 'editor-host' });
  const splitTitle = h('span', { class: 'split-title' });
  const splitGroup = h('div', { class: 'editor-group split-group', hidden: true },
    h('div', { class: 'diff-head' }, icon('split-horizontal'), splitTitle,
      h('div', { class: 'pane-actions' },
        h('button', { class: 'icon-btn', title: 'Swap with main editor', onclick: () => swapSplit() }, icon('arrow-swap')),
        h('button', { class: 'icon-btn', title: 'Close split', onclick: () => closeSplit() }, icon('close')))),
    splitHost);
  const splitDivider = h('div', { class: 'splitter x static', hidden: true });
  let splitEditor: monaco.editor.IStandaloneCodeEditor | null = null;
  let splitPath: string | null = null;
  function openSplit(path = ws.active) {
    if (!path || !ws.model(path)) { toast('Open a text file to split the editor.'); return; }
    splitEditor ??= monaco.editor.create(splitHost, { ...editor.getRawOptions(), model: null, automaticLayout: true } as monaco.editor.IStandaloneEditorConstructionOptions);
    splitPath = path;
    splitEditor.setModel(ws.model(path)!);
    splitTitle.replaceChildren(icon(...(fileIcon(path) as [string, string])), ' ', basename(path), h('span', { class: 'muted' }, `  ${path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''}`));
    splitGroup.hidden = splitDivider.hidden = false;
    splitEditor.focus();
  }
  function closeSplit() {
    splitEditor?.setModel(null);
    splitPath = null;
    splitGroup.hidden = splitDivider.hidden = true;
    editor.focus();
  }
  function swapSplit() {
    const a = ws.active, b = splitPath;
    if (!a || !b) return;
    ws.openFile(b);
    openSplit(a);
  }
  ws.on('tree', () => { if (splitPath && !ws.model(splitPath)) closeSplit(); });

  const editorArea = h('div', { class: 'editor-area' }, editorGroup, splitDivider, splitGroup, previewSplit, previewPane);
  const center = h('div', { class: 'center' }, editorArea, panelSplit, bottom.el);
  const right = h('div', { class: 'right' }, propsPane);
  const workbench = h('main', { class: 'workbench' }, activity, sidebar, sideSplit, center, rightSplit, right);

  function applyLayout() {
    const shell = root.querySelector<HTMLElement>('.shell')!;
    shell.style.setProperty('--right-w', `${layout.rightW}px`);
    shell.style.setProperty('--side-w', `${layout.sideW}px`);
    shell.style.setProperty('--panel-h', `${layout.panelH}px`);
    shell.style.setProperty('--preview-w', `${layout.previewW}px`);
    sidebar.hidden = sideSplit.hidden = !layout.side;
    right.hidden = rightSplit.hidden = !layout.props;
    shell.classList.toggle('side-open', layout.side);
    drawSide();
    bottom.el.hidden = panelSplit.hidden = !layout.panel;
    previewPane.hidden = previewSplit.hidden = !layout.preview;
    toolbarToggles();
  }
  let zen = false;
  function toggleZen(force?: boolean) {
    zen = force ?? !zen;
    root.querySelector('.shell')?.classList.toggle('zen', zen);
    if (zen) { document.documentElement.requestFullscreen?.().catch(() => {}); toast('Zen mode. Press Esc twice or Shift+Alt+Z to exit.'); }
    else if (document.fullscreenElement) void document.exitFullscreen();
  }
  let lastEsc = 0;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !zen) return;
    if (Date.now() - lastEsc < 500) toggleZen(false);
    lastEsc = Date.now();
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && zen) toggleZen(false); });

  function setLayout(patch: Partial<Layout>) {
    layout = { ...layout, ...patch };
    applyLayout();
    saveLayout();
  }

  // ---------- status bar ----------
  const statusText = h('span', { class: 'status-item' }, icon('check'), 'Ready');
  const problems = h('button', { class: 'status-item btn-link', title: 'Show Error List', onclick: () => show('errors') });
  const cursorPos = h('button', { class: 'status-item btn-link', title: 'Go to Line (Ctrl+G)', onclick: () => commands.run('edit.goToLine') });
  const indent = h('span', { class: 'status-item' });
  const eol = h('span', { class: 'status-item' });
  const lang = h('button', { class: 'status-item btn-link', title: 'Change Language Mode', onclick: () => pickLanguage() });
  const source = h('span', { class: 'status-item' });
  const scmStatus = h('button', { class: 'status-item btn-link', title: 'Source Control', onclick: () => showView('scm') }, icon('source-control'));
  const status = h('footer', { class: 'statusbar' },
    statusText, scmStatus, problems, h('span', { class: 'spacer' }), cursorPos, indent, h('span', { class: 'status-item' }, 'UTF-8'), eol, lang, source);
  function drawStatus() {
    const m = editor.getModel();
    const pos = editor.getPosition();
    const sel = editor.getSelection();
    const selected = sel && m ? m.getValueInRange(sel).length : 0;
    cursorPos.hidden = indent.hidden = eol.hidden = lang.hidden = !m;
    if (m && pos) {
      cursorPos.textContent = `Ln ${pos.lineNumber}, Col ${pos.column}${selected ? ` (${selected} selected)` : ''}`;
      indent.textContent = `Spaces: ${m.getOptions().tabSize}`;
      eol.textContent = m.getEOL() === '\n' ? 'LF' : 'CRLF';
      lang.textContent = m.getLanguageId();
    }
    const { errors, warnings } = markerCounts();
    problems.replaceChildren(icon('error'), ` ${errors}  `, icon('warning'), ` ${warnings}`);
    source.replaceChildren(icon(ws.project?.source === 'disk' ? 'folder' : 'cloud'), ws.project?.source === 'disk' ? ' Local folder' : ' Browser');
  }
  editor.onDidChangeCursorSelection(drawStatus);
  const markerSub = monaco.editor.onDidChangeMarkers(drawStatus);
  let statusTimer: number | undefined;
  ws.on('status', ({ text, kind }) => {
    status.dataset.kind = kind;
    statusText.replaceChildren(icon(kind === 'busy' ? 'loading' : kind === 'error' ? 'error' : kind === 'ok' ? 'pass' : 'check', kind === 'busy' ? 'codicon-modifier-spin' : ''), text);
    clearTimeout(statusTimer);
    if (kind !== 'busy') statusTimer = window.setTimeout(() => { status.dataset.kind = ''; statusText.replaceChildren(icon('check'), 'Ready'); }, 4000);
  });

  // ---------- commands ----------
  const hasProject = () => !!ws.project;
  const hasFile = () => !!ws.active;
  const editorAction = (id: string) => () => { editor.focus(); editor.trigger('menu', id, null); };
  const target = () => ws.selected ?? ws.active;

  commands.register(
    { id: 'file.newFile', category: 'File', title: 'New File…', icon: 'new-file', key: 'Alt+N', run: () => newFile() },
    { id: 'file.newFolder', category: 'File', title: 'New Folder…', icon: 'new-folder', run: () => newFolder() },
    { id: 'file.newProject', category: 'File', title: 'New Project…', icon: 'add', key: 'Ctrl+Shift+N', run: () => closeProject(true) },
    { id: 'file.openFolder', category: 'File', title: 'Open Folder…', icon: 'folder-opened', key: 'Ctrl+O', run: openFolder },
    { id: 'file.cloneGitHub', category: 'File', title: 'Clone from GitHub…', icon: 'github', run: () => openGitHubDialog(hooks.onOpen) },
    { id: 'file.importZip', category: 'File', title: 'Import .zip…', icon: 'file-zip', run: importZip },
    { id: 'file.save', category: 'File', title: 'Save', icon: 'save', key: 'Ctrl+S', enabled: hasFile, run: () => saveActive() },
    { id: 'file.saveAll', category: 'File', title: 'Save All', icon: 'save-all', key: 'Ctrl+Shift+S', run: async () => { await ws.saveAll(); ws.status('All files saved', 'ok'); } },
    { id: 'file.revert', category: 'File', title: 'Revert File', icon: 'discard', enabled: hasFile, run: () => ws.active && ws.revert(ws.active) },
    { id: 'file.share', category: 'File', title: 'Copy Share Link', icon: 'link', run: shareProject },
    { id: 'file.history', category: 'File', title: 'Local History…', icon: 'history', enabled: hasFile, run: () => showHistory() },
    { id: 'file.compare', category: 'File', title: 'Compare with Saved', icon: 'diff', enabled: hasFile, run: compareWithSaved },
    { id: 'file.download', category: 'File', title: 'Download as .zip', icon: 'cloud-download', run: () => ws.project && downloadZip(ws.project) },
    { id: 'file.rename', category: 'File', title: 'Rename…', icon: 'edit', enabled: () => !!target(), run: () => target() && rename(target()!) },
    { id: 'file.delete', category: 'File', title: 'Delete', icon: 'trash', enabled: () => !!target(), run: () => target() && remove(target()!) },
    { id: 'file.reload', category: 'File', title: 'Reload Folder from Disk', icon: 'refresh', enabled: () => !!ws.project?.handle, run: reload },
    { id: 'file.closeTab', category: 'File', title: 'Close Tab', icon: 'close', key: 'Alt+W', enabled: hasFile, run: () => ws.active && closeTab(ws.active) },
    { id: 'file.reopenClosed', category: 'File', title: 'Reopen Closed Tab', icon: 'history', key: 'Alt+Shift+T', run: reopenClosed },
    { id: 'view.nextTab', category: 'View', title: 'Next Tab', key: 'Alt+]', run: () => cycleTab(1) },
    { id: 'view.prevTab', category: 'View', title: 'Previous Tab', key: 'Alt+[', run: () => cycleTab(-1) },
    ...Array.from({ length: 9 }, (_, i) => ({ id: `view.tab${i + 1}`, title: `Go to Tab ${i + 1}`, key: `Alt+${i + 1}`, run: () => { const t = i === 8 ? ws.tabs.at(-1) : ws.tabs[i]; if (t) ws.openFile(t); } })),
    { id: 'edit.language', category: 'Edit', title: 'Change Language Mode…', icon: 'symbol-keyword', enabled: () => !!editor.getModel(), run: pickLanguage },
    { id: 'file.closeAll', category: 'File', title: 'Close All Tabs', icon: 'close-all', run: () => closeMany([...ws.tabs]) },
    { id: 'file.upload', category: 'File', title: 'Upload Files…', icon: 'cloud-upload', run: () => uploadFiles() },
    { id: 'file.renameProject', category: 'Project', title: 'Rename Project…', icon: 'edit', run: renameCurrentProject },
    { id: 'file.closeProject', category: 'File', title: 'Close Project', icon: 'home', run: () => closeProject(false) },
    { id: 'edit.undo', category: 'Edit', title: 'Undo', icon: 'discard', label: 'Ctrl+Z', enabled: hasFile, run: editorAction('undo') },
    { id: 'edit.redo', category: 'Edit', title: 'Redo', icon: 'redo', label: 'Ctrl+Y', enabled: hasFile, run: editorAction('redo') },
    { id: 'edit.cut', category: 'Edit', title: 'Cut', label: 'Ctrl+X', enabled: hasFile, run: editorAction('editor.action.clipboardCutAction') },
    { id: 'edit.copy', category: 'Edit', title: 'Copy', label: 'Ctrl+C', enabled: hasFile, run: editorAction('editor.action.clipboardCopyAction') },
    { id: 'edit.paste', category: 'Edit', title: 'Paste', label: 'Ctrl+V', enabled: hasFile, run: async () => { const t = await navigator.clipboard.readText().catch(() => null); if (t != null) { editor.focus(); editor.trigger('menu', 'type', { text: t }); } } },
    { id: 'edit.find', category: 'Edit', title: 'Find', icon: 'search', label: 'Ctrl+F', enabled: hasFile, run: editorAction('actions.find') },
    { id: 'edit.replace', category: 'Edit', title: 'Replace', icon: 'replace', label: 'Ctrl+H', enabled: hasFile, run: editorAction('editor.action.startFindReplaceAction') },
    { id: 'edit.findInFiles', category: 'Edit', title: 'Find in Files', icon: 'search', key: 'Ctrl+Shift+F', enabled: hasProject, run: () => findInFiles(false) },
    { id: 'edit.replaceInFiles', category: 'Edit', title: 'Replace in Files', icon: 'replace-all', key: 'Ctrl+Shift+H', enabled: hasProject, run: () => findInFiles(true) },
    { id: 'edit.goToLine', category: 'Edit', title: 'Go to Line…', key: 'Ctrl+G', enabled: hasFile, run: () => openPalette(':', (n) => { editor.setPosition({ lineNumber: n, column: 1 }); editor.revealLineInCenter(n); editor.focus(); }) },
    { id: 'edit.symbol', category: 'Edit', title: 'Go to Symbol in File…', icon: 'symbol-class', label: 'Ctrl+Shift+O', enabled: hasFile, run: editorAction('editor.action.quickOutline') },
    { id: 'edit.emmet', category: 'Edit', title: 'Emmet: Expand Abbreviation', label: 'Tab', enabled: hasFile, run: editorAction('editor.action.triggerSuggest') },
    { id: 'edit.format', category: 'Edit', title: 'Format Document', icon: 'json', label: 'Shift+Alt+F', enabled: hasFile, run: editorAction('editor.action.formatDocument') },
    { id: 'edit.comment', category: 'Edit', title: 'Toggle Line Comment', label: 'Ctrl+/', enabled: hasFile, run: editorAction('editor.action.commentLine') },
    { id: 'edit.rename', category: 'Edit', title: 'Rename Symbol', label: 'F2', enabled: hasFile, run: editorAction('editor.action.rename') },
    { id: 'edit.definition', category: 'Edit', title: 'Go to Definition', label: 'F12', enabled: hasFile, run: editorAction('editor.action.revealDefinition') },
    { id: 'view.palette', category: 'View', title: 'Command Palette…', icon: 'symbol-event', key: 'Ctrl+Shift+P', run: () => openPalette('>') },
    { id: 'view.paletteF1', title: 'Command Palette', key: 'F1', run: () => openPalette('>') },
    { id: 'view.quickOpen', category: 'View', title: 'Go to File…', icon: 'go-to-file', key: 'Ctrl+P', enabled: hasProject, run: () => openPalette('') },
    { id: 'view.explorer', category: 'View', title: 'Explorer', icon: 'files', key: 'Ctrl+Shift+E', run: () => showView('explorer') },
    { id: 'view.search', category: 'View', title: 'Search', icon: 'search', run: () => showView('search') },
    { id: 'view.scm', category: 'View', title: 'Source Control', icon: 'source-control', key: 'Ctrl+Shift+G', run: () => showView('scm') },
    { id: 'view.outline', category: 'View', title: 'Outline', icon: 'symbol-class', run: () => showView('outline') },
    { id: 'view.run', category: 'View', title: 'Run and Debug', icon: 'debug-alt', key: 'Ctrl+Shift+D', run: () => showView('run') },
    { id: 'view.extensions', category: 'View', title: 'Extensions', icon: 'extensions', key: 'Ctrl+Shift+X', run: () => showView('extensions') },
    { id: 'view.sidebar', category: 'View', title: 'Toggle Primary Side Bar', icon: 'layout-sidebar-left', key: 'Ctrl+B', run: () => setLayout({ side: !layout.side }) },
    { id: 'view.searchExplorer', title: 'Filter Explorer', key: 'Ctrl+;', run: () => { showView('explorer', false); explorer.focusSearch(); } },
    { id: 'view.properties', category: 'View', title: 'Toggle Secondary Side Bar (Properties)', icon: 'layout-sidebar-right', key: 'F4', run: () => setLayout({ props: !layout.props }) },
    { id: 'view.errors', category: 'View', title: 'Error List', icon: 'error', key: 'Ctrl+Shift+M', run: () => show('errors') },
    { id: 'view.output', category: 'View', title: 'Output', icon: 'output', key: 'Ctrl+Shift+U', run: () => show('output') },
    { id: 'view.console', category: 'View', title: 'Console', icon: 'terminal', key: 'Ctrl+Shift+Y', run: () => show('console') },
    { id: 'view.terminal', category: 'View', title: 'Terminal', icon: 'terminal-bash', key: 'Ctrl+`', run: () => show('terminal') },
    { id: 'view.togglePanel', category: 'View', title: 'Toggle Bottom Panel', icon: 'layout-panel', key: 'Ctrl+J', run: () => setLayout({ panel: !layout.panel }) },
    { id: 'view.preview', category: 'View', title: 'Toggle Preview', icon: 'open-preview', key: 'Ctrl+Shift+V', run: () => (layout.preview || currentUrl ? setLayout({ preview: !layout.preview }) : runApp()) },
    { id: 'view.split', category: 'View', title: 'Split Editor Right', icon: 'split-horizontal', key: 'Ctrl+\\', enabled: hasFile, run: () => (splitPath ? closeSplit() : openSplit()) },
    { id: 'view.zen', category: 'View', title: 'Zen Mode', icon: 'screen-full', key: 'Shift+Alt+Z', run: () => toggleZen() },
    { id: 'view.wordWrap', category: 'View', title: 'Toggle Word Wrap', icon: 'word-wrap', key: 'Alt+Z', run: () => updateSettings({ wordWrap: !settings.wordWrap }) },
    { id: 'view.minimap', category: 'View', title: 'Toggle Minimap', icon: 'map', run: () => updateSettings({ minimap: !settings.minimap }) },
    { id: 'view.zoomIn', category: 'View', title: 'Zoom In', icon: 'zoom-in', key: 'Ctrl+=', run: () => updateSettings({ fontSize: Math.min(32, settings.fontSize + 1) }) },
    { id: 'view.zoomOut', category: 'View', title: 'Zoom Out', icon: 'zoom-out', key: 'Ctrl+-', run: () => updateSettings({ fontSize: Math.max(9, settings.fontSize - 1) }) },
    { id: 'view.zoomReset', category: 'View', title: 'Reset Zoom', key: 'Ctrl+0', run: () => updateSettings({ fontSize: 14 }) },
    { id: 'view.theme', category: 'Preferences', title: 'Color Theme…', icon: 'symbol-color', key: 'Ctrl+K Ctrl+T', run: () => pickTheme() },
    { id: 'view.toggleTheme', category: 'Preferences', title: 'Toggle Light/Dark Theme', icon: 'color-mode', run: () => updateSettings({ theme: themeById(settings.theme).kind === 'dark' ? (settings.theme === 'dark' ? 'light' : 'modern-light') : (settings.theme === 'light' ? 'dark' : 'modern-dark') }) },
    { id: 'view.markdown', category: 'View', title: 'Open Markdown Preview', icon: 'open-preview', key: 'Ctrl+Alt+V', enabled: () => !!ws.active && extname(ws.active) === 'md', run: () => openMarkdownPreview() },
    { id: 'build.run', category: 'Debug', title: 'Start', icon: 'play', key: 'F5', enabled: hasProject, run: () => runApp() },
    { id: 'build.runExternal', category: 'Debug', title: 'Start in New Browser Tab', icon: 'link-external', key: 'Ctrl+F5', enabled: hasProject, run: () => runApp(true) },
    { id: 'build.stop', category: 'Debug', title: 'Stop', icon: 'debug-stop', key: 'Shift+F5', run: () => { if (stopPython()) { consoleWrite('warn', 'Python program stopped.'); log('Python program stopped.', 'warn'); } mdPath = null; iframe.removeAttribute('srcdoc'); iframe.src = 'about:blank'; currentUrl = null; previewUrl.textContent = 'Not running'; setLayout({ preview: false }); ws.status('Stopped'); } },
    { id: 'build.clearConsole', category: 'Debug', title: 'Clear Console', icon: 'clear-all', run: consoleClear },
    { id: 'tools.settings', category: 'Tools', title: 'Options…', icon: 'settings-gear', key: 'Ctrl+,', run: openSettings },
    { id: 'tools.shortcuts', category: 'Help', title: 'Keyboard Shortcuts', icon: 'keyboard', run: openShortcuts },
    { id: 'tools.resetLayout', category: 'Window', title: 'Reset Window Layout', icon: 'layout', run: () => setLayout({ ...DEFAULT_LAYOUT }) },
    { id: 'help.about', category: 'Help', title: 'About Nimbus Studio', icon: 'info', run: about },
  );

  function pickLanguage() {
    const model = editor.getModel();
    if (!model) return;
    const langs = monaco.languages.getLanguages().filter((l) => l.aliases?.length).map((l) => ({ id: l.id, name: l.aliases![0] }));
    langs.sort((a, b) => a.name.localeCompare(b.name));
    const input = h('input', { class: 'input', placeholder: `Current: ${model.getLanguageId()}. Type to filter`, spellcheck: 'false' });
    const list = h('div', { class: 'lang-list' });
    const draw = () => {
      const q = input.value.toLowerCase();
      list.replaceChildren(...langs.filter((l) => !q || l.name.toLowerCase().includes(q) || l.id.includes(q)).map((l) =>
        h('button', { class: `find-hit lang ${l.id === model.getLanguageId() ? 'on' : ''}`, onclick: () => { monaco.editor.setModelLanguage(model, l.id); dispose(); drawStatus(); } },
          h('span', {}, l.name), h('span', { class: 'muted' }, l.id))));
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') (list.firstChild as HTMLButtonElement | null)?.click(); });
    const dispose = showPanel('Change Language Mode', h('div', { class: 'find' }, input, list));
    draw();
    requestAnimationFrame(() => input.focus());
  }

  async function renameCurrentProject() {
    const p = ws.project;
    if (!p) return;
    const v = await prompt('Rename project', { value: p.name, ok: 'Rename', validate: (x) => (x ? null : 'A name is required.') });
    if (!v || v === p.name) return;
    p.name = v;
    await saveProject(p);
    titleProjectName.textContent = v;
    searchLabel.textContent = v;
    explorer.draw();
    properties.draw();
    document.title = `${ws.active ? basename(ws.active) + ' — ' : ''}${v} — Nimbus Studio`;
  }

  async function saveActive() {
    const path = ws.active;
    if (!path) return;
    try {
      if (settings.formatOnSave) await editor.getAction('editor.action.formatDocument')?.run();
      await ws.save(path);
      ws.status(`Saved ${basename(path)}`, 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function shareProject() {
    const p = ws.project;
    if (!p) return;
    await ws.saveAll();
    const link = await createShareLink(p, ws.tabs);
    if (link.length > MAX_LINK) { toast(`This project is too large to share as a link (${Math.round(link.length / 1024)} KB). Download it as a .zip instead.`, 'error'); return; }
    const input = h('input', { class: 'input mono', value: link, readonly: true });
    const copy = h('button', { class: 'btn primary' }, 'Copy link');
    const doCopy = async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; } catch { input.select(); document.execCommand('copy'); copy.textContent = 'Copied'; }
    };
    copy.onclick = doCopy;
    showPanel('Share project', h('div', { class: 'share' },
      h('p', { class: 'muted' }, `Anyone who opens this link gets their own copy of "${p.name}" (${Object.keys(p.files).length} files). The project lives entirely inside the link, so nothing is uploaded, and later edits aren't shared automatically.`),
      h('div', { class: 'find-bar' }, input, copy),
      h('p', { class: 'muted small' }, `${Math.round(link.length / 1024) || 1} KB link${link.length > 8000 ? '. Long links may be cut off by some chat apps; a .zip is safer for big projects.' : ''}`)));
    requestAnimationFrame(() => input.select());
    void doCopy();
  }

  async function closeProject(newProject: boolean) {
    if (ws.dirtyFiles.length) {
      const r = await confirm('Unsaved changes', `${ws.dirtyFiles.length} file(s) have unsaved changes.`, ['Save All', "Don't Save", 'Cancel']);
      if (r === 'Save All') await ws.saveAll();
      else if (r !== "Don't Save") return;
    }
    hooks.onCloseProject();
    if (newProject) setTimeout(() => document.querySelector<HTMLButtonElement>('.start-action')?.click());
  }
  async function openFolder() {
    try {
      const r = await pickFolder();
      if (r) hooks.onOpen(r.project);
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function importZip() {
    try {
      const r = await pickZip();
      if (r) hooks.onOpen(r.project);
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  function reveal(path: string) {
    for (let d = path.split('/').slice(0, -1), i = 1; i <= d.length; i++) ws.expanded.add(d.slice(0, i).join('/'));
    showView('explorer', false);
    ws.select(path);
  }

  // ---------- menus ----------
  const MENUS: [string, (string | '-')[]][] = [
    ['File', ['file.newFile', 'file.newFolder', 'file.newProject', '-', 'file.openFolder', 'file.cloneGitHub', 'file.importZip', 'file.reload', '-', 'file.save', 'file.saveAll', 'file.revert', 'file.compare', 'file.history', '-', 'file.share', 'file.download', '-', 'file.closeTab', 'file.reopenClosed', 'file.closeAll', 'file.closeProject']],
    ['Edit', ['edit.undo', 'edit.redo', '-', 'edit.cut', 'edit.copy', 'edit.paste', '-', 'edit.find', 'edit.replace', 'edit.findInFiles', 'edit.replaceInFiles', '-', 'edit.goToLine', 'edit.symbol', 'edit.definition', 'edit.rename', '-', 'edit.format', 'edit.comment']],
    ['View', ['view.palette', 'view.quickOpen', '-', 'view.explorer', 'view.search', 'view.scm', 'view.outline', 'view.run', 'view.extensions', '-', 'view.sidebar', 'view.properties', 'view.errors', 'view.output', 'view.console', 'view.terminal', 'view.preview', 'view.markdown', 'view.togglePanel', '-', 'view.split', 'view.zen', '-', 'view.wordWrap', 'view.minimap', 'view.theme', 'view.toggleTheme', '-', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset']],
    ['Project', ['file.newFile', 'file.newFolder', 'file.upload', '-', 'file.renameProject', '-', 'file.rename', 'file.delete', '-', 'file.share', 'file.download']],
    ['Debug', ['build.run', 'build.runExternal', 'build.stop', '-', 'build.clearConsole']],
    ['Tools', ['view.palette', 'view.extensions', 'view.theme', 'tools.settings']],
    ['Window', ['tools.resetLayout', 'file.closeAll']],
    ['Help', ['tools.shortcuts', 'help.about']],
  ];
  const menubar = h('nav', { class: 'menubar', role: 'menubar' });
  let openMenu: HTMLElement | null = null;
  function closeMenus() { openMenu?.querySelector('.menu-dropdown')?.remove(); openMenu?.classList.remove('open'); openMenu = null; }
  function openMenuAt(el: HTMLElement, items: (string | '-')[]) {
    closeMenus();
    openMenu = el;
    el.classList.add('open');
    const dd = h('div', { class: 'menu-dropdown', role: 'menu' });
    for (const id of items) {
      if (id === '-') { dd.append(h('div', { class: 'menu-sep' })); continue; }
      const c = commands.get(id)!;
      const disabled = c.enabled ? !c.enabled() : false;
      const checked = id === 'view.wordWrap' ? settings.wordWrap : id === 'view.minimap' ? settings.minimap : id === 'view.properties' ? layout.props : null;
      dd.append(h('button', { class: 'menu-item', role: 'menuitem', disabled, onclick: () => { closeMenus(); commands.run(id); } },
        h('span', { class: 'menu-icon' }, checked ? icon('check') : c.icon ? icon(c.icon) : null),
        h('span', { class: 'menu-label' }, c.title), h('span', { class: 'menu-key' }, commands.shortcutText(c))));
    }
    el.append(dd);
  }
  for (const [name, items] of MENUS) {
    const m = h('div', { class: 'menu' });
    const b = h('button', { class: 'menu-btn', role: 'menuitem', 'aria-haspopup': 'true' }, name);
    b.addEventListener('mousedown', (e) => { e.preventDefault(); openMenu === m ? closeMenus() : openMenuAt(m, items); });
    b.addEventListener('mouseenter', () => { if (openMenu && openMenu !== m) openMenuAt(m, items); });
    m.append(b);
    menubar.append(m);
  }
  window.addEventListener('mousedown', (e) => { if (openMenu && !openMenu.contains(e.target as Node)) closeMenus(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openMenu) closeMenus(); });

  // ---------- toolbar ----------
  const tbtn = (id: string, extra = '') => {
    const c = commands.get(id)!;
    const sc = commands.shortcutText(c);
    return h('button', { class: `icon-btn ${extra}`, title: `${c.title.replace('…', '')}${sc ? ` (${sc})` : ''}`, 'aria-label': c.title, dataset: { cmd: id }, onclick: () => commands.run(id) }, icon(c.icon ?? 'circle'));
  };
  const runBtn = h('button', { class: 'run-btn', title: 'Start (F5)', onclick: () => commands.run('build.run') }, icon('play'), h('span', {}, 'Run'));
  const toggles = { panel: tbtn('view.togglePanel', 'toggle'), preview: tbtn('view.preview', 'toggle'), side: tbtn('view.sidebar', 'toggle'), props: tbtn('view.properties', 'toggle') };
  function toolbarToggles() {
    toggles.panel.classList.toggle('on', layout.panel);
    toggles.preview.classList.toggle('on', layout.preview);
    toggles.side.classList.toggle('on', layout.side);
    toggles.props.classList.toggle('on', layout.props);
  }
  const toolbar = h('div', { class: 'title-actions' },
    runBtn, tbtn('build.runExternal'), tbtn('build.stop'), h('span', { class: 'tb-sep' }),
    tbtn('file.share'), h('span', { class: 'tb-sep' }), toggles.side, toggles.panel, toggles.props, toggles.preview);
  function updateToolbar() {
    for (const b of toolbar.querySelectorAll<HTMLButtonElement>('[data-cmd]')) {
      const c = commands.get(b.dataset.cmd!);
      b.disabled = !!c?.enabled && !c.enabled();
    }
  }

  const searchLabel = h('span', {}, ws.project?.name ?? 'Search');
  const titleProjectName = h('span', {}, ws.project?.name ?? '');
  const search = h('button', { class: 'title-search', title: 'Search files, run commands (Ctrl+P, Ctrl+Shift+P)', onclick: () => openPalette('') }, icon('search'), searchLabel, h('kbd', {}, commands.isMac ? '⌘P' : 'Ctrl+P'));
  const titlebar = h('header', { class: 'titlebar' },
    h('div', { class: 'title-logo', title: 'Nimbus Studio', onclick: () => commands.run('file.closeProject') }, logo()),
    h('button', { class: 'icon-btn mobile-only', title: 'All commands', onclick: () => openPalette('>') }, icon('menu')),
    menubar,
    h('button', { class: 'icon-btn mobile-only', title: 'Files', onclick: () => { setLayout({ props: false }); toggleView('explorer'); } }, icon('files')),
    h('span', { class: 'spacer' }), search, h('span', { class: 'spacer' }),
    h('span', { class: 'title-project', title: 'Rename project', onclick: renameCurrentProject }, icon(ws.project?.source === 'disk' ? 'root-folder' : 'project'), titleProjectName),
    toolbar);

  root.append(h('div', { class: 'shell' }, titlebar, workbench, status));
  applyLayout();

  // ---------- extra dialogs ----------
  function findInFiles(withReplace: boolean) {
    const m = editor.getModel(), sel = editor.getSelection();
    const text = m && sel && !sel.isEmpty() ? m.getValueInRange(sel) : undefined;
    showView('search', false);
    searchView.focus(text, withReplace);
  }

  function pickTheme() {
    const original = settings.theme;
    let chosen = false;
    const input = h('input', { class: 'input', placeholder: 'Select Color Theme (Up/Down to preview)', spellcheck: 'false' });
    const list = h('div', { class: 'lang-list' });
    let idx = Math.max(0, THEMES.findIndex((t) => t.id === original));
    const previewTheme = (id: string) => { applyThemeVars(id); monaco.editor.setTheme(monacoThemeName(id)); };
    const visible = () => THEMES.filter((t) => t.label.toLowerCase().includes(input.value.toLowerCase()));
    const draw = () => {
      const items = visible();
      idx = Math.min(idx, Math.max(0, items.length - 1));
      list.replaceChildren(...['dark', 'light'].flatMap((kind) => {
        const group = items.filter((t) => t.kind === kind);
        if (!group.length) return [];
        return [h('div', { class: 'muted small theme-group' }, kind === 'dark' ? 'Dark themes' : 'Light themes'), ...group.map((t) =>
          h('button', { class: `find-hit lang ${items.indexOf(t) === idx ? 'on' : ''}`, onmouseenter: () => previewTheme(t.id), onclick: () => choose(t.id) },
            h('span', { class: 'theme-swatch' }, ...['--editor', '--accent', '--text'].map((v) => h('i', { style: `background:${t.vars[v]}` }))),
            h('span', {}, t.label), t.id === original ? h('span', { class: 'muted' }, 'current') : h('span', {})))];
      }));
      const cur = items[idx];
      if (cur) previewTheme(cur.id);
    };
    const choose = (id: string) => { chosen = true; dispose(); updateSettings({ theme: id }); };
    input.addEventListener('input', () => { idx = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      const n = visible().length;
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = (idx + 1) % n; draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); idx = (idx - 1 + n) % n; draw(); }
      else if (e.key === 'Enter') { const t = visible()[idx]; if (t) choose(t.id); }
    });
    const body = h('div', { class: 'find' }, input, list);
    const dispose = showPanel('Color Theme', body);
    // Closing without choosing (Esc, X, click outside) puts the original theme back.
    const watch = new MutationObserver(() => {
      if (body.isConnected) return;
      watch.disconnect();
      if (!chosen) previewTheme(original);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    draw();
    requestAnimationFrame(() => input.focus());
  }

  function openSettings() {
    const row = (label: string, ctl: HTMLElement, help = '') => h('label', { class: 'setting' }, h('span', {}, h('span', { class: 'setting-name' }, label), help ? h('span', { class: 'muted small' }, help) : null), ctl);
    const check = (k: 'wordWrap' | 'minimap' | 'autoSave' | 'formatOnSave' | 'saveBeforeRun' | 'liveReload') => h('input', { type: 'checkbox', checked: settings[k], onchange: (e: Event) => updateSettings({ [k]: (e.target as HTMLInputElement).checked }) });
    const select = (k: 'theme' | 'tabSize' | 'fontSize', opts: [string, string][]) => {
      const s = h('select', { class: 'input', onchange: () => updateSettings({ [k]: k === 'theme' ? s.value : Number(s.value) } as any) }, opts.map(([v, l]) => h('option', { value: v, selected: String(settings[k]) === v }, l)));
      return s;
    };
    showPanel('Options', h('div', { class: 'settings' },
      row('Color theme', select('theme', [['dark', 'Dark'], ['light', 'Light']])),
      row('Font size', select('fontSize', [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map((n) => [String(n), `${n}px`]))),
      row('Tab size', select('tabSize', [['2', '2 spaces'], ['4', '4 spaces'], ['8', '8 spaces']])),
      row('Word wrap', check('wordWrap')),
      row('Minimap', check('minimap')),
      row('Auto save', check('autoSave'), 'Save files shortly after you stop typing'),
      row('Format on save', check('formatOnSave')),
      row('Save all files before running', check('saveBeforeRun'), 'When off, unsaved editor contents are still used for the run'),
      row('Live reload', check('liveReload'), 'Re-run the preview whenever a file is saved. Pair with auto save for instant feedback'),
    ));
  }

  function openShortcuts() {
    const cats = new Map<string, commands.Command[]>();
    for (const c of commands.all()) if ((c.key || c.label) && c.category) (cats.get(c.category) ?? cats.set(c.category, []).get(c.category)!).push(c);
    showPanel('Keyboard Shortcuts', h('div', { class: 'shortcuts' },
      [...cats].map(([cat, list]) => h('div', {}, h('h3', {}, cat), list.map((c) => h('div', { class: 'shortcut' }, h('span', {}, c.title), h('kbd', {}, commands.shortcutText(c))))))), true);
  }

  function about() {
    showPanel('About Nimbus Studio', h('div', { class: 'about' },
      h('div', { class: 'brand' }, logo(), h('strong', {}, 'Nimbus Studio 0.1')),
      h('p', {}, 'A client-side IDE: Monaco editor with IntelliSense for TypeScript, JavaScript, HTML, CSS and JSON; a live preview served by a Service Worker; local folder editing via the File System Access API; and projects stored in IndexedDB.'),
      h('p', { class: 'muted' }, 'Your code never leaves your browser.')));
  }

  // ---------- settings + events ----------
  function applySettings() {
    applyThemeVars(settings.theme);
    monaco.editor.setTheme(monacoThemeName(settings.theme));
    const opts: monaco.editor.IEditorOptions = {
      fontSize: settings.fontSize,
      minimap: { enabled: settings.minimap },
      wordWrap: settings.wordWrap ? 'on' : 'off',
      stickyScroll: { enabled: settings.stickyScroll },
      bracketPairColorization: { enabled: settings.bracketColors },
      guides: { bracketPairs: settings.bracketColors ? 'active' : false, indentation: true },
      fontLigatures: settings.ligatures,
      cursorSmoothCaretAnimation: settings.smoothCaret ? 'on' : 'off',
      cursorBlinking: settings.smoothCaret ? 'smooth' : 'blink',
      linkedEditing: settings.linkedEditing,
      inlayHints: { enabled: settings.inlayHints ? 'on' : 'off' },
    };
    editor.updateOptions(opts);
    splitEditor?.updateOptions(opts);
    for (const m of ws.models.values()) m.updateOptions({ tabSize: settings.tabSize });
    drawStatus();
  }
  const offSettings = onSettings(applySettings);
  applySettings();

  const refreshPackages = debounce(() => {
    if (!ws.project) return;
    const files: Record<string, string> = {};
    for (const f of ws.files) files[f] = ws.model(f)?.getValue() ?? ws.project.files[f];
    const declared = declaredModules(files);
    setAmbientModules(bareImports(files).filter((m) => !declared.has(m)));
  }, 600);
  refreshPackages();

  const offs = [
    ws.on('tree', refreshPackages),
    ws.on('dirty', refreshPackages),
    ws.on('tabs', () => { drawTabs(); updateToolbar(); }),
    ws.on('active', () => { syncEditor(); drawTabs(); updateToolbar(); if (mobileQuery.matches && layout.side && layout.view === 'explorer') setLayout({ side: false }); }),
    ws.on('tree', () => { if (layout.view === 'run') drawRunView(); }),
    onSettings(() => { if (layout.view === 'extensions') extensions.draw(); }),
    ...offRunChecks,
    ws.on('dirty', debounce(() => { drawTabs(); }, 50)),
    ws.on('select', updateToolbar),
    ws.on('saved', () => { if (!building && !mdPath) liveReload(); }),
    ws.on('dirty', (path: string) => { if (path === mdPath) renderMarkdownSoon(); }),
    ws.on('tree', () => { drawWelcome(); }),
  ];

  drawWelcome();
  explorer.draw();
  properties.draw();
  syncEditor();
  drawTabs();
  updateToolbar();
  log(`Opened project "${ws.project?.name}" (${ws.files.length} files, ${ws.project?.source === 'disk' ? 'local folder' : 'browser storage'}).`);

  return {
    dispose() {
      offs.forEach((f) => f());
      markerSub.dispose();
      ws.resetListeners();
      offSettings();
      splitEditor?.dispose();
      diffEditor?.dispose();
      diffOriginal?.dispose();
      editor.dispose();
      clear(root);
    },
  };
}
