import { monaco, revalidateAll } from './monaco';
import {
  type Project, saveProject, ancestors, basename, dirname, languageOf,
  writeDiskFile, removeDiskEntry, makeDiskDir, ensurePermission, isImagePath,
} from './fs';
import { settings } from './settings';
import { recordVersion, moveHistory } from './history';
import { debounce } from './dom';

type EventName = 'project' | 'tree' | 'tabs' | 'active' | 'dirty' | 'select' | 'status' | 'saved';

class Workspace {
  project: Project | null = null;
  readonly models = new Map<string, monaco.editor.ITextModel>();
  private savedVersion = new Map<string, number>();
  private subs = new Map<string, monaco.IDisposable>();
  tabs: string[] = [];
  active: string | null = null;
  selected: string | null = null;
  expanded = new Set<string>(['']);
  private bus = new EventTarget();

  on(name: EventName, fn: (detail?: any) => void) {
    const l = (e: Event) => fn((e as CustomEvent).detail);
    this.bus.addEventListener(name, l);
    return () => this.bus.removeEventListener(name, l);
  }
  /** Drop every listener (used when the workbench UI is torn down). */
  resetListeners() {
    this.bus = new EventTarget();
  }
  emit(name: EventName, detail?: any) {
    if (name === 'tree' || name === 'project') revalidateAll();
    this.bus.dispatchEvent(new CustomEvent(name, { detail }));
  }
  status(text: string, kind: 'info' | 'busy' | 'ok' | 'error' = 'info') {
    this.emit('status', { text, kind });
  }

  // ---------- project lifecycle ----------
  open(project: Project, openFiles: string[] = []) {
    this.close();
    this.project = project;
    project.folders ??= [];
    for (const [path, content] of Object.entries(project.files)) if (!isImagePath(path)) this.createModel(path, content);
    this.expanded = new Set(['', ...project.folders.filter((f) => !f.includes('/'))]);
    this.emit('project');
    this.emit('tree');
    for (const f of openFiles) if (f in project.files) this.openFile(f);
    if (openFiles[0] in project.files) this.openFile(openFiles[0]);
    void saveProject(project);
  }

  close() {
    for (const m of this.models.values()) m.dispose();
    for (const s of this.subs.values()) s.dispose();
    this.models.clear();
    this.subs.clear();
    this.savedVersion.clear();
    this.tabs = [];
    this.active = null;
    this.selected = null;
    this.project = null;
    this.emit('tabs');
    this.emit('active');
  }

  get files() {
    return this.project ? Object.keys(this.project.files).sort() : [];
  }

  /** Models live under /<project id>/ so a closed project's models never collide with the next one's in the TS worker. */
  uri(path: string) {
    return monaco.Uri.file(`/${this.project!.id}/${path}`);
  }

  /** Project-relative path for a model URI, or null if it belongs to no open file. */
  pathOf(uri: monaco.Uri) {
    const prefix = `/${this.project?.id}/`;
    if (!this.project || !uri.path.startsWith(prefix)) return null;
    const path = uri.path.slice(prefix.length);
    return this.models.has(path) ? path : null; // only text files have markers
  }

  private createModel(path: string, content: string) {
    const model = monaco.editor.createModel(content, languageOf(path), this.uri(path));
    model.updateOptions({ tabSize: settings.tabSize, insertSpaces: true });
    // Monaco picks the OS line ending for files without any; prefer LF like most web projects.
    if (!content.includes('\r\n')) model.setEOL(monaco.editor.EndOfLineSequence.LF);
    this.models.set(path, model);
    this.savedVersion.set(path, model.getAlternativeVersionId());
    const autosave = debounce(() => this.isDirty(path) && void this.save(path), 800);
    const scripty = /^(typescript|javascript)$/.test(model.getLanguageId());
    this.subs.set(path, model.onDidChangeContent(() => {
      this.emit('dirty', path);
      if (scripty) revalidateAll(800);
      if (settings.autoSave) autosave();
    }));
    return model;
  }

