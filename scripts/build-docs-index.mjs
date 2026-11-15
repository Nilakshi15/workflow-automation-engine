#!/usr/bin/env node
/**
 * Builds docs-site/docs-index.json from the repository documentation.
 *
 * Scans README.md, UPDATES.md and docs/**&#47;*.md, splits each file into
 * chunks at headings (max ~1200 chars), and emits a JSON index used by:
 *  - the docs portal's BM25 advanced search, and
 *  - the algorithmic (no-LLM) chatbot, which answers from these chunks.
 *
 * Run after editing docs:  node scripts/build-docs-index.mjs
 * The GitHub Pages workflow re-runs this on every deploy, and the site
 * also refreshes chunks live from GitHub at runtime when possible.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const outPath = join(repoRoot, "docs-site", "docs-index.json");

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
  const match = markdown.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}

/** Split markdown into heading-delimited chunks of readable size. */
function chunkMarkdown(path, markdown) {
  const chunks = [];
  const lines = markdown.split("\n");
  let heading = titleOf(markdown, path);
  let buffer = [];
  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text.length >= 40) chunks.push({ path, heading, text: text.slice(0, 1600) });
    buffer = [];
  };
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      flush();
      heading = line.replace(/^#+\s+/, "").trim();
      buffer.push(line);
    } else {
      buffer.push(line);
      if (buffer.join("\n").length > 1400) flush();
    }
  }
  flush();
  return chunks;
}

const files = [
  join(repoRoot, "README.md"),
  join(repoRoot, "UPDATES.md"),
  ...collectMarkdown(join(repoRoot, "docs")),
].sort();

const docs = [];
for (const file of files) {
  const path = relative(repoRoot, file);
  const content = readFileSync(file, "utf8");
  docs.push({ path, title: titleOf(content, path), content, chunks: chunkMarkdown(path, content) });
}

const index = {
  generatedAt: new Date().toISOString(),
  repo: "Nilakshi15/workflow-automation-engine",
  branch: "dev",
  docs: docs.map(({ chunks, ...rest }) => rest),
  chunks: docs.flatMap((d) => d.chunks),
};

writeFileSync(outPath, JSON.stringify(index, null, 2));
console.log(`Wrote ${outPath}: ${docs.length} docs, ${index.chunks.length} chunks`);
