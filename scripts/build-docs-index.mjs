#!/usr/bin/env node
/**
 * indocs ingestion pipeline (blueprint §4A/§4G, adapted for a static site).
 *
 * Fetch -> secret-scan -> parse -> structure-aware chunk -> metadata -> index
 *
 * - Scans README.md, UPDATES.md and docs/** for markdown.
 * - Secret-scans every file (patterns below); a file that matches is
 *   SKIPPED and the skip is logged — secrets never reach the index.
 * - Each document records commit_sha, author, last_modified and a
 *   SHA-256 content_hash (git is the source; falls back gracefully).
 * - Chunks are split on headings (parent section kept whole = the
 *   "small-to-big" parent), carry the heading path, and get a trust
 *   score from provenance + recency (blueprint §G).
 * - Emits docs-site/docs-index.json (search/chat) and docs-site/llms.txt
 *   (agent discovery, like docs.qoder.com/llms.txt).
 *
 * Run after editing docs:  node scripts/build-docs-index.mjs
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const outPath = join(repoRoot, "docs-site", "docs-index.json");
const llmsPath = join(repoRoot, "docs-site", "llms.txt");

/* Secret patterns: if any match, the file is excluded from the index. */
const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, /sk-[A-Za-z0-9]{32,}/,
  /(password|passwd|api[_-]?key|secret)\s*[:=]\s*["'][^"'\n]{8,}["']/i,
];
const IGNORED = existsSync(join(repoRoot, ".docsignore"))
  ? readFileSync(join(repoRoot, ".docsignore"), "utf8").split("\n").map(s => s.trim()).filter(Boolean)
  : [];

function git(args) {
  try { return execSync(`git ${args}`, { cwd: repoRoot, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); }
  catch { return ""; }
}
const commitSha = git("rev-parse HEAD") || "unknown";

function collectMarkdown(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collectMarkdown(full, acc);
    else if (entry.endsWith(".md")) acc.push(full);
  }
  return acc;
}
function titleOf(markdown, fallback) {
  const m = markdown.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}
/** Trust (blueprint §G): canonical-path provenance + recency of last commit. */
function trustScore(path, lastModified, branch = "dev") {
  let score = path.startsWith("docs/") ? 0.75 : 0.6;         // canonical docs path
  if (path === "README.md") score = 0.8;
  if (path.endsWith("FAQ.md")) score += 0.05;                  // curated answers
  if (branch !== "dev" && branch !== "main") score -= 0.07;   // unmerged work
  const days = lastModified ? (Date.now() - new Date(lastModified).getTime()) / 86400000 : 365;
  score += days <= 30 ? 0.15 : days <= 90 ? 0.1 : days <= 365 ? 0.05 : -0.1; // recency
  return Math.max(0.1, Math.min(0.98, Number(score.toFixed(2))));
}
function chunkMarkdown(path, markdown) {
  const chunks = [];
  const lines = markdown.split("\n");
  let h1 = titleOf(markdown, path), h2 = "";
  let heading = h1, buffer = [];
  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text.length >= 40) chunks.push({ path, heading, headingPath: h2 ? `${h1} › ${h2}` : h1, text: text.slice(0, 1600) });
    buffer = [];
  };
  for (const line of lines) {
    const m1 = line.match(/^#\s+(.+)/), m2 = line.match(/^##\s+(.+)/), mAny = line.match(/^#{1,3}\s+(.+)/);
    if (m1) { h1 = m1[1].trim(); h2 = ""; }
    if (m2) h2 = m2[1].trim();
    if (mAny) { flush(); heading = mAny[1].trim(); buffer.push(line); }
    else { buffer.push(line); if (buffer.join("\n").length > 900) flush(); }
  }
  flush();
  return chunks;
}

