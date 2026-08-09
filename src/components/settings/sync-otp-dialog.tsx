"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { OtpRequest } from "./use-bank-sync";

interface SyncOtpDialogProps {
  request: OtpRequest | null;
  onSubmit: (code: string) => Promise<void>;
  onDismiss: () => void;
}

export function SyncOtpDialog({
  request,
  onSubmit,
  onDismiss,
}: SyncOtpDialogProps) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      setCode("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not submit the code."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCode("");
          setError(null);
          onDismiss();
        }
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>One-time code for {request?.label}</DialogTitle>
          <DialogDescription>
            Enter the code sent to your phone by SMS. Spent remembers the
            resulting token, so this is needed only once.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <Input
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="6-digit code"
            className="font-mono"
            disabled={submitting}
            aria-label="One-time code"
          />
          <Button
            type="submit"
            size="sm"
            disabled={submitting || code.trim().length < 4}
          >
            {submitting ? "Submitting…" : "Submit"}
          </Button>
        </form>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </DialogContent>
    </Dialog>
  );
}
