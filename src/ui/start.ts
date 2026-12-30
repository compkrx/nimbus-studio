import { h, icon, clear, timeAgo } from '../dom';
import { listProjects, loadProject, removeProject, renameProject, duplicateProject, type Project, type ProjectMeta } from '../fs';
import { TEMPLATES, fromTemplate, pickFolder, pickZip, scratchProject, cloneGitHub, parseGitHub } from '../projects';
import { confirm, toast, showPanel, prompt } from './dialog';
import { ensurePermission, readDirectory } from '../fs';

export type OpenFn = (project: Project, openFiles?: string[]) => void;

export function renderStart(root: HTMLElement, onOpen: OpenFn) {
  clear(root);
  const view = h('div', { class: 'start' });
  root.append(view);
  home();

  function home() {
    clear(view);
    const search = h('input', { class: 'input search', placeholder: 'Search recent projects', spellcheck: 'false' });
    const list = h('div', { class: 'recent-list', role: 'list' });
    let metas: ProjectMeta[] = [];

    const draw = () => {
      clear(list);
      const q = search.value.toLowerCase();
      const shown = metas.filter((m) => m.name.toLowerCase().includes(q));
      if (!shown.length) {
        list.append(h('div', { class: 'empty' }, icon('history'),
          h('p', {}, metas.length ? 'No projects match your search.' : 'Projects you open will show up here.')));
        return;
      }
      for (const m of shown) {
        const row = h('div', { class: 'recent', role: 'listitem', tabindex: 0 },
          icon(m.source === 'disk' ? 'folder' : 'cloud', 'recent-icon'),
          h('div', { class: 'recent-text' },
            h('div', { class: 'recent-name' }, m.name),
            h('div', { class: 'recent-meta' }, `${m.source === 'disk' ? 'Local folder' : 'Stored in browser'} · ${timeAgo(m.updatedAt)}`)),
          h('button', { class: 'icon-btn', title: 'Rename', onclick: async (e: Event) => {
            e.stopPropagation();
            const v = await prompt('Rename project', { value: m.name, ok: 'Rename', validate: (x) => (x ? null : 'A name is required.') });
            if (v) { await renameProject(m.id, v); metas = await listProjects(); draw(); }
          } }, icon('edit')),
          h('button', { class: 'icon-btn', title: 'Duplicate (makes a browser copy)', onclick: async (e: Event) => {
            e.stopPropagation();
            const c = await duplicateProject(m.id);
            if (c) { toast(`Created "${c.name}".`, 'ok'); metas = await listProjects(); draw(); }
          } }, icon('files')),
          h('button', { class: 'icon-btn', title: 'Remove from list', onclick: async (e: Event) => {
            e.stopPropagation();
            const msg = m.source === 'disk'
              ? `Remove "${m.name}" from recent projects? Files on disk are not touched.`
              : `Delete "${m.name}"? It is stored only in this browser, so this cannot be undone. Download it as a .zip first if you want to keep it.`;
            const ok = await confirm(m.source === 'disk' ? 'Remove project' : 'Delete project', msg, [m.source === 'disk' ? 'Remove' : 'Delete', 'Cancel'], true);
            if (ok === 'Remove' || ok === 'Delete') { await removeProject(m.id); metas = await listProjects(); draw(); }
          } }, icon('close')));
        const open = () => openRecent(m);
        row.addEventListener('click', open);
        row.addEventListener('keydown', (e) => e.key === 'Enter' && open());
        list.append(row);
      }
    };
    search.addEventListener('input', draw);
    void listProjects().then((m) => { metas = m; draw(); });

    view.append(
      h('header', { class: 'start-head' },
        h('div', { class: 'brand' }, logo(), h('h1', {}, 'Nimbus Studio')),
        h('p', { class: 'muted' }, 'A complete IDE that runs entirely in your browser. Nothing to install, nothing uploaded.')),
      h('div', { class: 'start-body' },
        h('section', { class: 'start-recent' }, h('h2', {}, 'Open recent'), search, list),
        h('section', { class: 'start-actions' },
          h('h2', {}, 'Get started'),
          action('add', 'Create a new project', 'Pick a template and start coding', templates),
          action('folder-opened', 'Open a local folder', 'Edit files on your computer directly', openFolder),
          action('github', 'Clone from GitHub', 'Open any public repository or folder', () => openGitHubDialog(onOpen)),
          action('file-zip', 'Import a .zip', 'Open an archive from your computer', importZip),
          h('button', { class: 'link-btn', onclick: () => onOpen(scratchProject(), ['scratch.js']) }, 'Continue without a project', icon('arrow-right')),
        ),
      ),
    );
    requestAnimationFrame(() => search.focus());
  }

  async function openRecent(m: ProjectMeta) {
    const p = await loadProject(m.id);
    if (!p) { toast('That project could not be found.', 'error'); return; }
    if (p.source === 'disk' && p.handle) {
      try {
        if (await ensurePermission(p.handle)) {
          const { files, folders } = await readDirectory(p.handle);
          p.files = files;
          p.folders = folders;
        } else {
          toast('No permission to read the folder; showing the last saved copy.', 'error');
        }
      } catch {
        toast('The folder could not be read; showing the last saved copy.', 'error');
      }
    }
    onOpen(p);
  }

  async function openFolder() {
    try {
      const r = await pickFolder();
      if (r) {
        if (r.skipped) toast(`Skipped ${r.skipped} binary, large, or dependency item(s).`);
        onOpen(r.project);
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function importZip() {
    try {
      const r = await pickZip();
      if (r) {
        if (r.skipped) toast(`Skipped ${r.skipped} binary file(s).`);
        onOpen(r.project);
      }
    } catch (e) {
      toast('Could not read that archive: ' + (e as Error).message, 'error');
    }
  }

  function templates() {
    clear(view);
    let chosen = TEMPLATES[0];
    const name = h('input', { class: 'input', value: 'MyProject', spellcheck: 'false' });
    const filter = h('input', { class: 'input search', placeholder: 'Search templates', spellcheck: 'false' });
    const grid = h('div', { class: 'template-list', role: 'listbox' });
    const create = h('button', { class: 'btn primary' }, 'Create');
    const draw = () => {
      clear(grid);
      const q = filter.value.toLowerCase();
      for (const t of TEMPLATES) {
        if (q && !(t.name + t.tags.join(' ') + t.description).toLowerCase().includes(q)) continue;
        const card = h('div', { class: `template ${t === chosen ? 'selected' : ''}`, role: 'option', tabindex: 0, 'aria-selected': String(t === chosen) },
          icon(t.icon, 'template-icon'),
          h('div', {},
            h('div', { class: 'template-name' }, t.name),
            h('div', { class: 'muted' }, t.description),
            h('div', { class: 'tags' }, t.tags.map((tag) => h('span', { class: 'tag' }, tag)))));
        card.addEventListener('click', () => { chosen = t; draw(); });
        card.addEventListener('dblclick', submit);
        card.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); if (e.key === ' ') { chosen = t; draw(); } });
        grid.append(card);
      }
    };
    function submit() {
      const n = name.value.trim();
      if (!n) { name.focus(); return; }
      onOpen(fromTemplate(chosen, n), chosen.open);
    }
    create.addEventListener('click', submit);
    name.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    filter.addEventListener('input', draw);
    draw();
    view.append(
      h('header', { class: 'start-head' },
        h('button', { class: 'link-btn back', onclick: home }, icon('arrow-left'), 'Back'),
        h('h1', {}, 'Create a new project')),
      h('div', { class: 'start-body' },
        h('section', { class: 'start-recent' }, filter, grid),
        h('section', { class: 'start-actions' },
          h('h2', {}, 'Configure'),
          h('label', { class: 'field' }, h('span', {}, 'Project name'), name),
          h('p', { class: 'muted small' }, 'Projects are saved in this browser automatically. Use File → Download as .zip to take them elsewhere.'),
          h('div', { class: 'dialog-actions' }, h('button', { class: 'btn', onclick: home }, 'Cancel'), create))),
    );
    requestAnimationFrame(() => name.select());
  }
}

