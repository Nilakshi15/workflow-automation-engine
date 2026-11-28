# Search & AI (indocs)

How documentation search and the assistant work, and how the design
maps to the production RAG blueprint this project follows. The guiding
constraint: we are **contributors to a private repo, not its owner** —
so everything here runs with no repo-admin rights and no servers.

## What runs today (static, zero-backend)

| Blueprint stage | Our implementation |
|---|---|
| Ingestion | `scripts/build-docs-index.mjs`: fetch → **secret-scan** (files matching secret patterns are skipped and logged) → parse → heading-aware chunking → metadata. Honours `.docsignore`. |
| Commit traceability | Every doc/chunk stores `commitSha`, `author`, `lastModified`, `contentHash` from git (SHA-256, truncated). |
| Trust scoring (§G) | Per-document score from canonical-path provenance + last-commit recency; shown in the UI and via MCP `get_trust_score`. |
| Retrieval | Field-weighted **BM25** (heading ×3, title ×2.2, path ×1.6, body ×1) + phrase bonus + stemming + Levenshtein typo tolerance. This is the sparse half of hybrid search; chunks are the parents (small-to-big: a retrieved chunk *is* its full section). |
| Evaluation (§I) | `docs/golden-questions.json` (20 questions) + `node scripts/evaluate-search.mjs` → recall@5 / MRR, failing below 0.8. |
| Generation (§E) | Algorithm mode: extractive, cited, refuses below a relevance floor. LLM modes (Gemini/Ollama/LM Studio/custom) receive only retrieved chunks, with sources listed. |
| MCP (§F) | `tools/indocs-mcp/server.mjs` (stdio, zero deps): `search_docs`, `ask_docs`, `get_document`, `list_repos`, `get_trust_score`. Claude Code: `claude mcp add indocs -- node tools/indocs-mcp/server.mjs`. |
| Agent discovery | `docs-site/llms.txt` is generated on every index build (same idea as docs.qoder.com/llms.txt). |
| Auto-update | The site polls GitHub every 90s, hash-compares content, and toasts "Docs updated" when anything changed. |

## Permission model (§D, adapted)

The blueprint's RBAC rule — *filter before scoring, never after* — is
preserved by construction: the index only ever contains documentation
that is published to the docs site, it is secret-scanned before
indexing, and no restricted content exists in the retrieval corpus at
all. If restricted docs are ever added, they must be excluded at
**index build time** (the ingestion layer), not filtered in the UI.

## Upgrade path (needs the repo owner, one ask)

When the team wants multi-user, GitHub-enforced permissions and dense
semantic search, the blueprint's full stack applies unchanged:
fine-grained PAT (Contents: Read-only) → Postgres + pgvector (`tsvector`
BM25 + HNSW) → RRF fusion → cross-encoder rerank → FastAPI + Next.js,
with the ACL as a `WHERE allowed_users @> ARRAY[user]` filter inside
the retrieval query, and eventually a read-only **GitHub App** for
webhook sync and live collaborator-permission checks. The MCP tools
above are deliberately a thin layer over the same index so the swap
does not change the agent-facing interface.
