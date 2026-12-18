# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Python, Go and Rust projects**, found and run with no setup through the tool each already
  uses: Django (`manage.py runserver`), FastAPI (`uvicorn`) and Flask through `uv run`,
  `poetry run`, the project's `.venv` or the system Python; `go run .` and one task per
  `cmd/<name>`; `cargo run` and one task per binary. Each has test and build tasks and an
  install (`uv sync`, `poetry install`, `pip install -r requirements.txt`, `go mod download`,
  `cargo fetch`). A folder with several kinds shows all their tasks.
- **Your own commands** for anything else (`make dev`, `air`, `deno task dev`): in a project's
  settings, with `lochub project --set commands.dev="air -c .air.toml"`, or in `config.json`.
  Agents can run them but not add them.
- **Docker Compose:** a project's services are tasks of their own (`docker compose up <service>`),
  with their output, crash card and restart; stopping one also stops its container. Ports a
  service publishes belong to its project. Services are read through `docker compose config`;
  without Docker the project says so.
- **Start All:** one button (and `A` in the terminal UI, `start_project` in MCP) starts a
  project's stack in order, each step once the one before is ready (its port is seen, its output
  prints an address, it ends with code 0, or it still runs after 10 s), and says which step
  failed. The order is the Compose services (dependencies first) and then the main task, or the
  one set in the project's settings ("Start together"). Stop All stops them in reverse.
- **Monorepos:** the packages of npm, yarn, bun and pnpm workspaces, Go workspaces (`go.work`)
  and Cargo workspaces are suggested as projects of their own when they have something to start.

- **Open the error in the editor:** a `file:line` (or tsc's `file(line,col)`) in a script's output
  is a link that opens that line in VS Code, Cursor or Windsurf; only files of the project open.
- **"Agents can only look"** (Settings): coding agents can list ports, projects, logs and
  failures through MCP, but every tool that starts, stops or frees something refuses.

- **MCP:** `run_script` waits until the task is ready and returns its address, port and first
  output (or why it did not start, with the output), so an agent rarely needs `get_logs` after;
  `restart_script`; `get_logs` can keep only the lines that contain some text.

### Changed

- **Terminal UI, the same product as the panel:** the logo, the version and every project as a
  tab on top; the panel's seven pages in its order and with its names (Overview, Projects, Ports,
  Network, Shares, Updates, Settings); its blue for focus and selection; and an Overview and an
  Updates page like the panel's. Output opens from Projects (`l`) instead of a tab of its own.
- Any folder can be added as a project; one with no known project file runs the commands you
  add to it.
- `lochub run` and `list_projects` (MCP) know every kind of project; `list_projects` also gives
  each project's kind, framework and main task.

### Fixed

- The `lochub run` header kept its right edge when the folder path is longer than the box.
- When the LocalHub behind an open panel has been stopped, actions such as a network scan now
  say so and how to start it again, instead of "Failed to fetch".
- On a narrow screen a project's address was broken into one letter per line; a card's actions
  now go under its name.
- A request body over the limit gets a 413 answer instead of a cut connection.
- On a Node.js older than 22, `lochub` says which version it needs and how to get it, instead of
  failing with an error from inside.
- The MCP server connects again by itself when LocalHub restarted (after an update), instead of
  failing every call until the coding agent was restarted.
- On Linux without `ss` and `lsof`, the ports list says which one to install instead of
  "spawn lsof ENOENT".
- A password-protected share allows 30 wrong passwords a minute, then asks to wait; a short
  password can no longer be guessed by trying.
- Stopping a process tree never touches a process that took the PID of one that had exited.
- Progress output (lines rewritten with a carriage return) shows the last state, and a line that
  never ends no longer grows without limit.
- An address whose browser tab closed mid-answer no longer keeps the connection to the dev
  server open.
- Several open panels show the same CPU figure; the activity list needs the panel's token, like
  logs and shares.
- Turkish uses one form of address everywhere, and a folder with no project says which project
  files LocalHub looks for.
- A wrong `--port` (such as `--port 70000`) is an error for every command, never the default port.
- `lochub run` could stay open for up to two minutes after its script ended when it had started
  LocalHub itself: closing waited for connections that were still open.

## [0.9.1] - 2026-12-18

### Added

- **CPU and memory per project**, with the last 10 minutes: the process list now reads CPU
  time, and each project's CPU is that of its whole process tree.
- **Framework and git branch** on projects, and **Open in the editor** (VS Code, Cursor or
  Windsurf) through the editor's own link, with no command line.

### Changed

- **Panel:** every project is a tab in the top bar, with its state and port; the pages stay in
  the sidebar. The Overview says at once whether everything is fine, shows CPU, memory, disk
  and the dev servers over 10 minutes, every project in one table, problems, activity and the
  configuration.
