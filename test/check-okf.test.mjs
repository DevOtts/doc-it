// doc-it check okf: the five rules of one-home CONTRACT section 7, exit codes, default folders, legacy fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, rm, run, write, git } from './helpers.mjs';

const GOOD = '---\ntype: "Build Report"\ntitle: "Run 1"\ndescription: "One run."\ntags: [build-it, report]\ngenerated: { by: "build-it/4.4.0", at: "2026-12-17T10:00:00Z" }\nsources:\n  - { id: ev, resource: .do-it/build/state/evidence.md }\nverified: { by: "process:build-it", at: "2026-12-17T10:05:00Z" }\nx-build-it-run: "r1"\n---\n# Run 1\n';
const withRoot = (fn) => { const root = tmp('doc-it-okf-'); try { return fn(root); } finally { rm(root); } };
const ids = (j) => j.findings.map((f) => `${f.rule}@${f.path}:${f.line}`);

test('OKF-C01 a conformant concept, a root index with okf_version, a log and a README are clean (exit 0)', () => withRoot((root) => {
  write(path.join(root, 'b/report.md'), GOOD);
  write(path.join(root, 'b/index.md'), '---\nokf_version: "0.3"\ntitle: Bundle\n---\n# 2026-12\n\n* [Run 1](report.md) - One run.\n');
  write(path.join(root, 'b/log.md'), '# Log\n\n## 2026-12-17\n* **Creation**: [Run 1](report.md)\n\n## 2026-12-01\n* x\n');
  write(path.join(root, 'b/README.md'), '# not a concept\n');
  const r = run(['check', 'okf', '--root', root, 'b', '--json']);
  assert.equal(r.code, 0, r.out + r.err);
  const j = JSON.parse(r.out);
  assert.equal(j.concepts, 1); assert.deepEqual(j.skipped, ['b/README.md']); assert.deepEqual(j.findings, []);
  assert.match(run(['check', 'okf', '--root', root, 'b']).out, /^clean \(4 file\(s\), 1 concept\(s\)\)$/m);
}));

test('OKF-C02 OKF-1 no frontmatter / not on line 1 / unclosed block', () => withRoot((root) => {
  write(path.join(root, 'b/none.md'), '# hi\n');
  write(path.join(root, 'b/late.md'), '\n---\ntype: A\n---\n');
  write(path.join(root, 'b/open.md'), '---\ntype: A\n# no close\n');
  const j = JSON.parse(run(['check', 'okf', '--root', root, 'b', '--json']).out);
  assert.deepEqual(ids(j), ['OKF-1@b/late.md:1', 'OKF-1@b/none.md:1', 'OKF-1@b/open.md:1']);
}));

test('OKF-C03 OKF-2 parse failures: duplicate key, unclosed list, tab indentation, bad indent', () => withRoot((root) => {
  write(path.join(root, 'b/dup.md'), '---\ntype: A\ntype: B\n---\n');
  write(path.join(root, 'b/list.md'), '---\ntype: A\ntags: [a, b\n---\n');
  write(path.join(root, 'b/tab.md'), '---\ntype: A\nsources:\n\t- x\n---\n');
  write(path.join(root, 'b/indent.md'), '---\ntype: A\n  title: x\n---\n');
  const r = run(['check', 'okf', '--root', root, 'b']);
  assert.equal(r.code, 1);
  const j = JSON.parse(run(['check', 'okf', '--root', root, 'b', '--json']).out);
  assert.deepEqual(ids(j), ['OKF-2@b/dup.md:1', 'OKF-2@b/indent.md:1', 'OKF-2@b/list.md:1', 'OKF-2@b/tab.md:1']);
  assert.match(j.findings[0].message, /line 3: duplicate key "type"/);
}));

test('OKF-C04 OKF-3 type missing, empty, null or not a string', () => withRoot((root) => {
  write(path.join(root, 'b/missing.md'), '---\ntitle: x\n---\n');
  write(path.join(root, 'b/empty.md'), '---\ntype: ""\n---\n');
  write(path.join(root, 'b/null.md'), '---\ntype:\n---\n');
  write(path.join(root, 'b/num.md'), '---\ntype: 12\n---\n');
  write(path.join(root, 'b/ok.md'), '---\ntype: A\n---\n');
  const j = JSON.parse(run(['check', 'okf', '--root', root, 'b', '--json']).out);
  assert.deepEqual(ids(j), ['OKF-3@b/empty.md:1', 'OKF-3@b/missing.md:1', 'OKF-3@b/null.md:1', 'OKF-3@b/num.md:1']);
}));

test('OKF-C05 OKF-4 reserved names: index/log as a concept, nested index with frontmatter, log with frontmatter', () => withRoot((root) => {
  write(path.join(root, 'b/index.md'), '---\ntype: Index\n---\n');
  write(path.join(root, 'b/sub/index.md'), '---\nokf_version: "0.3"\n---\n');
  write(path.join(root, 'b/log.md'), '---\nokf_version: "0.3"\n---\n## 2026-12-17\n');
  write(path.join(root, 'c/index.md'), '---\nokf_version: "0.3"\n---\n# x\n'); // bundle root of c: allowed
  const j = JSON.parse(run(['check', 'okf', '--root', root, 'b', 'c', '--json']).out);
  assert.deepEqual(ids(j), ['OKF-4@b/index.md:1', 'OKF-4@b/log.md:1', 'OKF-4@b/sub/index.md:1']);
}));

