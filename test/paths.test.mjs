// one-home: vendored do-it-paths resolver is byte-identical to the canonical file and passes the golden vectors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, run, tmp, rm, write, git } from './helpers.mjs';
import * as js from '../plugins/doc-it/lib/do-it-paths.mjs';
import { runVectors } from './paths/vectors-runner.mjs';

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('OH-01 vendored module, vectors and runner match the pinned sha256 (do-it 12385e2, 1.3.0)', () => {
  assert.equal(sha(path.join(REPO, 'plugins/doc-it/lib/do-it-paths.mjs')), '19b59ace87649825bae9c3605b3657008b4973cb9b9d1002fac43427baf6553d');
  assert.equal(sha(path.join(REPO, 'test/paths/vectors.json')), '1fdbb13a9f0343fb439489475fa866c11998bdeb380e12f5fd0d98b2262f1ffd');
  assert.equal(sha(path.join(REPO, 'test/paths/vectors-runner.mjs')), '973811ae08f0748e84341b032611657843d8345017867db09c337253b7535517');
  assert.equal(js.DO_IT_PATHS_VERSION, '1.3.0');
});

test('OH-02 golden vectors (JS)', (t) => {
  const r = runVectors({ vectorsFile: path.join(REPO, 'test/paths/vectors.json'), js, pyDir: null });
  assert.deepEqual(r.failures, []);
  if (r.python === 'missing') t.diagnostic('IMPLEMENTED-NOT-VERIFIED: python3 missing');
});

test('OH-03 grep gate: no shipped file names an old stage folder except as legacy', () => {
  const OLD = /\.plan-it\/|\.taskstate|\.build-it-reports|\.fable-it-reports|\.review-it\b|\.conclude-it|\.deploy-it/;
  const ok = /legacy|until `do-it migrate`|not yet migrated|old folder|older ledgers/i;
  const files = [];
  const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else files.push(p); } };
  walk(path.join(REPO, 'plugins'));
  for (const f of ['README.md', 'docs/STANDARD.md']) files.push(path.join(REPO, f));
  const hits = [];
  for (const f of files) {
    if (f.endsWith('lib/do-it-paths.mjs')) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (OLD.test(l) && !ok.test(l)) hits.push(`${path.relative(REPO, f)}:${i + 1}`); });
  }
  assert.deepEqual(hits, []);
});

test('OH-A5 check okf without --root scans the repo the working directory is in, even when DO_IT_PROJECT_DIR names a non-git parent', () => {
  const parent = fs.realpathSync(tmp());
  try {
    const repo = path.join(parent, 'repo');
    fs.mkdirSync(repo);
    git(repo, 'init', '-q');
    write(path.join(repo, '.agents', 'history', 'card.md'), 'no frontmatter here\n');
    const r = run(['check', 'okf', '--json'], { cwd: repo, env: { ...process.env, DO_IT_PROJECT_DIR: parent } });
    assert.equal(r.code, 1, r.out + r.err);
    assert.match(r.out, /card\.md/);
  } finally { rm(parent); }
});
