# LocalHub

**All your local projects in one panel.**

![A tour of LocalHub: the overview with running scripts and a failed test, the projects, the ports each project holds, and the release notes](docs/media/tour.gif)

Run `lochub` and it finds the projects on your computer, the ones you have running and the ones in
your code folders, and adds the ones you pick. From then on you start and stop them, open them,
read their output and see what went wrong from one place, without a terminal per project.

- **Every project, one click:** Node, Python, Go and Rust projects are found and run with the
  tool each already uses (npm, pnpm, yarn, bun, uv, poetry, go, cargo); anything else runs with
  a command you add. Docker Compose services run as tasks of their project, and **Start All**
  brings a whole stack up in order (database, API, then the web app). Stop it with every child
  process, restart it, install what is missing. No config file to write.
- **Where it runs:** each project gets an address that does not change, such as
  `http://storefront.localhost`, with HTTPS if you want it, and a QR code to open it on your phone.
- **What went wrong:** live output for every script, and when one fails, the error in one line
  with a button that copies it for your AI assistant; a `file:line` in the output opens that line
  in your editor.
- **No more "port in use":** every listening port with the project it belongs to; dev servers
  left behind by closed terminals are found and stopped in one go.
- **Show it to someone:** share a running project over a link through Cloudflare Tunnel, with a
  password and a time limit.
