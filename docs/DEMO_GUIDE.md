# Final Demonstration Guide

This guide covers both the **automated one-command rehearsal** (`npm run demo`) and the **live full-stack browser + API + worker + MongoDB + Redis demonstration**.

> **Simulation Scope:** All registered step handlers (`trigger`, `wait`, `http_request`, `condition`, `custom_task`) are deterministic simulations designed for repeatable testing and demonstration. Failure controls do not charge real payment cards, reserve real warehouse stock, or call external shipping carriers.

---

## 1. Automated One-Command Rehearsal (No External Services Needed)

```powershell
npm run demo
```

This builds all 6 workspaces and runs `apps/worker/dist/demo.test.js`, `recovery.test.js`, and `orchestrator.test.js` (35 tests), proving:
- **Scenario 1 (Success):** `trigger -> wait -> http_request` completes `succeeded`.
- **Scenario 2 (Retry then success):** transient failure retries with exponential backoff (`1s -> 2s`) and succeeds.
- **Scenario 3 (Compensated failure):** deliberate failure exhausts 3 attempts and compensates completed steps in strict reverse order (`compensated`).
- **Recovery & Duplicate Delivery:** interrupted attempts close cleanly, condition branches restore from persisted attempts, stale/compensating runs resume across tenants, and concurrent duplicate jobs execute each step once.

---

## 2. Live Full-Stack Demo Script (Browser + API + Worker + MongoDB + Redis)

### Preparation (Windows PowerShell)

```powershell
Copy-Item .env.example .env      # Skip if .env already exists
npm install                      # Installs deps and builds @workflow/config, @workflow/shared, @workflow/data
docker compose up -d             # Starts MongoDB 8 (rs0) and Redis 7
docker compose ps                # Wait until mongodb and redis show healthy
```

Start the three Node services in separate VS Code terminals from the repository root:

```powershell
# Terminal 1: Express API on http://localhost:4000 (auto-seeds demo-tenant)
npm run dev:api

# Terminal 2: BullMQ Worker consuming workflow-runs (wait for "worker.ready" JSON log)
npm run dev:worker

# Terminal 3: SvelteKit UI on http://localhost:5173
npm run dev:web
```

Open **http://localhost:5173** in your browser and confirm the TopBar shows `Tenant: demo-tenant`.

### Walkthrough Steps

1. **Dashboard & Seeded Demo Data (`/`):**
   - Point out the 4 seeded workflows (`Order Fulfillment Saga`, `Payment Failure & Saga Compensation`, `Risk-Based Order Routing`, `Webhook Onboarding Draft`) and historical runs (`succeeded`, `compensated`).
2. **Scenario A — Successful Order Workflow (`/workflows/new` -> `/workflows/:id`):**
   - From the Dashboard, click **Create Workflow** and select the **Order Fulfillment Saga** template (or open the seeded **Order Fulfillment Saga**).
   - Review the steps: `Order received` (`trigger`) -> `Reserve inventory` (`custom_task`) -> `Charge payment` -> `Create shipment` (`custom_task`).
   - Show live client validation (e.g., clearing a required `Task Name` highlights the step), then click **Validate** (`POST /api/workflows/validate`). Expected: valid graph.
   - Click **Publish** (`POST /api/workflows/:id/publish`) to freeze immutable `v1`, then click **Run workflow**.
   - Expected: the run transitions `Pending` -> `Running` -> `Succeeded`, each step shows `Succeeded`, and **Execution Timeline** + **Audit Trace Events** record `run.started`, `run.execution_started`, and `run.succeeded`.
3. **Immutable Versioning Check:**
   - Return to the studio and open **Versions** to inspect the frozen `v1` snapshot.
   - Edit the draft name or a node config and save the draft (`PUT /api/workflows/:id`); confirm `v1` remains unchanged.
4. **Scenario B — Retries and Reverse-Order Compensation:**
   - On the workflow created in Scenario A (or a new draft version so `v1` stays intact):
     - Select **Reserve inventory** (`custom_task`), set **Compensation Action Name** to `release_inventory`, and confirm **Simulate Compensation Failure** is **unchecked**.
     - Select **Charge payment** (if created from the Dashboard template, it is a `custom_task` with **Simulate Task Failure**; if using the seeded `Order Fulfillment Saga`, it is an `http_request` with **Simulate Request Failure** and **Simulated Status Code**), enable its failure checkbox, and leave **Simulate Compensation Failure** **unchecked**.
   - Click **Save draft**, **Validate**, **Publish** (creates `v2`), and **Run workflow**.
   - Expected: **Charge payment** retries 3 times (`Exec #1 ✕`, `Exec #2 ✕`, `Exec #3 ✕`) with exponential backoff, fails terminally, and triggers reverse-order compensation on **Reserve inventory** (`Undo #1 ✓`), ending the run in **`Compensated`**.
   - *(Note from earlier Dec 5 live testing: if **Simulate Compensation Failure** is accidentally left checked on **Reserve inventory**, compensation itself fails with `Custom task compensation failed (simulated)` and the run ends **`Failed`** rather than **`Compensated`**.)*
5. **Run History Filters & Audit Trace (`/runs` & `/runs/:id`):**
   - Open **Executions** (`/runs`), filter by status (`Compensated`, `Succeeded`), filter by workflow dropdown, search by run ID or workflow name, and test timeframe presets / **Load More Runs**.
   - Open a run and toggle between **Execution Timeline** (`Chronological` / `By DAG Step`) and **Audit Trace Events** (`GET /api/runs/:id/events`).
6. **Cooperative Cancellation:**
   - Start a workflow containing a **Wait delay** step (e.g., `5000` ms), click **Cancel Execution**, and confirm the run moves to `Cancel requested` then `Cancelled` at the next step boundary.
7. **Multi-Tenant Isolation:**
   - Use the Sidebar **Active Tenant** switcher to switch from `demo-tenant` to `tenant-a` or `tenant-b`.
   - Confirm that `demo-tenant` workflows and runs are completely hidden and unseeded/non-member requests are rejected (`401`/`403` in `AUTH_MODE=dev`). Switch back to `demo-tenant` to restore the demo workspace.

### Closeout

Stop the three Node terminals with `Ctrl+C`. Stop Docker containers while preserving local MongoDB/Redis data with `docker compose down`.
