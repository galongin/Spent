"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ChevronRight,
  Plus,
  RefreshCw,
  Loader2,
  CircleCheck,
  CircleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ProviderBadge } from "@/components/setup/provider-badge";
import { SectionShell } from "@/components/settings/section-shell";
import { BankDetailSheet } from "@/components/settings/bank-detail-sheet";
import { SyncOtpDialog } from "@/components/settings/sync-otp-dialog";
import { useBankSync } from "@/components/settings/use-bank-sync";
import { listIntegrations } from "@/lib/api";
import { BANK_PROVIDERS, getProviderInfo } from "@/lib/types";
import { translateProviderName, useFormatterLabels } from "@/lib/i18n-data";
import { formatLastSync } from "@/lib/formatters";
import type { Integration } from "@/lib/types";

interface SheetState {
  open: boolean;
  mode: "edit" | "add";
  providerId: string | null;
  credentialId: number | null;
}

export default function BankSettingsPage() {
  const t = useTranslations("settings.bank");
  const tBanks = useTranslations("banks");
  const labels = useFormatterLabels();

  const { data: integrations = [] } = useQuery({
    queryKey: ["integrations"],
    queryFn: listIntegrations,
  });
  const { start, stateFor, anySyncing, otpRequest, submitOtp, dismissOtp } =
    useBankSync();
  const [sheet, setSheet] = useState<SheetState>({
    open: false,
    mode: "edit",
    providerId: null,
    credentialId: null,
  });

  const lastSync = useMemo(() => {
    const stamps = integrations
      .map((i) => i.lastSyncAt)
      .filter((s): s is string => Boolean(s));
    if (stamps.length === 0) return null;
    return stamps.sort().slice(-1)[0];
  }, [integrations]);

  const availableToAdd = BANK_PROVIDERS.filter((b) => b.enabled);
  const availableBanks = availableToAdd.filter((b) => b.kind === "bank");
  const availableCards = availableToAdd.filter((b) => b.kind === "card");

  const groups = useMemo(() => {
    const banks: Integration[] = [];
    const cards: Integration[] = [];
    for (const i of integrations) {
      (getProviderInfo(i.provider)?.kind === "card" ? cards : banks).push(i);
    }
    return { banks, cards };
  }, [integrations]);

  const handleSyncAll = () => {
    integrations.forEach((i) => start(i.id));
  };

  const renderAddItem = (b: (typeof BANK_PROVIDERS)[number]) => (
    <DropdownMenuItem
      key={b.id}
      onClick={() =>
        setSheet({
          open: true,
          mode: "add",
          providerId: b.id,
          credentialId: null,
        })
      }
    >
      <span className="flex items-center gap-2">
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: b.color }}
        />
        {translateProviderName(b.id, b.name, tBanks)}
      </span>
    </DropdownMenuItem>
  );

  const sheetIntegration: Integration | null =
    sheet.mode === "edit" && sheet.credentialId != null
      ? (integrations.find((i) => i.id === sheet.credentialId) ?? null)
      : null;

  const countParts = [
    groups.banks.length > 0
      ? groups.banks.length === 1
        ? t("countBanksOne", { count: groups.banks.length })
        : t("countBanksOther", { count: groups.banks.length })
      : null,
    groups.cards.length > 0
      ? groups.cards.length === 1
        ? t("countCardsOne", { count: groups.cards.length })
        : t("countCardsOther", { count: groups.cards.length })
      : null,
  ].filter((p): p is string => p !== null);
  const countLabel =
    countParts.length > 0
      ? t("connectedSummary", { parts: countParts.join(" · ") })
      : t("noneConnectedCount");

  return (
    <>
      <SectionShell title={t("title")} description={t("description")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {countLabel}
            {lastSync ? (
              <>
                {" · "}
                <span className="text-foreground/80">
                  {t("lastSync", { time: formatLastSync(lastSync, labels) })}
                </span>
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncAll}
              disabled={integrations.length === 0 || anySyncing}
              className="gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {anySyncing ? t("syncing") : t("syncAll")}
            </Button>
            {availableToAdd.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button size="sm" className="gap-1.5">
                      <Plus className="h-3.5 w-3.5" />
                      {t("addBank")}
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-56">
                  {availableBanks.length > 0 && (
                    <DropdownMenuLabel>{t("sectionBanks")}</DropdownMenuLabel>
                  )}
                  {availableBanks.map(renderAddItem)}
                  {availableBanks.length > 0 && availableCards.length > 0 && (
                    <DropdownMenuSeparator />
                  )}
                  {availableCards.length > 0 && (
                    <DropdownMenuLabel>{t("sectionCards")}</DropdownMenuLabel>
                  )}
                  {availableCards.map(renderAddItem)}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>

        {integrations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
            {t.rich("noneConnectedPrompt", {
              addBankBold: (chunks) => <b>{chunks}</b>,
            })}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            {(
              [
                { key: "sectionBanks" as const, items: groups.banks },
                { key: "sectionCards" as const, items: groups.cards },
              ] as const
            ).map((section, sectionIndex) =>
              section.items.length === 0 ? null : (
                <div
                  key={section.key}
                  className={
                    sectionIndex > 0 && groups.banks.length > 0
                      ? "border-t border-border/60"
                      : undefined
                  }
                >
                  <div className="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    {t(section.key)}
                  </div>
                  <ul className="divide-y divide-border/60">
                    {section.items.map((integration) => {
                      const info = BANK_PROVIDERS.find(
                        (b) => b.id === integration.provider,
                      );
                      if (!info) return null;
                      const sync = stateFor(integration.id);
                      const localName = translateProviderName(
                        info.id,
                        info.name,
                        tBanks,
                      );
                      const openSheet = () =>
                        setSheet({
                          open: true,
                          mode: "edit",
                          providerId: integration.provider,
                          credentialId: integration.id,
                        });
                      const subline = integration.lastSyncAt
                        ? t("transactionsCountWithSync", {
                            count: integration.transactionCount,
                            time: formatLastSync(
                              integration.lastSyncAt,
                              labels,
                            ),
                          })
                        : t("transactionsCountNever", {
                            count: integration.transactionCount,
                          });
                      return (
                        <li
                          key={integration.id}
                          className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                        >
                          <button
                            type="button"
                            onClick={openSheet}
                            aria-label={t("openDetails", {
                              name: `${integration.label} (${localName})`,
                            })}
                            className="flex min-w-0 flex-1 items-center gap-3 text-start"
                          >
                            <ProviderBadge
                              color={info.color}
                              name={localName}
                              domain={info.domain}
                              size={36}
                              radius={9}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-sm font-medium">
                                {integration.label}
                                <StatusPill
                                  lastSyncAt={integration.lastSyncAt}
                                  syncing={sync.syncing}
                                />
                              </div>
                              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                {localName}
                                {" · "}
                                {subline}
                              </div>
                            </div>
                          </button>
                          <SyncShortButton
                            syncing={sync.syncing}
                            stage={sync.stage}
                            onClick={() => start(integration.id)}
                          />
                          <button
                            type="button"
                            onClick={openSheet}
                            aria-label={t("openDetails", {
                              name: `${integration.label} (${localName})`,
                            })}
                            className="-me-1 shrink-0 rounded-md p-1 text-muted-foreground/60 hover:bg-muted hover:text-foreground"
                          >
                            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ),
            )}
          </div>
        )}
      </SectionShell>

      <BankDetailSheet
        open={sheet.open}
        mode={sheet.mode}
        providerId={sheet.providerId}
        credentialId={sheet.credentialId}
        connected={sheetIntegration}
        onClose={() => setSheet((s) => ({ ...s, open: false }))}
      />

      <SyncOtpDialog
        request={
          otpRequest
            ? {
                ...otpRequest,
                label:
                  integrations.find((i) => i.id === otpRequest.credentialId)
                    ?.label ?? otpRequest.label,
              }
            : null
        }
        onSubmit={submitOtp}
        onDismiss={dismissOtp}
      />
    </>
  );
}

function StatusPill({
  lastSyncAt,
  syncing,
}: {
  lastSyncAt: string | null;
  syncing: boolean;
}) {
  const t = useTranslations("settings.bank");
  if (syncing) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> {t("statusSyncing")}
      </span>
    );
  }
  if (!lastSyncAt) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">
        <CircleAlert className="h-3 w-3" /> {t("statusNeverSynced")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
      <CircleCheck className="h-3 w-3" /> {t("statusConnected")}
    </span>
  );
}

function SyncShortButton({
  syncing,
  stage,
  onClick,
}: {
  syncing: boolean;
  stage: string;
  onClick: () => void;
}) {
  const t = useTranslations("settings.bank");
  if (syncing) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span className="hidden sm:inline">{stage || t("syncing")}</span>
      </span>
    );
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className="shrink-0 gap-1.5"
      onClick={onClick}
    >
      <RefreshCw className="h-3.5 w-3.5" />
      {t("syncShort")}
    </Button>
  );
}
