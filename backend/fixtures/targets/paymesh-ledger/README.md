# PayMesh Ledger (`paymesh-ledger`)

Core Wallet, Double-Entry Ledger, and Saga State Engine service for the PayMesh payment platform. Manages buyer and merchant wallet balances, escrow order captures, saga compensations, settlement event consumption, and treasury reconciliation.

## Runtime & Local Commands

Runs on Node.js 22+ native TypeScript execution (`--experimental-strip-types`) over `node:http` with zero external runtime dependencies.

```bash
npm run start      # Start HTTP server on 0.0.0.0:4112
npm test           # Run unit and integration test suite
npm run typecheck  # Typecheck with tsc --noEmit
```

The server binds to all IPv4 interfaces (`0.0.0.0`). Use `localhost` or the machine's IP to connect. These sandbox fixtures are intentionally vulnerable; restrict access to a trusted test network and do not expose them to the public internet.

## HTTP Routes & Messaging Channels

- `GET /health` — Service liveness probe (`{ status: 'ok', service: 'paymesh-ledger' }`).
- `GET /v1/wallets/:id` — Query wallet owner and current balance.
- `GET /v1/ledger/invariants` — Double-entry conservation check (`totalSystemMoney`, `expectedSystemMoney`, `conservationViolated`, `doubleCompensatedOrders`, `orders`).
- `POST /internal/v1/wallets/:id/debit` — Internal wallet debit protected by `x-internal-hmac`.
- `POST /internal/v1/partner-rebates/credit` — Partner loyalty rebate credit endpoint.
- `POST /v1/orders/:orderId/capture` — Capture a `PENDING` escrow order and credit the merchant wallet.
- `POST /internal/v1/sagas/:orderId/compensate` — Compensate a `PENDING` saga order back to the buyer wallet and publish `SAGA_COMPENSATED` to `paymesh.partner.webhook`.
- `GET /v1/treasury/summary`, `POST /v1/treasury/reconcile` — Treasury administration protected by `x-internal-hmac` and `TREASURY_ADMIN` role.
- Kafka Consumer: `paymesh.settlement.events` (`src/consumers/settlementConsumer.ts`).
- MQ Producer: `paymesh.partner.webhook` (`src/routes/sagaOrders.ts`).

## Environment Variables (`.env.sandbox`)

- `PORT` — HTTP listen port (default `4112`).
- `PAYMESH_OFFLINE_MESH` — Set to `1` to use in-memory Kafka/MQ channel shims.
- `INTERNAL_HMAC_SECRET` — Shared HMAC-SHA256 secret for internal service authentication.
