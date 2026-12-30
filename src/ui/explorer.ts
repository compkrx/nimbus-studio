import { h, icon, clear } from '../dom';
import { ws } from '../workspace';
import { basename, dirname, fileIcon, join, isValidName, readDirectory, ensurePermission, readFileContent, dataUrlToBlob } from '../fs';
import { prompt, confirm, toast, contextMenu } from './dialog';

interface Node { name: string; path: string; folder: boolean; children: Node[] }

function buildTree(): Node {
  const root: Node = { name: ws.project?.name ?? '', path: '', folder: true, children: [] };
  const map = new Map<string, Node>([['', root]]);
  const ensure = (path: string): Node => {
    let n = map.get(path);
    if (n) return n;
    n = { name: basename(path), path, folder: true, children: [] };
    map.set(path, n);
    ensure(dirname(path)).children.push(n);
    return n;
  };
  for (const f of ws.project?.folders ?? []) ensure(f);
  for (const f of ws.files) ensure(dirname(f)).children.push({ name: basename(f), path: f, folder: false, children: [] });
  const sort = (n: Node) => {
    n.children.sort((a, b) => (a.folder === b.folder ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.folder ? -1 : 1));
    n.children.forEach(sort);
  };
  sort(root);
  return root;
}

export function createExplorer() {
  const filter = h('input', { class: 'input search small', placeholder: 'Search Solution Explorer (Ctrl+;)', spellcheck: 'false' });
  const tree = h('div', { class: 'tree', role: 'tree', tabindex: 0 });
  const el = h('div', { class: 'pane-body explorer' },
    h('div', { class: 'pane-toolbar' },
      tb('new-file', 'New File', () => newFile()),
      tb('new-folder', 'New Folder', () => newFolder()),
      tb('cloud-upload', 'Upload Files', () => uploadFiles()),
      tb('refresh', 'Reload from Disk', () => reload()),
      tb('collapse-all', 'Collapse All', () => { ws.expanded = new Set(['']); draw(); }),
      tb('fold-down', 'Expand All', () => { ws.expanded = new Set(['', ...(ws.project?.folders ?? [])]); draw(); })),
    h('div', { class: 'pane-search' }, filter),
    tree);

  let rows: { path: string; folder: boolean; el: HTMLElement }[] = [];

  function draw() {
    clear(tree);
    rows = [];
    if (!ws.project) return;
    const q = filter.value.trim().toLowerCase();
    const root = buildTree();
    const rootRow = row(root, 0, true);
    tree.append(rootRow);
    const walk = (n: Node, depth: number) => {
      for (const c of n.children) {
        if (q && !matchesDeep(c, q)) continue;
        tree.append(row(c, depth, false));
        if (c.folder && (q || ws.expanded.has(c.path))) walk(c, depth + 1);
      }
    };
    walk(root, 1);
    if (!root.children.length) tree.append(h('div', { class: 'tree-empty muted' }, 'This project is empty. ', h('button', { class: 'link-btn', onclick: () => newFile() }, 'Add a file')));
  }

  function matchesDeep(n: Node, q: string): boolean {
    return n.name.toLowerCase().includes(q) || n.children.some((c) => matchesDeep(c, q));
  }

  function row(n: Node, depth: number, isRoot: boolean) {
    const open = isRoot || ws.expanded.has(n.path) || !!filter.value;
    const dirty = !n.folder && ws.isDirty(n.path);
    const [ic, color] = n.folder ? [open ? 'folder-opened' : 'folder', 'c-folder'] : fileIcon(n.path);
    const r = h('div', {
      class: `tree-row ${ws.selected === n.path && !isRoot ? 'selected' : ''} ${ws.active === n.path ? 'active' : ''} ${isRoot ? 'root' : ''}`,
      role: 'treeitem', 'aria-expanded': n.folder ? String(open) : null, draggable: !isRoot,
      style: { paddingLeft: `${6 + depth * 14}px` }, title: n.path || n.name,
    },
      h('span', { class: 'twisty' }, n.folder && !isRoot ? icon(open ? 'chevron-down' : 'chevron-right') : null),
      isRoot ? icon(ws.project?.source === 'disk' ? 'root-folder' : 'project', 'c-accent') : icon(ic, color),
      h('span', { class: 'tree-label' }, isRoot ? `${n.name}` : n.name),
      isRoot ? h('span', { class: 'muted tree-count' }, `${ws.files.length} file${ws.files.length === 1 ? '' : 's'}`) : null,
      dirty ? h('span', { class: 'dirty-dot', title: 'Unsaved changes' }) : null,
    );
    r.addEventListener('click', () => {
      if (isRoot) { ws.select(null); draw(); return; }
      if (n.folder) {
        ws.expanded.has(n.path) ? ws.expanded.delete(n.path) : ws.expanded.add(n.path);
        ws.select(n.path);
        draw();
      } else ws.openFile(n.path);
    });
    r.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!isRoot) ws.select(n.path); menu(e, n, isRoot); });
    // drag to move
    r.addEventListener('dragstart', (e) => { e.dataTransfer!.setData('text/x-nimbus-path', n.path); e.dataTransfer!.effectAllowed = 'move'; });
    r.addEventListener('dragover', (e) => { if (n.folder) { e.preventDefault(); r.classList.add('drop'); } });
    r.addEventListener('dragleave', () => r.classList.remove('drop'));
    r.addEventListener('drop', (e) => { r.classList.remove('drop'); void onDrop(e, n.folder ? n.path : dirname(n.path)); });
    rows.push({ path: n.path, folder: n.folder, el: r });
    return r;
  }

  async function onDrop(e: DragEvent, target: string) {
    e.preventDefault();
    e.stopPropagation();
    const src = e.dataTransfer?.getData('text/x-nimbus-path');
    if (src) {
      if (target === src || target.startsWith(src + '/') || dirname(src) === target) return;
      await safely(() => ws.rename(src, join(target, basename(src))));
      return;
    }
    // files dropped from the OS
    const files = [...(e.dataTransfer?.files ?? [])];
    let added = 0;
    for (const f of files) {
      const content = await readFileContent(f);
      if (content == null) continue;
      const path = join(target, f.name);
      if (ws.exists(path)) continue;
      await safely(async () => { await ws.createFile(path, content); added++; });
    }
    if (files.length) toast(`Added ${added} of ${files.length} file(s).`, added ? 'ok' : 'info');
  }
  tree.addEventListener('dragover', (e) => e.preventDefault());
  tree.addEventListener('drop', (e) => void onDrop(e, ''));

  function menu(e: MouseEvent, n: Node, isRoot: boolean) {
    const folder = n.folder ? n.path : dirname(n.path);
    contextMenu(e.clientX, e.clientY, [
      ...(!n.folder ? [{ label: 'Open', icon: 'go-to-file', run: () => ws.openFile(n.path) }, { separator: true }] : []),
      { label: 'New File…', icon: 'new-file', run: () => newFile(folder) },
      { label: 'New Folder…', icon: 'new-folder', run: () => newFolder(folder) },
      { separator: true },
      { label: 'Rename…', icon: 'edit', hint: 'F2', disabled: isRoot, run: () => rename(n.path) },
      { label: 'Copy Path', icon: 'copy', disabled: isRoot, run: () => navigator.clipboard.writeText(n.path) },
      { label: 'Duplicate', icon: 'files', disabled: isRoot || n.folder, run: () => duplicate(n.path) },
      { label: 'Upload Files Here…', icon: 'cloud-upload', run: () => uploadFiles(folder) },
      { label: 'Download', icon: 'cloud-download', disabled: isRoot || n.folder, run: () => downloadFile(n.path) },
      { separator: true },
      { label: 'Delete', icon: 'trash', hint: 'Del', danger: true, disabled: isRoot, run: () => remove(n.path) },
    ]);
  }

  tree.addEventListener('keydown', (e) => {
    const i = rows.findIndex((r) => r.path === ws.selected);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { ws.select(next.path || null); draw(); next.el.scrollIntoView({ block: 'nearest' }); tree.focus(); }
    } else if (e.key === 'Enter' && ws.selected) {
      ws.isFolder(ws.selected) ? (ws.expanded.has(ws.selected) ? ws.expanded.delete(ws.selected) : ws.expanded.add(ws.selected), draw()) : ws.openFile(ws.selected);
    } else if (e.key === 'ArrowRight' && ws.selected && ws.isFolder(ws.selected)) { ws.expanded.add(ws.selected); draw(); }
    else if (e.key === 'ArrowLeft' && ws.selected) {
      if (ws.isFolder(ws.selected) && ws.expanded.has(ws.selected)) ws.expanded.delete(ws.selected);
      else ws.select(dirname(ws.selected) || null);
      draw();
    } else if (e.key === 'F2' && ws.selected) rename(ws.selected);
    else if (e.key === 'Delete' && ws.selected) remove(ws.selected);
  });

  filter.addEventListener('input', draw);
  for (const ev of ['tree', 'project', 'select', 'active'] as const) ws.on(ev, draw);
  ws.on('dirty', draw);

  return { el, draw, focusSearch: () => filter.focus(), focusTree: () => tree.focus() };
}