test('OKF-C06 OKF-5 log headings: not a date, impossible date, older above newer; fenced headings ignored', () => withRoot((root) => {
  write(path.join(root, 'b/log.md'), '# Log\n\n## 2026-12-01\n\n## 2026-12-17\n\n## 2026-02-30\n\n## last week\n\n```\n## 2030-01-01\n```\n\n### 2027-01-01\n');
  const j = JSON.parse(run(['check', 'okf', '--root', root, 'b', '--json']).out);
  assert.deepEqual(ids(j), ['OKF-5@b/log.md:5', 'OKF-5@b/log.md:7', 'OKF-5@b/log.md:9']);
}));

test('OKF-C07 YAML shapes producers write all parse: block lists, nested maps, | blocks, comments, single quotes', () => withRoot((root) => {
  write(path.join(root, 'b/y.md'), '---\n# a comment\ntype: \'Deploy Profile\'\ntags:\n  - a\n  - "b: c"\nsources:\n  - id: s1\n    resource: ./a.md\n    last_modified: "2026-12-17"\ngenerated:\n  by: "deploy-it/1.2.1"\n  at: "2026-12-17T10:00:00Z"\nx-note: |\n  line one\n  line two\nstatus: stable # lifecycle\n---\nbody\n');
  const r = run(['check', 'okf', '--root', root, 'b', '--json']);
  assert.equal(r.code, 0, r.out);
}));

test('OKF-C08 usage: a missing path exits 2; --help works; an explicit file works; no config is needed', () => withRoot((root) => {
  assert.equal(run(['check', 'okf', '--root', root, 'nope']).code, 2);
  assert.match(run(['check', 'okf', '--help']).out, /OKF-1.*OKF-5/s);
  write(path.join(root, 'one.md'), GOOD);
  assert.equal(run(['check', 'okf', '--root', root, 'one.md']).code, 0);
  assert.ok(!fs.existsSync(path.join(root, '.doc-it')), 'read-only: nothing written');
}));

test('OKF-C09 dot folders and symlinks below a bundle are not part of it', () => withRoot((root) => {
  write(path.join(root, 'b/.hidden/bad.md'), 'no frontmatter\n');
  write(path.join(root, 'outside/bad.md'), 'no frontmatter\n');
  fs.symlinkSync(path.join(root, 'outside'), path.join(root, 'b/link'));
  write(path.join(root, 'b/ok.md'), GOOD);
  assert.equal(run(['check', 'okf', '--root', root, 'b']).code, 0);
}));

test('OKF-C10 default folders come from the resolver: new folders, and a legacy folder with a notice', () => withRoot((root) => {
  git(root, 'init', '-q');
  write(path.join(root, '.agents/history/index.md'), '---\nokf_version: "0.3"\n---\n# 2026-12\n');
  write(path.join(root, '.do-it/build/reports/r.md'), GOOD);
  write(path.join(root, '.do-it/review/state/bad.md'), 'plain\n');
  write(path.join(root, '.deploy-it/profile.md'), '---\ntitle: no type\n---\n'); // legacy deploy folder, still in use
  write(path.join(root, '.do-it/build/state/evidence.md'), 'not checked: build state is working data\n');
  const r = run(['check', 'okf', '--root', root, '--json']);
  assert.equal(r.code, 1);
  const j = JSON.parse(r.out);
  assert.deepEqual(ids(j), ['OKF-1@.do-it/review/state/bad.md:1', 'OKF-3@.deploy-it/profile.md:1']);
  assert.match(r.err, /legacy folder .*\.deploy-it in use \u2014 run do-it migrate/);
  assert.equal(j.checked, 4);
}));

test('OKF-C11 clean default run on an empty project is exit 0', () => withRoot((root) => {
  git(root, 'init', '-q');
  const r = run(['check', 'okf', '--root', root]);
  assert.equal(r.code, 0); assert.match(r.out, /clean \(0 file/);
}));

test('OKF-C12 generated templates of the family shape pass (frontmatter profile of CONTRACT section 7)', () => withRoot((root) => {
  const card = '---\ntype: Session Card\ntitle: Ship the thing\ndescription: One session.\ntags: [ship]\ngenerated: { by: "conclude-it/2.4.0", at: "2026-12-17T10:00:00Z" }\nsession: s1\nalias: a\nsession_id: 0179ftV\nproject: p\ncwd: /x\ndate: 2026-12-17\nx-conclude-it-outcome: shipped-closed\nx-do-it-run: r-1\nstatus: stable\n---\n# Ship the thing\n';
  write(path.join(root, 'h/a/2026-12-17--ship.md'), card);
  assert.equal(run(['check', 'okf', '--root', root, 'h']).code, 0);
}));
