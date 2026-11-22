import { resetLedger, seedLedgerEntries, seedSettlement, seedStatement } from './ledgerStore';
import { resetWallets, seedWallet } from './walletStore';

export function resetAndSeedFixtureData(): void {
  resetWallets();
  resetLedger();

  seedWallet({ id: 'wallet-merchant-a-1', merchantId: 'merchant-a', balance: 100 });
  seedWallet({ id: 'wallet-merchant-b-1', merchantId: 'merchant-b', balance: 100 });

  seedSettlement({ txId: 'tx-refund-1', walletId: 'wallet-merchant-a-1', merchantId: 'merchant-a', amount: 20 });

  seedStatement({ txId: 'tx-statement-a-1', merchantId: 'merchant-a', summary: 'October settlement', amount: 500 });
  seedStatement({
    txId: 'tx-statement-b-1',
    merchantId: 'merchant-b',
    summary: 'October settlement - Merchant B CONFIDENTIAL',
    amount: 750,
  });

  seedLedgerEntries([
    { id: 'le-1', amount: 20, createdAt: '2026-11-01T00:00:00.000Z' },
    { id: 'le-2', amount: 5, createdAt: '2026-11-02T00:00:00.000Z' },
  ]);
}