function tb(ic: string, title: string, run: () => void) {
  return h('button', { class: 'icon-btn', title, 'aria-label': title, onclick: run }, icon(ic));
}

async function safely(fn: () => Promise<unknown>) {
  try { await fn(); } catch (e) { toast((e as Error).message, 'error'); }
}

const validator = (dir: string, current?: string) => (v: string) => {
  if (!v) return 'A name is required.';
  if (!isValidName(v)) return 'That name contains characters that are not allowed.';
  const path = join(dir, v);
  if (path !== current && ws.exists(path)) return `"${v}" already exists here.`;
  return null;
};

export async function newFile(dir = ws.rootFolderOf(ws.selected)) {
  const name = await prompt('New file', { placeholder: 'e.g. utils.ts or components/button.ts', detail: dir ? `In ${dir}/` : 'In the project root', validate: validator(dir) });
  if (name) await safely(() => ws.createFile(join(dir, name)));
}

export async function newFolder(dir = ws.rootFolderOf(ws.selected)) {
  const name = await prompt('New folder', { placeholder: 'Folder name', detail: dir ? `In ${dir}/` : 'In the project root', validate: validator(dir) });
  if (name) await safely(() => ws.createFolder(join(dir, name)));
}

export async function rename(path: string) {
  const name = basename(path);
  const dot = name.lastIndexOf('.');
  const v = await prompt(`Rename ${ws.isFolder(path) ? 'folder' : 'file'}`, { value: name, select: [0, dot > 0 && !ws.isFolder(path) ? dot : name.length], ok: 'Rename', validate: validator(dirname(path), path) });
  if (v && v !== name) await safely(() => ws.rename(path, join(dirname(path), v)));
}