/** Dialog that clones a public GitHub repo with progress; shared by the start window and the IDE. */
export function openGitHubDialog(onOpen: OpenFn) {
  const input = h('input', { class: 'input', placeholder: 'owner/repo or https://github.com/owner/repo/tree/main/folder', spellcheck: 'false' });
  const status = h('div', { class: 'muted small clone-status' }, 'Public repositories only. Up to 600 text and image files; node_modules and build folders are skipped.');
  const bar = h('div', { class: 'progress', hidden: true }, h('div', { class: 'progress-fill' }));
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Clone');
  const examples = h('div', { class: 'tags' }, ['mdn/beginner-html-site-styled', 'mdn/beginner-html-site-scripted'].map((ex) =>
    h('button', { class: 'tag link', type: 'button', onclick: () => { input.value = ex; input.focus(); } }, ex)));
  let ctrl: AbortController | null = null;
  const form = h('form', { class: 'clone' }, input, examples, bar, status, h('div', { class: 'dialog-actions' }, go));
  const dispose = showPanel('Clone from GitHub', form);
  const origDispose = dispose;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!parseGitHub(input.value)) { status.textContent = 'Enter a repository like "owner/repo" or a github.com URL.'; status.classList.add('dialog-error'); return; }
    status.classList.remove('dialog-error');
    go.disabled = true; input.disabled = true; bar.hidden = false;
    ctrl = new AbortController();
    try {
      const r = await cloneGitHub(input.value, (p) => {
        status.textContent = p.total ? `${p.done} / ${p.total}  ${p.message}` : p.message;
        (bar.firstChild as HTMLElement).style.width = p.total ? `${(p.done / p.total) * 100}%` : '8%';
      }, ctrl.signal);
      origDispose();
      if (r.skipped) toast(`Skipped ${r.skipped} binary, oversized or extra file(s).`);
      if (r.truncated) toast('This repository is very large; GitHub returned a partial file list.', 'error');
      onOpen(r.project, ['README.md', 'index.html', 'main.py', 'src/main.ts', 'src/index.js'].filter((f) => f in r.project.files).slice(0, 1));
    } catch (err) {
      status.textContent = (err as Error).name === 'AbortError' ? 'Cancelled.' : (err as Error).message;
      status.classList.add('dialog-error');
      go.disabled = false; input.disabled = false; bar.hidden = true;
    }
  });
  requestAnimationFrame(() => input.focus());
}

function action(ic: string, title: string, sub: string, run: () => void) {
  return h('button', { class: 'start-action', onclick: run },
    icon(ic, 'start-action-icon'),
    h('span', {}, h('span', { class: 'start-action-title' }, title), h('span', { class: 'start-action-sub' }, sub)));
}

export function logo() {
  const span = h('span', { class: 'logo', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 32 32" width="28" height="28"><rect width="32" height="32" rx="7" fill="var(--accent)"/><path d="M9 22V10l7 7 7-7v12" stroke="white" stroke-width="3" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  return span;
}
