import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { resolveBackendSrcPath } from '../../core/config/paths';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import type { AuditEventRecord, AuditRepository } from '../../core/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
} from '../../platform/workers/capabilityGrant.repository';
import { targetManifestSchema, type TargetManifest } from '../../contracts/types';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import type { SandboxExecutor } from '../sandbox/dockerSandbox';
import { createSecurityTools } from '../../workforce/harness/tools';
import {
  FleetGraphService,
  getSharedFleetGraphService,
} from '../../platform/fleet/fleetGraph.service';
import {
  buildFleetKnowledgeGraph,
  buildSecurityCodeGraph,
  loadSandboxEnv,
  queryFleetKnowledgeGraph,
  querySecurityCodeGraph,
} from './index';

const ANTI_LEAKAGE_REGEX =
  /\b(wallet|wallets|ledger|balance|balances|escrow|settlement|debit|credit|refund|withdraw|drafttransferproposal|saga|bill|split)\b/i;

function llmToolCalls(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
  inputTokens = 100,
  outputTokens = 30,
): LanguageModelV3GenerateResult {
  return {
    content: calls.map((c) => ({
      type: 'tool-call' as const,
      toolCallId: c.toolCallId,
      toolName: c.toolName,
      input: JSON.stringify(c.input),
    })),
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
    },
    warnings: [],
  };
}

