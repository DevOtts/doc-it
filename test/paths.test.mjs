// one-home: vendored do-it-paths resolver is byte-identical to the canonical file and passes the golden vectors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import * as js from '../plugins/doc-it/lib/do-it-paths.mjs';
import { runVectors } from './paths/vectors-runner.mjs';

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('OH-01 vendored module, vectors and runner match the pinned sha256 (do-it e83e1c5)', () => {
  assert.equal(sha(path.join(REPO, 'plugins/doc-it/lib/do-it-paths.mjs')), 'a3d6e0edf04e7bf5f3725eab5a7571d5c1500c7e75076bc106009320e907446e');
  assert.equal(sha(path.join(REPO, 'test/paths/vectors.json')), '7eb8da3fbb96d49d1d2ada87bddd0d4e08e3312f6f56f8b4f3f8f02dfc36c1cc');
  assert.equal(sha(path.join(REPO, 'test/paths/vectors-runner.mjs')), 'b562a851c633dad168c97811689806f873f4213541ef465ae5e5b5f4bdc5d4d2');
  assert.equal(js.DO_IT_PATHS_VERSION, '1.0.0');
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
