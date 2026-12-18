# Updates and release notes

Approved by the user on 2026-12-18.

## Intent

Users should not have to notice new versions or remember the install command. LocalHub finds a
new version, installs it by itself (on by default), and the user can also update with one click.
Every version's notes, from the first one, are readable inside LocalHub.

## Decisions (the user's)

- Automatic updates are **on by default** and can be turned off in Settings.
- Turning them off first shows a warning: bug and security fixes in new versions will not arrive
  until the user updates by hand.
- A "what's new" part per version, and the history of every version since the first, always
  available in LocalHub.
- "Update" updates at once.

## Design

- **Check:** when LocalHub starts (after 5 s) and every 6 hours, `GET
  https://registry.npmjs.org/lochub/latest`. No personal data is sent. No checks with `CI`,
  `NO_UPDATE_NOTIFIER` or `LOCALHUB_NO_UPDATE` set, and only for the panel or terminal UI (not
  `lochub run`, `mcp` or the tests).
- **How it was installed** decides the command, from where LocalHub's files are: npm
  (`npm install -g lochub@latest`), pnpm (`pnpm add -g`), yarn (`yarn global add`), bun
  (`bun add -g`). `npx` (nothing to install: the next `npx lochub@latest` is new), a git checkout
  (`git pull`) and anything else get a message instead of an update.
- **Automatic:** a newer version is installed in the background. The running LocalHub keeps
  running the version it started with (the panel's files are read into memory at start), shows
  "0.8.2 installed · Restart now", and the next start runs the new version. An update never
  stops running dev servers without the user asking.
- **Update now:** installs, then restarts LocalHub. Scripts LocalHub had running are started
  again by the new version. In a terminal the new version takes over the same terminal; in the
  background it starts detached. Where LocalHub cannot restart itself (MCP), it says so.
- **Only `latest`**, never a downgrade. Only the token-protected panel and the terminal UI can
  install or restart; MCP tools cannot.
- **Release notes:** the panel's Updates page lists every version in `CHANGELOG.md` (shipped in
  the package), newest first, each with its sections (Added, Changed, Fixed...). For a version not
  installed yet, the notes come from the release tag's `CHANGELOG.md` on GitHub.
- **Everywhere:** the panel's sidebar shows the update, the Updates page has the status and the
  history, Settings has the switch with the warning. The terminal UI shows it in the header, `U`
  updates, and its Settings tab has the switch with the same warning. `lochub update` updates
  from the command line.

## Left to the builder

The page layout, the exact strings (8 languages), how much of the npm output is shown.
