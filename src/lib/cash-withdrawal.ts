import { getProviderInfo } from "./types";

// Cash pulled from an ATM or teller: a withdrawal of physical cash that the
// user later spends across real categories. These rows are eligible to be
// split into categorized portions. Savings/deposit withdrawals
// (משיכה/משיכת חיסכון, פירעון פקדון) are deliberately absent - those are
// self-transfers, not cash spending, and never match a pattern below.
//
// Client-safe (no "server-only"): the transactions table uses it to decide
// whether to offer the Split action, and the split API route uses it to guard.
export const CASH_WITHDRAWAL_PATTERNS: readonly RegExp[] = [
  /משיכת\s*מזומן/i, // cash withdrawal
  /משיכה\s*מבנקט/i, // withdrawal from a Bankat ATM
  /כספומט/i, // ATM
  /\bATM\b/i,
  /\bCASH\s*WITHDRAWAL\b/i,
];

/**
 * True for bank cash/ATM withdrawals - the only transactions we let the user
 * split. Credit-card providers are excluded (cash advances are rare and are
 * not physical-cash spending); eligibility is limited to bank accounts.
 */
export function isCashWithdrawal(
  description: string,
  provider: string
): boolean {
  if (getProviderInfo(provider)?.kind !== "bank") return false;
  const normalized = description.replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  return CASH_WITHDRAWAL_PATTERNS.some((pattern) => pattern.test(normalized));
}