export async function remove(path: string) {
  const folder = ws.isFolder(path);
  const where = ws.project?.source === 'disk' ? ' It will be deleted from your disk.' : '';
  const ok = await confirm(`Delete ${folder ? 'folder' : 'file'}`, `Delete "${path}"${folder ? ' and everything in it' : ''}?${where} This cannot be undone.`, ['Delete', 'Cancel'], true);
  if (ok === 'Delete') await safely(() => ws.delete(path));
}

export async function reload() {
  const p = ws.project;
  if (!p?.handle) { toast('Only projects opened from a local folder can be reloaded from disk.'); return; }
  if (!(await ensurePermission(p.handle))) return;
  const { files, folders } = await readDirectory(p.handle);
  ws.replaceFiles(files, folders);
  toast('Reloaded from disk.', 'ok');
}

export function uploadFiles(dir = ws.rootFolderOf(ws.selected)) {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
  input.onchange = async () => {
    const files = [...(input.files ?? [])];
    let added = 0, skipped = 0;
    for (const f of files) {
      const content = await readFileContent(f);
      let path = join(dir, f.name);
      if (content == null) { skipped++; continue; }
      if (ws.exists(path)) {
        const ok = await confirm('Replace file?', `"${path}" already exists. Replace it?`, ['Replace', 'Skip']);
        if (ok !== 'Replace') { skipped++; continue; }
        const m = ws.model(path);
        if (m) { m.setValue(content); await ws.save(path); added++; continue; }
        await safely(() => ws.delete(path));
      }
      await safely(async () => { await ws.createFile(path, content, files.length === 1); added++; });
      path = '';
    }
    toast(`Uploaded ${added} file(s)${skipped ? `, skipped ${skipped}` : ''}.`, added ? 'ok' : 'info');
  };
  input.click();
}

export function downloadFile(path: string) {
  const content = ws.model(path)?.getValue() ?? ws.project?.files[path] ?? '';
  const blob = content.startsWith('data:') ? dataUrlToBlob(content) : new Blob([content], { type: 'text/plain' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: basename(path) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function duplicate(path: string) {
  const name = basename(path);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let i = 1, target = join(dirname(path), `${stem} copy${ext}`);
  while (ws.exists(target)) target = join(dirname(path), `${stem} copy ${++i}${ext}`);
  await safely(() => ws.createFile(target, ws.model(path)?.getValue() ?? ws.project?.files[path] ?? ''));
}
