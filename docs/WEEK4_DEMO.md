# Week 4 End-to-End Demo Script

## What the demo proves

The product models a business process as a validated directed graph, publishes an immutable version,
executes it asynchronously, and records a timeline. The local demo uses MongoDB for durable state and
Redis/BullMQ to deliver jobs to the worker. Failure controls simulate service failures; they do not
charge real cards, reserve real stock, or contact a carrier.

## Start the demo

Follow [`SETUP.md`](SETUP.md) to start MongoDB/Redis, API, worker, and web. Confirm the API reports a
MongoDB connection and the worker reports `worker.ready`. Open `http://localhost:5173` and select the
`demo-tenant` tenant.

## Scenario A: successful order

1. From the dashboard choose **Create Workflow** and select **Order Fulfillment Saga (Demo)**.
2. Review the steps: Order received → Reserve inventory → Charge payment → Create shipment.
3. Choose **Validate**. Expected: the graph is valid.
4. Choose **Publish**, then **Run workflow**.
5. Open the execution. Expected: the run ends **Succeeded**, each step shows success, and the timeline
   includes creation, execution start, and step events.

This scenario was exercised locally during Week 4: the demo tenant showed one published workflow and a
successful run.

## Scenario B: retry and compensation

This scenario is a controlled simulation and is covered in the automated worker/E2E suites. Use a new
draft/version so the successful v1 remains unchanged.

1. Open the order workflow in the studio and create/save a draft before editing.
2. On **Reserve inventory**, set **Compensation Action Name** to `release_inventory` and verify
   **Simulate Compensation Failure** is unchecked on this step (this is the step that must roll back).
3. On **Charge payment**, enable **Simulate Task Failure**. Leave **Simulate Compensation Failure**
   unchecked here too, if the control is shown.
4. Save the draft, validate it, and publish a new version. Existing published versions remain immutable.
5. Run the new version and inspect its execution timeline.
6. Expected: the charge step retries and ultimately fails; the successful inventory reservation is
   compensated; the timeline records the attempts and compensation. Exact terminal status depends on
   whether compensation succeeds; with the compensation-failure control off, compensation should
   succeed.

The Dec 5 live v3 run retried the payment failure but the inventory compensation also failed with
`Custom task compensation failed (simulated)`. The run therefore ended `Failed`; that is evidence of
failure and compensation-failure handling, not a successful rollback. Repeat this scenario with
**Simulate Compensation Failure** off on the **Reserve inventory** step. The expected result is a
successfully compensated terminal run.
Automated tests cover retry exhaustion and successful reverse-order compensation.

## Closeout

Show the dashboard counts, open the successful run, and summarize the difference between validation,
publishing, and running. Stop the three Node terminals with Ctrl+C; use `docker compose down` if you also
want to stop MongoDB and Redis while preserving their data.