/* ---- every branch, at its head commit; refs sharing a commit share one pass ---- */
function listBranches() {
  const raw = git('for-each-ref --format="%(refname)%09%(objectname)" refs/heads/ refs/remotes/');
  const bySha = new Map();
  for (const line of raw.split("\n").filter(Boolean)) {
    const [ref, sha] = line.split("\t");
    if (!ref || ref.endsWith("/HEAD")) continue;
    const isLocal = ref.startsWith("refs/heads/");
    const name = isLocal ? ref.slice("refs/heads/".length) : ref.replace(/^refs\/remotes\/[^/]+\//, "");
    if (!bySha.has(sha)) bySha.set(sha, []);
    bySha.get(sha).push({ name, ref, isLocal });
  }
  const branches = [];
  for (const [sha, refs] of bySha) {
    const locals = refs.filter(r => r.isLocal);
    const pick = locals.find(r => r.name === "dev") || locals.find(r => r.name === "main") || locals[0] || refs[0];
    branches.push({ name: pick.name, ref: pick.ref, sha });
  }
  return branches.sort((a, b) => (a.name === "dev" ? -1 : b.name === "dev" ? 1 : a.name.localeCompare(b.name)));
}
function gitShow(ref, path) {
  try { return execSync('git show "' + ref + ':' + path + '"', { cwd: repoRoot, maxBuffer: 4 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).toString(); }
  catch { return null; }
}

const docs = [], skipped = [];
let branches = listBranches();
if (!branches.length) branches = [{ name: "dev", ref: "HEAD", sha: commitSha }];
for (const branch of branches) {
  const tree = git("ls-tree -r --name-only " + branch.ref).split("\n").filter(f => f.endsWith(".md") && (f.startsWith("docs/") || f === "README.md" || f === "UPDATES.md"));
  for (const path of tree) {
    if (IGNORED.some(px => path === px || path.startsWith(px))) { skipped.push(branch.name + ":" + path + " (.docsignore)"); continue; }
    const content = gitShow(branch.ref, path);
    if (content === null) continue;
    const hit = SECRET_PATTERNS.find(re => re.test(content));
    if (hit) { skipped.push(branch.name + ":" + path + " (secret pattern)"); continue; }
    const log = git('log -1 --format=%cI%x09%an ' + branch.ref + ' -- "' + path + '"').split("\t");
    const history = git('log --format=%h%x09%cI%x09%s ' + branch.ref + ' -- "' + path + '"').split("\n").filter(Boolean).slice(0, 25)
      .map(l => { const parts = l.split("\t"); return { sha: parts[0], date: parts[1], message: parts.slice(2).join("\t") }; });
    const doc = {
      path, branch: branch.name, title: titleOf(content, path), content,
      commitSha: branch.sha, author: log[1] || null, lastModified: log[0] || null,
      contentHash: createHash("sha256").update(content).digest("hex").slice(0, 16),
      trust: trustScore(path, log[0] || null, branch.name), history,
    };
    doc.chunks = chunkMarkdown(path, content).map(c => ({ ...c, branch: branch.name, docTitle: doc.title, commitSha: branch.sha, trust: doc.trust }));
    docs.push(doc);
  }
}
console.log("Branches indexed: " + branches.map(b => b.name + "@" + b.sha.slice(0, 7)).join(", "));

const index = {
  generatedAt: new Date().toISOString(),
  repo: "Nilakshi15/workflow-automation-engine",
  branch: "dev", commitSha, defaultBranch: git("branch --show-current") || "dev", branches: branches.map(b => ({ name: b.name, sha: b.sha })),
  docs: docs.map(({ chunks, ...rest }) => rest),
  chunks: docs.flatMap(d => d.chunks),
};
writeFileSync(outPath, JSON.stringify(index, null, 2));

const llms = `# indocs — Workflow Automation Engine documentation index
# Generated ${index.generatedAt} from ${index.repo}@${index.branch} (${commitSha.slice(0, 7)})
# Agents: fetch a file's raw markdown from the repository, or query via the MCP server in tools/indocs-mcp/.

${docs.map(d => `- ${d.title} — ${d.path} (trust ${d.trust}, updated ${d.lastModified ?? "unknown"})`).join("\n")}
`;
writeFileSync(llmsPath, llms);

console.log(`Wrote ${outPath}: ${docs.length} docs, ${index.chunks.length} chunks @ ${commitSha.slice(0, 7)}`);
if (skipped.length) console.log("Skipped:\n  " + skipped.join("\n  "));
console.log(`Wrote ${llmsPath}`);