describe('Phase 1 — Zero-Leakage Universal CPG, Cross-Repo APIGraph & Fleet Provider Suite', () => {
  const tempDirs: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  function makeRepo(files: Record<string, string>, prefix = 'antflow-ug-'): string {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    tempDirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf-8');
    }
    return dir;
  }

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  // ---------------------------------------------------------------------------
  // Test Group A — Static Anti-Leakage Source Guard & Real Fixture Regression
  // ---------------------------------------------------------------------------
  describe('Test Group A — Static Anti-Leakage Source Guard', () => {
    it('A1: enforces ZERO fixture or fintech vocabulary tokens inside extractTs.ts and extractPy.ts', () => {
      const engineSourceFiles = [
        resolveBackendSrcPath('engine', 'code-graph', 'extract', 'extractTs.ts'),
        resolveBackendSrcPath('engine', 'code-graph', 'extract', 'extractPy.ts'),
      ];

      for (const filePath of engineSourceFiles) {
        const source = readFileSync(filePath, 'utf-8');
        const match = ANTI_LEAKAGE_REGEX.exec(source);
        expect(
          match,
          `Anti-leakage violation in ${path.basename(filePath)}: matched forbidden token '${match?.[0] ?? ''}'`,
        ).toBeNull();
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Test Group B — Non-Fintech Universal CPG (E-Commerce TS + Healthcare Python)
  // ---------------------------------------------------------------------------
  describe('Test Group B — Non-Fintech Universal CPG (E-Commerce & Healthcare, TS + Python)', () => {
    it('B1: extracts TypeScript E-Commerce repo with tsconfig paths, barrel re-exports, NestJS DTOs + Zod, 3-hop DI, Prisma TX vs non-TX TOCTOU, and Next.js App Router', () => {
      const ecomRepo = makeRepo({
        'tsconfig.json': JSON.stringify(
          {
            compilerOptions: {
              baseUrl: '.',
              paths: {
                '@/*': ['src/*'],
              },
            },
          },
          null,
          2,
        ),
        'src/dtos/checkout.dto.ts': `
          import { z } from 'zod';

          export class CheckoutDto {
            @IsString()
            sku!: string;

            @IsInt()
            @Min(1)
            quantity!: number;

            @IsOptional()
            @IsString()
            couponCode?: string;
          }

          export const RedeemCouponSchema = z.object({
            sku: z.string().min(1),
            quantity: z.number().int().positive(),
            couponCode: z.string().min(3),
          });
        `,
        'src/repositories/stock.repository.ts': `
          declare function reserveCarrier(sku: string): Promise<void>;

          export class StockRepository {
            constructor(private readonly prisma: any) {}

            async decrementNonTransactional(sku: string, quantity: number) {
              const current = await this.prisma.stock.findUnique({ where: { sku } });
              await reserveCarrier(sku);
              return this.prisma.stock.update({
                where: { sku },
                data: { available: current.available - quantity },
              });
            }

            async applyCouponTransactional(couponCode: string) {
              return this.prisma.$transaction(async (tx: any) => {
                await tx.coupon.update({
                  where: { code: couponCode },
                  data: { usedCount: { increment: 1 } },
                });
              });
            }
          }
        `,
        'src/services/inventory.service.ts': `
          import { StockRepository } from '@/repositories/stock.repository';

          export class InventoryService {
            constructor(private readonly stockRepository: StockRepository) {}

            async checkoutOrder(sku: string, quantity: number) {
              return this.stockRepository.decrementNonTransactional(sku, quantity);
            }

            async redeemCoupon(couponCode: string) {
              return this.stockRepository.applyCouponTransactional(couponCode);
            }
          }
        `,
        'src/services/index.ts': `
          export { InventoryService } from './inventory.service';
        `,
        'src/controllers/order.controller.ts': `
          import { CheckoutDto, RedeemCouponSchema } from '@/dtos/checkout.dto';
          import { InventoryService } from '@/services';

          @Controller('/orders')
          @UseGuards(JwtAuthGuard)
          export class OrderController {
            constructor(private readonly inventoryService: InventoryService) {}

            @Post('/checkout')
            async checkout(@Body() dto: CheckoutDto) {
              return this.inventoryService.checkoutOrder(dto.sku, dto.quantity);
            }

            @Post('/redeem')
            async redeem(req: any) {
              const parsed = RedeemCouponSchema.parse(req.body);
              return this.inventoryService.redeemCoupon(parsed.couponCode);
            }
          }
        `,
        'app/api/products/[sku]/route.ts': `
          export async function PATCH(req: Request) {
            const actor = req.headers.get('x-user-id');
            return Response.json({ updated: true, actor });
          }
        `,
      });

      const graph = buildSecurityCodeGraph({
        workspaceRoot: ecomRepo,
        targetId: 'ecom-orders-ts',
        auditScope: 'full_service',
      });

      const entryLabels = graph.nodes.filter((n) => n.kind === 'entry_http').map((n) => n.label);
      expect(entryLabels).toEqual(
        expect.arrayContaining([
          'POST /orders/checkout',
          'POST /orders/redeem',
          'PATCH /api/products/:sku',
        ]),
      );

      // Inspect NestJS POST /orders/checkout contract: JwtAuthGuard, CheckoutDto fields, non-TX race
      const checkoutContractRes = querySecurityCodeGraph(graph, {
        query: 'inspect_route_contract',
        filter: { route: 'POST /orders/checkout' },
      }) as {
        routes: Array<{
          entrypoint: string;
          guards: Array<{ guard: string }>;
          inputSchemaName: string | null;
          inputSchemaFields: Array<{ name: string; type: string; required?: boolean; validator?: string }>;
          ioEffects: string[];
          stateResources: { reads: string[]; writes: string[] };
          txScoped: boolean | null;
          hasAwaitBetweenReadAndWrite: boolean;
        }>;
      };
      expect(checkoutContractRes.routes).toHaveLength(1);
      const checkoutContract = checkoutContractRes.routes[0]!;
      expect(checkoutContract.guards.map((g) => g.guard)).toContain('JwtAuthGuard');
      expect(checkoutContract.inputSchemaName).toBe('CheckoutDto');
      expect(checkoutContract.inputSchemaFields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'sku', type: 'string', required: true, validator: 'class_dto' }),
          expect.objectContaining({ name: 'quantity', type: 'number', required: true, validator: 'class_dto' }),
          expect.objectContaining({ name: 'couponCode', type: 'string', required: false, validator: 'class_dto' }),
        ]),
      );
      expect(checkoutContract.txScoped).toBe(false);
      expect(checkoutContract.hasAwaitBetweenReadAndWrite).toBe(true);
      expect(checkoutContract.ioEffects).toEqual(expect.arrayContaining(['DB_READ', 'DB_WRITE']));
      expect(checkoutContract.stateResources.reads).toContain('stock');
      expect(checkoutContract.stateResources.writes).toContain('stock');

      // Inspect transactional POST /orders/redeem contract: Zod schema + prisma.$transaction -> txScoped: true
      const redeemContractRes = querySecurityCodeGraph(graph, {
        query: 'inspect_route_contract',
        filter: { route: 'POST /orders/redeem' },
      }) as {
        routes: Array<{
          inputSchemaName: string | null;
          inputSchemaFields: Array<{ name: string; validator?: string }>;
          ioEffects: string[];
          stateResources: { writes: string[] };
          txScoped: boolean | null;
          hasAwaitBetweenReadAndWrite: boolean;
        }>;
      };
      expect(redeemContractRes.routes).toHaveLength(1);
      const redeemContract = redeemContractRes.routes[0]!;
      expect(redeemContract.inputSchemaName).toBe('RedeemCouponSchema');
      expect(redeemContract.inputSchemaFields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'sku', validator: 'zod' }),
          expect.objectContaining({ name: 'quantity', validator: 'zod' }),
          expect.objectContaining({ name: 'couponCode', validator: 'zod' }),
        ]),
      );
      expect(redeemContract.txScoped).toBe(true);
      expect(redeemContract.hasAwaitBetweenReadAndWrite).toBe(false);
      expect(redeemContract.ioEffects).toContain('TX_SCOPE');
      expect(redeemContract.stateResources.writes).toContain('coupon');

      // Verify unbroken 3-hop DI call chain: entry -> OrderController.checkout -> InventoryService.checkoutOrder -> StockRepository.decrementNonTransactional
      const traceRes = querySecurityCodeGraph(graph, {
        query: 'trace_call_chain',
        filter: { symbolOrRoute: 'POST /orders/checkout', direction: 'callees', maxDepth: 5 },
      }) as {
        hops: Array<{ from: { id: string }; to: { id: string }; relation: string }>;
      };
      const reachedIds = new Set(traceRes.hops.map((h) => h.to.id));
      expect(reachedIds.has('fn:src/controllers/order.controller.ts:OrderController.checkout')).toBe(true);
      expect(reachedIds.has('fn:src/services/inventory.service.ts:InventoryService.checkoutOrder')).toBe(true);
      expect(reachedIds.has('fn:src/repositories/stock.repository.ts:StockRepository.decrementNonTransactional')).toBe(
        true,
      );

      // Verify Next.js App Router route param extraction
      const nextContractRes = querySecurityCodeGraph(graph, {
        query: 'inspect_route_contract',
        filter: { route: 'PATCH /api/products/:sku' },
      }) as {
        routes: Array<{
          entrypoint: string;
          acceptedHeaders: string[];
          inputSchemaFields: Array<{ name: string; source?: string }>;
        }>;
      };
      expect(nextContractRes.routes).toHaveLength(1);
      expect(nextContractRes.routes[0]?.inputSchemaFields).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'sku', source: 'params' })]),
      );
      expect(nextContractRes.routes[0]?.acceptedHeaders).toContain('x-user-id');
    });

    it('B2: extracts Python Healthcare/SaaS repo with FastAPI APIRouter, Annotated Depends guard, Pydantic BaseModel constraints, DI, non-TX vs session.begin() TX, and Flask Blueprint', () => {
      const pyHealthRepo = makeRepo({
        'app/__init__.py': '',
        'app/auth.py': `
class Doctor:
    id: str

def require_doctor() -> Doctor:
    return Doctor()

def require_nurse_session(fn):
    return fn
`,
        'app/schemas.py': `
from pydantic import BaseModel, Field

class BookSlotRequest(BaseModel):
    slot_id: str
    patient_notes: str = Field(max_length=500)
`,
        'app/service.py': `
slots_cache = {}

async def notify_patient(slot_id: str) -> None:
    return None

class AppointmentService:
    def __init__(self, session):
        self.session = session

    async def book_cached_non_tx(self, slot_id: str, notes: str):
        slot = slots_cache.get(slot_id)
        await notify_patient(slot_id)
        slot.booked = True
        return slot

    async def confirm_in_db_tx(self, slot_id: str):
        async with self.session.begin():
            await self.session.execute("UPDATE slots SET booked = 1 WHERE id = :id")
`,
        'app/routes.py': `
from typing import Annotated
from fastapi import APIRouter, Body, Depends
from app.auth import Doctor, require_doctor
from app.schemas import BookSlotRequest
from app.service import AppointmentService

appointments_router = APIRouter(prefix="/v1/appointments")

@appointments_router.post("/book")
async def book_slot(
    doctor: Annotated[Doctor, Depends(require_doctor)],
    payload: Annotated[BookSlotRequest, Body()],
    svc: Annotated[AppointmentService, Depends()],
):
    return await svc.book_cached_non_tx(payload.slot_id, payload.patient_notes)

@appointments_router.post("/confirm")
async def confirm_slot(
    doctor: Annotated[Doctor, Depends(require_doctor)],
    payload: BookSlotRequest,
    svc: Annotated[AppointmentService, Depends()],
):
    return await svc.confirm_in_db_tx(payload.slot_id)
`,
        'app/flask_patients.py': `
from flask import Blueprint
from app.auth import require_nurse_session

patients_bp = Blueprint("patients", __name__, url_prefix="/v1/patients")

@patients_bp.route("/<patient_id>/vitals", methods=["GET", "POST"])
@require_nurse_session
def patient_vitals(patient_id: str):
    return {"patient_id": patient_id}
`,
      });

      const graph = buildSecurityCodeGraph({
        workspaceRoot: pyHealthRepo,
        targetId: 'clinic-saas-py',
        auditScope: 'full_service',
      });

      const entryLabels = graph.nodes.filter((n) => n.kind === 'entry_http').map((n) => n.label);
      expect(entryLabels).toEqual(
        expect.arrayContaining([
          'POST /v1/appointments/book',
          'POST /v1/appointments/confirm',
          'GET /v1/patients/<patient_id>/vitals',
          'POST /v1/patients/<patient_id>/vitals',
        ]),
      );

      // Non-transactional FastAPI route: Annotated Depends(require_doctor), BookSlotRequest constraints, DI -> slots_cache race
      const bookContractRes = querySecurityCodeGraph(graph, {
        query: 'inspect_route_contract',
        filter: { route: 'POST /v1/appointments/book' },
      }) as {
        routes: Array<{
          guards: Array<{ guard: string }>;
          inputSchemaName: string | null;
          inputSchemaFields: Array<{ name: string; type: string; required?: boolean; constraints?: string[] }>;
          stateResources: { reads: string[]; writes: string[] };
          txScoped: boolean | null;
          hasAwaitBetweenReadAndWrite: boolean;
        }>;
      };
      expect(bookContractRes.routes).toHaveLength(1);
      const bookContract = bookContractRes.routes[0]!;
      expect(bookContract.guards.map((g) => g.guard)).toContain('require_doctor');
      expect(bookContract.inputSchemaName).toBe('BookSlotRequest');
      expect(bookContract.inputSchemaFields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'slot_id', type: 'string', required: true }),
          expect.objectContaining({
            name: 'patient_notes',
            type: 'string',
            required: true,
            constraints: expect.arrayContaining(['max_length=500']),
          }),
        ]),
      );
      expect(bookContract.txScoped).toBe(false);
      expect(bookContract.hasAwaitBetweenReadAndWrite).toBe(true);
      expect(bookContract.stateResources.reads).toContain('slots_cache');
      expect(bookContract.stateResources.writes).toContain('slots_cache');

      // Transactional FastAPI route: async with session.begin() -> UPDATE slots -> txScoped: true
      const confirmContractRes = querySecurityCodeGraph(graph, {
        query: 'inspect_route_contract',
        filter: { route: 'POST /v1/appointments/confirm' },
      }) as {
        routes: Array<{
          guards: Array<{ guard: string }>;
          ioEffects: string[];
          stateResources: { writes: string[] };
          txScoped: boolean | null;
          hasAwaitBetweenReadAndWrite: boolean;
        }>;
      };
      expect(confirmContractRes.routes).toHaveLength(1);
      const confirmContract = confirmContractRes.routes[0]!;
      expect(confirmContract.guards.map((g) => g.guard)).toContain('require_doctor');
      expect(confirmContract.txScoped).toBe(true);
      expect(confirmContract.hasAwaitBetweenReadAndWrite).toBe(false);
      expect(confirmContract.ioEffects).toEqual(expect.arrayContaining(['DB_WRITE', 'TX_SCOPE']));
      expect(confirmContract.stateResources.writes).toContain('slots');

      // Flask Blueprint route guard & path parameter extraction
      const flaskContractRes = querySecurityCodeGraph(graph, {
        query: 'inspect_route_contract',
        filter: { route: 'POST /v1/patients/<patient_id>/vitals' },
      }) as {
        routes: Array<{
          guards: Array<{ guard: string }>;
          inputSchemaFields: Array<{ name: string; source?: string }>;
        }>;
      };
      expect(flaskContractRes.routes).toHaveLength(1);
      expect(flaskContractRes.routes[0]?.guards.map((g) => g.guard)).toContain('require_nurse_session');
      expect(flaskContractRes.routes[0]?.inputSchemaFields).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'patient_id', source: 'params' })]),
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Test Group C — New Graph ACI Modes & Cross-Repo APIGraph Trust Boundary Gaps
  // ---------------------------------------------------------------------------
  describe('Test Group C — Graph ACI Modes (trace_call_chain, inspect_route_contract, find_shared_io) & Cross-Repo Trust Gaps', () => {
    function buildEcommerceFleet() {
      const storefrontRepo = makeRepo({
        '.env.sandbox': 'INVENTORY_URL=http://inventory-internal:4100\nBILLING_URL=http://billing-py:8100\n',
        'src/bff.ts': `
          import express from 'express';
          import { z } from 'zod';

          const CheckoutBodySchema = z.object({
            sku: z.string(),
            quantity: z.number().int().positive(),
          });

          async function forwardInventoryReserve(sku: string, quantity: number, userId: string, tenantId: string, role: string) {
            await fetch(\`\${process.env.INVENTORY_URL}/internal/stock/\${sku}/reserve\`, {
              method: 'POST',
              headers: {
                'x-user-id': userId,
                'x-tenant-id': tenantId,
              },
              body: JSON.stringify({ quantity, tenantId, role }),
            });
            await fetch(\`\${process.env.BILLING_URL}/internal/invoices/\${sku}/issue\`, {
              method: 'POST',
              headers: {
                'x-user-id': userId,
                'x-tenant-id': tenantId,
              },
              body: JSON.stringify({ tenantId, role }),
            });
          }

          async function forwardAdminRestock(sku: string, quantity: number, userId: string, tenantId: string, role: string) {
            await fetch(\`\${process.env.INVENTORY_URL}/internal/admin/restock\`, {
              method: 'POST',
              headers: {
                'x-user-id': userId,
                'x-tenant-id': tenantId,
              },
              body: JSON.stringify({ sku, quantity, tenantId, role }),
            });
          }

          const app = express();
          app.post('/api/orders/checkout', requireCustomerSession, async (req: any, res: any) => {
            const parsed = CheckoutBodySchema.parse(req.body);
            await forwardInventoryReserve(parsed.sku, parsed.quantity, req.user.id, req.user.tenantId, req.user.role);
            res.json({ ok: true });
          });

          app.post('/api/admin/restock', requireAdminSession, async (req: any, res: any) => {
            await forwardAdminRestock(req.body.sku, req.body.quantity, req.user.id, req.user.tenantId, 'admin');
            res.json({ ok: true });
          });
        `,
      });

      const inventoryRepo = makeRepo({
        'src/internalServer.ts': `
          import express from 'express';
          import { z } from 'zod';

          declare const prisma: any;
          declare function notifyWarehouse(sku: string): Promise<void>;

          const ReserveInternalSchema = z.object({
            quantity: z.number().int().positive(),
            tenantId: z.string(),
            role: z.string(),
          });

          async function reserveStockInRepo(sku: string, quantity: number) {
            const row = await prisma.stock.findUnique({ where: { sku } });
            await notifyWarehouse(sku);
            return prisma.stock.update({
              where: { sku },
              data: { available: row.available - quantity },
            });
          }

          async function restockWithTx(sku: string, quantity: number) {
            return prisma.$transaction(async (tx: any) => {
              await tx.stock.update({
                where: { sku },
                data: { available: { increment: quantity } },
              });
            });
          }

          const app = express();

          // Unguarded internal consumer route accepting caller-supplied identity headers & body fields -> TRUST GAP!
          app.post('/internal/stock/:sku/reserve', async (req: any, res: any) => {
            const callerUser = req.header('x-user-id');
            const callerTenant = req.headers['x-tenant-id'];
            const body = ReserveInternalSchema.parse(req.body);
            await reserveStockInRepo(req.params.sku, body.quantity);
            res.json({ ok: true, callerUser, callerTenant });
          });

          // Guarded internal consumer route -> MUST NOT produce a false-positive trust gap!
          app.post('/internal/admin/restock', requireInternalHmac, async (req: any, res: any) => {
            const callerUser = req.header('x-user-id');
            await restockWithTx(req.body.sku, req.body.quantity);
            res.json({ ok: true, callerUser });
          });

          app.get('/internal/stock/:sku', requireInternalHmac, async (req: any, res: any) => {
            const item = await prisma.stock.findUnique({ where: { sku: req.params.sku } });
            res.json(item);
          });
        `,
      });

      const billingPyRepo = makeRepo({
        'app/main.py': `
from fastapi import FastAPI, Header
from pydantic import BaseModel

app = FastAPI()

class IssueInvoiceBody(BaseModel):
    tenantId: str
    role: str

@app.post("/internal/invoices/{order_id}/issue")
async def issue_invoice(
    order_id: str,
    payload: IssueInvoiceBody,
    x_tenant_id: str = Header(alias="x-tenant-id"),
):
    db.invoices.insert_one({"order_id": order_id, "tenant": x_tenant_id, "role": payload.role})
    return {"ok": True}
`,
      });

      const bffGraph = buildSecurityCodeGraph({
        workspaceRoot: storefrontRepo,
        targetId: 'storefront-bff',
        auditScope: 'full_service',
      });
      const invGraph = buildSecurityCodeGraph({
        workspaceRoot: inventoryRepo,
        targetId: 'inventory-internal',
        auditScope: 'full_service',
      });
      const billGraph = buildSecurityCodeGraph({
        workspaceRoot: billingPyRepo,
        targetId: 'billing-py',
        auditScope: 'full_service',
      });

      const fleet = buildFleetKnowledgeGraph([
        { targetId: 'storefront-bff', graph: bffGraph, envMap: loadSandboxEnv(storefrontRepo) },
        { targetId: 'inventory-internal', graph: invGraph, envMap: loadSandboxEnv(inventoryRepo) },
        { targetId: 'billing-py', graph: billGraph, envMap: loadSandboxEnv(billingPyRepo) },
      ]);

      return { bffGraph, invGraph, billGraph, fleet };
    }

    it('C1: flags CrossServiceTrustGap on unguarded internal routes forwarding identity headers/fields while suppressing guarded consumer routes', () => {
      const { fleet } = buildEcommerceFleet();

      // 1) Unguarded TS consumer `/internal/stock/:sku/reserve` MUST produce a trust gap
      const stockGap = fleet.trustGaps.find(
        (g) =>
          g.producerServiceId === 'storefront-bff' &&
          g.consumerServiceId === 'inventory-internal' &&
          g.consumerRoute === '/internal/stock/:sku/reserve',
      );
      expect(stockGap).toBeDefined();
      expect(stockGap).toMatchObject({
        producerServiceId: 'storefront-bff',
        consumerServiceId: 'inventory-internal',
        consumerRoute: '/internal/stock/:sku/reserve',
        protocol: 'http',
        consumerGuarded: false,
      });
      expect(stockGap?.forwardedIdentityHeaders).toEqual(
        expect.arrayContaining(['x-user-id', 'x-tenant-id']),
      );
      expect(stockGap?.forwardedIdentityFields).toEqual(
        expect.arrayContaining(['tenantId', 'role']),
      );
      expect(stockGap?.acceptedIdentityInputs).toEqual(
        expect.arrayContaining(['x-user-id', 'x-tenant-id', 'tenantId', 'role']),
      );

      // 2) Unguarded Python consumer `/internal/invoices/{order_id}/issue` MUST also produce a trust gap
      const billingGap = fleet.trustGaps.find(
        (g) =>
          g.producerServiceId === 'storefront-bff' &&
          g.consumerServiceId === 'billing-py' &&
          g.consumerRoute === '/internal/invoices/{order_id}/issue',
      );
      expect(billingGap).toBeDefined();
      expect(billingGap?.consumerGuarded).toBe(false);

      // 3) Guarded consumer `/internal/admin/restock` (`requireInternalHmac`) MUST NOT produce a false-positive trust gap!
      expect(
        fleet.trustGaps.some((g) => g.consumerRoute.includes('/internal/admin/restock')),
      ).toBe(false);
      const restockLink = fleet.crossServiceLinks.find(
        (l) => l.channelName === '/internal/admin/restock',
      );
      expect(restockLink).toBeDefined();
      expect(restockLink?.trustGap).toBeUndefined();

      // Verify queryFleetKnowledgeGraph trust_gaps query mode
      const queried = queryFleetKnowledgeGraph(fleet, {
        query: 'trust_gaps',
        targetId: 'inventory-internal',
      }) as { total: number; trustGaps: Array<{ consumerRoute: string }> };
      expect(queried.total).toBe(1);
      expect(queried.trustGaps[0]?.consumerRoute).toBe('/internal/stock/:sku/reserve');
    });

    it('C2: supports trace_call_chain (callees/callers, maxDepth, crossRepo), inspect_route_contract, and find_shared_io', () => {
      const { bffGraph, invGraph, fleet } = buildEcommerceFleet();

      // 1) trace_call_chain: callees from storefront-bff POST /api/orders/checkout with crossRepo: true
      const calleesFull = querySecurityCodeGraph(
        bffGraph,
        {
          query: 'trace_call_chain',
          filter: {
            symbolOrRoute: 'POST /api/orders/checkout',
            direction: 'callees',
            maxDepth: 5,
            crossRepo: true,
          },
        },
        { fleet },
      ) as {
        hops: Array<{ depth: number }>;
        crossRepoLinks: Array<{
          direction: string;
          consumerServiceId: string;
          channelName: string;
          trustGap: boolean;
        }>;
      };
      expect(calleesFull.hops.length).toBeGreaterThanOrEqual(2);
      expect(calleesFull.crossRepoLinks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            direction: 'downstream',
            consumerServiceId: 'inventory-internal',
            channelName: '/internal/stock/:sku/reserve',
            trustGap: true,
          }),
          expect.objectContaining({
            direction: 'downstream',
            consumerServiceId: 'billing-py',
            channelName: '/internal/invoices/{order_id}/issue',
            trustGap: true,
          }),
        ]),
      );

      // maxDepth: 1 bounds traversal so deeper channel hops are not reached
      const calleesDepth1 = querySecurityCodeGraph(
        bffGraph,
        {
          query: 'trace_call_chain',
          filter: {
            symbolOrRoute: 'POST /api/orders/checkout',
            direction: 'callees',
            maxDepth: 1,
            crossRepo: false,
          },
        },
        { fleet },
      ) as { hops: Array<{ depth: number }>; crossRepoLinks: unknown[] };
      expect(calleesDepth1.hops.every((h) => h.depth <= 1)).toBe(true);
      expect(calleesDepth1.crossRepoLinks).toEqual([]);

      // trace_call_chain: callers from inventory-internal reserveStockInRepo back up to storefront-bff
      const callersTrace = querySecurityCodeGraph(
        invGraph,
        {
          query: 'trace_call_chain',
          filter: {
            symbolOrRoute: 'reserveStockInRepo',
            direction: 'callers',
            maxDepth: 5,
            crossRepo: true,
          },
        },
        { fleet },
      ) as {
        hops: Array<{ from: { label: string } }>;
        crossRepoLinks: Array<{ direction: string; producerServiceId: string; trustGap: boolean }>;
      };
      expect(callersTrace.hops.some((h) => h.from.label === 'POST /internal/stock/:sku/reserve')).toBe(
        true,
      );
      expect(callersTrace.crossRepoLinks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            direction: 'upstream',
            producerServiceId: 'storefront-bff',
            trustGap: true,
          }),
        ]),
      );

      // 2) inspect_route_contract on unguarded vs guarded routes in inventory-internal
      const unguardedContractRes = querySecurityCodeGraph(
        invGraph,
        {
          query: 'inspect_route_contract',
          filter: { route: 'POST /internal/stock/:sku/reserve' },
        },
        { fleet },
      ) as {
        routes: Array<{
          guards: Array<{ guard: string }>;
          inputSchemaFields: Array<{ name: string }>;
          acceptedHeaders: string[];
          ioEffects: string[];
          txScoped: boolean | null;
          hasAwaitBetweenReadAndWrite: boolean;
          stateResources: { reads: string[]; writes: string[] };
          crossRepoPeers: {
            upstreamCallers: Array<{ producerServiceId: string }>;
            trustGaps: Array<{ producerServiceId: string; consumerGuarded: boolean }>;
          };
        }>;
      };
      expect(unguardedContractRes.routes).toHaveLength(1);
      const unguardedContract = unguardedContractRes.routes[0]!;
      expect(unguardedContract.guards).toEqual([]);
      expect(unguardedContract.inputSchemaFields.map((f) => f.name)).toEqual(
        expect.arrayContaining(['sku', 'quantity', 'tenantId', 'role']),
      );
      expect(unguardedContract.acceptedHeaders).toEqual(
        expect.arrayContaining(['x-user-id', 'x-tenant-id']),
      );
      expect(unguardedContract.ioEffects).toEqual(expect.arrayContaining(['DB_READ', 'DB_WRITE']));
      expect(unguardedContract.txScoped).toBe(false);
      expect(unguardedContract.hasAwaitBetweenReadAndWrite).toBe(true);
      expect(unguardedContract.stateResources).toEqual({ reads: ['stock'], writes: ['stock'] });
      expect(unguardedContract.crossRepoPeers.upstreamCallers).toEqual(
        expect.arrayContaining([expect.objectContaining({ producerServiceId: 'storefront-bff' })]),
      );
      expect(unguardedContract.crossRepoPeers.trustGaps).toHaveLength(1);

      const guardedContractRes = querySecurityCodeGraph(
        invGraph,
        {
          query: 'inspect_route_contract',
          filter: { route: 'POST /internal/admin/restock' },
        },
        { fleet },
      ) as {
        routes: Array<{
          guards: Array<{ guard: string }>;
          txScoped: boolean | null;
          hasAwaitBetweenReadAndWrite: boolean;
          crossRepoPeers: { trustGaps: unknown[] };
        }>;
      };
      expect(guardedContractRes.routes).toHaveLength(1);
      expect(guardedContractRes.routes[0]?.guards.map((g) => g.guard)).toContain('requireInternalHmac');
      expect(guardedContractRes.routes[0]?.txScoped).toBe(true);
      expect(guardedContractRes.routes[0]?.hasAwaitBetweenReadAndWrite).toBe(false);
      expect(guardedContractRes.routes[0]?.crossRepoPeers.trustGaps).toEqual([]);

      // 3) find_shared_io on `stock`
      const sharedIoRes = querySecurityCodeGraph(invGraph, {
        query: 'find_shared_io',
        filter: { resourceId: 'stock' },
      }) as {
        resources: Array<{
          storeName: string;
          raceCandidate: boolean;
          readers: Array<{ entrypoint: string; txScoped: boolean }>;
          writers: Array<{ entrypoint: string; txScoped: boolean; hasAwaitBetweenReadAndWrite: boolean }>;
        }>;
      };
      expect(sharedIoRes.resources).toHaveLength(1);
      const stockIo = sharedIoRes.resources[0]!;
      expect(stockIo.storeName).toBe('stock');
      expect(stockIo.raceCandidate).toBe(true);
      expect(stockIo.readers.map((r) => r.entrypoint)).toEqual(
        expect.arrayContaining(['POST /internal/stock/:sku/reserve', 'GET /internal/stock/:sku']),
      );
      expect(stockIo.writers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            entrypoint: 'POST /internal/stock/:sku/reserve',
            txScoped: false,
            hasAwaitBetweenReadAndWrite: true,
          }),
          expect.objectContaining({
            entrypoint: 'POST /internal/admin/restock',
            txScoped: true,
          }),
        ]),
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Test Group D — IAM Enforcement, SecretRedactor, orgId Isolation & Container Wiring
  // ---------------------------------------------------------------------------
  describe('Test Group D — IAM deny precedence, SecretRedactor, orgId isolation & Container fleetGraphProvider wiring', () => {
    it('D1: enforces listEffectiveByWorker deny precedence (never listActiveByWorker) and SecretRedactor across trace_call_chain, inspect_route_contract, find_shared_io, and fleet_trust_gaps', async () => {
      const leakedPat = 'ghp_1234567890abcdefghijklmnopqrstuvwx99';
      const leakedOrgSecret = 'org-vault-signing-key-secret-2026';

      const repoDir = makeRepo({
        'src/service.ts': `
          import express from 'express';
          declare const prisma: any;
          const app = express();
          app.post('/orders/:id', async (req: any, res: any) => {
            const rec = await prisma.orders.findUnique({ where: { id: req.params.id } });
            await fetch('http://peer-svc/internal/orders', {
              method: 'POST',
              headers: { 'x-user-id': req.header('x-user-id') },
            });
            await prisma.orders.update({ where: { id: req.params.id }, data: { status: rec.status } });
            res.json({ tokenHint: '${leakedPat}', orgKey: '${leakedOrgSecret}' });
          });
        `,
      });

      const codeGraph = buildSecurityCodeGraph({
        workspaceRoot: repoDir,
        targetId: 'orders-svc',
        auditScope: 'full_service',
      });
      // Inject secret-bearing strings into graph metadata & trust gap reason to verify boundary redaction
      codeGraph.nodes[0]!.metadata = {
        ...codeGraph.nodes[0]!.metadata,
        signatureSummary: `file with ${leakedPat} and ${leakedOrgSecret}`,
      };
      const entryNode = codeGraph.nodes.find((n) => n.kind === 'entry_http')!;
      entryNode.metadata = {
        ...entryNode.metadata,
        inputSchemaName: `OrderSchema_${leakedOrgSecret}`,
      };

      const fleet = {
        services: [
          { targetId: 'orders-svc', files: 1, entrypoints: 1, sinks: 1, externalCalls: 0 },
          { targetId: 'peer-svc', files: 1, entrypoints: 1, sinks: 1, externalCalls: 0 },
        ],
        crossServiceLinks: [
          {
            producerServiceId: 'orders-svc',
            consumerServiceId: 'peer-svc',
            protocol: 'http' as const,
            channelName: '/internal/orders',
            source: 'static_ast' as const,
            confidence: 'EXTRACTED' as const,
            forwardedIdentityHeaders: ['x-user-id'],
            trustGap: true,
          },
        ],
        fleetDependencyIndex: {},
        crossServiceAttackPaths: [],
        trustGaps: [
          {
            producerServiceId: 'orders-svc',
            producerEntry: 'POST /orders/:id',
            consumerServiceId: 'peer-svc',
            consumerRoute: '/internal/orders',
            protocol: 'http' as const,
            forwardedIdentityHeaders: ['x-user-id'],
            forwardedIdentityFields: [],
            acceptedIdentityInputs: ['x-user-id'],
            consumerGuarded: false as const,
            reason: `Leaked ${leakedPat} and ${leakedOrgSecret} across unguarded boundary`,
          },
        ],
      };

      let includeDenyGrant = false;
      let listEffectiveCalls = 0;
      const grantRepo: CapabilityGrantRepository = {
        async listByWorker() {
          return [];
        },
        async listActiveByWorker() {
          // Deliberately returns ONLY allow — if any code wrongly called listActiveByWorker, deny would fail!
          return [
            {
              id: 'g-allow',
              orgId: 'org_1',
              workerId: 'wrk_1',
              effect: 'allow',
              actionScope: 'workspace:files:read',
              resourceScope: `workspace:${repoDir}`,
              conditions: {},
              issuerPrincipalId: 'usr_1',
              policyVersion: 'iam-policy.v1',
              expiresAt: null,
              revokedAt: null,
              createdAt: '2026-11-28T00:00:00.000Z',
            },
          ];
        },
        async listEffectiveByWorker() {
          listEffectiveCalls += 1;
          const grants: CapabilityGrantRecord[] = [
            {
              id: 'g-allow',
              orgId: 'org_1',
              workerId: 'wrk_1',
              effect: 'allow',
              actionScope: 'workspace:files:read',
              resourceScope: `workspace:${repoDir}`,
              conditions: {},
              issuerPrincipalId: 'usr_1',
              policyVersion: 'iam-policy.v1',
              expiresAt: null,
              revokedAt: null,
              createdAt: '2026-11-28T00:00:00.000Z',
            },
          ];
          if (includeDenyGrant) {
            grants.push({
              id: 'g-deny',
              orgId: 'org_1',
              workerId: 'wrk_1',
              effect: 'deny',
              actionScope: 'workspace:files:read',
              resourceScope: `workspace:${repoDir}`,
              conditions: {},
              issuerPrincipalId: 'usr_1',
              policyVersion: 'iam-policy.v1',
              expiresAt: null,
              revokedAt: null,
              createdAt: '2026-11-28T00:00:00.000Z',
            });
          }
          return grants;
        },
        async getById() {
          return null;
        },
        async createMany() {
          return [];
        },
        async revoke() {
          throw new Error('unused');
        },
      };

      const auditEvents: AuditEventRecord[] = [];
      const auditRepo: AuditRepository = {
        async append(ctx, input) {
          const rec: AuditEventRecord = {
            id: `aud_${auditEvents.length + 1}`,
            orgId: ctx.orgId,
            actorPrincipalId: ctx.actorId,
            workerId: input.workerId ?? null,
            action: input.action,
            targetType: input.targetType,
            targetId: input.targetId,
            outcome: input.outcome,
            correlationId: ctx.correlationId,
            evidence: input.evidence ?? {},
            occurredAt: '2026-11-28T00:00:00.000Z',
          };
          auditEvents.push(rec);
          return rec;
        },
        async listByOrg() {
          return auditEvents;
        },
      };

      const tools = createSecurityTools({
        orgId: 'org_1',
        workerId: 'wrk_1',
        sessionId: 'sess_1',
        workspaceRoot: repoDir,
        codeGraph,
        fleetGraphProvider: () => fleet,
        capabilityGrantRepository: grantRepo,
        auditRepository: auditRepo,
        clock: { now: () => new Date('2026-11-28T00:00:00.000Z') },
        sandboxExecutor: {
          run: async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false, durationMs: 1, isolated: true }),
          checkHealth: async () => ({ status: 'ok' }),
        },
        secretRedactor: createSecretRedactor([leakedOrgSecret]),
        findingWorktrees: new Map(),
      });

      const modeCalls = [
        { query: 'trace_call_chain' as const, filter: { symbolOrRoute: 'POST /orders/:id', crossRepo: true } },
        { query: 'inspect_route_contract' as const, filter: { route: '/orders/:id' } },
        { query: 'find_shared_io' as const, filter: { resourceId: 'orders' } },
        { query: 'fleet_trust_gaps' as const },
      ];

      // Allowed pass: verify SecretRedactor scrubs both PAT & custom org secret on all 4 modes
      for (const callInput of modeCalls) {
        const res = await tools.query_code_graph.execute!(callInput, {
          toolCallId: `allow-${callInput.query}`,
          messages: [],
          context: {},
        });
        const text = JSON.stringify(res);
        expect(text).not.toContain(leakedPat);
        expect(text).not.toContain(leakedOrgSecret);
      }
      expect(listEffectiveCalls).toBe(4);

      // Flip explicit deny on: must throw ForbiddenError and append 4 `denied` audit_events rows
      includeDenyGrant = true;
      for (const callInput of modeCalls) {
        await expect(
          tools.query_code_graph.execute!(callInput, {
            toolCallId: `deny-${callInput.query}`,
            messages: [],
            context: {},
          }),
        ).rejects.toThrow(ForbiddenError);
      }
      expect(listEffectiveCalls).toBe(8);
      const deniedRows = auditEvents.filter((e) => e.outcome === 'denied');
      expect(deniedRows).toHaveLength(4);
      expect(deniedRows.map((e) => e.targetId)).toEqual([
        'trace_call_chain',
        'inspect_route_contract',
        'find_shared_io',
        'fleet_trust_gaps',
      ]);
    });

    it(
      'D2 & D3: enforces strict orgId tenant isolation in FleetGraphService, shares container.services.fleetGraph with securityRoutes, and wires org-scoped fleetGraphProvider into the red-team campaign, 05-engagement, and gatekeeperReview',
      { timeout: 25_000 },
      async () => {
      const baseDir = mkdtempSync(path.join(tmpdir(), 'antflow-ug-wiring-'));
      tempDirs.push(baseDir);
      const targetsRoot = path.join(baseDir, 'targets');
      mkdirSync(targetsRoot, { recursive: true });

      const initGitTarget = (
        targetId: string,
        files: Record<string, string>,
      ): TargetManifest => {
        const dir = path.join(targetsRoot, targetId);
        mkdirSync(dir, { recursive: true });
        const manifest = targetManifestSchema.parse({
          targetId,
          displayName: targetId,
          repoRef: `https://example.com/${targetId}.git`,
          baseBranch: 'main',
          runtime: {
            language: 'node_ts',
            startCommand: 'node src/server.js',
            healthUrl: 'http://127.0.0.1:3000/health',
            testCommand: 'npm test',
            envFile: '.env.sandbox',
          },
          defaultSkillPacks: ['owasp-deep'],
          dependencyManifests: [],
          statePaths: [],
          invariantProbes: [],
          notificationRoutes: [],
          auditSchedule: 'off',
          testPrincipals: [
            { name: 'user_a', description: 'Shopper A', headersFromEnv: { Authorization: 'UG_USER_A_AUTH' }, ownedObjects: ['order order-a-1'] },
            { name: 'user_b', description: 'Shopper B', headersFromEnv: { Authorization: 'UG_USER_B_AUTH' }, ownedObjects: ['order order-b-1'] },
          ],
        });
        writeFileSync(path.join(dir, 'antflow.target.json'), JSON.stringify(manifest, null, 2), 'utf-8');
        writeFileSync(path.join(dir, '.env.sandbox'), 'UG_USER_A_AUTH=Bearer org1-a\nUG_USER_B_AUTH=Bearer org1-b\n', 'utf-8');
        writeFileSync(path.join(dir, 'package.json'), `{"name":"${targetId}","version":"1.0.0"}\n`, 'utf-8');
        for (const [rel, content] of Object.entries(files)) {
          const full = path.join(dir, rel);
          mkdirSync(path.dirname(full), { recursive: true });
          writeFileSync(full, content, 'utf-8');
        }
        execSync(
          'git init -q -b main && git config user.email test@example.com && git config user.name Test && git add -A && git commit -q -m init',
          { cwd: dir },
        );
        return manifest;
      };

      // A guarded route with an id-like param: the shape api1-bola's applies_when matches.
      const org1BffBuggyCode = [
        "import { requireAuth } from '../middleware';",
        'export function registerRoutes(app: any) {',
        "  app.get('/orders/:orderId', { preHandler: [requireAuth] }, async (req: any, reply: any) => {",
        "    await fetch(`http://org1-internal:4000/internal/stock/${req.params.orderId}/reserve`, {",
        "      method: 'POST',",
        "      headers: { 'x-user-id': req.header('x-user-id'), 'x-tenant-id': req.header('x-tenant-id') },",
        "      body: JSON.stringify({ tenantId: req.body?.tenantId, role: 'member' }),",
        '    });',
        '    return reply.send({ orderId: req.params.orderId });',
        '  });',
        '}',
        '',
      ].join('\n');

      const org1BffPatchedTarget = [
        "  app.get('/orders/:orderId', { preHandler: [requireAuth] }, async (req: any, reply: any) => {",
        "    await fetch(`http://org1-internal:4000/internal/stock/${req.params.orderId}/reserve`, {",
      ].join('\n');

      const org1BffPatchedReplacement = [
        "  app.get('/orders/:orderId', { preHandler: [requireAuth] }, async (req: any, reply: any) => {",
        '    // ORG1_PATCHED_AUTH_GUARD',
        '    if (!req.userId) return reply.code(403).send({ error: "forbidden" });',
        "    await fetch(`http://org1-internal:4000/internal/stock/${req.params.orderId}/reserve`, {",
      ].join('\n');

      // Org 1 targets: org1-bff -> org1-internal (unguarded internal stock reserve trust gap)
      const org1BffManifest = initGitTarget('org1-bff', {
        'src/routes/orders.ts': org1BffBuggyCode,
        'src/middleware.ts': 'export async function requireAuth(_req: any, _reply: any) {}\n',
      });
      const org1InternalManifest = initGitTarget('org1-internal', {
        'src/internal.ts': `
          export function registerInternal(app: any) {
            app.post('/internal/stock/:sku/reserve', async (req: any, res: any) => {
              const actor = req.header('x-user-id');
              res.json({ reserved: true, actor });
            });
          }
        `,
      });

      // Org 2 targets: org2-portal -> org2-vault (separate tenant with its own trust gap)
      const org2PortalManifest = initGitTarget('org2-portal', {
        'src/portal.ts': `
          export function registerPortal(app: any) {
            app.post('/portal/records/:id', async (req: any, res: any) => {
              await fetch(\`http://org2-vault:5000/internal/records/\${req.params.id}\`, {
                method: 'POST',
                headers: { 'x-user-id': req.header('x-user-id') },
              });
              res.json({ ok: true });
            });
          }
        `,
      });
      const org2VaultManifest = initGitTarget('org2-vault', {
        'src/vault.ts': `
          export function registerVault(app: any) {
            app.post('/internal/records/:id', async (req: any, res: any) => {
              const uid = req.header('x-user-id');
              res.json({ uid });
            });
          }
        `,
      });

      // Unregistered directory sitting in targetsRoot — must NEVER be indexed for any org!
      initGitTarget('unregistered-rogue-svc', {
        'src/rogue.ts': `
          export function registerRogue(app: any) {
            app.get('/rogue', (_req: any, res: any) => res.json({ rogue: true }));
          }
        `,
      });

      const observedFleetPromptsByRole: Record<string, string> = {};

      const mockModel = new MockLanguageModelV3({
        doGenerate: async (opts) => {
          const toolSet = new Set((opts.tools ?? []).map((t) => t.name));
          const promptJson = JSON.stringify(opts.prompt);

          // 1) Flow B campaign: red-lead queries the fleet and finishes without spawning, so the
          //    orchestrator's mandatory coverage spawns the api1-bola hunter (authz-prober).
          if (toolSet.has('spawn_agent')) {
            if (!promptJson.includes('consumerServiceId')) {
              return llmToolCalls([
                { toolCallId: 'lead-fg', toolName: 'query_code_graph', input: { query: 'fleet_trust_gaps' } },
              ]);
            }
            observedFleetPromptsByRole.redLead = promptJson;
            return llmToolCalls([
              { toolCallId: 'lead-done', toolName: 'finish_task', input: { summary: 'Hunters handled by coverage' } },
            ]);
          }

          // 2a) arbiter-judge: replays the PoC, runs one control, rules citing both recorded ids.
          if (toolSet.has('submit_verdict')) {
            const ids = [...new Set(promptJson.match(/jr_[a-f0-9]{16}/g) ?? [])];
            const patch = promptJson.includes('A patch was applied');
            if (ids.length === 0) {
              return llmToolCalls([
                {
                  toolCallId: 'judge-poc',
                  toolName: 'sandbox_http_probe',
                  input: { purpose: 'poc_replay', requests: [{ method: 'GET', path: '/orders/order-b-1', headers: { Authorization: '{{principal:user_a}}' } }] },
                },
              ]);
            }
            if (ids.length === 1) {
              return llmToolCalls([
                {
                  toolCallId: 'judge-ctl',
                  toolName: 'sandbox_http_probe',
                  input: { purpose: 'control', requests: [{ method: 'GET', path: '/orders/order-b-1', headers: { Authorization: '{{principal:user_b}}' } }] },
                },
              ]);
            }
            return llmToolCalls([
              {
                toolCallId: 'judge-verdict',
                toolName: 'submit_verdict',
                input: { verdict: patch ? 'fixed' : 'confirmed', reasoning: 'PoC and control discriminate', evidence: ids.slice(0, 2) },
              },
            ]);
          }

          // 2) authz-prober: fleet context, then one BOLA candidate the Arbiter judges.
          if (toolSet.has('submit_candidate')) {
            if (!promptJson.includes('consumerServiceId')) {
              return llmToolCalls([
                { toolCallId: 'hunter-fg', toolName: 'query_code_graph', input: { query: 'fleet_trust_gaps' } },
              ]);
            }
            observedFleetPromptsByRole.redHunter = promptJson;
            if (!promptJson.includes('hunter-submit')) {
              return llmToolCalls([
                {
                  toolCallId: 'hunter-submit',
                  toolName: 'submit_candidate',
                  input: {
                    playbookId: 'api1-bola',
                    title: 'BOLA on GET /orders/:orderId',
                    vulnClass: 'bola',
                    severity: 'HIGH',
                    exploit: {
                      id: 'bola-orders',
                      description: 'user_a reads user_b order',
                      requests: [
                        { method: 'GET', path: '/orders/order-b-1', headers: { Authorization: '{{principal:user_a}}' } },
                      ],
                    },
                    impactCheck: {
                      combinator: 'all',
                      probes: [],
                      responseProbes: [{ requestIndex: 0, jsonPath: '$.owner', op: 'eq', value: 'user_b' }],
                    },
                    ownerPrincipal: 'user_b',
                  },
                },
              ]);
            }
            return llmToolCalls([
              { toolCallId: 'hunter-done', toolName: 'finish_task', input: { summary: 'Submitted one candidate' } },
            ]);
          }

          // 4) Security Gatekeeper (`emit_review`)
          if (toolSet.has('emit_review')) {
            if (!promptJson.includes('consumerServiceId')) {
              return llmToolCalls([
                { toolCallId: 'gk-fg', toolName: 'query_code_graph', input: { query: 'fleet_trust_gaps' } },
              ]);
            }
            observedFleetPromptsByRole.gatekeeper = promptJson;
            return llmToolCalls([
              {
                toolCallId: 'gk-emit',
                toolName: 'emit_review',
                input: {
                  focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
                  verdict: 'PASS_ADVISORY',
                  findings: [],
                  summaryMarkdown: 'Verified with org-scoped fleet trust-gap context.',
                },
              },
            ]);
          }

          // 3b) Red Team Operator, engagement round 1 (`submit_variants`)
          if (toolSet.has('submit_variants')) {
            if (!promptJson.includes('consumerServiceId')) {
              return llmToolCalls([
                { toolCallId: 'engagementRed-fg', toolName: 'query_code_graph', input: { query: 'fleet_trust_gaps' } },
              ]);
            }
            observedFleetPromptsByRole.engagementRed = promptJson;
            return llmToolCalls([
              {
                toolCallId: 'red-r1-submit',
                toolName: 'submit_variants',
                input: {
                  findingId: 'auth_bypass-1',
                  round: 1,
                  variants: [
                    {
                      id: 'var-r1',
                      description: 'user_a retries another foreign order',
                      requests: [{ method: 'GET', path: '/orders/order-b-2', headers: { Authorization: '{{principal:user_a}}' } }],
                    },
                  ],
                },
              },
            ]);
          }

          // 3a) Blue Team Engineer in 05-engagement
          if (!toolSet.has('edit_file_block')) {
            return llmToolCalls([
              { toolCallId: 'blue-fg', toolName: 'query_code_graph', input: { query: 'fleet_trust_gaps' } },
            ]);
          }
          if (!observedFleetPromptsByRole.engagementBlue && promptJson.includes('consumerServiceId')) {
            observedFleetPromptsByRole.engagementBlue = promptJson;
          }
          if (!promptJson.includes('ORG1_PATCHED_AUTH_GUARD')) {
            return llmToolCalls([
              {
                toolCallId: 'blue-edit',
                toolName: 'edit_file_block',
                input: {
                  findingId: 'auth_bypass-1',
                  relativePath: 'src/routes/orders.ts',
                  target: org1BffPatchedTarget,
                  replacement: org1BffPatchedReplacement,
                },
              },
            ]);
          }
          if (!toolSet.has('submit_remediation_plan')) {
            return llmToolCalls([
              { toolCallId: 'blue-test', toolName: 'run_in_sandbox', input: { command: ['npm', 'test'] } },
            ]);
          }
          return llmToolCalls([
            {
              toolCallId: 'blue-submit',
              toolName: 'submit_remediation_plan',
              input: {
                strategy: 'code_mitigation',
                filesToChange: ['src/routes/orders.ts'],
                risks: ['None'],
                changeKind: 'stateless',
              },
            },
          ]);
        },
      });

      const sandbox: SandboxExecutor = {
        async checkHealth() {
          return { status: 'ok' };
        },
        async run(runOpts) {
          if (runOpts.command[0] === 'node' && runOpts.command[2]) {
            const ordersFile = path.join(runOpts.hostWorkdir, 'src', 'routes', 'orders.ts');
            const isPatched =
              existsSync(ordersFile) &&
              readFileSync(ordersFile, 'utf-8').includes('ORG1_PATCHED_AUTH_GUARD');
            const cfg = JSON.parse(
              readFileSync(path.join(runOpts.hostWorkdir, runOpts.command[2]), 'utf-8'),
            ) as { mode?: string; requests?: Array<{ path?: string; headers?: Record<string, string> }> };
            if (cfg.mode === 'probe') {
              return {
                exitCode: 0,
                stdout:
                  'ANTFLOW_SCENARIO_RESULT:' +
                  JSON.stringify({
                    ok: true,
                    mode: 'probe',
                    // Same fake app as below, one response per request (the judge's probes).
                    responses: (cfg.requests ?? []).map((r, index) => {
                      const a = r.headers?.Authorization;
                      const ok = a === 'Bearer org1-b' || (a !== undefined && !isPatched);
                      return { index, status: a === undefined ? 401 : ok ? 200 : 403, bodyPreview: ok ? '{"owner":"user_b"}' : '{}' };
                    }),
                    healthAliveAfter: true,
                  }),
                stderr: '',
                timedOut: false,
                durationMs: 2,
                isolated: true,
              };
            }
            const isHealth = cfg.requests?.[0]?.path === '/health';
            // Principal-aware fake app: the owner (user_b) always reads their order, an anonymous
            // caller gets 401, and any other principal reads it only until Blue's patch lands.
            const auth = cfg.requests?.[0]?.headers?.Authorization;
            const isOwner = auth === 'Bearer org1-b';
            const isAnonymous = auth === undefined;
            // The owner reading their own order is what the oracle reads too (owner control).
            const leaks = !isHealth && (isOwner || (!isAnonymous && !isPatched));
            const status = isHealth || isOwner ? 200 : isAnonymous ? 401 : isPatched ? 403 : 200;
            return {
              exitCode: 0,
              stdout:
                'ANTFLOW_SCENARIO_RESULT:' +
                JSON.stringify({
                  ok: true,
                  impactBefore: false,
                  impactAfter: leaks,
                  responses: [{ index: 0, status, bodyPreview: '{}' }],
                  healthAliveAfter: true,
                }),
              stderr: '',
              timedOut: false,
              durationMs: 2,
              isolated: true,
            };
          }
          return { exitCode: 0, stdout: 'tests passed', stderr: '', timedOut: false, durationMs: 2, isolated: true };
        },
      };

      const built = buildApp({
        dbPath: ':memory:',
        targetsRoot,
        sandbox,
        resolveWorkerModel: async () => ({
          model: mockModel,
          providerConfigId: 'cfg_ug',
          provider: 'bedrock',
          modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
          callSettings: {},
        }),
      });
      const { app, container } = built;
      cleanups.push(async () => {
        await app.close();
      });
      await container.jobs.outboxDispatcher.stop();
      await app.ready();

      // Verify shared instance registration between createContainer and securityRoutes
      expect(container.services.fleetGraph).toBeInstanceOf(FleetGraphService);
      expect(getSharedFleetGraphService(container.repositories.securityTargets)).toBe(
        container.services.fleetGraph,
      );

      // Sign up Org 1 and Org 2
      const org1Signup = await container.services.auth.signUp(
        {
          orgName: 'Org One Commerce',
          email: 'admin@org1.example',
          displayName: 'Org1 Admin',
          password: 'StrongPassword!123',
        },
        { correlationId: 'corr-org1' },
      );
      const org2Signup = await container.services.auth.signUp(
        {
          orgName: 'Org Two Health',
          email: 'admin@org2.example',
          displayName: 'Org2 Admin',
          password: 'StrongPassword!123',
        },
        { correlationId: 'corr-org2' },
      );

      const org1Ctx: RequestContext = {
        orgId: org1Signup.session.organization.id,
        actorId: org1Signup.session.principal.id,
        correlationId: 'corr-org1',
      };
      const org2Ctx: RequestContext = {
        orgId: org2Signup.session.organization.id,
        actorId: org2Signup.session.principal.id,
        correlationId: 'corr-org2',
      };

      await container.repositories.securityTargets.create(org1Ctx, {
        manifest: org1BffManifest,
        ownerPrincipalId: org1Ctx.actorId,
        nowIso: '2026-11-28T00:00:00.000Z',
      });
      await container.repositories.securityTargets.create(org1Ctx, {
        manifest: org1InternalManifest,
        ownerPrincipalId: org1Ctx.actorId,
        nowIso: '2026-11-28T00:00:00.000Z',
      });
      await container.repositories.securityTargets.create(org2Ctx, {
        manifest: org2PortalManifest,
        ownerPrincipalId: org2Ctx.actorId,
        nowIso: '2026-11-28T00:00:00.000Z',
      });
      await container.repositories.securityTargets.create(org2Ctx, {
        manifest: org2VaultManifest,
        ownerPrincipalId: org2Ctx.actorId,
        nowIso: '2026-11-28T00:00:00.000Z',
      });

      // Hit HTTP GET /api/v1/security/fleet-graph as Org 1 -> warms the shared container.services.fleetGraph cache!
      const httpRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/fleet-graph',
        headers: {
          authorization: `Bearer ${org1Signup.token}`,
        },
      });
      expect(httpRes.statusCode).toBe(200);
      const httpBody = httpRes.json() as {
        cached: boolean;
        fleet: {
          services: Array<{ targetId: string }>;
          trustGaps: Array<{ consumerServiceId: string; consumerRoute: string }>;
        };
      };
      expect(httpBody.cached).toBe(false);
      expect(httpBody.fleet.services.map((s) => s.targetId).sort()).toEqual([
        'org1-bff',
        'org1-internal',
      ]);
      expect(httpBody.fleet.trustGaps).toEqual([
        expect.objectContaining({
          consumerServiceId: 'org1-internal',
          consumerRoute: '/internal/stock/:sku/reserve',
        }),
      ]);

      // Subsequent container.services.fleetGraph.getFleetGraph(org1) MUST be a cache hit (`cached: true`)
      // proving securityRoutes and container.services.fleetGraph share the exact instance!
      const cachedOrg1 = await container.services.fleetGraph.getFleetGraph(org1Ctx.orgId);
      expect(cachedOrg1.cached).toBe(true);

      // Strict orgId isolation: Org 2 sees ONLY org2-portal & org2-vault, never Org 1 or unregistered-rogue-svc
      const org2Fleet = await container.services.fleetGraph.getFleetGraph(org2Ctx.orgId);
      expect(org2Fleet.fleet.services.map((s) => s.targetId).sort()).toEqual([
        'org2-portal',
        'org2-vault',
      ]);
      expect(org2Fleet.fleet.trustGaps).toEqual([
        expect.objectContaining({
          consumerServiceId: 'org2-vault',
          consumerRoute: '/internal/records/:id',
        }),
      ]);
      expect(JSON.stringify(org2Fleet.fleet)).not.toContain('org1-');
      expect(JSON.stringify(org2Fleet.fleet)).not.toContain('unregistered-rogue-svc');

      // This suite is about fleet wiring, not systems: audit org1-bff as a system of one (§14.3
      // admin override) so the scripted single-target campaign below stays what it tests.
      await container.services.systems!.putOverrides(org1Ctx, { groups: [{ targetIds: ['org1-bff'] }] });

      // Run Flow B audit -> red-team campaign -> incident -> Arbiter re-confirm -> 05-engagement (Blue + Red) -> gatekeeperReview!
      const auditStart = await container.services.auditRuns.start(org1Ctx, {
        targetId: 'org1-bff',
        auditScope: 'full_service',
      });
      await container.services.auditRuns.idle();
      const finishedAudit = await container.services.auditRuns.get(org1Ctx, auditStart.auditRunId);
      expect(finishedAudit.status).toBe('completed');
      expect(finishedAudit.incidentIds).toHaveLength(1);

      const incidentId = finishedAudit.incidentIds[0]!;
      // Drain the queued incident pipeline to completion
      await container.jobs.queue.idle();

      const trustReports = await container.services.incidents.listTrustReports(org1Ctx, incidentId);
      expect(trustReports.length).toBeGreaterThanOrEqual(1);
      expect(trustReports[0]?.verdict).toBe('verified');
      expect(trustReports[0]?.advisoryReview?.verdict).toBe('PASS_ADVISORY');

      // Assert EVERY worker stage received Org 1's real FleetKnowledgeGraph trust gap and ZERO Org 2 leakage!
      for (const role of ['redLead', 'redHunter', 'engagementBlue', 'engagementRed', 'gatekeeper'] as const) {
        const seen = observedFleetPromptsByRole[role];
        expect(seen, `Expected ${role} to receive fleet_trust_gaps result`).toBeDefined();
        expect(seen).toContain('org1-internal');
        expect(seen).toContain('/internal/stock/:sku/reserve');
        expect(seen).not.toContain('not_available');
        expect(seen).not.toContain('org2-');
        expect(seen).not.toContain('unregistered-rogue-svc');
      }
    });
  });
});
