// Everything heavy (Monaco, language workers, the shell) lives behind this module,
// so the start window loads fast and the editor is fetched on demand.
import './monaco';
import { ws } from './workspace';
import { installKeybindings } from './commands';
import { renderShell } from './ui/shell';
import type { Project } from './fs';
import type { OpenFn } from './ui/start';

installKeybindings();
let shell: ReturnType<typeof renderShell> | null = null;

export function openWorkbench(root: HTMLElement, project: Project, openFiles: string[], hooks: { onCloseProject: () => void; onOpen: OpenFn }) {
  shell?.dispose();
  shell = null;
  ws.open(project, openFiles);
  shell = renderShell(root, hooks);
}

export function closeWorkbench() {
  shell?.dispose();
  shell = null;
  ws.close();
}

export const hasUnsavedChanges = () => ws.dirtyFiles.length > 0;
