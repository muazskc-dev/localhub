// HTTP client for a running LocalHub server, used by the terminal UI and the CLI.
// It reads the per-run token from the panel page, exactly as the browser does.

const TOKEN = /name="localhub-token" content="([0-9a-f]{64})"/;

export async function isLocalHub(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    return (await res.json()).app === 'localhub';
  } catch {
    return false;
  }
}

export async function connect(port) {
  const base = `http://127.0.0.1:${port}`;
  const page = await (await fetch(`${base}/`)).text();
  const token = TOKEN.exec(page)?.[1];
  if (!token) throw new Error(`no LocalHub panel answered on port ${port}`);

  async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { 'X-LocalHub-Token': token, ...(body && { 'Content-Type': 'application/json', Origin: base }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, body: data });
    return data;
  }

  // Server-sent events over fetch; reconnects until `signal` aborts.
  async function events(onEvent, signal) {
    while (!signal.aborted) {
      try {
        const res = await fetch(`${base}/api/events?token=${token}`, { signal });
        const decoder = new TextDecoder();
        let buf = '';
        for await (const chunk of res.body) {
          buf += decoder.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event && data) onEvent(event, JSON.parse(data));
          }
        }
      } catch {
        // stream ended or server restarting: retry below
      }
      if (!signal.aborted) await new Promise((r) => setTimeout(r, 1000));
    }
  }

  return {
    base,
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body ?? {}),
    events,
  };
}
