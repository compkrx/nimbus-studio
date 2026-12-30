import PythonWorker from './python.worker.ts?worker';

export interface PyHandlers {
  out: (level: string, text: string) => void;
  status: (text: string) => void;
}

let worker: Worker | null = null;
let busy = false;
let pending: ((r: { ok: boolean; ms: number }) => void) | null = null;
let handlers: PyHandlers | null = null;

function spawn() {
  worker = new PythonWorker();
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'out') handlers?.out(m.level, m.text);
    else if (m.type === 'status') handlers?.status(m.text);
    else if (m.type === 'done') { busy = false; pending?.({ ok: m.ok, ms: m.ms }); pending = null; }
  };
  worker.onerror = (e) => {
    handlers?.out('error', `Python worker failed: ${e.message || 'could not load Pyodide (check your connection)'}`);
    busy = false;
    pending?.({ ok: false, ms: 0 });
    pending = null;
    worker?.terminate();
    worker = null;
  };
}

export function runPython(files: Record<string, string>, entry: string, h: PyHandlers) {
  if (busy) stopPython();
  handlers = h;
  if (!worker) spawn();
  busy = true;
  return new Promise<{ ok: boolean; ms: number }>((resolve) => {
    pending = resolve;
    worker!.postMessage({ type: 'run', files, entry });
  });
}

/** Kill a running program. The next run starts a fresh interpreter (cached download, so it's quick). */
export function stopPython() {
  if (!worker) return false;
  const wasBusy = busy;
  worker.terminate();
  worker = null;
  busy = false;
  pending?.({ ok: false, ms: 0 });
  pending = null;
  return wasBusy;
}

export const pythonRunning = () => busy;
