# Qawire Commercial License & Open-Core Guide

Qawire follows a transparent **Open-Core / Dual-License** model:

- **Qawire Community Edition** is free and source-available under the **GNU Affero General Public License v3.0 (AGPL-3.0-or-later)**. Individual developers and open-source teams can inspect every line of code, self-host locally, and run REST, gRPC, WebSocket/SignalR, and basic load tests with zero account required.
- **Qawire Pro, Team, and Enterprise Editions** are licensed commercially with **offline Ed25519-signed license keys** (no phone-home telemetry required — safe for air-gapped networks).

## Feature Comparison

| Capability | Community (AGPL-3.0) | Pro Trial (14 Days) | Pro / Team / Enterprise |
| :--- | :---: | :---: | :---: |
| REST Discovery (OpenAPI, Postman, GraphQL, Code Scan) | Included | Included | Included |
| Stateful Flows, Multi-Persona Security & Auto-Refine | Included | Included | Included |
| gRPC Explorer (`v1` / `v1alpha` + Tree) & WebSocket / SignalR | Included | Included | Included |
| Post-Test Frontend Integration Guide + Live Prototype | Included | Included | Included |
| Load Testing Concurrency | Up to **15 VUs / 50 RPS** | Up to **500 VUs / 10,000 RPS** | Up to **500 VUs / 10,000 RPS** |
| Executive Audit Report (HTML / Print-PDF, Client Branded) | Locked | Included | Included |
| CI/CD JUnit XML Gate Export | Locked | Included | Included |
| Commercial / Closed-Source Rights (No AGPL obligations) | — | Evaluation Only | Included |
| Dedicated On-Premise Support & Priority Updates | Community | Email | Included (Team / Enterprise) |

## Activating a License Key (100% Offline)

1. Open **Settings → License & Plan** (`/settings#license`) in the Qawire Web UI.
2. Start a **Free 14-Day Pro Trial** (local evaluation) **or** paste your signed `QAWIRE1....` license key.
3. For Docker / CI / air-gapped servers, you can also set the environment variable:

```bash
QAWIRE_LICENSE_KEY=QAWIRE1.<payload>.<signature>
```

## Commercial Inquiries & Audits

For Pro/Team/Enterprise On-Premise licenses or dedicated API/gRPC/SignalR/Load readiness audits, contact the Qawire maintainer.
