# Workflow Automation Engine — Documentation Index

This documentation suite covers the finalized, consolidated **Workflow Automation Engine** project across architecture, APIs, database schema, multi-tenancy, orchestration, testing, deployment, and the final project report.

## Core Technical References (Week 4 Consolidated)

- [System Architecture](ARCHITECTURE.md) — End-to-end architecture, Mermaid system/lifecycle/tenancy diagrams, and package boundaries
- [API Reference](API_REFERENCE.md) — Complete specification of all 15 REST endpoints, headers, request/response bodies, and error codes
- [Database Schema & Indexing](DATABASE_SCHEMA.md) — All 8 MongoDB collections, Zod document schemas, and compound/unique indexes
- [Multi-Tenancy & Isolation](TENANCY.md) — Organization/membership model, `AUTH_MODE`, `tenantId`-scoped queries, `404` policy, and seeded data
- [Worker & Orchestration](WORKER_AND_ORCHESTRATION.md) — Registered handlers, DAG traversal, condition routing, structured JSON logging
- [Execution, Retries, Compensation & Recovery](EXECUTION_AND_RECOVERY.md) — State machines, backoff math, reverse-order compensation, duplicate safety, restart recovery
- [Environment Variables](ENVIRONMENT_VARIABLES.md) — Full configuration reference across API, worker, and web
- [Testing Guide](TESTING.md) — Unit, API, isolation, E2E, `svelte-check`, and live Docker testing
- [Deployment Guide](DEPLOYMENT.md) — Production build/start commands, Dockerfiles, health checks, and external prerequisites
- [Demonstration Guide](DEMO_GUIDE.md) — Step-by-step automated rehearsal and live browser demo script
- [Known Limitations](KNOWN_LIMITATIONS.md) — Verified MVP boundaries and external dependencies
- [Final Project Report](FINAL_PROJECT_REPORT.md) — Complete academic/engineering project report

## Team Plans, Progress & Module Notes

- [Team Plan (4-Week Roadmap)](TEAM_PLAN.md) & [Integration Log](INTEGRATION.md)
- [Setup Guide](SETUP.md), [Technical Conventions](TECHNICAL.md), [FAQ](FAQ.md)
- Member Progress Reports: [Member 1 (Frontend)](member-progress/member-1-frontend.md), [Member 2 (Backend API)](member-progress/member-2-backend-api.md), [Member 3 (Orchestration)](member-progress/member-3-orchestration-worker.md), [Member 4 (Data & Tenancy)](member-progress/member-4-data-tenancy.md), [Member 5 (Integration & DevOps)](member-progress/member-5-integration-delivery.md)
- Weekly Reports: [Week 1](weekly-reports/week-1.md), [Week 2](weekly-reports/week-2.md), [Week 3](weekly-reports/week-3.md)
- Module Guides: [Web](modules/web.md), [API](modules/api.md), [Worker](modules/worker.md), [Data](modules/data.md), [Shared](modules/shared.md)
- [Root Change Log](../UPDATES.md)
