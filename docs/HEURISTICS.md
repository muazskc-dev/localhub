# How LocalHub decides things

LocalHub reads ports and processes from the operating system and has to guess some things
the OS does not say directly. Every guess is listed here so you know when to trust it.

## Port source

Each listening port gets one source, checked in this order:

| Source | Rule |
|---|---|
| `localhub` | The process is in the process tree of a script LocalHub started. |
| `self` | LocalHub itself, or the terminal/shell chain that started it. Never stoppable. |
| `system` | A protected OS process (see below). Never stoppable. |
| `orphan` | A dev process whose parent is gone (see below). |
| `service` | Windows only: the parent is `services.exe` or `svchost.exe`. |
| `external` | Anything else, e.g. a dev server you started in a terminal. |

## Orphan

Only *dev processes* can be orphans. A dev process is one whose executable is a known runtime
(`node`, `bun`, `deno`, `python`, `ruby`, `php`, `java`, `go`, `dotnet`, `uvicorn`, `gunicorn`,
`nodemon`, `vite`, …) or whose command line contains `node_modules`.

- **Windows:** the parent PID no longer exists, or it exists but started *after* the child.
  Windows keeps a dead parent's PID in the child, and PIDs get reused, so a younger "parent"
  means the real parent is gone.
- **macOS / Linux:** the process was re-parented to PID 1.
  Limitation: on Linux systems with a user-level sub-reaper (`systemd --user`), orphans are
  re-parented to that process instead and are not detected.

## Stale

A dev process that LocalHub did not start and that has been running for more than 24 hours.
This is a hint, not a verdict: a long-running dev database is normal.

## Project of a port

1. If LocalHub started the process: that project.
2. Otherwise, absolute paths in the process's command line are checked. A registered project
   whose folder contains one of those paths wins.
3. Otherwise, LocalHub walks up from each path (skipping `node_modules` and runtime install
   folders such as `Program Files\nodejs`) to the nearest `package.json`, and uses its `name`.

Limitation: the working directory of another process cannot be read on Windows without native
code, so a process started with only relative paths (e.g. `python manage.py runserver`) has no
project.

## A running project's main port

The port that appears as a URL in the script's output (`http://localhost:5173`); if none, the
lowest port its process tree listens on. LocalHub remembers it as the project's last port and
checks it for conflicts before the next start.

## Install needed

- The project has dependencies but no `node_modules` folder, or
- the lockfile is newer than the package manager's own marker in `node_modules`
  (`.package-lock.json`, `.modules.yaml`, `.yarn-integrity`, `.yarn-state.yml`).

## Stopping a process tree

1. Read a fresh process table and collect the target and all its descendants. A child counts only
   if it started after its parent (protects against PID reuse).
2. If the tree is younger than two seconds, re-read until it stops growing: cutting a tree that
   is still starting (npm → cmd → node) can strand the last process.
3. Ask every process to exit (SIGTERM; on Windows `taskkill` without `/F`). Console programs on
   Windows usually refuse, so they are force-stopped right away.
4. Force-stop the survivors, deepest child first, so a parent never exits before its children.
   On Windows, `conhost.exe` is never stopped: it exits by itself, and killing it first closes
   the console and strands child processes.
5. Re-read the process table and stop any child that appeared during the shutdown.

## Protected processes

- PID ≤ 4 on Windows, PID 1 elsewhere.
- LocalHub itself and every ancestor (the shell and terminal that started it).
- Known OS process names, e.g. `svchost.exe`, `lsass.exe`, `csrss.exe`, `explorer.exe`, `dwm.exe`,
  `launchd`, `WindowServer`, `systemd`, `sshd`. The full list is in `src/system.js`.

## Network scan

- Only private IPv4 ranges: 10/8, 172.16/12, 192.168/16, and 100.64/10 (CGNAT, used by Tailscale).
- At most 1024 addresses per scan, one scan at a time, 128 parallel connection attempts with a
  500 ms timeout each.
- Default ports: common dev ports (3000-3003, 4000, 4200, 4321, 5000, 5001, 5173, 5174, 5432,
  6006, 6379, 8000, 8008, 8080, 8081, 8443, 8888, 9000, 9229, 19000, 19006, 27017).
- A port counts as open when a TCP connection succeeds. Only scan networks you own or are
  allowed to scan.