  private disposeModel(path: string) {
    this.models.get(path)?.dispose();
    this.subs.get(path)?.dispose();
    this.models.delete(path);
    this.subs.delete(path);
    this.savedVersion.delete(path);
  }

  model(path: string) {
    return this.models.get(path);
  }

  isDirty(path: string) {
    const m = this.models.get(path);
    return !!m && m.getAlternativeVersionId() !== this.savedVersion.get(path);
  }

  get dirtyFiles() {
    return [...this.models.keys()].filter((p) => this.isDirty(p));
  }

  // ---------- tabs ----------
  openFile(path: string) {
    if (!this.project || !(path in this.project.files)) return;
    if (!this.tabs.includes(path)) {
      const i = this.active ? this.tabs.indexOf(this.active) + 1 : this.tabs.length;
      this.tabs.splice(i, 0, path);
    }
    this.active = path;
    this.selected = path;
    this.emit('tabs');
    this.emit('active');
    this.emit('select');
  }

  closeTab(path: string) {
    const i = this.tabs.indexOf(path);
    if (i < 0) return;
    this.tabs.splice(i, 1);
    if (this.active === path) this.active = this.tabs[Math.min(i, this.tabs.length - 1)] ?? null;
    this.emit('tabs');
    this.emit('active');
  }

  moveTab(path: string, to: number) {
    const from = this.tabs.indexOf(path);
    if (from < 0) return;
    this.tabs.splice(from, 1);
    this.tabs.splice(to > from ? to - 1 : to, 0, path);
    this.emit('tabs');
  }

  select(path: string | null) {
    this.selected = path;
    this.emit('select');
  }

  // ---------- persistence ----------
  private persist = debounce(() => this.project && void saveProject(this.project), 300);

  private async disk<T>(fn: (root: FileSystemDirectoryHandle) => Promise<T>) {
    const root = this.project?.handle;
    if (!root) return;
    if (!(await ensurePermission(root))) throw new Error('Permission to write to the folder was denied.');
    return fn(root);
  }

  async save(path: string) {
    const m = this.models.get(path);
    if (!m || !this.project) return;
    const value = m.getValue();
    const previous = this.project.files[path];
    const id = this.project.id;
    void (async () => {
      if (previous !== undefined && previous !== value) await recordVersion(id, path, previous, this.project?.updatedAt);
      await recordVersion(id, path, value);
    })();
    this.project.files[path] = value;
    const version = m.getAlternativeVersionId();
    await this.disk((root) => writeDiskFile(root, path, value));
    this.savedVersion.set(path, version);
    this.persist();
    this.emit('dirty', path);
    this.emit('saved', path);
  }

  async saveAll() {
    for (const p of this.dirtyFiles) await this.save(p);
  }

  revert(path: string) {
    const m = this.models.get(path);
    if (!m || !this.project) return;
    m.setValue(this.project.files[path] ?? '');
    this.savedVersion.set(path, m.getAlternativeVersionId());
    this.emit('dirty', path);
  }

  exists(path: string) {
    return !!this.project && (path in this.project.files || this.project.folders.includes(path));
  }

  private addFolders(path: string, includeSelf: boolean) {
    const p = this.project!;
    for (const d of [...ancestors(path), ...(includeSelf ? [path] : [])]) {
      if (!p.folders.includes(d)) p.folders.push(d);
      this.expanded.add(d);
    }
  }

  async createFile(path: string, content = '', open = true) {
    if (!this.project) return;
    if (this.exists(path)) throw new Error(`"${path}" already exists.`);
    await this.disk((root) => writeDiskFile(root, path, content));
    this.project.files[path] = content;
    this.addFolders(path, false);
    if (!isImagePath(path)) this.createModel(path, content);
    this.persist();
    this.emit('tree');
    this.emit('saved', path);
    if (open) this.openFile(path);
  }

