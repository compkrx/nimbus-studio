// Runs Python with Pyodide (CPython compiled to WebAssembly) off the main thread.
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';
const ROOT = '/home/pyodide/project';

let pyodide: any = null;
const post = (msg: any) => (self as any).postMessage(msg);

async function ensure() {
  if (pyodide) return pyodide;
  post({ type: 'status', text: 'Downloading Python (first run only)…' });
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs');
  pyodide = await loadPyodide({ indexURL: PYODIDE });
  pyodide.setStdout({ batched: (text: string) => post({ type: 'out', level: 'log', text }) });
  pyodide.setStderr({ batched: (text: string) => post({ type: 'out', level: 'error', text }) });
  pyodide.setStdin({ error: true });
  return pyodide;
}

function writeTree(py: any, files: Record<string, string>) {
  const FS = py.FS;
  const rm = (dir: string) => {
    if (!FS.analyzePath(dir).exists) return;
    for (const name of FS.readdir(dir)) {
      if (name === '.' || name === '..') continue;
      const p = `${dir}/${name}`;
      if (FS.isDir(FS.stat(p).mode)) { rm(p); FS.rmdir(p); } else FS.unlink(p);
    }
  };
  rm(ROOT);
  FS.mkdirTree(ROOT);
  for (const [path, content] of Object.entries(files)) {
    const full = `${ROOT}/${path}`;
    FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    FS.writeFile(full, content);
  }
}

self.onmessage = async (e: MessageEvent) => {
  const { type, files, entry } = e.data;
  if (type !== 'run') return;
  const started = performance.now();
  try {
    const py = await ensure();
    writeTree(py, files);
    const code = files[entry] ?? '';
    post({ type: 'status', text: 'Installing imported packages…' });
    try {
      await py.loadPackagesFromImports(Object.entries(files).filter(([p]) => p.endsWith('.py')).map(([, c]) => c).join('\n'), {
        messageCallback: (m: string) => /Loading|Loaded/.test(m) && post({ type: 'out', level: 'system', text: m }),
      });
    } catch (err) {
      post({ type: 'out', level: 'warn', text: `Some imports could not be installed: ${err}` });
    }
    post({ type: 'status', text: `Running ${entry}…` });
    py.globals.set('__nimbus_entry', `${ROOT}/${entry}`);
    py.globals.set('__nimbus_root', ROOT);
    const error = await py.runPythonAsync(`
import os, sys, runpy, traceback
os.chdir(__nimbus_root)
if __nimbus_root not in sys.path: sys.path.insert(0, __nimbus_root)
for _name, _mod in list(sys.modules.items()):
    if (getattr(_mod, '__file__', None) or '').startswith(__nimbus_root):
        del sys.modules[_name]
sys.argv = [__nimbus_entry]
__nimbus_error = None
try:
    runpy.run_path(__nimbus_entry, run_name='__main__')
except SystemExit as _e:
    if _e.code not in (None, 0):
        __nimbus_error = f"Process exited with code {_e.code}"
except BaseException as _e:
    _frames = [f for f in traceback.extract_tb(_e.__traceback__) if f.filename.startswith(__nimbus_root)]
    _text = ''.join((['Traceback (most recent call last):\\n'] if _frames else []) + traceback.format_list(_frames) + traceback.format_exception_only(type(_e), _e))
    __nimbus_error = _text.replace(__nimbus_root + '/', '').rstrip()
finally:
    sys.stdout.flush(); sys.stderr.flush()
__nimbus_error
`);
    if (error) {
      post({ type: 'out', level: 'error', text: String(error) });
      post({ type: 'done', ok: false, ms: Math.round(performance.now() - started) });
      return;
    }
    void code;
    post({ type: 'done', ok: true, ms: Math.round(performance.now() - started) });
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    // Trim Pyodide's internal frames from the traceback.
    const clean = msg.split('\n').filter((l) => !/_pyodide|pyodide\/|File "<exec>"|runpy\.py/.test(l)).join('\n');
    post({ type: 'out', level: 'error', text: clean.replace(/\/home\/pyodide\/project\//g, '') });
    post({ type: 'done', ok: false, ms: Math.round(performance.now() - started) });
  }
};
