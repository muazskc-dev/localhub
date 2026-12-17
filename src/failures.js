// Scripts that exited with an error: what broke, in one line, and the output around it, kept
// so the panel, the terminal UI and coding agents (MCP get_failures) can help fix it.

const ANSI = /\x1b\[[0-9;]*m/g;
const KEEP_LINES = 60;
const KEEP_FAILURES = 20;
// Lines that state an error, strongest first: "TypeError: x", "error TS2304", "npm error", "✘ [ERROR]".
const STRONG = /^(?:[\w.$]*(?:Error|Exception)\b|error\b|ERR!|\[error\]|✘|×|✖|fatal\b)/i;
const LOOSE = /\b(?:error|exception|failed|cannot|unable to|not found|EADDRINUSE|ENOENT|EACCES)\b/i;

/** The line that says what went wrong: the first error-like line, else the last on stderr. */
export function summarize(lines) {
  const plain = lines
    .filter((l) => l.stream !== 'system')
    .map((l) => ({ stream: l.stream, text: l.text.replace(ANSI, '').trim() }))
    .filter((l) => l.text && !/^at\s/.test(l.text) && !l.text.startsWith('> ')); // stack frames, npm's echo of the command
  const pick = plain.find((l) => STRONG.test(l.text)) ?? plain.find((l) => LOOSE.test(l.text))
    ?? plain.filter((l) => l.stream === 'err').at(-1) ?? plain.at(-1);
  return pick ? pick.text.slice(0, 300) : '';
}

/** A Markdown block to paste into an AI assistant. */
export function forAi(f) {
  return [
    `My dev script failed. Find the cause and the fix.`,
    '',
    `- Project: ${f.project} (${f.path})`,
    `- Command: \`${f.command}\` (script "${f.script}")`,
    `- Exit code: ${f.exitCode ?? 'killed'}`,
    `- Error: ${f.summary || 'see the output'}`,
    '',
    'Last lines of output:',
    '',
    '```',
    ...f.lines,
    '```',
  ].join('\n');
}

export class Failures {
  constructor() {
    this.list = [];
    this.seq = 0;
  }

  /**
   * Records a run that ended badly; returns the failure, or null when it ended well or was stopped.
   * @param {{ projectId: string, script: string, exitCode: number | null, stopped?: boolean, status: string }} run
   * @param {{ name: string, path: string }} project
   * @param {string} command
   * @param {{ stream: string, text: string }[]} lines
   */
  add(run, project, command, lines) {
    if (run.status === 'running' || run.stopped || run.exitCode === 0) return null;
    const failure = {
      id: ++this.seq, projectId: run.projectId, project: project.name, path: project.path, script: run.script, command,
      exitCode: run.exitCode, at: Date.now(), summary: summarize(lines),
      lines: lines.slice(-KEEP_LINES).map((l) => l.text.replace(ANSI, '')),
    };
    failure.prompt = forAi(failure);
    this.list.unshift(failure);
    this.list.length = Math.min(this.list.length, KEEP_FAILURES);
    return failure;
  }

  clear() {
    this.list = [];
  }
}
