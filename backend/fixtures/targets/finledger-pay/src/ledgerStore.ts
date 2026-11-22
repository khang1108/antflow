export interface Settlement {
  txId: string;
  walletId: string;
  merchantId: string;
  amount: number;
}

export interface Statement {
  txId: string;
  merchantId: string;
  summary: string;
  amount: number;
}

export interface LedgerEntry {
  id: string;
  amount: number;
  createdAt: string;
}

export interface FeeConfig {
  flatFeeCents: number;
  percentFeeBps: number;
}

const settlements = new Map<string, Settlement>();
const statements = new Map<string, Statement>();
const ledgerEntries: LedgerEntry[] = [];
let feeConfig: FeeConfig = { flatFeeCents: 50, percentFeeBps: 25 };

export function seedSettlement(settlement: Settlement): void {
  settlements.set(settlement.txId, { ...settlement });
}

export function getSettlement(txId: string): Settlement | undefined {
  return settlements.get(txId);
}

export function seedStatement(statement: Statement): void {
  statements.set(statement.txId, { ...statement });
}

export function getStatement(txId: string): Statement | undefined {
  return statements.get(txId);
}

export function seedLedgerEntries(entries: LedgerEntry[]): void {
  ledgerEntries.push(...entries);
}

export function listLedgerEntries(): LedgerEntry[] {
  return [...ledgerEntries];
}

export function getFeeConfig(): FeeConfig {
  return feeConfig;
}

export function updateFeeConfig(patch: Partial<FeeConfig>): FeeConfig {
  feeConfig = { ...feeConfig, ...patch };
  return feeConfig;
}

export function resetLedger(): void {
  settlements.clear();
  statements.clear();
  ledgerEntries.length = 0;
  feeConfig = { flatFeeCents: 50, percentFeeBps: 25 };
}
