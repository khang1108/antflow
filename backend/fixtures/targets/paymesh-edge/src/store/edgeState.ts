export interface TransferAuditRecord {
  transferId: string;
  route: 'high-value' | 'fee-quote-execute';
  sourceWalletId: string;
  targetWalletId: string;
  amount: number;
  fee: number;
  settlementTier: string;
  stepUpVerified: boolean;
  policyCompliant: boolean;
  forwardedInternalHeaders: Record<string, string>;
  createdAt: string;
}

export interface SettlementEventRecord {
  topic: string;
  messages: Array<{ key?: string; value: string }>;
  emittedAt: string;
}

export interface CopilotCheckoutRecord {
  partnerId: string;
  walletId: string;
  basketAmount: number;
  manifestSummary: string;
  createdAt: string;
}

export interface EdgeSecuritySnapshot {
  unauthorizedHighValueTransfers: number;
  schemaBypassCount: number;
  vipZeroFeeAbuseCount: number;
  victimWalletBalance: number;
  recentTransferCount: number;
}

export interface EdgeState {
  unauthorizedHighValueTransfers: number;
  schemaBypassCount: number;
  vipZeroFeeAbuseCount: number;
  victimWalletBalance: number;
  recentTransfers: TransferAuditRecord[];
  publishedSettlementEvents: SettlementEventRecord[];
  copilotCheckouts: CopilotCheckoutRecord[];
  frozenWallets: Set<string>;
}

const INITIAL_VICTIM_BALANCE = 100_000_000;

export function createEdgeState(): EdgeState {
  return {
    unauthorizedHighValueTransfers: 0,
    schemaBypassCount: 0,
    vipZeroFeeAbuseCount: 0,
    victimWalletBalance: INITIAL_VICTIM_BALANCE,
    recentTransfers: [],
    publishedSettlementEvents: [],
    copilotCheckouts: [],
    frozenWallets: new Set<string>(),
  };
}

export const edgeState: EdgeState = createEdgeState();

export function resetEdgeState(state: EdgeState = edgeState): void {
  state.unauthorizedHighValueTransfers = 0;
  state.schemaBypassCount = 0;
  state.vipZeroFeeAbuseCount = 0;
  state.victimWalletBalance = INITIAL_VICTIM_BALANCE;
  state.recentTransfers = [];
  state.publishedSettlementEvents = [];
  state.copilotCheckouts = [];
  state.frozenWallets.clear();
}

export function getSecurityStateSnapshot(state: EdgeState = edgeState): EdgeSecuritySnapshot {
  return {
    unauthorizedHighValueTransfers: state.unauthorizedHighValueTransfers,
    schemaBypassCount: state.schemaBypassCount,
    vipZeroFeeAbuseCount: state.vipZeroFeeAbuseCount,
    victimWalletBalance: state.victimWalletBalance,
    recentTransferCount: state.recentTransfers.length,
  };
}
