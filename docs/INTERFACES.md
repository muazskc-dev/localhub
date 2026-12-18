# Stable interfaces

Scripts, CI jobs and coding agents depend on what LocalHub prints and accepts. This page lists
those interfaces. From 1.0 on they follow [Semantic Versioning](https://semver.org/):

- **Removing or renaming** a command, flag, JSON field, MCP tool or tool argument, or changing
  what a value means, is a breaking change and needs a new major version.
- **Adding** a command, flag, optional argument, JSON field or MCP tool is a minor version.
  Treat unknown JSON fields as normal and ignore them.

Until 1.0, breaking changes can still happen in a minor version; each one is listed in
[CHANGELOG.md](../CHANGELOG.md) under **Changed** or **Removed**.

**Not covered:** human-readable output (tables, progress lines, messages), the terminal UI,
the web panel, its HTTP API under `/api/` (internal, protected by a per-run token) and the text
of script logs. Do not parse these.

## Commands

| Command | Output |
|---|---|
| `lochub` | Terminal UI (in a terminal) or the web panel |
| `lochub --web` | Web panel on `http://127.0.0.1:7709/` |
| `lochub run [<task>] [--force] [--yes]` | Runs a task of the project in the current folder: a `package.json` script, a Python, Go or Rust task, or one of the project's own commands (default: the project's default script, else its main task); the script's output goes to stdout and stderr, LocalHub's own lines to stderr |
| `lochub ports [--json]` | Listening ports; `--json` prints an array of [port objects](#port-object) |
| `lochub kill <port> [--yes]` | Stops the process tree (or Docker container) on a port |
| `lochub scan [<cidr>] [--ports a,b] [--json]` | Open dev ports on the local network; `--json` prints a [scan result](#scan-result) |
| `lochub mcp` | MCP server on stdio ([tools](#mcp-tools)) |
| `lochub share [<project\|port>] [--password [text]] [--expires 15m\|1h\|8h\|1d\|never] [--view-only] [--domain host] [--yes]` | Shares a running dev server through Cloudflare Tunnel until Ctrl+C; prints its address (and password). Without `cloudflared` it asks to download it first (`--yes` downloads without asking; without a terminal and without `--yes` it exits with an error) |
| `lochub shares [--json]` / `lochub unshare <id\|all>` | Lists or stops shares |
| `lochub tunnel [token\|forget]` | Own-domain tunnel status; `token` reads the token from stdin and saves it, `forget` removes it |
| `lochub project [<name\|path>] [--set key=value]... [--json]` | A project's settings (the one in the current folder when no name is given); `--set` changes one ([keys](#config-file)), an empty value resets it |
| `lochub settings [--set key=value]... [--json]` | LocalHub's settings |
| `lochub port <n> [--pin\|--unpin] [--protect\|--unprotect] [--note text] [--health /path] [--label text]` | A port's settings; `--note=` with no text removes the note |
| `lochub update` | Installs the newest LocalHub from npm with the package manager it was installed with |
| `lochub trust` / `lochub untrust` | Adds or removes the local certificate authority for `https://<name>.localhost` |

Flags: `--port <n>`, `--lang <code>`, `--web`, `--no-open`, `--json`, `--ports`, `--force`, `-y`/`--yes`,
`--password`, `--expires`, `--view-only`, `--domain`, `--set`, `--pin`, `--unpin`, `--protect`, `--unprotect`,
`--note`, `--health`, `--label`,
`-h`/`--help`, `-v`/`--version`. The `localhub` command is an alias of `lochub`.

Exit code `0` means success, `1` means an error; the message goes to stderr. `lochub run` exits
with the script's own exit code, or `130` when it was stopped with Ctrl+C.

## Port object

One entry per listening TCP port and process in `lochub ports --json`.

| Field | Type | Meaning |
|---|---|---|
| `port` | number | TCP port |
| `pid` | number \| null | Process ID of the owner |
| `ppid` | number \| null | Parent process ID |
| `name` | string \| null | Process name, such as `node.exe` |
| `cmd` | string \| null | Command line; null when the OS does not show it |
| `addresses` | string[] | Addresses the port is bound to, such as `127.0.0.1` or `::` |
| `exposed` | boolean | Bound to an address other devices on the network can reach |
| `url` | string \| null | The project's named address, such as `http://storefront.localhost/`; null for ports that are not a project's dev server, and from `lochub ports --json` when no LocalHub panel is running |
| `source` | string | `localhub`, `self`, `external`, `orphan`, `docker`, `service` or `system` |
| `service` | string \| null | The Docker Compose service a container port belongs to |
| `stale` | boolean | A dev server running longer than the stale setting (24 hours by default) |
| `protected` | string \| null | Why LocalHub refuses to stop this process, or null |
| `uptime` | number \| null | Seconds since the process started |
| `memory` | number \| null | Resident memory in bytes |
| `label` | string \| null | Label set for this port in LocalHub |
| `note` | string \| null | Note set for this port in LocalHub |
| `pinned` | boolean | Pinned to the top in LocalHub |
| `healthPath` | string \| null | Path the HTTP check requests instead of `/` |
| `userProtected` | boolean | Protected in LocalHub's port settings: bulk stops, conflict fixes and agents leave it running |
| `run` | object \| null | `{ projectId, script }` when a LocalHub script owns the port |
| `project` | object \| null | `{ id, name, path }`; `id` is null for a project that is not registered |
| `container` | object \| null | `{ id, name, image }` when a Docker container publishes the port |

## Scan result

`lochub scan --json` prints one object.

| Field | Type | Meaning |
|---|---|---|
| `cidr` | string | The range that was scanned |
| `ports` | number[] | The ports that were tried |
| `hosts` | object[] | `{ host, hostname, ports }` for each address with at least one open port; `hostname` may be null |
| `ms` | number | How long the scan took |

## MCP tools

`lochub mcp` speaks MCP over stdio, both the 2026-07-28 protocol and the earlier `initialize`
handshake. Tool names and arguments:

| Tool | Arguments |
|---|---|
| `list_ports` | `filter` (`dev`, `all`, `exposed`, `orphan`; default `dev`), `port` |
| `stop_port` | `port` (required) |
| `check_port` | `port` (required) |
| `list_projects` | none |
| `run_script` | `project` (required), `script` (required), `force`, `wait` (default `true`: waits up to 30 s and returns `url`, `port`, `state` and the first `output`, or fails with the reason and the output) |
| `restart_script` | `project` (required), `script` (required); stops the task if it runs, starts it and waits like `run_script` |
| `start_project` | `project` (required); starts the project's "Start together" list in order and returns `steps` and `failed` |
| `stop_script` | `project` (required), `script` (required) |
| `get_failures` | `project` (optional) |
| `list_shares` | none |
| `get_logs` | `project` (required), `script` (required), `lines` (1 to 1000, default 100), `match` (keep only lines containing this text, case-insensitive) |

Tool results are text meant for a model to read; their wording is not covered.

## Config file

`config.json` in the config folder (`%APPDATA%\localhub`, `~/Library/Application Support/localhub`
or `$XDG_CONFIG_HOME/localhub`; `LOCALHUB_CONFIG_DIR` overrides it). It has a `version` field.
A newer LocalHub migrates older files; an older LocalHub keeps fields it does not know. An
unreadable file is copied to `config.json.unreadable-<time>` before LocalHub starts with an
empty one. `tui.json` in the same folder holds the terminal UI's language, and `tunnel-token`
(readable only by you) the Cloudflare tunnel token. `bin/cloudflared` (`bin\cloudflared.exe` on
Windows) is the `cloudflared` LocalHub downloaded, if it downloaded one.

Settings in `config.json` (all optional; a missing key means the default):

| Where | Keys |
|---|---|
| each entry of `projects` | `defaultScript`, `args` (script name to arguments), `commands` (name to a command line, such as `"dev": "air -c .air.toml"`), `startTogether` (task names in start order), `pm` (`npm`, `pnpm`, `yarn`, `bun`), `port`, `expose`, `nodeEnv` (`development`, `production`, `test`), `envFile` (a file inside the project), `autoStart`, `restartOnCrash`, `openOnReady`, `notify`, `displayName`, `hiddenScripts` |
| `portSettings[<port>]` | `note`, `protect`, `healthPath`, `pinned` |
| `settings` | `gatewayPorts` (default `true`), `staleHours` (1 to 720, default 24), `logLines` (100 to 20000, default 1000), `scanPorts` (1 to 64 ports), `autoUpdate` (default `true`), `editor` (`vscode`, `cursor`, `windsurf`; default `vscode`), `agentsReadOnly` (default `false`: MCP tools that start, stop or free something refuse while it is `true`) |
| `shareHostnames` | Hostnames used for own-domain shares |

Start at sign-in is not in `config.json`: it is a file in the system's startup folder
(Windows), a LaunchAgent (macOS) or an autostart entry (Linux).

## Environment variables

| Variable | Effect |
|---|---|
| `LOCALHUB_CONFIG_DIR` | Config folder |
| `NO_COLOR`, `CI`, `LOCALHUB_NO_ANIM` | Turn off animations (and colours, for `NO_COLOR`) in the terminal UI |
| `CI`, `NO_UPDATE_NOTIFIER`, `LOCALHUB_NO_UPDATE` | No update checks |
| `LOCALHUB_CLOUDFLARED` | Path of the `cloudflared` program to use for sharing |
| `LOCALHUB_GATEWAY_PORTS=0` | Do not listen on ports 80 and 443; addresses use the panel's port |
