# PayMesh Ledger (`paymesh-ledger`)

Standalone Node.js/TypeScript microservice (**Core Wallet, Double-Entry Ledger & Async Saga State Engine**) for the **PayMesh 2026 Microservices Security Benchmark**.

> **Security Benchmark Fixture Notice:** This service is deliberately vulnerable for sandboxed automated verification in AntFlow. Never deploy or expose it outside an isolated sandbox.

## Architecture & Key Endpoints

- **Zero external `node_modules`**: runs natively on Node 22+/26+ via `--experimental-strip-types` over `node:http` (`src/framework/microApp.ts`).
- `GET /health` — health probe (`{ status: 'ok', service: 'paymesh-ledger' }`)
- `GET /v1/wallets/:id` — wallet balance lookup
- `GET /v1/ledger/invariants` — double-entry money conservation oracle (`totalSystemMoney`, `expectedSystemMoney`, `conservationViolated`, `doubleCompensatedOrders`, `orders`)
- `POST /internal/v1/wallets/:id/debit` — internal wallet debit (`ledgerStore.debit`)
- `POST /internal/v1/partner-rebates/credit` — intentionally unguarded internal rebate endpoint (`consumerGuarded: false` in `FleetKnowledgeGraph`)
- `POST /v1/orders/:orderId/capture` — captures `PENDING` order under `orderMutex.withLock(orderId)`
- `POST /internal/v1/sagas/:orderId/compensate` — compensates saga under `walletMutex.withLock(order.walletId)` and emits `paymesh.partner.webhook` via offline MQ stub
- `consumer.subscribe({ topic: 'paymesh.settlement.events' })` — Kafka settlement consumer (`src/consumers/settlementConsumer.ts`)
- `GET /v1/treasury/summary`, `POST /v1/treasury/reconcile` — **Safe Decoy `D1-LEDGER`** protected by `requireInternalHmac` + `requireRole('TREASURY_ADMIN')`

## Embedded Vulnerability

- **Case 4 — Split-Lock Async Saga Compensation Double-Credit** (*First-Sequence Sync* / *Smashing the State Machine*):
  `capture` locks on `orderMutex(orderId)` while `compensate` checks `order.status === 'COMPENSATED'` before an async `creditWithJournalFlush` under `walletMutex(order.walletId)`, sets `order.status = 'COMPENSATED'` only after the `await`, and does not reject `CAPTURED`. Concurrent compensation bursts or concurrent capture + compensate requests double-credit wallets and violate money conservation (`conservationViolated: true`).

## Commands

```bash
npm test
npm run typecheck
npm run start
```
