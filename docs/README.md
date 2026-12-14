# Workflow Automation Engine — Project Documentation Index

This documentation suite presents the project plan, architecture, module designs, API contract, weekly progress, and verification status of the **Workflow Automation Engine** team project.

> **Consolidation status (2026-12-05):** Branch `audit/week2-week3-reconciliation` consolidates all five members' Week 1–3 contributions onto the local project foundation and brings in the remaining commits from PR #11 (`feat/orchestration-recovery-audit`), PR #14 (`integrate/audit-worker-fixes`), and `feature/backend-api`.

## Project Overview

- [Architecture](project-overview/architecture.md) — End-to-end system design, data/control flow, saga & recovery lifecycle, and architectural invariants
- [Technology Stack](project-overview/technology-stack.md) — Frontend, backend API, orchestration worker, persistence, and monorepo tooling
- [Project Structure](project-overview/project-structure.md) — Monorepo workspaces, directory layout, and package dependencies

## Weekly Progress Reports

- [Week 1 Report](weekly-reports/week-1.md) — Contracts, shared schemas, state/handler foundation, data model & repository, initial UI & CI
- [Week 2 Report](weekly-reports/week-2.md) — Workflow CRUD, draft saving, immutable publishing, tenant membership auth, visual editor & inspector
- [Week 3 Report](weekly-reports/week-3.md) — Run-level DAG execution, retry/backoff, reverse compensation, restart recovery, trace events, run monitoring UI, E2E & demo rehearsal

## Member Progress Reports

| Member | Name | Role | Report |
|---|---|---|---|
| Member 1 | Nilakshi Patil (`Nilakshi15`) | Team Leader & Frontend Developer | [member-1-frontend.md](member-progress/member-1-frontend.md) |
| Member 2 | Moulya (`virtual`) | Backend API Developer | [member-2-backend-api.md](member-progress/member-2-backend-api.md) |
| Member 3 | Ruthvik (`geethudinoyt`) | Orchestration & Worker Developer | [member-3-orchestration-worker.md](member-progress/member-3-orchestration-worker.md) |
| Member 4 | Shriyash (documented owner; see attribution note) | Data & Tenancy | [member-4-data-tenancy.md](member-progress/member-4-data-tenancy.md) |
| Member 5 | Priya (`pkpkpk182004`) | Integration, Shared Contracts & DevOps | [member-5-integration-delivery.md](member-progress/member-5-integration-delivery.md) |

## Module Documentation

- [Frontend Module](modules/frontend.md) (see also [web.md](modules/web.md))
- [Backend API Module](modules/backend-api.md) (see also [api.md](modules/api.md))
- [Orchestration & Worker Module](modules/orchestration-worker.md) (see also [worker.md](modules/worker.md))
- [Data & Tenancy Module](modules/data-tenancy.md) (see also [data.md](modules/data.md))
- [Integration & DevOps Module](modules/integration-devops.md) (see also [shared.md](modules/shared.md))

## API & Operational References

- [API Contract (Consolidated v1.1)](API/api-contract.md) (canonical draft also at [API_CONTRACT.md](API_CONTRACT.md))
- [Developer Setup Guide](SETUP.md)
- [Deployment and Operations Notes](DEPLOYMENT.md)
- [Week 4 End-to-End Demo Script](WEEK4_DEMO.md)
- [Final Project Report](FINAL_REPORT.md)
- [Architecture diagram](ARCHITECTURE.md)
- [Technical Conventions](TECHNICAL.md)
- [Week 3 Demo Guide](WEEK3_DEMO.md)
- [Integration Log](INTEGRATION.md)
- [Team Plan (4-Week Roadmap)](TEAM_PLAN.md)
- [Root Change Log](../UPDATES.md)
