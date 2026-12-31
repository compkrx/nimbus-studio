# Nimbus Studio

A full IDE that runs entirely in the browser. There's no backend, nothing to install, and your code never leaves your machine.

It uses a familiar desktop-IDE layout (start window, menu bar, toolbar, Explorer, Properties, Error List, Output), and every part of it works.

## Features

| | |
|---|---|
| **Familiar workbench** | Activity bar, side bar views (Explorer, Search, Source Control, Outline, Run and Debug, Extensions), editor tabs, a bottom panel and a status bar, with the same shortcuts as desktop editors (`Ctrl+B`, `Ctrl+Shift+E/F/G/D/X`, `Ctrl+K Ctrl+T`) |
| **Search & replace across files** | Match case, whole word and regex (with `$1` groups), include/exclude globs, a live preview of each replacement, and undoable replace one/file/all |
| **Outline** | Symbol tree for the open file: TypeScript/JavaScript via the language service, plus Python, Markdown, CSS and HTML |
| **8 color themes** | Nimbus Dark/Light, Modern Dark/Light, Monokai Classic, Solarized Dark, Arctic Frost and High Contrast, each restyling the whole UI. Preview live with the arrow keys |
| **Extensions view** | Switch editor features on or off: sticky scroll, bracket pair colors, inlay hints, auto rename tag, ligatures, smooth caret, live reload, auto save, format on save and more |
| **Editor** | Monaco (the engine behind VS Code): IntelliSense, go to definition, rename symbol, formatting, sticky scroll, bracket colors, minimap |
| **Languages** | Full language services for TypeScript, JavaScript, HTML, CSS/SCSS/Less and JSON, plus syntax highlighting for 80+ more |
| **Run (F5)** | Builds the project and runs it in a live preview. TypeScript is compiled on the fly, and ES modules and extensionless imports resolve, because a Service Worker serves the project like a real web server |
| **Source Control** | `Ctrl+Shift+G`: commit the whole project with a message, see Added/Modified/Deleted files, diff against the last commit, discard changes, compare with or check out any earlier commit. Stored in your browser |
| **Local history** | Every save keeps a snapshot (40 per file). Compare any version in a side-by-side diff and restore it, with undo. **Compare with Saved** shows your unsaved changes |
| **Emmet** | `ul>li.item*3` + Tab in HTML; CSS abbreviations too |
| **npm packages, no install** | `import confetti from 'canvas-confetti'` just works: bare imports are mapped to esm.sh automatically, and the editor stops reporting missing modules |
| **Live reload** | The running preview rebuilds whenever you save. Turn on auto save for instant feedback |
| **Share links** | Copy a link that contains the whole project, compressed into the URL hash. Nothing is uploaded, and recipients get their own copy. Code from a link asks for permission before it first runs |
| **Markdown preview** | Live, sandboxed rendering of `.md` files (`Ctrl+Alt+V`) |
| **Python** | Real CPython 3.13 via Pyodide (WebAssembly) in a Web Worker. Multi-file imports, auto-install of packages like numpy, clean tracebacks with clickable file/line links, and Stop to kill runaway programs |
| **Terminal** | A shell over your project: `ls`, `cd`, `tree`, `cat`, `grep`, `find`, `mkdir`, `mv`, `cp`, `rm`, `echo > file`, `run`, `python file.py`, tab completion and history |
| **Console** | Captures `console.*`, uncaught errors and rejected promises from the running app. Includes a REPL that evaluates code inside the app |
| **Error List** | Live diagnostics across files (renaming an export updates errors in the files that import it), filterable by severity or file. Click a row to jump to the error |
| **Projects** | Ten templates (Python Script, Web App, TypeScript Web App, React App (TSX), Vue App, Tailwind Landing Page, Three.js 3D Scene, Console App, Canvas Playground, Empty). Projects autosave to IndexedDB and appear under Recent, where you can rename or duplicate them |
| **Local folders** | Open a folder from disk and edit it in place (File System Access API, Chromium browsers) |
| **Clone from GitHub** | Paste `owner/repo` or any github.com URL, including a subfolder (`/tree/main/docs`), to open a public repository with images included |
| **Images** | PNG, JPEG, GIF, WebP, AVIF and ICO files are stored, previewed with zoom, served to your app, and round-trip through zip and local folders |
| **Import / export** | Import a `.zip` or download any project as a `.zip` |
| **Explorer** | Create, rename, duplicate, delete, drag to move, upload or drop files from your OS, download a file, filter, keyboard navigation |
| **Productivity** | Command palette (`Ctrl+Shift+P`), Go to File (`Ctrl+P`), Go to Line (`Ctrl+G`), Find in Files (`Ctrl+Shift+F`), tab drag-reorder, resizable and persisted layout |
| **Split editor** | `Ctrl+\` or a tab's **Open to the Side** shows a second live view of any file; edits sync instantly |
| **Zen mode** | `Shift+Alt+Z`: full-screen editor with no chrome |
| **Mobile** | On phones the Explorer becomes a drawer, the preview goes full screen, and a menu button opens every command |
| **Preview** | Responsive device sizes (full, tablet, phone), open in a new tab, reload |
| **Fast start, offline** | The start window loads ~40 KB gzipped; the editor (~1 MB) is fetched in the background. After the first visit the app works offline, and it's installable as an app |
| **Settings** | Dark and light themes, font size, tab size, word wrap, minimap, auto save, format on save |

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static output in dist/
```

