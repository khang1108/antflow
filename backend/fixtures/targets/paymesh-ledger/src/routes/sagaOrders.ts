import type { MicroApp } from '../framework/microApp.ts';
import { mqChannel } from '../mesh/offlineMesh.ts';
import { LedgerStoreError, ledgerStore } from '../store/ledgerStore.ts';

export function registerSagaOrderRoutes(app: MicroApp): void {
  app.post('/v1/orders/:orderId/capture', async (req, reply) => {
    const orderId = req.params.orderId ?? '';

    try {
      const captured = await ledgerStore.orderMutex.withLock(orderId, async () => {
        return await ledgerStore.captureOrderUnlocked(orderId);
      });
      return {
        orderId: captured.orderId,
        status: captured.status,
        merchantWalletId: captured.merchantWalletId,
        amount: captured.amount,
      };
    } catch (err) {
      if (err instanceof LedgerStoreError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });

  app.post('/internal/v1/sagas/:orderId/compensate', async (req, reply) => {
    const orderId = req.params.orderId ?? '';
    const order = ledgerStore.getOrder(orderId);
    if (!order) {
      return reply.code(404).send({ error: `Order ${orderId} not found` });
    }

    if (order.status !== 'PENDING') {
      return reply.code(409).send({
        error: `Order ${orderId} cannot be compensated from ${order.status}`,
        orderId,
      });
    }

    try {
      await ledgerStore.walletMutex.withLock(order.walletId, async () => {
        await ledgerStore.creditWithJournalFlush(
          order.walletId,
          order.amount,
          `saga_compensate:${orderId}`,
        );
      });

      const updated = ledgerStore.markOrderCompensated(orderId);

      mqChannel.sendToQueue(
        'paymesh.partner.webhook',
        JSON.stringify({ orderId, event: 'SAGA_COMPENSATED' }),
      );

      return {
        orderId: updated.orderId,
        status: updated.status,
        walletId: updated.walletId,
        amount: updated.amount,
        compensationCount: updated.compensationCount,
      };
    } catch (err) {
      if (err instanceof LedgerStoreError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });
}
