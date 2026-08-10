import "server-only";

import type { BankProvider } from "@/lib/types";

export type TransactionKind = "expense" | "income" | "transfer";

const BANK_PROVIDERS_SET: ReadonlySet<BankProvider> = new Set<BankProvider>([
  "hapoalim",
  "leumi",
  "mizrahi",
  "discount",
  "mercantile",
  "beinleumi",
  "otsarHahayal",
  "pagi",
  "yahav",
  "massad",
  "union",
  "oneZero",
]);

export const CREDIT_CARD_PAYMENT_PATTERNS: readonly RegExp[] = [
  /ויזה/i,
  /ישראכרט/i,
  /ישרא[\s־-]?כארד/i,
  // Match כאל / כ.א.ל / כ א ל / כ-א-ל (Israeli abbreviation for Cal credit).
  /כ[\s.\-־]?א[\s.\-־]?ל/i,
  /מקסימום/i,
  // "מקס איט" = Max It Finance, the Max card issuer (scoped to avoid matching
  // merchants merely named מקס).
  /מקס\s*איט/i,
  // Both spellings appear on statements: מאסטרקארד and מאסטרקרד.
  /מאסטרק[א]?רד/i,
  /אמריקן\s*אקספרס/i,
  /דיינרס/i,
  /תשלום\s*אשראי/i,
  // Singular כרטיס and plural כרטיסי ("כרטיסי אשראי" is a common bill line).
  /כרטיסי?\s*אשראי/i,
  /חיוב\s*כרטיס/i,
  /חיוב\s*לכרטיס/i,
  /\bISRACARD\b/i,
  /\bVISA\b/i,
  /\bMASTERCARD\b/i,
  /\bCAL\b/i,
  /\bMAX\b/i,
  /\bDINERS\b/i,
  /\bAMEX\b/i,
  /\bAMERICAN\s+EXPRESS\b/i,
];

// Money returning from the user's own savings/investments (principal, not
// income) and clear internal moves. Deposits INTO savings are deliberately
// absent: those stay an expense and are shown under "Savings & Investments".
export const SELF_TRANSFER_PATTERNS: readonly RegExp[] = [
  /משיכה\s*מחיסכון/i, // withdrawal from savings
  /פירעון\s*פקדון/i, // deposit redemption
  /מכירת\s*ני["']?ע/i, // securities sale
];

export function isBankProvider(provider: string): provider is BankProvider {
  return BANK_PROVIDERS_SET.has(provider as BankProvider);
}

function matchesTransferPattern(description: string): boolean {
  const normalized = description.replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  return (
    CREDIT_CARD_PAYMENT_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    SELF_TRANSFER_PATTERNS.some((pattern) => pattern.test(normalized))
  );
}

export function detectKind(
  description: string,
  provider: string,
  chargedAmount: number
): TransactionKind {
  if (isBankProvider(provider) && matchesTransferPattern(description)) {
    return "transfer";
  }
  if (isBankProvider(provider) && chargedAmount > 0) {
    return "income";
  }
  return "expense";
}