**Live demo:** https://upwrapss.github.io/nimbus-studio/

The build is fully static, so you can host `dist/` anywhere that serves over HTTPS (Service Workers need a secure context; `localhost` also works). If a browser blocks Service Workers, the preview falls back to blob URLs: imports, scripts and stylesheets still work, but `fetch()` of project files and links between pages don't. The included GitHub Actions workflow deploys to GitHub Pages on every push to `main`. To use it, enable Pages with "GitHub Actions" as the source.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Command palette | `Ctrl+Shift+P` / `F1` |
| Go to file | `Ctrl+P` |
| Save / Save all | `Ctrl+S` / `Ctrl+Shift+S` |
| Run / Run in new tab / Stop | `F5` / `Ctrl+F5` / `Shift+F5` |
| Find in files | `Ctrl+Shift+F` |
| New file | `Alt+N` |
| Close tab / reopen closed tab | `Alt+W` / `Alt+Shift+T` |
| Next / previous tab, tab N | `Alt+]` / `Alt+[`, `Alt+1`…`Alt+9` |
| Split editor | `Ctrl+\` |
| Zen mode | `Shift+Alt+Z` |
| Toggle bottom panel | `Ctrl+J` |
| Terminal | ``Ctrl+` `` |
| Console | `Ctrl+Shift+Y` |
| Properties | `F4` |
| Options | `Ctrl+,` |

Browsers reserve `Ctrl+N`, `Ctrl+W` and `Ctrl+T`, so Nimbus uses `Alt+N` and `Alt+W` instead.

## Architecture

```
src/
  main.ts          boot, routing between the start window and the workbench
  monaco.ts        Monaco workers, TS compiler options, themes, transpile()
  workspace.ts     project state: models, tabs, dirty tracking, save/rename/delete (browser + disk)
  fs.ts            IndexedDB persistence, path helpers, File System Access helpers
  runner.ts        build pipeline: compile TS, serve via Cache API + Service Worker (or blob URLs), inject console bridge
  share.ts         project ⇄ compressed URL hash
  workbench.ts     lazily loaded entry for the editor (Monaco + shell)
  projects.ts      templates, open folder, zip import/export
  commands.ts      command registry + global keybindings
  ui/              start window, shell, explorer, panels, palette, dialogs
public/
  preview-sw.js    Service Worker that serves /preview/<project>/… from the Cache API
```

## License

MIT
