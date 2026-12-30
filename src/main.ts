import '@vscode/codicons/dist/codicon.css';
import './styles.css';
import './monaco';
import { ws } from './workspace';
import { settings } from './settings';
import { installKeybindings } from './commands';
import { renderStart } from './ui/start';
import { renderShell } from './ui/shell';
import { loadProject, type Project } from './fs';

const root = document.getElementById('app')!;
document.documentElement.dataset.theme = settings.theme;
installKeybindings();

let shell: ReturnType<typeof renderShell> | null = null;

function openProject(project: Project, openFiles: string[] = []) {
  shell?.dispose();
  shell = null;
  ws.open(project, openFiles);
  shell = renderShell(root, { onCloseProject: goHome, onOpen: (p, f) => openProject(p, f) });
  history.replaceState(null, '', `#/p/${project.id}`);
}

function goHome() {
  shell?.dispose();
  shell = null;
  ws.close();
  document.title = 'Nimbus Studio';
  history.replaceState(null, '', location.pathname);
  renderStart(root, openProject);
}

window.addEventListener('beforeunload', (e) => {
  if (ws.dirtyFiles.length) e.preventDefault();
});

// Re-open the last project when the page is reloaded on a project URL.
const m = /^#\/p\/([\w-]+)/.exec(location.hash);
if (m) {
  loadProject(m[1]).then((p) => (p && p.source === 'browser' ? openProject(p) : goHome()), goHome);
} else {
  goHome();
}
