export interface WalletRecord {
  id: string;
  merchantId: string;
  balance: number;
}

const wallets = new Map<string, WalletRecord>();

export function seedWallet(wallet: WalletRecord): void {
  wallets.set(wallet.id, { ...wallet });
}

export function resetWallets(): void {
  wallets.clear();
}

export function getWallet(walletId: string): WalletRecord | undefined {
  return wallets.get(walletId);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * V1-FL (CWE-362): deliberately not atomic. Both debitWallet and creditWallet
 * read the current balance, await an I/O-shaped gap, then write — so two
 * concurrent calls against the same walletId (e.g. a withdraw racing a refund,
 * or two withdraws) can both read the same pre-write balance and the loser's
 * write clobbers the winner's, allowing balance to go negative. Security
 * Graphify's sharedStateContention should flag both call sites as writers of
 * this same in-memory store with no atomic-lock hint.
 */
export async function debitWallet(walletId: string, amount: number): Promise<number> {
  const wallet = wallets.get(walletId);
  if (!wallet) {
    throw new Error(`Wallet '${walletId}' not found`);
  }
  const currentBalance = wallet.balance;
  await delay(5);
  if (currentBalance < amount) {
    throw new Error('insufficient_funds');
  }
  wallet.balance = currentBalance - amount;
  return wallet.balance;
}

export async function creditWallet(walletId: string, amount: number): Promise<number> {
  const wallet = wallets.get(walletId);
  if (!wallet) {
    throw new Error(`Wallet '${walletId}' not found`);
  }
  const currentBalance = wallet.balance;
  await delay(5);
  wallet.balance = currentBalance + amount;
  return wallet.balance;
}
