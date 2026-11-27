export type OrderStatus = 'PENDING' | 'CAPTURED' | 'COMPENSATED';

export interface WalletRecord {
  walletId: string;
  ownerId: string;
  balance: number;
}

export interface SagaOrderRecord {
  orderId: string;
  walletId: string;
  merchantWalletId: string;
  amount: number;
  status: OrderStatus;
  compensationCount: number;
  capturedBeforeCompensation: boolean;
}

export interface JournalEntry {
  seq: number;
  kind: 'DEBIT' | 'CREDIT' | 'CAPTURE' | 'COMPENSATE';
  walletId: string;
  amount: number;
  reason: string;
  createdAt: string;
}

export interface LedgerInvariants {
  totalSystemMoney: number;
  expectedSystemMoney: number;
  conservationViolated: boolean;
  doubleCompensatedOrders: string[];
  orders: Array<{
    orderId: string;
    walletId: string;
    merchantWalletId: string;
    amount: number;
    status: OrderStatus;
    compensationCount: number;
  }>;
}

export class LedgerStoreError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Per-key FIFO async mutex.
 * Note: Used in `ledgerStore` as `orderMutex` (for order capture) and `walletMutex`
 * (for wallet debit/credit), creating a split-lock boundary across saga operations.
 */
export class AsyncKeyMutex {
  private readonly tails = new Map<string, Promise<void>>();

