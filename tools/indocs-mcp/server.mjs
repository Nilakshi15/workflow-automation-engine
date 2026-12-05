#!/usr/bin/env node
/**
 * indocs MCP server (blueprint section F) — stdio transport, zero deps.
 *
 * Exposes the same index the website uses (docs-site/docs-index.json)
 * to MCP clients (Claude Code, Cursor, Codex, ...):
 *   search_docs    ranked chunks with commit/trust metadata (no generation)
 *   ask_docs       extractive answer + citations + confidence (algorithmic)
 *   get_document   full file content by path
 *   list_repos     repos the caller can access (this repo only, v1)
 *   get_trust_score per-document trust score with reasons
 *
 * Add to Claude Code:  claude mcp add indocs -- node tools/indocs-mcp/server.mjs
 * Permission model: this v1 indexes only documentation that is already
 * published to the docs site; there is no restricted content in the
 * index (secret-scanned at build time). See docs/SEARCH_AND_AI.md.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import readline from "node:readline";

const here = dirname(fileURLToPath(import.meta.url));
const index = JSON.parse(readFileSync(join(here, "../../docs-site/docs-index.json"), "utf8"));
const DOCS = index.docs, CHUNKS = index.chunks;

/* --- same retrieval family as the site: field-weighted BM25 + fuzzy --- */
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
function expandTerm(term) { if (BM.df.has(term)) return [[term, 1]]; const max = term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0; const out = []; if (max) for (const v of BM.vocab) { if (Math.abs(v.length - term.length) <= max && editDist(term, v, max) <= max) out.push([v, 0.45]); if (out.length >= 4) break; } return out.length ? out : [[term, 1]]; }
const prior = (path) => path.startsWith("docs/modules/") ? 1.12 : path.endsWith("FAQ.md") ? 0.97 : path.endsWith("TEAM_PLAN.md") ? 0.88 : path === "UPDATES.md" ? 0.92 : 1.0;
function searchDocs(query, topK = 5) {
  const terms = [...new Set(tokenize(query))].flatMap(expandTerm);
  const phrase = String(query).toLowerCase().trim();
  const k1 = 1.5, b = 0.75, W = { heading: 3.0, title: 2.2, path: 1.6, body: 1.0 };
  return CHUNKS.map((chunk, i) => {
    let score = 0;
    for (const [term, tw] of terms) { const idf = Math.log(1 + (BM.N - (BM.df.get(term) || 0) + 0.5) / ((BM.df.get(term) || 0) + 0.5)); for (const field of ["heading", "title", "path", "body"]) { const f = BM.freqMaps[i][field].get(term); if (!f) continue; const dl = BM.fields[i][field].length || 1; score += tw * W[field] * idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / BM.avgdl[field])); } }
    if (phrase.length > 3) { if (chunk.heading.toLowerCase().includes(phrase)) score += 6; else if (chunk.text.toLowerCase().includes(phrase)) score += 3; }
    return { chunk, score: score * prior(chunk.path) };
  }).filter(r => r.score > 0.5).sort((x, y) => y.score - x.score).slice(0, topK)
    .map(r => ({ path: r.chunk.path, branch: r.chunk.branch || "dev", heading: r.chunk.heading, headingPath: r.chunk.headingPath, score: Number(r.score.toFixed(2)), commit_sha: r.chunk.commitSha, trust: r.chunk.trust, text: r.chunk.text }));
}

/* --- MCP tools --- */
const TOOLS = [
  { name: "search_docs", description: "Ranked documentation chunks (BM25 + fuzzy) with commit SHA and trust score. No generation.", inputSchema: { type: "object", properties: { query: { type: "string" }, top_k: { type: "number" } }, required: ["query"] } },
  { name: "ask_docs", description: "Extractive grounded answer with citations and confidence, from the docs only.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "get_document", description: "Full markdown content of one indexed document by path (e.g. docs/modules/worker.md).", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "list_repos", description: "Repositories accessible through this server.", inputSchema: { type: "object", properties: {} } },
  { name: "get_trust_score", description: "Trust score (0-1) and provenance for one document path.", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
];
function callTool(name, args = {}) {
  if (name === "search_docs") return searchDocs(args.query, Math.min(args.top_k || 5, 20));
  if (name === "ask_docs") {
    const top = searchDocs(args.query, 4);
    if (!top.length || top[0].score < 1) return { answer: "I don't have a confident answer in the indexed sources.", citations: [], confidence: "low" };
    const clean = (s) => s.replace(/^#+\s+.*$/m, "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1").trim().slice(0, 620);
    return {
      answer: top.slice(0, 3).map(r => `${r.heading}\n${clean(r.text)}`).join("\n\n"),
      citations: top.map((r, i) => ({ index: i + 1, path: r.path, heading: r.heading, commit_sha: r.commit_sha, trust: r.trust })),
      confidence: top[0].score > 8 ? "high" : top[0].score > 3 ? "medium" : "low",
    };
  }
  if (name === "get_document") { const d = DOCS.find(x => x.path === args.path && (!args.branch || (x.branch || "dev") === args.branch)) || DOCS.find(x => x.path === args.path); return d ? { path: d.path, branch: d.branch || "dev", title: d.title, commit_sha: d.commitSha, last_modified: d.lastModified, author: d.author, content: d.content } : { error: `No indexed document at ${args.path}. Indexed: ${DOCS.map(d => d.path).join(", ")}` }; }
  if (name === "list_repos") return [{ repo: index.repo, branches: index.branches || [], defaultBranch: index.defaultBranch || "dev", documents: DOCS.length, chunks: CHUNKS.length }];
  if (name === "get_trust_score") { const d = DOCS.find(x => x.path === args.path); return d ? { path: d.path, trust: d.trust, last_modified: d.lastModified, author: d.author, commit_sha: d.commitSha, content_hash: d.contentHash } : { error: "Document not indexed." }; }
  throw new Error(`Unknown tool ${name}`);
}

/* --- JSON-RPC over stdio --- */
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
  if (msg.method === "initialize") reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "indocs", version: "1.0.0" } });
  else if (msg.method === "tools/list") reply({ tools: TOOLS });
  else if (msg.method === "tools/call") {
    try { const out = callTool(msg.params.name, msg.params.arguments || {}); reply({ content: [{ type: "text", text: JSON.stringify(out, null, 2) }] }); }
    catch (e) { reply({ content: [{ type: "text", text: String(e.message || e) }], isError: true }); }
  }
  else if (msg.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } }) + "\n");
});
