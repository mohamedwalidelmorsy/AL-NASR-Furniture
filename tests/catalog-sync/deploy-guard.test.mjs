// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cli = path.resolve(import.meta.dirname, '../../scripts/catalog-sync/cli.mjs');
let dir, live;
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-guard-'));
  git('init', '-q', '--object-format=sha1', '-b', 'main');
  git('config', 'user.name', 'Guard test');
  git('config', 'user.email', 'guard@example.invalid');
  git('config', 'commit.gpgSign', 'false');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  live = git('rev-parse', 'HEAD');
  // Exercise the real CLI and Git. Only the two read-only Worker responses are fixtures.
  fs.writeFileSync(path.join(dir, 'worker.mjs'), `
    globalThis.fetch = async (url) => {
      if (url.endsWith('/deployments')) return Response.json({ result: { deployments: [
        { versions: [{ percentage: 100, version_id: 'fixture' }] }
      ] } });
      if (url.endsWith('/versions/fixture')) return Response.json({ result: { annotations: {
        'workers/tag': JSON.parse(process.env.TEST_TAG), 'workers/message': 'git-' + process.env.TEST_HEAD
      } } });
      throw new Error('Unexpected request');
    };
  `);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function guard(tag, mode = 'sync', target = 'production') {
  const output = path.join(dir, 'outputs');
  fs.writeFileSync(output, '');
  const run = spawnSync(process.execPath, ['--import', './worker.mjs', cli, 'deploy-guard', '--worker', 'test', '--mode', mode, '--target', target], {
    cwd: dir, encoding: 'utf8',
    env: {
      PATH: process.env.PATH, GIT_DIR: path.join(dir, '.git'), GIT_WORK_TREE: dir, GITHUB_OUTPUT: output,
      CLOUDFLARE_ACCOUNT_ID: 'test', CLOUDFLARE_API_TOKEN: 'test', TEST_TAG: JSON.stringify(tag), TEST_HEAD: git('rev-parse', 'HEAD'),
    },
  });
  const info = run.stderr.split('\n').find((s) => s.includes('"event":"deploy_guard"'));
  expect(info, run.stderr).toBeTruthy();
  const outputs = Object.fromEntries(fs.readFileSync(output, 'utf8').trim().split('\n').map((s) => s.split('=')));
  return { status: run.status, ...JSON.parse(info), ...outputs };
}

function change(file) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), 'change');
  git('add', file);
  git('commit', '-qm', file);
}

const blocked = { status: 3, allowed: 'false', code_changes: 'true' };

describe('catalog deploy guard', () => {
  it('recognizes the live second parent after a no-ff merge with the same tree', () => {
    git('switch', '-qc', 'feature');
    change('src/contact.ts');
    live = git('rev-parse', 'HEAD');
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'merge', 'feature');
    const tag = 'git-' + live.slice(0, 7);
    expect(guard(tag)).toMatchObject({ status: 0, liveSha: live, live_tag: tag, allowed: 'true', needs_deploy: 'false', code_changes: 'false' });
  });

  it('accepts bare and prefixed SHA values for catalog-only changes', () => {
    change('src/data/catalog/products.json');
    for (const tag of [live.slice(0, 7), live, 'git-' + live.slice(0, 12), 'git-' + live]) {
      expect(guard(tag)).toMatchObject({ status: 0, liveSha: live, allowed: 'true', needs_deploy: 'true', code_changes: 'false' });
    }
  });

  it('keeps site changes blocked in sync and dry-run and preserves release and staging decisions', () => {
    change('src/contact.ts');
    const tag = 'git-' + live.slice(0, 7);
    for (const mode of ['sync', 'dry-run']) expect(guard(tag, mode)).toMatchObject({ ...blocked, liveSha: live, codeFiles: ['src/contact.ts'] });
    expect(guard(tag, 'release')).toMatchObject({ status: 0, allowed: 'true', code_changes: 'true' });
    expect(guard(tag, 'sync', 'staging')).toMatchObject({ status: 0, allowed: 'true', code_changes: 'true' });
  });

  it('rejects missing or malformed tags, revision expressions, unknown objects and non-commits despite a valid message', () => {
    const short = live.slice(0, 7);
    for (const tag of [null, '', 'HEAD', 'git-HEAD', short.slice(0, 6), 'git-' + short + '-extra', live + '^0', '0'.repeat(40), git('rev-parse', 'HEAD^{tree}')]) {
      expect(guard(tag), String(tag)).toMatchObject({ ...blocked, liveSha: null });
    }
  });

  it('rejects a known commit outside HEAD history even with an identical tree', () => {
    git('switch', '-qc', 'other');
    git('commit', '-q', '--allow-empty', '-m', 'other');
    const other = git('rev-parse', 'HEAD');
    git('switch', '-q', 'main');
    expect(guard(other)).toMatchObject({ ...blocked, liveSha: null });
  });

  it('fails closed if a shallow boundary prevents proving ancestry', () => {
    git('commit', '-q', '--allow-empty', '-m', 'shallow tip');
    fs.writeFileSync(path.join(dir, '.git', 'shallow'), git('rev-parse', 'HEAD') + '\n');
    expect(git('rev-parse', '--is-shallow-repository')).toBe('true');
    expect(guard('git-' + live)).toMatchObject({ ...blocked, liveSha: null });
  });

  it('blocks an ambiguous short ID even when one matching commit is HEAD', () => {
    // These two fixed commit messages give the same seven-digit prefix on the empty tree.
    const tree = git('rev-parse', 'HEAD^{tree}');
    const who = 'Test <test@example.invalid> 1700000000 +0000';
    const ids = [21283, 24582].map((n) => execFileSync('git', ['hash-object', '-w', '-t', 'commit', '--stdin'], {
      cwd: dir, encoding: 'utf8', input: `tree ${tree}\nauthor ${who}\ncommitter ${who}\n\ncollision ${n}\n`,
    }).trim());
    expect(ids[0].slice(0, 7)).toBe(ids[1].slice(0, 7));
    git('update-ref', 'HEAD', ids[0]);
    expect(guard('git-' + ids[0].slice(0, 7))).toMatchObject({ ...blocked, liveSha: null });
    expect(guard(ids[0])).toMatchObject({ status: 0, liveSha: ids[0], needs_deploy: 'false' });
  });

  it('does not let a similarly named Git ref hide unreleased code', () => {
    change('src/contact.ts');
    const tag = 'git-' + live.slice(0, 7);
    git('tag', tag);
    git('tag', live.slice(0, 7));
    expect(guard(tag)).toMatchObject({ ...blocked, liveSha: live });
  });
});
