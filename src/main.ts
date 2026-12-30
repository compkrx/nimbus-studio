import '@vscode/codicons/dist/codicon.css';
import './styles.css';
import { settings } from './settings';
import { renderStart } from './ui/start';
import { loadProject, saveProject, type Project } from './fs';
import { h } from './dom';
import { toast } from './ui/dialog';
import { readShareLink } from './share';

const root = document.getElementById('app')!;
document.documentElement.dataset.theme = settings.theme;

type Workbench = typeof import('./workbench');
let workbench: Workbench | null = null;
const loadWorkbench = () => import('./workbench').then((m) => (workbench = m));

async function openProject(project: Project, openFiles: string[] = []) {
  if (!workbench) {
    root.replaceChildren(h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('span', {}, `Opening ${project.name}…`)));
    try {
      await loadWorkbench();
    } catch {
      toast('The editor failed to load. Check your connection and try again.', 'error');
      goHome();
      return;
    }
  }
  workbench!.openWorkbench(root, project, openFiles, { onCloseProject: goHome, onOpen: (p, f) => void openProject(p, f) });
  history.replaceState(null, '', `#/p/${project.id}`);
}

function goHome() {
  workbench?.closeWorkbench();
  document.title = 'Nimbus Studio';
  history.replaceState(null, '', location.pathname + location.search);
  renderStart(root, (p, f) => void openProject(p, f));
  // Warm the editor chunk while the user decides what to open.
  (window.requestIdleCallback ?? setTimeout)(() => void loadWorkbench().catch(() => {}));
}

window.addEventListener('beforeunload', (e) => {
  if (workbench?.hasUnsavedChanges()) e.preventDefault();
});

async function boot() {
  const shared = await readShareLink(location.hash).catch(() => null);
  if (shared === 'invalid') {
    toast('That share link is damaged or incomplete.', 'error');
  } else if (shared) {
    await saveProject(shared.project);
    toast(`Imported "${shared.project.name}" from a share link.`, 'ok');
    return openProject(shared.project, shared.open);
  }
  const m = /^#\/p\/([\w-]+)/.exec(location.hash);
  const p = m ? await loadProject(m[1]).catch(() => undefined) : undefined;
  if (p && p.source === 'browser') return openProject(p);
  goHome();
}
void boot();
