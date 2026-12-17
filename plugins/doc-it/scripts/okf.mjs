// OKF v0.3 conformance for the Markdown the *-it family generates (one-home CONTRACT section 7).
// Zero dependencies. Authored by DevOtts (https://github.com/DevOtts).
//
// Rules (ids are stable):
//   OKF-1 frontmatter-line-1   a .md file that is not exempt starts with a line that is exactly `---` and the block closes
//   OKF-2 frontmatter-parses   the block parses as a YAML mapping (no duplicate keys, no tab indentation, quotes and brackets balance)
//   OKF-3 type-required        `type` is a non-empty string
//   OKF-4 reserved-name        index.md and log.md are never concepts (no `type`); only a bundle-root index.md may have frontmatter
//   OKF-5 log-dates            log.md `## ` headings are `YYYY-MM-DD` real dates, newest first
// A file whose name is README.md, CHANGELOG.md, SKILL.md, AGENTS.md, CLAUDE.md, CONTRIBUTING.md or LICENSE.md is not a
// concept (OKF 3.2): it is skipped when it has no frontmatter and checked like any other file when it does.

export const OKF_RULES = ['OKF-1', 'OKF-2', 'OKF-3', 'OKF-4', 'OKF-5'];
export const NON_CONCEPT_NAMES = ['README.md', 'CHANGELOG.md', 'SKILL.md', 'AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'LICENSE.md'];

class YamlError extends Error {}
const fail = (msg, line) => { throw new YamlError(line ? `line ${line}: ${msg}` : msg); };

// ---- a small YAML 1.2 reader: block mappings and lists, flow [] and {}, quoted and plain scalars, | and > blocks ----
function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\' && q === '"') i++; else if (c === q) { if (q === "'" && s[i + 1] === "'") i++; else q = null; } }
    else if (c === '"' || c === "'") { if (i === 0 || /[\s,[{:]/.test(s[i - 1])) q = c; }
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
  }
  return s;
}
function plain(s) {
  const t = s.trim();
  if (t === '' || t === '~' || /^null$/i.test(t)) return null;
  if (/^(true|false)$/i.test(t)) return /^true$/i.test(t);
  if (/^[-+]?(\d+)(\.\d*)?([eE][-+]?\d+)?$/.test(t) || /^0x[0-9a-fA-F]+$/.test(t)) return Number(t);
  return t;
}
function dq(s, line) {
  try { return JSON.parse(s); } catch { return fail(`bad double-quoted string ${s.slice(0, 30)}`, line); }
}
// Flow parser over one string: returns [value, nextIndex].
function flow(s, i, line) {
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  ws();
  const c = s[i];
  if (c === '[') {
    const arr = []; i++; ws();
    if (s[i] === ']') return [arr, i + 1];
    for (;;) {
      let v; [v, i] = flow(s, i, line); arr.push(v); ws();
      if (s[i] === ',') { i++; ws(); if (s[i] === ']') return [arr, i + 1]; continue; }
      if (s[i] === ']') return [arr, i + 1];
      return fail('unclosed or malformed [ ] list', line);
    }
  }
  if (c === '{') {
    const obj = {}; i++; ws();
    if (s[i] === '}') return [obj, i + 1];
    for (;;) {
      ws();
      let k;
      if (s[i] === '"' || s[i] === "'") [k, i] = flowScalar(s, i, line);
      else { const m = /^[^:,{}\[\]]+/.exec(s.slice(i)); if (!m) return fail('malformed { } mapping', line); k = m[0].trim(); i += m[0].length; }
      ws();
      if (s[i] !== ':') return fail(`missing ':' after key ${JSON.stringify(k)} in { }`, line);
      i++; ws();
      let v;
      if (s[i] === ',' || s[i] === '}') v = null; else [v, i] = flow(s, i, line);
      if (Object.prototype.hasOwnProperty.call(obj, k)) fail(`duplicate key ${JSON.stringify(k)}`, line);
      obj[k] = v; ws();
      if (s[i] === ',') { i++; ws(); if (s[i] === '}') return [obj, i + 1]; continue; }
      if (s[i] === '}') return [obj, i + 1];
      return fail('unclosed or malformed { } mapping', line);
    }
  }
  if (c === '"' || c === "'") return flowScalar(s, i, line);
  const m = /^[^,{}\[\]]+/.exec(s.slice(i));
  if (!m) return fail('empty flow value', line);
  return [plain(m[0]), i + m[0].length];
}
function flowScalar(s, i, line) {
  const q = s[i]; let j = i + 1;
  for (; j < s.length; j++) {
    if (s[j] === '\\' && q === '"') { j++; continue; }
    if (s[j] === q) { if (q === "'" && s[j + 1] === "'") { j++; continue; } break; }
  }
  if (j >= s.length) fail('unterminated quoted string', line);
  const raw = s.slice(i, j + 1);
  return [q === '"' ? dq(raw, line) : raw.slice(1, -1).replace(/''/g, "'"), j + 1];
}
function value(raw, line) {
  const t = stripComment(raw).trim();
  if (t === '') return null;
  if (/^[-?]\s*$/.test(t)) return null;
  if (t[0] === '[' || t[0] === '{' || t[0] === '"' || t[0] === "'") {
    const [v, end] = flow(t, 0, line);
    if (t.slice(end).trim() !== '') fail(`unexpected text after value: ${t.slice(end).trim().slice(0, 30)}`, line);
    return v;
  }
  if (/^[!&*]/.test(t)) fail('YAML tags, anchors and aliases are not accepted here', line);
  return plain(t);
}

// lines: [{ n, indent, text }] with blanks and full-line comments removed.
function block(lines, pos, indent) {
  if (pos.i >= lines.length) return null;
  const first = lines[pos.i];
  if (first.text.startsWith('- ') || first.text === '-') return blockList(lines, pos, first.indent);
  return blockMap(lines, pos, first.indent);
}
function blockScalar(lines, pos, parentIndent, style) {
  const parts = [];
  while (pos.i < lines.length && lines[pos.i].indent > parentIndent) parts.push(lines[pos.i++].text);
  return style.startsWith('|') ? parts.join('\n') : parts.join(' ');
}
function blockMap(lines, pos, indent, seed = null, seedLine = 0) {
  const map = seed || {};
  while (pos.i < lines.length) {
    const L = lines[pos.i];
    if (L.indent < indent) break;
    if (L.indent > indent) fail('bad indentation', L.n);
    if (L.text.startsWith('- ')) break;
    const m = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s:#][^:]*?)\s*:(?:\s+(.*)|$)/.exec(L.text);
    if (!m) fail(`expected "key: value", got ${JSON.stringify(L.text.slice(0, 40))}`, L.n);
    let key = m[1];
    if (key[0] === '"') key = dq(key, L.n); else if (key[0] === "'") key = key.slice(1, -1).replace(/''/g, "'");
    if (Object.prototype.hasOwnProperty.call(map, key)) fail(`duplicate key ${JSON.stringify(key)}`, L.n);
    pos.i++;
    const rest = (m[2] || '').trim();
    const restNoComment = stripComment(rest).trim();
    let v;
    if (/^[|>][-+0-9]*$/.test(restNoComment)) v = blockScalar(lines, pos, indent, restNoComment);
    else if (restNoComment === '') {
      const nxt = lines[pos.i];
      if (nxt && (nxt.indent > indent || (nxt.indent === indent && nxt.text.startsWith('- ')))) v = block(lines, pos, nxt.indent);
      else v = null;
    } else v = value(rest, L.n);
    map[key] = v;
  }
  return map;
}
function blockList(lines, pos, indent) {
  const list = [];
  while (pos.i < lines.length) {
    const L = lines[pos.i];
    if (L.indent < indent) break;
    if (L.indent > indent) fail('bad indentation', L.n);
    if (!(L.text.startsWith('- ') || L.text === '-')) break;
    const rest = L.text === '-' ? '' : L.text.slice(2);
    const itemIndent = indent + 2 + (rest.length - rest.trimStart().length);
    const body = rest.trimStart();
    pos.i++;
    if (body === '') {
      const nxt = lines[pos.i];
      list.push(nxt && nxt.indent > indent ? block(lines, pos, nxt.indent) : null);
    } else if (/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s:#\[{"'][^:]*?)\s*:(?:\s|$)/.test(body) && !/^[\[{]/.test(body)) {
      // "- key: v" opens an inline block mapping whose continuation keys sit at itemIndent.
      pos.i--; lines[pos.i] = { n: L.n, indent: itemIndent, text: body };
      list.push(blockMap(lines, pos, itemIndent));
    } else list.push(value(body, L.n));
  }
  return list;
}
export function parseYaml(text, offset = 0) {
  const raw = text.split(/\r?\n/);
  const lines = [];
  raw.forEach((l, k) => {
    if (/^\s*\t/.test(l)) fail('tab used for indentation', k + 1 + offset);
    const t = l.trim();
    if (t === '' || t.startsWith('#')) return;
    lines.push({ n: k + 1 + offset, indent: l.length - l.trimStart().length, text: l.trim() });
  });
  if (!lines.length) return {};
  if (lines[0].indent !== 0) fail('frontmatter must start at column 0', lines[0].n);
  const pos = { i: 0 };
  const v = block(lines, pos, 0);
  if (pos.i < lines.length) fail('could not read this line', lines[pos.i].n);
  if (v === null || typeof v !== 'object' || Array.isArray(v)) fail('frontmatter is not a mapping');
  return v;
}

// Splits a file into { fm, body, bodyLine } or { error }.
export function splitFrontmatter(text) {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = t.split('\n');
  if (lines[0].replace(/\r$/, '') !== '---') return { none: true };
  for (let i = 1; i < lines.length; i++) if (lines[i].replace(/\r$/, '') === '---') return { fm: lines.slice(1, i).join('\n'), bodyLine: i + 2 };
  return { unclosed: true };
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().startsWith(s);

// lintFile(name, text, { bundleRoot }) -> { skipped: bool, concept: bool, findings: [{rule, line, message}] }
export function lintFile(name, text, { bundleRoot = false } = {}) {
  const base = name.split('/').pop();
  const findings = [];
  const add = (rule, line, message) => findings.push({ rule, line, message });
  const reserved = base === 'index.md' || base === 'log.md';
  const sp = splitFrontmatter(text);

  if (reserved) {
    if (!sp.none) {
      if (sp.unclosed) add('OKF-1', 1, 'frontmatter does not close with a line that is exactly ---');
      else {
        let fm = null;
        try { fm = parseYaml(sp.fm, 1); } catch (e) { if (e instanceof YamlError) add('OKF-2', 1, `frontmatter does not parse (${e.message})`); else throw e; }
        if (fm && typeof fm.type === 'string' && fm.type.trim() !== '') add('OKF-4', 1, `${base} is a reserved name and cannot be a concept (it has type: ${JSON.stringify(fm.type)})`);
        else if (base === 'log.md') add('OKF-4', 1, 'log.md has no frontmatter');
        else if (!bundleRoot) add('OKF-4', 1, 'index.md has no frontmatter except the bundle-root index.md');
      }
    }
    if (base === 'log.md') {
      let prev = null; let inFence = false;
      text.split('\n').forEach((l, k) => {
        if (/^\s*(```|~~~)/.test(l)) { inFence = !inFence; return; }
        if (inFence) return;
        const m = /^##\s+(.*?)\s*$/.exec(l);
        if (!m || /^###/.test(l)) return;
        if (!isDate(m[1])) { add('OKF-5', k + 1, `log heading ${JSON.stringify(l.trim())} is not "## YYYY-MM-DD"`); return; }
        if (prev !== null && m[1] > prev) add('OKF-5', k + 1, `log date ${m[1]} is newer than the one above it (${prev}); newest first`);
        prev = m[1];
      });
    }
    return { skipped: false, concept: false, findings };
  }

  if (sp.none) {
    if (NON_CONCEPT_NAMES.includes(base)) return { skipped: true, concept: false, findings };
    add('OKF-1', 1, 'no frontmatter: the file must start with a line that is exactly ---');
    return { skipped: false, concept: false, findings };
  }
  if (sp.unclosed) { add('OKF-1', 1, 'frontmatter does not close with a line that is exactly ---'); return { skipped: false, concept: false, findings }; }
  let fm;
  try { fm = parseYaml(sp.fm, 1); } catch (e) {
    if (!(e instanceof YamlError)) throw e;
    add('OKF-2', 1, `frontmatter does not parse (${e.message})`);
    return { skipped: false, concept: false, findings };
  }
  if (typeof fm.type !== 'string' || fm.type.trim() === '') {
    if (NON_CONCEPT_NAMES.includes(base)) return { skipped: true, concept: false, findings };
    add('OKF-3', 1, 'type is missing or empty');
    return { skipped: false, concept: false, findings };
  }
  return { skipped: false, concept: true, findings, fm };
}