  async createFolder(path: string) {
    if (!this.project) return;
    if (this.exists(path)) throw new Error(`"${path}" already exists.`);
    await this.disk((root) => makeDiskDir(root, path));
    this.addFolders(path, true);
    this.persist();
    this.emit('tree');
  }

  isFolder(path: string) {
    return !!this.project?.folders.includes(path);
  }

  async rename(from: string, to: string) {
    const p = this.project;
    if (!p || from === to) return;
    if (this.exists(to)) throw new Error(`"${to}" already exists.`);
    const moves: [string, string][] = [];
    const prefix = from + '/';
    for (const f of Object.keys(p.files)) {
      if (f === from) moves.push([f, to]);
      else if (f.startsWith(prefix)) moves.push([f, to + f.slice(from.length)]);
    }
    const folder = this.isFolder(from);
    // write new copies first so a disk failure never loses data
    await this.disk(async (root) => {
      if (folder) await makeDiskDir(root, to);
      for (const [a, b] of moves) await writeDiskFile(root, b, this.models.get(a)?.getValue() ?? p.files[a]);
      await removeDiskEntry(root, from);
    });
    for (const [a, b] of moves) {
      const old = this.models.get(a);
      const dirty = this.isDirty(a);
      const value = old ? old.getValue() : p.files[a];
      p.files[b] = dirty ? p.files[a] : value;
      delete p.files[a];
      this.disposeModel(a);
      if (!isImagePath(b)) {
        const m = this.createModel(b, p.files[b]);
        if (dirty) m.setValue(value);
      }
      this.tabs = this.tabs.map((t) => (t === a ? b : t));
      if (this.active === a) this.active = b;
      if (this.selected === a) this.selected = b;
    }
    if (folder) {
      p.folders = p.folders.map((f) => (f === from ? to : f.startsWith(prefix) ? to + f.slice(from.length) : f));
      if (this.selected === from) this.selected = to;
    }
    this.addFolders(to, folder);
    void moveHistory(p.id, from, to);
    this.persist();
    this.emit('tree');
    this.emit('tabs');
    this.emit('active');
    this.emit('select');
  }

  async delete(path: string) {
    const p = this.project;
    if (!p) return;
    await this.disk((root) => removeDiskEntry(root, path));
    const prefix = path + '/';
    for (const f of Object.keys(p.files)) {
      if (f === path || f.startsWith(prefix)) {
        delete p.files[f];
        this.disposeModel(f);
        if (this.tabs.includes(f)) this.closeTab(f);
      }
    }
    p.folders = p.folders.filter((f) => f !== path && !f.startsWith(prefix));
    if (this.selected === path || this.selected?.startsWith(prefix)) this.selected = null;
    this.persist();
    this.emit('tree');
    this.emit('select');
  }

  /** Replace all files (used when reloading a folder from disk). */
  replaceFiles(files: Record<string, string>, folders: string[]) {
    const p = this.project;
    if (!p) return;
    for (const path of [...this.models.keys()]) {
      if (!(path in files)) {
        this.disposeModel(path);
        if (this.tabs.includes(path)) this.closeTab(path);
      }
    }
    for (const [path, content] of Object.entries(files)) {
      if (isImagePath(path)) continue;
      const m = this.models.get(path);
      if (!m) this.createModel(path, content);
      else if (!this.isDirty(path) && m.getValue() !== content) {
        m.setValue(content);
        this.savedVersion.set(path, m.getAlternativeVersionId());
      }
    }
    p.files = files;
    p.folders = folders;
    this.persist();
    this.emit('tree');
  }

  rootFolderOf(path: string | null) {
    if (!path) return '';
    return this.isFolder(path) ? path : dirname(path);
  }

  displayName(path: string) {
    return basename(path);
  }
}

export const ws = new Workspace();
