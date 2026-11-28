#!/usr/bin/env node
/**
 * Retrieval evaluation against docs/golden-questions.json (blueprint §I).
 * Reports recall@5 and MRR for the same field-weighted BM25 + fuzzy
 * algorithm the site uses. Run: node scripts/evaluate-search.mjs
 * Exits non-zero if recall@5 < 0.8 (the blueprint's quality bar).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const index = JSON.parse(readFileSync(join(root, "docs-site/docs-index.json"), "utf8"));
const golden = JSON.parse(readFileSync(join(root, "docs/golden-questions.json"), "utf8"));
const CHUNKS = index.chunks.filter(c => (c.branch || "dev") === (index.defaultBranch || "dev"));

const STOP = new Set("a an the is are was were be been to of in on for with and or as at by from how what when where which who why do does did can could should would it its this that these those i you we they he she them his her our your their not no yes if then than into about".split(" "));
const stem = (w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const tokenize = (s) => (s.toLowerCase().match(/[a-z0-9_]+/g) || []).filter(w => w.length > 1 && !STOP.has(w)).map(stem);

const fields = CHUNKS.map(c => ({ heading: tokenize(c.heading), title: tokenize(c.docTitle || c.path), path: tokenize(c.path.replace(/[/.]/g, " ")), body: tokenize(c.text) }));
const df = new Map(), vocab = new Set();
fields.forEach(f => { const all = new Set([...f.heading, ...f.title, ...f.path, ...f.body]); all.forEach(x => { df.set(x, (df.get(x) || 0) + 1); vocab.add(x); }); });
const avg = (k) => fields.reduce((a, f) => a + f[k].length, 0) / Math.max(fields.length, 1);
const freqMaps = fields.map(f => { const m = { heading: new Map(), title: new Map(), path: new Map(), body: new Map() }; for (const k of Object.keys(m)) f[k].forEach(x => m[k].set(x, (m[k].get(x) || 0) + 1)); return m; });
const BM = { fields, freqMaps, df, vocab, N: CHUNKS.length, avgdl: { heading: avg("heading"), title: avg("title"), path: avg("path"), body: avg("body") } };

const editDist = (a, b, max) => { if (Math.abs(a.length - b.length) > max) return max + 1; let prev = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const cur = [i]; let best = cur[0]; for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); } if (best > max) return max + 1; prev = cur; } return prev[b.length]; };
function expandTerm(term) {
  if (BM.df.has(term)) return [[term, 1]];
  const max = term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0; const out = [];
  if (max) for (const v of BM.vocab) { if (Math.abs(v.length - term.length) <= max && editDist(term, v, max) <= max) out.push([v, 0.45]); if (out.length >= 4) break; }
  return out.length ? out : [[term, 1]];
}
const prior = (path) => path.startsWith("docs/modules/") ? 1.12 : path.endsWith("FAQ.md") ? 0.97 : path.endsWith("TEAM_PLAN.md") ? 0.88 : path === "UPDATES.md" ? 0.92 : 1.0;
function search(query, topK = 5) {
  const terms = [...new Set(tokenize(query))].flatMap(expandTerm);
  const phrase = query.toLowerCase().trim();
  const k1 = 1.5, b = 0.75, W = { heading: 3.0, title: 2.2, path: 1.6, body: 1.0 };
  return CHUNKS.map((chunk, i) => {
    let score = 0;
    for (const [term, tw] of terms) {
      const idf = Math.log(1 + (BM.N - (BM.df.get(term) || 0) + 0.5) / ((BM.df.get(term) || 0) + 0.5));
      for (const field of ["heading", "title", "path", "body"]) {
        const f = BM.freqMaps[i][field].get(term); if (!f) continue;
        const dl = BM.fields[i][field].length || 1;
        score += tw * W[field] * idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / BM.avgdl[field]));
      }
    }
    if (phrase.length > 3) { if (chunk.heading.toLowerCase().includes(phrase)) score += 6; else if (chunk.text.toLowerCase().includes(phrase)) score += 3; }
    return { chunk, score: score * prior(chunk.path) };
  }).filter(r => r.score > 0.5).sort((x, y) => y.score - x.score).slice(0, topK);
}

let hits = 0, rrSum = 0;
for (const { q, expect } of golden.questions) {
  const results = search(q, 5);
  const rank = results.findIndex(r => r.chunk.path === expect);
  if (rank >= 0) { hits++; rrSum += 1 / (rank + 1); }
  console.log(`${rank >= 0 ? `#${rank + 1}` : "MISS"}  ${q}  ->  ${results[0] ? results[0].chunk.path : "(none)"} (expect ${expect})`);
}
const recall = hits / golden.questions.length, mrr = rrSum / golden.questions.length;
console.log(`\nrecall@5 = ${recall.toFixed(2)}  MRR = ${mrr.toFixed(2)}  (${hits}/${golden.questions.length})`);
if (recall < 0.8) { console.error("Below the 0.8 recall@5 quality bar."); process.exit(1); }
console.log("Quality bar met (recall@5 >= 0.8).");
