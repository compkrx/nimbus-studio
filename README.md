# Nimbus Studio

A full IDE that runs entirely in the browser. There's no backend, nothing to install, and your code never leaves your machine.

It uses a familiar desktop-IDE layout (start window, menu bar, toolbar, Solution Explorer, Properties, Error List, Output), and every part of it works.

## Features

| | |
|---|---|
| **Editor** | Monaco (the engine behind VS Code): IntelliSense, go to definition, rename symbol, formatting, sticky scroll, bracket colors, minimap |
| **Languages** | Full language services for TypeScript, JavaScript, HTML, CSS/SCSS/Less and JSON, plus syntax highlighting for 80+ more |
| **Run (F5)** | Builds the project and runs it in a live preview. TypeScript is compiled on the fly, and ES modules and extensionless imports resolve, because a Service Worker serves the project like a real web server |
| **Console** | Captures `console.*`, uncaught errors and rejected promises from the running app. Includes a REPL that evaluates code inside the app |
| **Error List** | Live diagnostics from every open model, filterable by severity or file. Click a row to jump to the error |
| **Projects** | Five templates (Web App, TypeScript Web App, Console App, Canvas Playground, Empty). Projects autosave to IndexedDB and appear under Recent |
| **Local folders** | Open a folder from disk and edit it in place (File System Access API, Chromium browsers) |
| **Import / export** | Import a `.zip` (GitHub downloads work) or download any project as a `.zip` |
| **Solution Explorer** | Create, rename, delete, drag to move, drop files in from your OS, filter, keyboard navigation |
| **Productivity** | Command palette (`Ctrl+Shift+P`), Go to File (`Ctrl+P`), Go to Line (`Ctrl+G`), Find in Files (`Ctrl+Shift+F`), tab drag-reorder, resizable and persisted layout |
| **Preview** | Responsive device sizes (full, tablet, phone), open in a new tab, reload |
| **Settings** | Dark and light themes, font size, tab size, word wrap, minimap, auto save, format on save |

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static output in dist/
```

**Live demo:** https://compkrx.github.io/nimbus-studio/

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
| Close tab | `Alt+W` |
| Toggle bottom panel | `Ctrl+J` |
| Console | ``Ctrl+` `` |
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
  runner.ts        build pipeline: compile TS, write to Cache API, inject console bridge
  projects.ts      templates, open folder, zip import/export
  commands.ts      command registry + global keybindings
  ui/              start window, shell, explorer, panels, palette, dialogs
public/
  preview-sw.js    Service Worker that serves /preview/<project>/… from the Cache API
```

## License

MIT
