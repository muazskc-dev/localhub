# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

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