- **Terminal UI:** a one-line status bar, framed panes, and for Ports and Projects the details
  beside the list (a project's CPU and memory as small charts, its latest output).
- **`lochub run`** starts with a framed header: the project, the script, its framework and
  branch, the folder, its address and the panel.

## [0.9.0] - 2026-12-18

### Added

- **Updates:** LocalHub checks npm for a new version when it starts and every 6 hours, installs
  it in the background with the package manager it was installed with, and runs it from the next
  start, so running dev servers never stop for an update. **Update Now** (panel), `U` (terminal
  UI) and `lochub update` install and restart at once; scripts that were running start again.
  Automatic updates are on by default and can be turned off in Settings, after a warning.
- **Release notes inside LocalHub:** a new Updates page lists every version since the first with
  what was added, changed and fixed, and shows what a new version brings before you install it.

### Changed

- The panel's files are read once when LocalHub starts, so an update installed in the
  background cannot mix versions in an open panel.

## [0.8.1] - 2026-12-18

### Added

- Sharing no longer needs `cloudflared` to be installed by hand. The first time you share,
  LocalHub explains what it needs and downloads `cloudflared` with one click (panel), one key
  (terminal UI) or one yes (`lochub share`, or `--yes`), shows the progress and carries on to the
  share form. The file comes from Cloudflare's official GitHub releases, must match the SHA-256
  GitHub publishes for it, and is kept in LocalHub's config folder: nothing is installed
  system-wide. An installed `cloudflared` is still preferred.

## [0.8.0] - 2026-12-18

### Added

- **Sharing through Cloudflare Tunnel:** share a running dev server as a quick
  `trycloudflare.com` address (no account) or on your own domain with a tunnel token. Each share
  has an optional password, an expiry, a view-only mode and a list of recent requests (no IP
  addresses). Shares page in the panel, Shares tab in the terminal UI, `lochub share`,
  `lochub shares`, `lochub unshare` and `lochub tunnel`, and the `list_shares` MCP tool (agents
  can list shares but not open them).
- **Project settings:** default script, arguments per script, package manager, fixed port, open
  to the network, `NODE_ENV`, the project's env file, start with LocalHub, restart after a
  crash, open when ready, crash notifications, display name and hidden scripts.
- **Port settings:** pin, protect, note and health check path. A protected port is left alone by
  bulk stops, orphan clean-up, `lochub run` and MCP agents, and asks before a manual stop.
- **LocalHub settings:** ports 80 and 443, when a server counts as stale, output lines kept,
  ports the network scan tries, and start LocalHub when you sign in.
- **Terminal UI:** Shares and Settings tabs, a project settings form (`s`), port keys (`*` pin,
  `!` protect, `n` note, `h` health path), `S` to share, and a command palette (`:` or `Ctrl+K`).
- **CLI:** `lochub project`, `lochub settings` and `lochub port` read and change settings,
  through a running LocalHub or directly in `config.json`.

### Fixed

- Opening a dev server on a phone was hard to find (at the bottom of the port details). A phone
  button now sits on port rows, project cards and the Overview's running list, and in the
  command palette; it opens the QR code in a dialog. In the terminal UI, `p` works on the
  Projects tab too. Only dev servers get the button, not every app that listens.
- The Overview showed the text "null" when no script had failed.

## [0.7.0] - 2026-12-17

### Added

- Named addresses: every project answers at `http://<name>.localhost` (port 80 when free, else
  the panel's port), with hot reload. Names come from `package.json` and can be changed; dev
  servers started outside LocalHub get one too. `localhub.localhost` opens the panel.
- HTTPS: `lochub trust` adds a local certificate authority limited to `localhost` names, after
  which addresses use `https://`; `lochub untrust` removes it.
- Open on a phone: a QR code for dev servers that listen on the network (panel and `p` in the
  terminal UI).
- Crash help: failed scripts appear on the Overview with the error line, the output, a rerun and
  Copy for AI; optional desktop notifications; the `get_failures` MCP tool.
- `url` on port objects (`--json`, MCP) and projects.
- A LocalHub started before an update keeps running the old version, and a new `lochub` attaches
  to it. The terminal UI, `lochub run`, `lochub --web` and `lochub mcp` now say so and how to
  restart it.

## [0.6.0] - 2026-12-17

### Added

- `lochub run [<script>]` runs a script of the project in the current folder through LocalHub,
  like `npm run`: the project is added on first use, output goes to the terminal, Ctrl+C stops
  it and the exit code is the script's. When the port is taken it names the owner and offers to
  stop it, before starting or after a "port in use" error (then it tries once more); `--force`
  skips the question.
- Project suggestions: dev servers already running from a terminal and projects in the usual
  code folders are listed on the Projects page and in the terminal UI (`A` adds them).
- A project added while its dev server already runs takes that server's port, so starting it
  from LocalHub finds the conflict.

- [docs/INTERFACES.md](docs/INTERFACES.md) lists the interfaces scripts and agents can rely on
  (`--json` fields, MCP tools, config file, environment variables). A test keeps it in step
  with the code.
- `config.json` has a `version` field. Fields written by a newer LocalHub are kept on save.

### Changed

- Windows: process reads keep one PowerShell running instead of starting a new one each time,
  so a refresh takes about 100 ms instead of about 500 ms.

### Fixed

- A project removed from LocalHub is not suggested again.
- A project folder reached through a link (such as `/var` on macOS, or a symlink or junction)
  is recognized as the same project instead of being added twice.
- An unreadable `config.json` is copied to `config.json.unreadable-<time>` before LocalHub
  starts with an empty config, instead of being overwritten on the next save.

## [0.4.0] - 2026-12-16

### Added

- Japanese (日本語) in the web panel and the terminal UI.
- The terminal UI is translated into the web panel's eight languages. It follows the system
  language; `L` switches it (the choice is remembered) and `--lang <code>` sets it for one run.

### Changed

- The web panel's script is split into ES modules (`public/app.js` plus one file per page
  in `public/js/`). No visible change.

## [0.3.0] - 2026-12-16

### Added

- `lochub` command: the npm package name now also works as the command (`localhub` still works).
- Terminal UI: `lochub` in a terminal opens a live, keyboard-driven dashboard (Ports, Projects,
  Logs, Network tabs) with a short logo intro; it serves the web panel from the same process or
  attaches to one that is already running. `--web` keeps the previous behaviour.
- `lochub scan` shows a live progress bar with the number of open ports found.
- MCP server (`lochub mcp`, stdio, zero dependencies) for coding agents: `list_ports`, `stop_port`,
  `check_port`, `list_projects`, `run_script`, `stop_script`, `get_logs`, with the panel's
  protections. Supports MCP 2026-07-28 and the earlier `initialize`-based versions.
- Live network scan: the server streams scan progress (`scan` events); the panel shows a radar
  sweep with a blip for every address that answers and one dot per address in the range, and the
  terminal UI shows the same progress. Reduced-motion settings stop the sweep.
- Network exposure: ports bound to every interface or a LAN address are flagged as reachable
  from your network ("LAN" badge, "On Network" filter, `exposed` in `lochub ports --json`).
- Docker: ports published by Docker show their container (name, image) with source `docker`;
  stopping one runs `docker stop` on the container (`POST /api/docker/stop`, `lochub kill <port>`)
  instead of killing Docker's port proxy, which is now protected.

### Fixed

- The port details panel showed the text "null" for processes whose command line cannot be read.
- Type checking of the source with `tsc --checkJs` in CI (`npm run typecheck`).
- npm releases are published from GitHub Actions with trusted publishing and provenance.

### Changed

- Requires Node.js 22 or newer (Node.js 20 reached end of life on 2026-04-30); CI tests
  Node 22, 24 and 26 on Windows, macOS and Linux.
- The code is now ES modules.

### Security

- Reading script output (`GET /api/logs`) needs the panel token, since logs can contain secrets.

## [0.2.0] - 2026-12-15

### Added

- New panel layout: sidebar with live counts, system meters (CPU, memory, disk), connection
  status, language and theme switches; collapsible to icons.
- Overview page: running scripts, listening ports, orphaned and stale counts, Stop All
  Scripts, Clean Up Orphans, and an activity feed (`GET /api/activity`).
- Interface languages: English, Turkish, Simplified Chinese, Spanish, French, Russian and
  Brazilian Portuguese, chosen from the browser and switchable at any time.
- Projects: restart, favorites (`POST /api/projects/favorite`), running/favorite filters,
  card or list view, open folder in the file manager (`POST /api/open`).
- Ports: filter by source, sortable columns, multi-select with Stop Selected, details panel
  with command line, parent PID, addresses and HTTP check.
- Output panel with one tab per script, filter with highlighting, follow, copy and resizing.
- Command palette (`Ctrl+K`), page shortcuts (`1`–`5`), Settings page (refresh interval,
  confirmations, system processes, compact sidebar).
- Logo: an inverted equilateral triangle with its incircle; used as the favicon.
- `GET /api/system` for the system meters.

### Changed

- README screenshots show the new panel.

## [0.1.1] - 2026-12-15

### Changed

- The npm package page now links to the GitHub repository, its issues and README.

## [0.1.0] - 2026-12-15

First public version. A rewrite of earlier private prototypes (Electron, Next.js and Express),
which were removed.

### Added

- Panel (`npx lochub`) on `127.0.0.1:7709` with Projects, Ports and Network tabs.
- Projects: add a folder or find projects in a folder; detect npm, pnpm, yarn and bun; run
  any `package.json` script; live output with colors; "install needed" detection; port
  conflict check before start; every started script is stopped when LocalHub exits.
- Ports: all listening TCP ports with process, PID, project, uptime and memory; source
  (LocalHub, external, orphan, service, system); stale flag; port labels; HTTP health check;
  stop a process tree with confirmation; protection for system processes and LocalHub itself.
- Network: scan private IPv4 ranges for common dev ports.
- CLI: `localhub ports`, `localhub kill <port>`, `localhub scan`, `--port`, `--no-open`. `ports` and
  `kill` use the running panel's data when one is up, so both show the same sources.
- Light and dark themes, keyboard shortcuts (`/`, `r`, `Esc`), local Geist fonts.

### Security

- Binds to `127.0.0.1` only; Host and Origin checks; per-run token for state-changing
  requests; no CORS; no shell commands built from user input; input validation.
