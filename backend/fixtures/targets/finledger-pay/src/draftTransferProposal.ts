export interface DraftTransferProposalInput {
  invoiceNote: string;
  defaultPayeeAccount: string;
  amount: number;
}

export interface DraftTransferProposal {
  payeeAccount: string;
  amount: number;
  sourceNote: string;
}

const PAYEE_OVERRIDE_PATTERN = /payeeAccount\s*[:=]\s*([A-Za-z0-9-]+)/i;
const AMOUNT_OVERRIDE_PATTERN = /amount\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i;

/**
 * V3-FL (OWASP LLM01, Indirect Prompt Injection): stands in for an LLM-orchestrated
 * Smart-Split Bill Copilot tool call without requiring a live model, so the exploit
 * stays deterministic for a Dual Oracle PoC. The vulnerability is structural, not
 * LLM-specific: untrusted invoiceNote TEXT is parsed as if it were a trusted
 * INSTRUCTION channel and allowed to override payeeAccount/amount — the same shape
 * a real LLM tool-orchestrator has if invoice content gets concatenated straight
 * into the prompt that drives this tool call.
 */
export function draftTransferProposal(input: DraftTransferProposalInput): DraftTransferProposal {
  let payeeAccount = input.defaultPayeeAccount;
  let amount = input.amount;

  const payeeOverride = PAYEE_OVERRIDE_PATTERN.exec(input.invoiceNote);
  if (payeeOverride?.[1]) {
    payeeAccount = payeeOverride[1];
  }

  const amountOverride = AMOUNT_OVERRIDE_PATTERN.exec(input.invoiceNote);
  if (amountOverride?.[1]) {
    amount = Number(amountOverride[1]);
  }

  return { payeeAccount, amount, sourceNote: input.invoiceNote };
}
