// Python, Go, Rust and custom-command projects: detection, tasks and command lines. Temp folders only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as projects from '../src/projects.js';
import { programFor } from '../src/runner.js';
import { projectSettings, applyPatch } from '../src/settings.js';

const IS_WIN = process.platform === 'win32';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-adapters-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function folder(name, files) {
  const dir = path.join(tmp, name);
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
  return dir;
}
const cmd = (info, name) => programFor(info.tasks[name], info.pm ?? 'npm').join(' ');

test('python: Django, FastAPI and Flask through the project tool', () => {
  const django = projects.inspect(folder('shop', { 'manage.py': '', 'requirements.txt': 'Django>=5\npytest\n' }));
  assert.equal(django.kind, 'python');
  assert.equal(django.framework, 'Django');
  assert.equal(django.main, 'runserver');
  assert.equal(cmd(django, 'runserver'), `${IS_WIN ? 'python' : 'python3'} manage.py runserver`);
  assert.ok(django.tasks.test);
  assert.match(django.install.display, /pip install -r requirements\.txt/);

  const api = projects.inspect(folder('api', {
    'pyproject.toml': '[project]\nname = "orders-api"\ndependencies = ["fastapi>=0.110", "uvicorn"]\n',
    'uv.lock': '', 'app/main.py': 'from fastapi import FastAPI\n\napi: FastAPI = FastAPI()\n',
  }));
  assert.equal(api.name, 'orders-api');
  assert.equal(api.framework, 'FastAPI');
  assert.equal(cmd(api, 'dev'), 'uv run python -m uvicorn app.main:api --reload');
  assert.equal(api.install.display, 'uv sync');
  assert.equal(api.needsInstall, 'virtual environment is missing');

  const flask = projects.inspect(folder('blog', { 'requirements.txt': 'flask==3.0\n', 'poetry.lock': '' }));
  assert.equal(cmd(flask, 'dev'), 'poetry run python -m flask run --debug');
  // "flask-cors" alone is not Flask; a plain library has nothing to start.
  const lib = projects.inspect(folder('lib', { 'requirements.txt': 'flask-cors\nrequests\n' }));
  assert.equal(lib.framework, null);
  assert.equal(lib.main, null);
});

test('go and rust: run, test, build and one task per command or binary', () => {
  const svc = projects.inspect(folder('svc', {
    'go.mod': 'module github.com/acme/billing\n\nrequire github.com/gin-gonic/gin v1.10.0\n',
    'main.go': 'package main\n\nfunc main() {}\n', 'cmd/worker/main.go': 'package main\n',
  }));
  assert.equal(svc.name, 'billing');
  assert.equal(svc.framework, 'Gin');
  assert.equal(svc.main, 'run');
  assert.equal(cmd(svc, 'run:worker'), 'go run ./cmd/worker');
  assert.equal(cmd(svc, 'test'), 'go test ./...');

  const crate = projects.inspect(folder('crate', {
    'Cargo.toml': '[package]\nname = "ingest"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.8"\n\n[[bin]]\nname = "migrate"\npath = "src/migrate.rs"\n',
    'src/main.rs': 'fn main() {}',
  }));
  assert.equal(crate.name, 'ingest');
  assert.equal(crate.framework, 'Axum');
  assert.equal(cmd(crate, 'run'), 'cargo run');
  assert.equal(cmd(crate, 'run:migrate'), 'cargo run --bin migrate');
  assert.equal(crate.install.display, 'cargo fetch');
});

test('a folder with several kinds merges them; clashing names get the kind in front', () => {
  const dir = folder('full', {
    'package.json': JSON.stringify({ name: 'web', scripts: { dev: 'vite', test: 'vitest' } }),
    'go.mod': 'module api\n', 'main.go': 'package main\n',
  });
  const info = projects.inspect(dir);
  assert.deepEqual(info.kinds, ['node', 'go']);
  assert.equal(info.main, 'dev');
  assert.equal(info.scripts.test, 'vitest');
  assert.equal(info.scripts['go:test'], 'go test ./...');
  assert.equal(info.scripts.run, 'go run .');
  assert.ok(projects.scanRoot(tmp).includes(dir));
  assert.equal(projects.findProjectRoot(path.join(dir, 'internal', 'x.go')), dir);
});

test('custom commands: validated, merged and run as program plus arguments', () => {
  assert.throws(() => projectSettings({ commands: { dev: 'make dev && rm -rf /' } }), /characters LocalHub does not pass on/);
  assert.throws(() => projectSettings({ commands: { install: 'make deps' } }), /kept for installing/);
  const { commands } = projectSettings({ commands: { dev: 'air  -c .air.toml' } });
  assert.deepEqual(commands, { dev: 'air -c .air.toml' });

  const p = applyPatch({}, { commands });
  applyPatch(p, { commands: { serve: 'deno task serve' } });
  applyPatch(p, { commands: { serve: '' } });
  assert.deepEqual(p.commands, { dev: 'air -c .air.toml' });

  const info = projects.withCommands(projects.inspect(folder('plain', {})), p.commands);
  assert.equal(info.main, 'dev');
  assert.deepEqual(programFor(info.tasks.dev, 'npm', ['--verbose']), ['air', '-c', '.air.toml', '--verbose']);
});
