import { NextResponse } from "next/server";
import { getBankCredentialMeta } from "@/server/db/queries/bank-credentials";
import {
  getDominantAccountNumber,
  getNewestTransactionDate,
  getOldestTransactionDate,
  insertTransactions,
} from "@/server/db/queries/transactions";
import {
  completeSyncRun,
  createSyncRun,
  failSyncRun,
} from "@/server/db/queries/sync-runs";
import { applyMerchantRulesToSyncRun } from "@/server/db/queries/excluded-merchants";
import { importFormatsForProvider, parseImportFile } from "@/server/import/parse";
import { ImportFileError } from "@/server/import/types";
import { getWorkspaceIdFromRequest } from "@/server/lib/workspace-context";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const workspaceId = getWorkspaceIdFromRequest(request);
  const credentialId = Number((await params).id);
  if (!Number.isInteger(credentialId)) {
    return NextResponse.json({ error: "Invalid credential id" }, { status: 400 });
  }

  const meta = getBankCredentialMeta(workspaceId, credentialId);
  if (!meta) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }
  if (importFormatsForProvider(meta.provider).length === 0) {
    return NextResponse.json(
      { error: `File import isn't supported for ${meta.provider} yet.` },
      { status: 400 }
    );
  }

  const form = await request.formData();
  const file = form.get("file");
  const dryRun = form.get("dryRun") === "1";
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      { error: "File is too large (max 10 MB)." },
      { status: 400 }
    );
  }

  let rows;
  try {
    rows = parseImportFile(Buffer.from(await file.arrayBuffer()), meta.provider);
  } catch (err) {
    if (err instanceof ImportFileError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }

  // Rows overlapping the stored window are skipped: date-only import rows can
  // never dedup-hash-match scraped rows (which carry full timestamps), so
  // inserting them would duplicate. Days outside that window are safe.
  const cutoff = getOldestTransactionDate(workspaceId, credentialId);
  const newestDay = getNewestTransactionDate(workspaceId, credentialId)?.slice(0, 10);
  const importable =
    cutoff && newestDay
      ? rows.filter((r) => r.date < cutoff || r.date.slice(0, 10) > newestDay)
      : rows;
  const dates = rows.map((r) => r.date).sort();
  const summary = {
    totalRows: rows.length,
    importable: importable.length,
    skippedOverlap: rows.length - importable.length,
    oldestDate: dates[0]?.slice(0, 10) ?? null,
    newestDate: dates[dates.length - 1]?.slice(0, 10) ?? null,
    cutoffDate: cutoff?.slice(0, 10) ?? null,
  };

  if (dryRun) {
    return NextResponse.json({ ...summary, dryRun: true });
  }
  if (importable.length === 0) {
    return NextResponse.json({ ...summary, added: 0, updated: 0 });
  }

  const accountNumber =
    getDominantAccountNumber(workspaceId, credentialId) ?? "imported";
  const importDates = importable.map((r) => r.date).sort();
  const syncRunId = createSyncRun(
    workspaceId,
    meta.provider,
    credentialId,
    importDates[0].slice(0, 10)
  );
  try {
    const { added, updated } = insertTransactions(
      workspaceId,
      importable.map((r) => ({ ...r, accountNumber })),
      meta.provider,
      credentialId,
      syncRunId
    );
    applyMerchantRulesToSyncRun(workspaceId, syncRunId);
    completeSyncRun(syncRunId, added, updated);
    return NextResponse.json({ ...summary, added, updated });
  } catch (err) {
    failSyncRun(syncRunId, err instanceof Error ? err.message : "Import failed");
    throw err;
  }
}
