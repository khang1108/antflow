import { consumer } from '../mesh/offlineMesh.ts';
import { ledgerStore } from '../store/ledgerStore.ts';

export interface SettlementEvent {
  settlementId?: string;
  type: 'SETTLEMENT_CREDIT' | 'SETTLEMENT_DEBIT';
  walletId: string;
  amount: number;
}

export function registerSettlementConsumer(): void {
  consumer.subscribe({ topic: 'paymesh.settlement.events' }, async (rawPayload: string) => {
    const parsed = JSON.parse(rawPayload) as Partial<SettlementEvent>;
    if (!parsed.walletId || typeof parsed.amount !== 'number') {
      return;
    }

    const reason = `settlement:${parsed.settlementId ?? 'event'}`;
    if (parsed.type === 'SETTLEMENT_DEBIT') {
      await ledgerStore.debit(parsed.walletId, parsed.amount, reason);
      return;
    }

    await ledgerStore.credit(parsed.walletId, parsed.amount, reason);
  });
}