- **Your AI assistant sees it too:** Claude Code, Codex, Cursor and other agents can list,
  start and stop your dev servers and read their logs over MCP. One setting ("Agents can only
  look") lets them read but not change anything.

A web panel and a terminal UI, in eight languages (English, Türkçe, 简体中文, 日本語, Español,
Français, Русский, Português). Zero runtime dependencies, Node.js 22 or newer, listens only on
`127.0.0.1`, and keeps itself up to date.

## Install and run

```sh
npx lochub
```

In a terminal this opens the terminal UI, with the web panel served at <http://127.0.0.1:7709>
from the same process (press `w` to open it). `lochub --web` skips the terminal UI. Or install it
globally; the command is `lochub` (`localhub` also works):

```sh
npm install -g lochub
lochub
```

It needs [Node.js](https://nodejs.org) 22 or newer (`node --version` to check) and nothing else:
no other package is downloaded and nothing runs while it installs. The same command works in
Terminal on macOS, any Linux shell, PowerShell and Command Prompt.

### If the install or the first run fails

| You see | Why | Fix |
|---|---|---|
| `running scripts is disabled on this system` (PowerShell) | PowerShell blocks the `lochub.ps1` that npm made | Run `lochub.cmd` instead, or allow local scripts once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| `EACCES: permission denied` (macOS, Linux) | Node was installed for the whole system, so global packages need admin rights | Install Node with [nvm](https://github.com/nvm-sh/nvm) (no `sudo` needed), or `npm config set prefix ~/.npm-global` and add `~/.npm-global/bin` to your `PATH` |
| `lochub: command not found` / `is not recognized` | npm's global folder is not on your `PATH` | `npm prefix -g` shows the folder; add it (its `bin` subfolder on macOS and Linux) to `PATH`, then open a new terminal. `npx lochub` works meanwhile |
| `LocalHub needs Node.js 22 or newer` | An older Node | Install the current LTS from [nodejs.org](https://nodejs.org) or `nvm install --lts` |
| `ETARGET` / `No matching version` right after a release | npm is still publishing the new version | Wait a few minutes, or add `--prefer-online` |
| `npm install g- lochub` fails with `404 g-` | A typo: the flag is `-g` | `npm install -g lochub` |

## Usage

### `lochub run`

In a project folder, `lochub run` works like `npm run dev`, but through LocalHub:

```sh
cd my-app
lochub run          # runs the main task: dev (or start, serve, preview), runserver, go run ., cargo run
lochub run build    # or any other task of the project
```

- The project is added to LocalHub the first time, so the script also shows up in the panel and
  the terminal UI.
- If the port is taken (by a dev server whose terminal you closed, say), LocalHub names the
  process and asks once whether to stop it: before starting when it knows the project's port,
  or after the script fails with a "port in use" error, and then starts it again. `--force`
  stops it without asking.
- Output goes to your terminal, Ctrl+C stops the script, and the exit code is the script's.

### Projects find you

![LocalHub suggests the projects it found on the computer; picking four and choosing Add Selected lists them with their scripts](docs/media/discover.gif)

LocalHub suggests projects it finds by itself: dev servers already running from a terminal,
and projects in the usual code folders (your home folder, `~/dev`, `~/code`, `~/projects`,
Desktop, Documents, Downloads and a few more, two levels deep). The Projects page lists them
with one button to add them; in the terminal UI, `A` adds them.

### Named addresses

![Starting the dev scripts of three projects from their cards, with live output below, then opening storefront.localhost](docs/media/run.gif)

Every project gets an address of its own, whatever port its dev server picks:

```text
http://storefront.localhost   →  storefront's dev server
http://api.localhost          →  api's dev server
http://localhub.localhost     →  this panel
```

- Browsers send every `*.localhost` name to this computer, so nothing needs setting up: no
  hosts file, no DNS. The name comes from `package.json` (`@acme/web` becomes `web`) and can be
  changed on the Projects page.
- Hot reload works through it (WebSocket upgrades are forwarded).
- LocalHub uses port 80 when it is free; otherwise the addresses carry the panel's port,
  `http://storefront.localhost:7709`.
- A project that is not running answers with a page that says how to start it.

### HTTPS

```sh
lochub trust
```

Creates a certificate authority for this computer and adds it to your trust store (Windows asks
you to confirm, macOS asks for your password; on Linux it prints the commands to run). Then the
addresses switch to `https://storefront.localhost`. The authority carries a name constraint: it
can only vouch for names under `localhost`, never for a real website, and its key stays in
LocalHub's config folder. `lochub untrust` removes it again.

### Open on a phone

For a dev server that listens on your network, the port details show a QR code: scan it and the
site opens on your phone (on the same Wi-Fi). In the terminal UI, `p` shows it. For a server
that only listens on this computer, LocalHub tells you how to expose it (for example
`vite --host`).

### When a script fails

![A test run fails; the Overview shows the error in one line, and Copy for AI copies it for an assistant](docs/media/crash.gif)

When a script exits with an error, the Overview shows it with the line that says what went
wrong, the output, a rerun button and **Copy for AI**, which copies the command, the error and
the last lines of output as a ready-to-paste prompt. Coding agents read the same through the
`get_failures` MCP tool. Turn on desktop notifications in Settings to hear about it while the
tab is in the background.

### Project and port settings

![The settings of a project: making it reachable from the network, starting it with LocalHub, restarting it when it crashes; then its QR code for a phone](docs/media/settings.gif)

Every project has a settings dialog (the gear on its card, `s` in the terminal UI, or
`lochub project`):

- **Running:** the default script (`lochub run` and Enter start it), extra arguments per script
  (letters, digits and `-_=.:/@,+` only, so nothing can be chained), the package manager.
- **Port and environment:** a fixed `PORT`, **open to the network** (adds `--host`, needed for the
  phone QR code), `NODE_ENV`, and an env file of the project (for example `.env.local`). Secrets
  stay in the project's own env file; LocalHub stores only `PORT`, `NODE_ENV` and the network switch.
- **Behaviour:** start with LocalHub, restart after a crash (waits 1, 2, 4, 8, 16 s and gives up
  after 5 tries in 10 minutes; Stop cancels it), open the browser when ready, crash notifications.
- **Display:** a display name, the address name and scripts to hide.

Each port can be **pinned** to the top, **protected** (stopping it all at once, cleaning up
orphans, `lochub run` and MCP agents leave it alone; stopping it by hand asks first), and given a
**note** and a **health check path** (for example `/health`). LocalHub's own settings (ports 80
and 443, when a server counts as stale, output lines kept, ports the network scan tries, and
**start LocalHub when I sign in**) are on the Settings page.

### Updates

![The Updates page with the notes of every version, and the warning shown before automatic updates are turned off](docs/media/updates.gif)

LocalHub keeps itself up to date. It asks npm for the newest version when it starts and every 6
hours, installs a newer one in the background with the package manager you installed it with
(npm, pnpm, yarn or bun), and runs it from the next start: an update never stops your running
dev servers without asking. **Update Now** on the Updates page (or `U` in the terminal UI)
installs and restarts at once, and starts the scripts that were running again. `lochub update`
does the same from the command line.

The Updates page also has the release notes of every version since the first, and of a new
version before you install it. Automatic updates are on by default; you can turn them off in
Settings (LocalHub asks first, since fixes then wait for you). With `npx` or a git checkout
LocalHub tells you what to run instead. No checks run with `CI`, `NO_UPDATE_NOTIFIER` or
`LOCALHUB_NO_UPDATE` set.

### Sharing

Share a running dev server with someone else through [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):

- **Quick share:** no account; you get a random `https://<words>.trycloudflare.com` address.
- **Your own domain:** create a tunnel in the Cloudflare dashboard, paste its token once
  (`lochub tunnel token`, or the Shares page), and share as `demo.example.com`.

Every share goes through a door in LocalHub first: an optional password (a generated one by
default), an expiry (15 minutes to 1 day, or never), **view only** (visitors can look but not
send forms or change data) and the last 50 requests (time, method, path and status; no IP
addresses). Shares end when you stop them or when LocalHub exits.

Sharing runs through `cloudflared`, Cloudflare's tunnel program. You do not install it yourself:
the first time you share, LocalHub offers to download it (one click in the panel, one key in the
terminal UI, a yes in `lochub share`). It comes from Cloudflare's official GitHub releases, is
checked against the SHA-256 GitHub publishes for it, and is kept in LocalHub's config folder;
nothing is installed system-wide and no admin rights are needed. A `cloudflared` you already
installed (for example with `winget` or `brew`) is used instead. The tunnel token is kept in a file only you can read and is never shown again.
Coding agents can list shares but cannot open one.

```sh
lochub share shop --password --expires 1h --view-only   # until Ctrl+C
lochub shares                                           # what is shared
lochub unshare all
```

### Terminal UI

![The terminal UI: the ports LocalHub started, a port's details, the projects, a project's settings form, live logs, the command palette, the settings tab and switching languages](docs/media/tui.gif)

`lochub` in a terminal opens the same product as the panel, driven by the keyboard: the logo and
the panel's address on top with every project as a tab (its state and port), the panel's seven
pages in its order (`1`–`7`), its words and its blue. Ports and Projects show the selected item's
details beside the list.

- **Overview:** whether everything is fine, CPU, memory, disk and the dev servers over 10 minutes,
  and every project with its port, uptime, CPU, memory and state; `enter` starts or stops a
  project's main task, `l` shows its output, `A` starts all of it.
- **Projects:** each project's tasks with live status; `enter` runs or stops, `r` restarts,
  `s` opens the project's settings, `S` shares it, `l` shows the output (`esc` goes back),
  `i` installs dependencies, `A` starts all, `a` adds a folder.
- **Ports:** every listening port with its process, project, source, uptime and memory; `enter`
  shows the command line and addresses, `k` stops the owner, `o` opens it, `c` runs an HTTP check,
  `/` searches and `f` filters by source; `*` pins, `!` protects, `n` adds a note, `h` sets the
  health check path, `S` shares, `p` shows the phone QR code.
- **Network:** scans your local network for open dev ports.
- **Shares:** addresses, passwords, time left and recent requests; `n` new share, `x` stops one.
- **Updates:** the installed and newest version and the notes of every release; `U` updates.
- **Settings:** LocalHub's own settings and the tunnel token.

`:` or `Ctrl+K` opens a command palette with every action. `?` lists every key. Quitting stops the scripts that LocalHub started. If a LocalHub panel is
already running on the port, the terminal UI attaches to it instead and leaves its scripts running.
Animations are off when `NO_COLOR`, `CI` or `LOCALHUB_NO_ANIM` is set.

The terminal UI speaks the same eight languages as the web panel (English, Türkçe, 简体中文,
日本語, Español, Français, Русский, Português). It follows your system language; `L` switches it and
remembers the choice, and `lochub --lang tr` picks one for a single run.

### Web panel

The pages are in the sidebar. Every project is a tab in the top bar, with its state (a green
dot when it runs, red when it failed) and port; clicking one opens it on the Projects page.

- **Overview:** one line that says whether everything is fine (running projects, CPU, memory,
  problems); CPU, memory, disk and your dev servers with their last 10 minutes; a table of every
  project with its framework, port, uptime, CPU, memory and a 10-minute chart, busiest first;
  failed scripts, the activity feed, and how LocalHub is set up (addresses, HTTPS, updates,
  sharing, editor).
- **Projects:** paste a project folder, or a folder that holds several projects and choose
  **Find Projects**. LocalHub detects npm, pnpm, yarn or bun and lists every script.
  - **Run / Stop / Restart:** any script, with live output in the output panel.
  - **Favorites, filters, card or list view**, **Open folder** in your file manager, and
    **Open in the editor** (VS Code, Cursor or Windsurf, chosen in Settings).
  - **Framework and git branch** on every card (Next.js, Vite, Astro, Express...), read from
    `package.json` and `.git/HEAD`.
  - **Install needed:** shown when `node_modules` is missing or the lockfile changed.
  - **Port conflict:** if the port a project used last time is taken, LocalHub shows who
    holds it and stops it only if you confirm.
- **Ports:** every listening TCP port with process, PID, project, uptime and memory. Dev servers
  reachable from other devices on your network get a **LAN** badge, and ports published by Docker
  show their container; stopping one stops the container, not Docker.
  - **Filter by source** (LocalHub / External / Orphaned / Stale / System) and sort by any column.
  - **Details panel:** command line, parent PID, addresses, project folder, HTTP check, label.
  - **Stop** one process tree or several selected ones (with confirmation; system processes
    are protected).
- **Network:** scan your local network (private ranges only) for common dev ports on other
  devices.
- **Shares:** what is shared, with its address, password, time left and requests.
- **Output panel:** one tab per script, filter with highlighting, follow, copy, resize.
- **System meters:** CPU, memory and disk of this computer at the bottom of the sidebar.
- **Settings:** language, theme (system, light, dark), refresh interval, confirmations, editor,
  compact sidebar.

Keyboard: `Ctrl+K` command palette, `/` search, `r` refresh, `1`–`7` pages, `[` compact
sidebar, `Esc` close.

![The ports each project holds, the details of one, then a dev server left behind by a closed terminal, cleaned up from the Overview](docs/media/ports.gif)

![The command palette runs the build of a project, then the panel switches between Turkish, Japanese, Spanish and English](docs/media/palette.gif)

![A scan of a local network range with the radar view](docs/media/network.gif)

### CLI

```sh
lochub [--port <n>] [--lang <code>]  # terminal UI and web panel (default port 7709)
lochub --web [--no-open]             # web panel only
lochub run [<script>] [--force]      # run a script of the project in this folder
lochub ports [--json]                # list listening TCP ports and their processes
lochub kill <port> [--yes]           # stop the process tree (or container) on <port>
lochub scan [<cidr>] [--ports a,b]   # find open dev ports on your local network
lochub mcp                           # MCP server for coding agents
lochub share [<project|port>]        # share through Cloudflare Tunnel (see Sharing)
lochub shares | unshare <id|all>     # list or stop shares
lochub tunnel [token|forget]         # own-domain tunnel token
lochub project [<name>] [--set k=v]  # a project's settings, e.g. --set port=3000
lochub settings [--set k=v]          # LocalHub's settings, e.g. --set staleHours=6
lochub port <n> [--pin] [--protect] [--note text] [--health /path]
lochub update                        # install the newest LocalHub
```

`--json` output, the MCP tools and the config file are documented in
[docs/INTERFACES.md](docs/INTERFACES.md); from 1.0 on they only change in a major version.

Example (illustrative output):

```text
$ lochub ports
PORT  PID    PROCESS   SOURCE          PROJECT    UPTIME  MEMORY  ADDRESS
3000  18288  node.exe  orphan (stale)  my-app     2d 4h   61 MB   ::1
5173  20412  node.exe  localhub        dashboard  12m     88 MB   127.0.0.1

$ lochub kill 3000
Port 3000: PID 18288 node.exe [orphan] project: my-app
Stop this process and its children? [y/N] y
Stopped PID 18288 and 2 child process(es) (forced).
```

When LocalHub exits (Ctrl+C or closing the terminal), it stops every script it started.

### For coding agents (MCP)

`lochub mcp` is an [MCP](https://modelcontextprotocol.io) server on stdio, so Claude Code, Codex,
Cursor and other agents can see what runs on your ports and manage your dev servers. Tools:
`list_ports`, `stop_port`, `check_port`, `list_projects`, `run_script`, `stop_script`, `get_logs`,
`get_failures`, `list_shares`.
They go through the same checks as the panel: system processes and LocalHub itself are never
stopped, and Docker ports stop their container.

Claude Code:

```sh
claude mcp add lochub -- npx -y lochub mcp
```

Other clients (`mcpServers` JSON):

```json
{ "mcpServers": { "lochub": { "command": "npx", "args": ["-y", "lochub", "mcp"] } } }
```

On Windows some clients need `"command": "cmd", "args": ["/c", "npx", "-y", "lochub", "mcp"]`.
If a LocalHub panel or terminal UI is already running, the MCP server uses it and scripts keep
running after the agent session ends; otherwise it serves the panel itself and stops the scripts
it started when the session ends. It speaks MCP 2026-07-28 and the earlier `initialize`-based
versions.

## Security

LocalHub can start scripts and stop processes, so it is locked down to your own browser:

- It listens on loopback only (`127.0.0.1`, `::1`), never on your network interfaces; that
  includes ports 80 and 443 for the named addresses.
- The panel answers only to `127.0.0.1:<port>`, `localhost:<port>` and `localhub.localhost`
  (protects against DNS rebinding). Other `*.localhost` names go to the dev server of the
  project with that name, and only to it: LocalHub is not an open proxy.
- The HTTPS certificate authority is created only by `lochub trust`, is limited to names under
  `localhost` by a name constraint, and is removed by `lochub untrust`.
- Every state-changing request needs a same-origin `Origin` header and a random per-run
  token that only the panel page can read. No CORS headers are sent.
- External commands run with argument arrays, never through a shell with user input.
  A task must be one LocalHub found in the project's files or one the user added in its
  settings; agents (MCP) can run tasks but never add commands. A command is a program and
  arguments made only of letters, digits and `- _ = . : / @ , +`, so no `&&`, pipes or quotes.
- Before stopping a process, LocalHub re-checks that the PID still owns the port. It refuses
  to stop system processes, itself, or the terminal that started it.
- The network scan accepts only private IPv4 ranges (10.x, 172.16–31.x, 192.168.x,
  100.64–127.x), at most 1,024 addresses, one scan at a time. Scan only networks you own or
  are allowed to scan.
- On its own, LocalHub only connects to the npm registry (the update check, no personal data)
  and to GitHub (release notes of a new version). Sharing connects to Cloudflare, and the first
  share downloads `cloudflared` from GitHub; both only when you ask for it.
- Updates come from npm with its integrity checks; LocalHub only moves to npm's `latest`
  version, never down. Only the panel and the terminal UI can install or restart; MCP agents
  cannot.

Anyone who can run programs as your user can also use LocalHub; it adds no extra access.
Please report security problems privately (see [Contributing](#contributing)).

## Platforms

| Platform | Status |
|---|---|
| Windows 10/11 | Tested (Windows 11, Node 26) |
| macOS | Implemented with `lsof` and `ps`; the test suite passes in CI (GitHub Actions), **not tried by hand on a Mac yet** |
| Linux | Implemented with `ss` (falls back to `lsof`) and `ps`; the test suite passes in CI (Ubuntu), **not tried by hand yet** |

Reports from macOS and Linux users are very welcome.

## How it compares

LocalHub combines two kinds of tools: project runners and port inspectors.

| Tool | What it does well | Difference to LocalHub |
|---|---|---|
| [hotel](https://github.com/typicode/hotel) | Starts registered apps from the browser and gives them local domains | No longer maintained; relies on apps reading `PORT`; does not inspect ports it did not start |
| [portless](https://github.com/vercel-labs/portless) | Stable named `*.localhost` URLs with HTTPS | Names only the apps it starts; LocalHub also names dev servers started elsewhere and inspects every port |
| [PortKiller](https://github.com/productdevbook/port-killer), Port Pilot | Native tray / desktop apps to find and stop the process on a port | No project runner; LocalHub runs in the browser with `npx`, no install |
| [kill-port](https://www.npmjs.com/package/kill-port) | One command to free a port | No listing, project context, protection or tree-kill reporting |
| process-compose, mprocs | Powerful multi-process runners in the terminal | Need a config file and a terminal UI; LocalHub reads the project's own files and needs no config |

The comparison is based on each project's public documentation in December 2026. If something
is out of date, please open an issue.

## Known limitations

- **Windows: no graceful stop.** Console programs (node, python) cannot be stopped gracefully
  without native code, so they are force-stopped (`taskkill /F`), children first.
- **Slower stops right after a start.** Stopping a script within about two seconds of starting
  it takes a few seconds, because LocalHub waits for the process tree to finish starting.
- **Other users' processes.** Their command lines are hidden and they cannot be stopped
  without elevated rights.
- **Project guessing.** The project of an external process is guessed from paths in its
  command line. The working directory of another process cannot be read on Windows, so
  `python manage.py runserver` style processes show no project.
- **What is shown.** TCP only (no UDP), IPv4 network scan only. Docker containers are matched
  to ports only when the `docker` CLI is installed and can reach the daemon.
- **Logs are read-only.** You cannot type into a running script.

All heuristics are documented in [docs/HEURISTICS.md](docs/HEURISTICS.md).

## Contributing

```sh
git clone <this repository>
cd localhub
npm test          # unit tests and an end-to-end smoke test (starts throwaway servers on 127.0.0.1)
node bin/localhub.js
```

- Keep it dependency-free unless there is no reasonable alternative; explain why in the PR.
- Every external command goes through `execFile`/`spawn` with an argument array.
- Bug reports: please include your OS, Node version and the output of `lochub ports --json`
  for the affected port (remove anything private). See the issue template.
- Security issues: do not open a public issue; contact the maintainer privately first.
- Ideas for later versions are collected in [docs/SONRAKI-SURUM.md](docs/SONRAKI-SURUM.md)
  (Turkish).

## Design and credits

Design inspired by Vercel's Geist design system. Not affiliated with Vercel.
Fonts: [Geist and Geist Mono](https://github.com/vercel/geist-font), SIL Open Font License 1.1
(see `public/fonts/OFL.txt`). Details in [docs/DESIGN.md](docs/DESIGN.md).

## License

[MIT](LICENSE)
