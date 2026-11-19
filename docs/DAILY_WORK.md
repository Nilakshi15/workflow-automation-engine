# Daily Work Log (Ruthvik — Members 3 & 4)

Company rule: at least one meaningful commit per working day. "Meaningful"
means a real fix, feature, test, or doc that a reviewer can approve —
never an empty or whitespace commit. This file is the queue and the proof.

## Routine (5 steps, ~30–60 min)

1. `git checkout dev && git pull` — start from the latest integration state.
2. Pick the top unchecked item from the backlog below (or a fresh bug you
   noticed — write it here first).
3. Branch `feat/<area>-<thing>`, implement, run `npm run build && npm test
   && npm run check`.
4. Commit with a conventional message, push, open/extend the PR.
5. Tick the item here and add the commit hash + one-line result.

## Log

| Date | Commit | Work |
|---|---|---|
| 2026-11-17 | `5dc0089` | Run trace events endpoint (`GET /api/runs/:id/events`) |
| 2026-11-19 | `9084f63` | Real readiness probe (`/health/ready` backed by repository ping) |
| 2026-11-19 | `fe015b7` | Tenant-isolation review suite (data tests 13 → 20) |

## Backlog (real work, in order)

- [ ] Worker: requeue sweep on an interval (today recovery only runs at
      startup; a periodic sweep catches runs stranded while the worker lives)
- [ ] API: expose workflow audit events (`GET /api/workflows/:id/events`)
      reusing the runs trace pattern
- [ ] Data: Mongo-backed isolation test (same suite against a real Mongo
      via an env-gated test; needs Docker, mark `skip` without it)
- [ ] Worker: structured JSON logging with runId/tenantId context instead
      of free-text console logs
- [ ] API: `GET /api/runs/:id` include `events` count + link, so clients
      can discover the trace endpoint
- [ ] Docs: update `docs/API_CONTRACT.md` implementation notes for the
      events + readiness endpoints
- [ ] indocs: regenerate the multi-branch index after PR #11 merges and
      note the new endpoints in `docs/modules/api.md`
- [ ] Review/merge duty: re-check open PRs (#8, #9, #10, #11) — a review
      comment that unblocks a teammate counts as the day's work when
      paired with a small fix on the same branch
