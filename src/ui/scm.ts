import { h, icon, clear, timeAgo, debounce } from '../dom';
import { ws } from '../workspace';
import { loadRepo, head, commit, diffAgainst, commitContents, type Change, type Commit } from '../vcs';
import { confirm, toast } from './dialog';
import { fileIcon, basename, dirname, isImagePath } from '../fs';

export interface ScmHooks {
  openDiff: (path: string, original: string, label: string, actions?: { label: string; icon: string; run: () => void }[]) => void;
  onCount: (n: number) => void;
}

/** Current contents of every file, including unsaved editor changes. */
function workingFiles() {
  const out: Record<string, string> = {};
  for (const f of ws.files) out[f] = ws.model(f)?.getValue() ?? ws.project!.files[f];
  return out;
}

export function createScm(hooks: ScmHooks) {
  const message = h('textarea', { class: 'input scm-message', placeholder: 'Message (Ctrl+Enter to commit)', rows: 2 });
  const commitBtn = h('button', { class: 'btn primary scm-commit' }, icon('check'), ' Commit');
  const changesEl = h('div', { class: 'scm-list' });
  const historyEl = h('div', { class: 'scm-list' });
  const changesHead = h('div', { class: 'scm-section' });
  const historyHead = h('div', { class: 'scm-section' }, 'History');
  const el = h('div', { class: 'pane-body scm' },
    h('div', { class: 'scm-compose' }, message, commitBtn),
    changesHead, changesEl, historyHead, historyEl);

  let changes: Change[] = [];
  let headCommit: Commit | null = null;

  async function refresh() {
    const p = ws.project;
    if (!p) return;
    headCommit = await head(p.id);
    changes = await diffAgainst(headCommit, workingFiles());
    hooks.onCount(changes.length);
    draw();
  }
  const refreshSoon = debounce(() => void refresh(), 400);

  async function draw() {
    const p = ws.project;
    if (!p) return;
    clear(changesEl);
    changesHead.replaceChildren(`Changes`, h('span', { class: 'badge' }, String(changes.length)),
      changes.length ? h('button', { class: 'icon-btn', title: 'Discard all changes', onclick: discardAll }, icon('discard')) : '');
    if (!changes.length) changesEl.append(h('div', { class: 'muted scm-empty' }, headCommit ? 'No changes since the last commit.' : 'Nothing committed yet.'));
    for (const c of changes) {
      const [ic, color] = fileIcon(c.path);
      changesEl.append(h('div', { class: 'scm-row', title: c.path, onclick: () => showChange(c) },
        icon(ic, color), h('span', { class: 'scm-name' }, basename(c.path)), h('span', { class: 'muted scm-dir' }, dirname(c.path)),
        h('button', { class: 'icon-btn', title: 'Discard changes', onclick: (e: Event) => { e.stopPropagation(); void discard(c); } }, icon('discard')),
        h('span', { class: `scm-status s-${c.status}`, title: { A: 'Added', M: 'Modified', D: 'Deleted' }[c.status] }, c.status)));
    }
    commitBtn.disabled = !changes.length;
    clear(historyEl);
    const repo = await loadRepo(p.id);
    if (!repo.commits.length) historyEl.append(h('div', { class: 'muted scm-empty' }, 'Commits you make appear here. They are stored in this browser.'));
    [...repo.commits].reverse().forEach((c, i) => {
      historyEl.append(h('div', { class: 'scm-commit-row', title: `${c.id} · ${new Date(c.ts).toLocaleString()}` },
        icon(i === 0 ? 'git-commit' : 'circle-small', i === 0 ? 'c-accent' : ''),
        h('div', { class: 'scm-commit-text' }, h('div', { class: 'scm-commit-msg' }, c.message), h('div', { class: 'muted small' }, `${timeAgo(c.ts)} · ${c.id.slice(0, 7)}`)),
        h('button', { class: 'icon-btn', title: 'Compare working files with this commit', onclick: () => compareWith(c) }, icon('diff')),
        h('button', { class: 'icon-btn', title: 'Check out this commit (restore all files)', onclick: () => checkout(c) }, icon('history'))));
    });
  }

  async function doCommit() {
    const p = ws.project;
    if (!p || !changes.length) return;
    const msg = message.value.trim() || `Update ${changes.length} file${changes.length === 1 ? '' : 's'}`;
    await ws.saveAll();
    await commit(p.id, msg, workingFiles());
    message.value = '';
    toast(`Committed: ${msg}`, 'ok');
    await refresh();
  }
  commitBtn.addEventListener('click', () => void doCommit());
  message.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void doCommit(); } });

  async function baseText(path: string) {
    if (!headCommit || !(path in headCommit.files)) return '';
    return (await commitContents(headCommit))[path] ?? '';
  }

  async function showChange(c: Change) {
    if (c.status === 'D') {
      const ok = await confirm('Restore deleted file?', `"${c.path}" was deleted since the last commit. Restore it?`, ['Restore', 'Cancel']);
      if (ok === 'Restore') { await ws.createFile(c.path, await baseText(c.path)); await refresh(); }
      return;
    }
    if (isImagePath(c.path)) { ws.openFile(c.path); return; }
    hooks.openDiff(c.path, await baseText(c.path), c.status === 'A' ? 'Not in last commit' : `HEAD ${headCommit?.id.slice(0, 7)}`, [
      { label: 'Discard', icon: 'discard', run: () => void discard(c) },
    ]);
  }

  async function discard(c: Change, ask = true) {
    if (ask) {
      const what = c.status === 'A' ? `delete the new file "${c.path}"` : `discard your changes to "${c.path}"`;
      if ((await confirm('Discard changes?', `This will ${what}. It cannot be undone from here (Local History still has saved versions).`, ['Discard', 'Cancel'], true)) !== 'Discard') return;
    }
    if (c.status === 'A') await ws.delete(c.path);
    else if (c.status === 'D') await ws.createFile(c.path, await baseText(c.path), false);
    else {
      const m = ws.model(c.path);
      const text = await baseText(c.path);
      if (m) { m.setValue(text); await ws.save(c.path); }
    }
    await refresh();
  }

  async function discardAll() {
    if ((await confirm('Discard all changes?', `Revert ${changes.length} file(s) to the last commit${headCommit ? '' : ' (nothing is committed, so every file would be deleted)'}?`, ['Discard All', 'Cancel'], true)) !== 'Discard All') return;
    for (const c of [...changes]) await discard(c, false);
  }

  async function compareWith(c: Commit) {
    const contents = await commitContents(c);
    const diff = await diffAgainst(c, workingFiles());
    const first = diff.find((d) => d.status !== 'D' && !isImagePath(d.path));
    if (!diff.length) { toast('Your files match this commit.'); return; }
    if (first) hooks.openDiff(first.path, contents[first.path] ?? '', `${c.id.slice(0, 7)} "${c.message}"`);
    toast(`${diff.length} file(s) differ from ${c.id.slice(0, 7)}: ${diff.slice(0, 4).map((d) => `${d.status} ${d.path}`).join(', ')}${diff.length > 4 ? '…' : ''}`);
  }

  async function checkout(c: Commit) {
    const unsaved = changes.length ? ` You have ${changes.length} uncommitted change(s); commit first if you want to keep them.` : '';
    if ((await confirm(`Check out ${c.id.slice(0, 7)}?`, `Restore every file to "${c.message}" (${new Date(c.ts).toLocaleString()}).${unsaved}`, ['Check Out', 'Cancel'], !!changes.length)) !== 'Check Out') return;
    const target = await commitContents(c);
    for (const f of ws.files) if (!(f in target)) await ws.delete(f);
    for (const [path, text] of Object.entries(target)) {
      const m = ws.model(path);
      if (m) { if (m.getValue() !== text) { m.setValue(text); await ws.save(path); } }
      else if (!(path in (ws.project?.files ?? {}))) await ws.createFile(path, text, false);
      else if (ws.project!.files[path] !== text) { await ws.delete(path); await ws.createFile(path, text, false); } // model-less (images): rewrite through the workspace so it's persisted
    }
    toast(`Checked out ${c.id.slice(0, 7)}.`, 'ok');
    await refresh();
  }

  for (const ev of ['tree', 'saved', 'project'] as const) ws.on(ev, refreshSoon);
  ws.on('dirty', refreshSoon);
  void refresh();
  return { el, refresh, focus: () => message.focus() };
}
