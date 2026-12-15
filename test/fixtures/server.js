'use strict';
// Test fixture: a dev-server stand-in on a random 127.0.0.1 port.
// `node server.js hang` accepts connections but never answers (a stuck server).
// `node server.js tree` also starts a child server, to test process-tree termination.
const http = require('node:http');
const { spawn } = require('node:child_process');

const mode = process.argv[2];
const server = http.createServer((req, res) => {
  if (mode !== 'hang') res.end('ok');
});

server.listen(Number(process.env.LOCALHUB_FIXTURE_PORT) || 0, '127.0.0.1', () => {
  const info = { pid: process.pid, port: server.address().port };
  if (mode !== 'tree') return console.log(JSON.stringify(info));
  const child = spawn(process.execPath, [__filename], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.once('data', (d) => {
    const c = JSON.parse(d);
    console.log(JSON.stringify({ ...info, childPid: c.pid, childPort: c.port }));
  });
});
