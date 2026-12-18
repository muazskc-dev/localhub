#!/usr/bin/env node
// The entry point of the lochub and localhub commands. It only checks the Node version, in syntax
// any Node can read, so an old Node gets a clear message instead of an error from deep inside.
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(`LocalHub needs Node.js 22 or newer; this is Node.js ${process.versions.node}.\nInstall the current LTS from https://nodejs.org (or run: nvm install --lts), then run lochub again.`);
  process.exit(1);
}
await import('../src/cli.js');
