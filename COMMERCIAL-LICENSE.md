# Qawire Commercial License & Open-Core Guide

Qawire follows a transparent **Open-Core / Dual-License** model with both a **one-time Lifetime** option (core pro studio unlocked forever) and **Monthly / Annual All-Access** plans (every feature unlocked at a lower recurring price):

- **Qawire Community Edition** is free and source-available under the **GNU Affero General Public License v3.0 (AGPL-3.0-or-later)**. Individual developers and open-source teams can inspect the code, self-host locally, and run REST discovery, basic stateful flows (up to 2 per project), single-persona runs, and smoke load tests (up to 15 VUs / 50 RPS).
- **Qawire Lifetime (Perpetual One-Time)** unlocks the core desktop studio forever with zero recurring fee: gRPC & WebSocket/SignalR Studio, unlimited Business Flows, and load testing up to **100 VUs / 1,000 RPS**.
- **Qawire Pro (Monthly or Annual All-Access)** unlocks **every capability** in Qawire at a lower upfront cost, including high-concurrency load testing (500 VUs / 10,000 RPS), Multi-Persona RBAC/IDOR Security audits, Post-Test Frontend Integration Guides & Live Prototype, Client-Branded Executive Audit Reports (HTML / Print-PDF), and CI/CD JUnit XML gates.
- **Qawire Team & Enterprise Editions** include everything in Pro plus commercial on-premise deployment rights (`team_on_premise`), priority updates, and dedicated support — all activated via **offline Ed25519-signed license keys** (no phone-home telemetry required, safe for air-gapped networks).

## Feature Comparison

| Capability | Community (AGPL-3.0) | Lifetime (One-Time) | Pro / Trial (Monthly or Annual) | Team & Enterprise |
| :--- | :---: | :---: | :---: | :---: |
| REST Discovery (OpenAPI, Postman, GraphQL, Code Scan) | Included | Included | Included | Included |
| Auto-Refine & Single-Persona Functional Tests | Included | Included | Included | Included |
| Business Flows per Project | Up to **2** | **Unlimited** | **Unlimited** | **Unlimited** |
| gRPC Explorer (`v1` / `v1alpha` + Tree) & WebSocket / SignalR | Locked | **Included** | **Included** | **Included** |
| Load Testing Concurrency | Up to **15 VUs / 50 RPS** | Up to **100 VUs / 1,000 RPS** | Up to **500 VUs / 10,000 RPS** | Up to **500 VUs / 10,000 RPS** |
| Multi-Persona Security (RBAC / IDOR, `>1` persona) | Locked | Locked | **Included** | **Included** |
| Post-Test Frontend Integration Guide + Live Prototype | Locked | Locked | **Included** | **Included** |
| Executive Audit Report (HTML / Print-PDF, Client Branded) | Locked | Locked | **Included** | **Included** |
| CI/CD JUnit XML Gate Export | Locked | Locked | **Included** | **Included** |
| Commercial / Closed-Source Rights (No AGPL obligations) | — | Included | Included (Eval for Trial) | Included |
| Dedicated On-Premise Support & `team_on_premise` Rights | Community | — | Email | **Included** |

## Activating a License Key (100% Offline)

1. Open **Settings → License & Plan** (`/settings#license`) in the Qawire Web UI.
2. Start a **Free 14-Day Pro Trial** (local evaluation) **or** paste your signed `QAWIRE1....` license key.
3. For Docker / CI / air-gapped servers, you can also set the environment variable:

```bash
QAWIRE_LICENSE_KEY=QAWIRE1.<payload>.<signature>
```

## Commercial Inquiries & Audits

For Lifetime, Pro (Monthly/Annual), Team, or Enterprise On-Premise licenses — or dedicated API/gRPC/SignalR/Load readiness audits — visit [qawire.weappex.com](https://qawire.weappex.com/) or email [sales@qawire.weappex.com](mailto:sales@qawire.weappex.com).
