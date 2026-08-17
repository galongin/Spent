"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  getCategories,
  getTransactionSplit,
  saveTransactionSplit,
} from "@/lib/api";
import { formatCurrency } from "@/lib/formatters";
import { translateCategoryName } from "@/lib/i18n-data";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/routing";
import type { TransactionWithCategory } from "@/lib/types";

interface SplitPartDraft {
  amount: string;
  categoryId: string;
}

interface SplitTransactionDialogProps {
  transaction: TransactionWithCategory | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EPSILON = 0.01;

export function SplitTransactionDialog({
  transaction,
  open,
  onOpenChange,
}: SplitTransactionDialogProps) {
  const t = useTranslations("transactions");
  const tCat = useTranslations("categoriesSeeded");
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();

  const total = transaction ? Math.abs(transaction.chargedAmount) : 0;
  const [parts, setParts] = useState<SplitPartDraft[]>([]);
  const [saving, setSaving] = useState(false);

  const categoriesQuery = useQuery({
    queryKey: ["categories", "expense"],
    queryFn: () => getCategories("expense"),
    enabled: open,
  });

  const existingSplitQuery = useQuery({
    queryKey: ["transaction-split", transaction?.id],
    queryFn: () => getTransactionSplit(transaction!.id),
    enabled: open && transaction != null && transaction.isSplitParent,
  });

  // Seed the editor: existing children when editing, otherwise two blank rows
  // with the amount pre-halved as a convenient starting point.
  useEffect(() => {
    if (!open || !transaction) return;
    if (transaction.isSplitParent) {
      const children = existingSplitQuery.data?.children;
      if (children && children.length > 0) {
        setParts(
          children.map((c) => ({
            amount: Math.abs(c.chargedAmount).toFixed(2),
            categoryId: c.categoryId != null ? String(c.categoryId) : "",
          }))
        );
      }
      return;
    }
    const half = (total / 2).toFixed(2);
    const other = (total - Number(half)).toFixed(2);
    setParts([
      { amount: half, categoryId: "" },
      { amount: other, categoryId: "" },
    ]);
  }, [open, transaction, existingSplitQuery.data, total]);

  const sum = useMemo(
    () => parts.reduce((acc, p) => acc + (Number(p.amount) || 0), 0),
    [parts]
  );
  const remaining = total - sum;
  const balanced = Math.abs(remaining) <= EPSILON;
  const allValid =
    parts.length >= 2 &&
    parts.every((p) => Number(p.amount) > 0 && p.categoryId !== "") &&
    balanced;

  const updatePart = (index: number, patch: Partial<SplitPartDraft>) => {
    setParts((prev) =>
      prev.map((p, i) => (i === index ? { ...p, ...patch } : p))
    );
  };

  const addPart = () => {
    setParts((prev) => [
      ...prev,
      { amount: remaining > EPSILON ? remaining.toFixed(2) : "", categoryId: "" },
    ]);
  };

  const removePart = (index: number) => {
    setParts((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    if (!transaction || !allValid) return;
    setSaving(true);
    try {
      await saveTransactionSplit(
        transaction.id,
        parts.map((p) => ({
          categoryId: Number(p.categoryId),
          amount: Number(p.amount),
        }))
      );
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["summary"] });
      queryClient.invalidateQueries({ queryKey: ["transactions-summary"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["home"] });
      queryClient.invalidateQueries({
        queryKey: ["transaction-split", transaction.id],
      });
      toast.success(t("splitSavedToast"));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setSaving(false);
    }
  };

  const categories = categoriesQuery.data ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("splitDialogTitle")}</DialogTitle>
          <DialogDescription>{t("splitDialogDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {parts.map((part, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={part.amount}
                onChange={(e) => updatePart(index, { amount: e.target.value })}
                placeholder={t("splitPartAmount")}
                className="h-9 w-28 tabular-nums"
              />
              <Select
                value={part.categoryId}
                onValueChange={(v) =>
                  updatePart(index, { categoryId: v ?? "" })
                }
              >
                <SelectTrigger className="h-9 flex-1">
                  <SelectValue placeholder={t("splitSelectCategory")} />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={String(cat.id)}>
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        {translateCategoryName(cat.name, tCat)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 text-muted-foreground"
                onClick={() => removePart(index)}
                disabled={parts.length <= 2}
                aria-label={t("splitRemove")}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1"
            onClick={addPart}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("splitAddPart")}
          </Button>

          <div className="flex items-center justify-between border-t border-border pt-3 text-sm">
            <span className="text-muted-foreground">
              {t("splitTotalLabel")}: {formatCurrency(total, "ILS", locale)}
            </span>
            <span
              className={cn(
                "font-medium tabular-nums",
                balanced ? "text-muted-foreground" : "text-[var(--status-over)]"
              )}
            >
              {t("splitRemainingLabel")}:{" "}
              {formatCurrency(remaining, "ILS", locale)}
            </span>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {t("splitCancel")}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={!allValid || saving}
          >
            {t("splitSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
