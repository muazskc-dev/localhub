// "Start LocalHub when I sign in": runs `lochub --web --no-open` in the background at sign-in,
// through the place each system already has for it. Nothing runs as administrator.
//   Windows: a script in the Startup folder (WScript runs it without a console window)
//   macOS:   a LaunchAgent in ~/Library/LaunchAgents
//   Linux:   an autostart entry in ~/.config/autostart
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.join(import.meta.dirname, '..', 'bin', 'localhub.js');
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Where the entry goes and what it says, for a platform. */
export function autostartFile(platform = process.platform, { node = process.execPath, script = SCRIPT, home = os.homedir(), env = process.env } = {}) {
  if (platform === 'win32') {
    const dir = path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    const q = (s) => s.replace(/"/g, '""');
    return {
      path: path.join(dir, 'LocalHub.vbs'),
      content: `' Starts LocalHub in the background when you sign in. Remove it in LocalHub's Settings.\r\nCreateObject("WScript.Shell").Run """${q(node)}"" ""${q(script)}"" --web --no-open", 0, False\r\n`,
    };
  }
  if (platform === 'darwin') {
    return {
      path: path.join(home, 'Library', 'LaunchAgents', 'dev.localhub.plist'),
      content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.localhub</string>
  <key>ProgramArguments</key>
  <array><string>${xml(node)}</string><string>${xml(script)}</string><string>--web</string><string>--no-open</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`,
    };
  }
  return {
    path: path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart', 'localhub.desktop'),
    content: `[Desktop Entry]\nType=Application\nName=LocalHub\nComment=Start LocalHub in the background\nExec="${node}" "${script}" --web --no-open\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n`,
  };
}

export const isAutostart = (opts) => fs.existsSync(autostartFile(process.platform, opts).path);

/**
 * Adds or removes the entry. `temporary` warns that LocalHub runs from npx's cache, which can be
 * cleaned up: a global install keeps the path.
 */
export function setAutostart(on, opts) {
  const { path: file, content } = autostartFile(process.platform, opts);
  if (on) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  } else fs.rmSync(file, { force: true });
  return { enabled: on, path: file, temporary: on && /[\\/]_npx[\\/]/.test(opts?.script ?? SCRIPT) };
}
