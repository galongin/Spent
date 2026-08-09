"use client";

import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { startSync, submitSyncOtp, type SyncProgressEvent } from "@/lib/api";

export interface SyncState {
  syncing: boolean;
  stage: string;
}

export interface OtpRequest {
  syncRunId: number;
  credentialId: number;
  label: string;
}

export function useBankSync() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<Record<number, SyncState>>({});
  const [otpRequest, setOtpRequest] = useState<OtpRequest | null>(null);
  const cancelsRef = useRef<Record<number, () => void>>({});

  const start = useCallback(
    (credentialId: number) => {
      setState((prev) => ({
        ...prev,
        [credentialId]: { syncing: true, stage: "Connecting…" },
      }));
      const { cancel } = startSync(credentialId, (event: SyncProgressEvent) => {
        if (event.type === "provider-start") {
          setState((prev) => ({
            ...prev,
            [credentialId]: { syncing: true, stage: "Pulling transactions…" },
          }));
        } else if (event.type === "provider-2fa-needed") {
          const syncRunId = event.data.syncRunId as number | undefined;
          const label =
            (event.data.label as string | undefined) ??
            (event.data.provider as string | undefined) ??
            "Bank";
          if (syncRunId != null) {
            setState((prev) => ({
              ...prev,
              [credentialId]: { syncing: true, stage: "Waiting for code…" },
            }));
            setOtpRequest({ syncRunId, credentialId, label });
          } else {
            cancel();
            setState((prev) => ({
              ...prev,
              [credentialId]: { syncing: false, stage: "" },
            }));
            toast.warning(`${label} needs a 2FA code`, {
              description:
                "Go to Home and click 'Sync & Categorize' - the sync dialog there will ask for the one-time code.",
              duration: 12000,
              closeButton: true,
            });
          }
        } else if (event.type === "provider-2fa-submitted") {
          setOtpRequest(null);
          setState((prev) => ({
            ...prev,
            [credentialId]: { syncing: true, stage: "Verifying code…" },
          }));
        } else if (event.type === "provider-2fa-manual") {
          setState((prev) => ({
            ...prev,
            [credentialId]: { syncing: true, stage: "Solve 2FA in popup…" },
          }));
        } else if (event.type === "stage") {
          const s = event.data.stage as string;
          setState((prev) => ({
            ...prev,
            [credentialId]: {
              syncing: true,
              stage: s === "categorizing" ? "Categorizing…" : "Working…",
            },
          }));
        } else if (event.type === "complete") {
          setOtpRequest((prev) =>
            prev?.credentialId === credentialId ? null : prev
          );
          setState((prev) => ({
            ...prev,
            [credentialId]: { syncing: false, stage: "" },
          }));
          const data = event.data as {
            added: number;
            updated: number;
            categorized: number;
          };
          toast.success(
            `Sync complete: ${data.added} new, ${data.updated} updated, ${data.categorized} categorized`
          );
          queryClient.invalidateQueries({ queryKey: ["integrations"] });
          queryClient.invalidateQueries({ queryKey: ["summary"] });
          queryClient.invalidateQueries({ queryKey: ["transactions"] });
        } else if (event.type === "error") {
          setOtpRequest((prev) =>
            prev?.credentialId === credentialId ? null : prev
          );
          setState((prev) => ({
            ...prev,
            [credentialId]: { syncing: false, stage: "" },
          }));
          toast.error((event.data.message as string) ?? "Sync failed", {
            duration: Infinity,
            closeButton: true,
          });
        }
      });
      cancelsRef.current[credentialId] = cancel;
    },
    [queryClient]
  );

  const submitOtp = useCallback(
    async (code: string) => {
      if (!otpRequest) return;
      await submitSyncOtp(otpRequest.syncRunId, code);
    },
    [otpRequest]
  );

  const dismissOtp = useCallback(() => {
    if (!otpRequest) return;
    cancelsRef.current[otpRequest.credentialId]?.();
    setState((prev) => ({
      ...prev,
      [otpRequest.credentialId]: { syncing: false, stage: "" },
    }));
    setOtpRequest(null);
  }, [otpRequest]);

  const stateFor = (credentialId: number): SyncState =>
    state[credentialId] ?? { syncing: false, stage: "" };

  const anySyncing = Object.values(state).some((s) => s.syncing);

  return { start, stateFor, anySyncing, otpRequest, submitOtp, dismissOtp };
}
