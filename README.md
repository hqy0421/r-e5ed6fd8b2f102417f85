# VirtualResidency

A local long-document reader that measures the work of keeping a variable-height viewport resident. The bundled Estuary Survey Field Manual has 12 chapters, 240 reading blocks and a 90-row table. The second sample is a different edition of the same manual.

## Run on Windows

From this directory in PowerShell, with Node.js 22 or newer and an installed Chrome or Edge:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [the local reading desk](http://127.0.0.1:4176). Set `$env:PORT` before starting if that port is already used. All runtime inputs come from disk, local browser storage or the local loopback server. Dependency installation uses the versions and integrity records in the npm lockfile.

## Use the reader

- Open **Western Pools** in the outline, then use **Back** and **Forward**. The reader mounts cold readings, measures their border boxes, and confirms the destination before adding a history entry.
- Search for **Handover 4** in **Find**. Open its reading and expand the notes. Inspect the change in resident nodes or open **Inspect height estimates** to compare measured heights and the current scroll extent.
- Save a reading under **Marks**, reload the page, and restore it. Then open `app/samples/estuary-revised.json` in **Open manual** to see the edition check. Imported manuals use format 1, with a manual ID, edition and ordered chapters containing essay, table, record or procedure blocks. The samples show the required fields.
- Use **Run walk** to visit measured stations and **Save measurements** to export the interval samples, DOM counts, target boxes, and browser resource timing. A station outside the configured limits appears as over budget. A station without evidence stops the walk.
- Use **Record** in **Scroll trace** and scroll in both directions in the reading pane. Choose a checkpoint and select **Revisit** to restore that location. The trace records reading node counts, the mounted and evicted blocks, and the height reports seen as the scroll window moved.
- In the reading pane, select text from mounted readings and click **Copy selection**. Clipboard access is subject to browser permission.

The browser records elapsed time between animation callbacks and the time JavaScript spends reconciling or reading layout. The walk JSON includes those measures and local resource transfer timing. The Chromium test also queries browser layout and style totals through the DevTools Protocol.

## Build and tests

```powershell
npm.cmd test
npm.cmd run test:browser -- --evidence ../author/browser-evidence.json
```

`npm test` runs the Node tests, builds the app and launches the installed browser headlessly against a free loopback port. The browser test detects standard Chrome and Edge paths on Windows. To override the detected executable:

```powershell
$env:BROWSER_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm.cmd run test:browser
```

The production entry is `app/desk/index.html` with `app/desk/main.js`. The build writes `dist/desk/index.html` and a size and input manifest at `dist/build.json`. The browser suite exercises the built application through its normal controls.