  async withLock<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const nextTail = previous.then(() => gate);
    this.tails.set(key, nextTail);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === nextTail) {
        this.tails.delete(key);
      }
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class LedgerStore {
  readonly orderMutex = new AsyncKeyMutex();
  readonly walletMutex = new AsyncKeyMutex();

  private readonly wallets = new Map<string, WalletRecord>();
  private readonly orders = new Map<string, SagaOrderRecord>();
  private readonly journal: JournalEntry[] = [];
  private expectedSystemMoney = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.wallets.clear();
    this.orders.clear();
    this.journal.length = 0;

    // Seed buyer & merchant wallets; pending orders hold their escrow separately until capture/compensation.
    this.wallets.set('wal-buyer-01', {
      walletId: 'wal-buyer-01',
      ownerId: 'user-buyer-01',
      balance: 900_000,
    });
    this.wallets.set('wal-buyer-02', {
      walletId: 'wal-buyer-02',
      ownerId: 'user-buyer-02',
      balance: 500_000,
    });
    this.wallets.set('wal-merchant-01', {
      walletId: 'wal-merchant-01',
      ownerId: 'merchant-01',
      balance: 200_000,
    });

    this.orders.set('ord-demo-01', {
      orderId: 'ord-demo-01',
      walletId: 'wal-buyer-01',
      merchantWalletId: 'wal-merchant-01',
      amount: 100_000,
      status: 'PENDING',
      compensationCount: 0,
      capturedBeforeCompensation: false,
    });
    this.orders.set('ord-demo-02', {
      orderId: 'ord-demo-02',
      walletId: 'wal-buyer-02',
      merchantWalletId: 'wal-merchant-01',
      amount: 50_000,
      status: 'PENDING',
      compensationCount: 0,
      capturedBeforeCompensation: false,
    });

    // 900k + 500k + 200k in wallets + 100k + 50k held in pending saga escrow = 1,750,000
    this.expectedSystemMoney = 1_750_000;
  }

  getWallet(walletId: string): WalletRecord | undefined {
    const w = this.wallets.get(walletId);
    return w ? { ...w } : undefined;
  }

  getOrder(orderId: string): SagaOrderRecord | undefined {
    const o = this.orders.get(orderId);
    return o ? { ...o } : undefined;
  }

  async debit(walletId: string, amount: number, reason = 'wallet_debit'): Promise<WalletRecord> {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new LedgerStoreError(400, 'amount must be a positive finite number');
    }
    return this.walletMutex.withLock(walletId, () => {
      const wallet = this.wallets.get(walletId);
      if (!wallet) {
        throw new LedgerStoreError(404, `Wallet ${walletId} not found`);
      }
      if (wallet.balance < amount) {
        throw new LedgerStoreError(409, `Insufficient balance in wallet ${walletId}`);
      }
      wallet.balance -= amount;
      this.expectedSystemMoney -= amount;
      this.journal.push({
        seq: this.journal.length + 1,
        kind: 'DEBIT',
        walletId,
        amount,
        reason,
        createdAt: new Date().toISOString(),
      });
      return { ...wallet };
    });
  }

  async credit(walletId: string, amount: number, reason = 'wallet_credit'): Promise<WalletRecord> {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new LedgerStoreError(400, 'amount must be a positive finite number');
    }
    return this.walletMutex.withLock(walletId, () => {
      const wallet = this.wallets.get(walletId);
      if (!wallet) {
        throw new LedgerStoreError(404, `Wallet ${walletId} not found`);
      }
      wallet.balance += amount;
      this.expectedSystemMoney += amount;
      this.journal.push({
        seq: this.journal.length + 1,
        kind: 'CREDIT',
        walletId,
        amount,
        reason,
        createdAt: new Date().toISOString(),
      });
      return { ...wallet };
    });
  }

  /**
   * Simulates an async journal flush while releasing escrow back to buyer wallet.
   * Must be called under `walletMutex.withLock(walletId, ...)` — intentionally does NOT
   * mutate `expectedSystemMoney` because saga compensation should conserve total money.
   */
  async creditWithJournalFlush(
    walletId: string,
    amount: number,
    reason = 'saga_compensate',
  ): Promise<WalletRecord> {
    await delay(15);
    const wallet = this.wallets.get(walletId);
    if (!wallet) {
      throw new LedgerStoreError(404, `Wallet ${walletId} not found`);
    }
    wallet.balance += amount;
    this.journal.push({
      seq: this.journal.length + 1,
      kind: 'COMPENSATE',
      walletId,
      amount,
      reason,
      createdAt: new Date().toISOString(),
    });
    return { ...wallet };
  }

  /**
   * Transitions a PENDING order to CAPTURED and credits merchant wallet.
   * Called under `orderMutex.withLock(orderId, ...)`.
   */
  captureOrderUnlocked(orderId: string): SagaOrderRecord {
    const order = this.orders.get(orderId);
    if (!order) {
      throw new LedgerStoreError(404, `Order ${orderId} not found`);
    }
    if (order.status !== 'PENDING') {
      throw new LedgerStoreError(409, `Order ${orderId} cannot be captured from ${order.status}`);
    }
    const merchantWallet = this.wallets.get(order.merchantWalletId);
    if (!merchantWallet) {
      throw new LedgerStoreError(404, `Merchant wallet ${order.merchantWalletId} not found`);
    }

    order.status = 'CAPTURED';
    merchantWallet.balance += order.amount;
    this.journal.push({
      seq: this.journal.length + 1,
      kind: 'CAPTURE',
      walletId: order.merchantWalletId,
      amount: order.amount,
      reason: `order_capture:${orderId}`,
      createdAt: new Date().toISOString(),
    });
    return { ...order };
  }

  markOrderCompensated(orderId: string): SagaOrderRecord {
    const order = this.orders.get(orderId);
    if (!order) {
      throw new LedgerStoreError(404, `Order ${orderId} not found`);
    }
    if (order.status === 'CAPTURED') {
      order.capturedBeforeCompensation = true;
    }
    order.status = 'COMPENSATED';
    order.compensationCount += 1;
    return { ...order };
  }

  getInvariants(): LedgerInvariants {
    let walletTotal = 0;
    for (const wallet of this.wallets.values()) {
      walletTotal += wallet.balance;
    }

    let pendingEscrow = 0;
    const doubleCompensatedOrders: string[] = [];
    const orderSnapshots: LedgerInvariants['orders'] = [];

    for (const order of this.orders.values()) {
      if (order.status === 'PENDING') {
        pendingEscrow += order.amount;
      }
      if (order.compensationCount > 1 || order.capturedBeforeCompensation) {
        doubleCompensatedOrders.push(order.orderId);
      }
      orderSnapshots.push({
        orderId: order.orderId,
        walletId: order.walletId,
        merchantWalletId: order.merchantWalletId,
        amount: order.amount,
        status: order.status,
        compensationCount: order.compensationCount,
      });
    }

    const totalSystemMoney = walletTotal + pendingEscrow;
    const conservationViolated =
      totalSystemMoney !== this.expectedSystemMoney || doubleCompensatedOrders.length > 0;

    return {
      totalSystemMoney,
      expectedSystemMoney: this.expectedSystemMoney,
      conservationViolated,
      doubleCompensatedOrders,
      orders: orderSnapshots,
    };
  }
}

export const ledgerStore = new LedgerStore();
