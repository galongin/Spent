"use client";

import { useTranslations } from "next-intl";
import type { BankKind } from "@/lib/types";

export function ProviderKindTag({ kind }: { kind: BankKind }) {
  const t = useTranslations("providerKind");
  const cls =
    kind === "bank"
      ? "bg-[color-mix(in_oklch,var(--primary)_12%,transparent)] text-[color-mix(in_oklch,var(--primary)_70%,black)]"
      : "bg-[color-mix(in_oklch,var(--status-heads-up)_18%,transparent)] text-[color-mix(in_oklch,var(--status-heads-up)_60%,black)]";
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${cls}`}
    >
      {t(kind)}
    </span>
  );
}
