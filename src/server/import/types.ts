import "server-only";

/** A transaction row parsed from an imported file, pipeline-ready. */
export interface ParsedImportRow {
  date: string; // YYYY-MM-DDT00:00:00.000Z
  processedDate: string;
  originalAmount: number;
  originalCurrency: string;
  chargedAmount: number;
  description: string;
  memo?: string;
  identifier?: string;
  type: "normal" | "installments";
  status: "completed" | "pending";
}

export interface ImportFormat {
  /** Provider id this format belongs to (matches BANK_PROVIDERS ids). */
  provider: string;
  /** Human-readable name shown in errors, e.g. "Leumi account export". */
  name: string;
  /** Whether a sheet's header row matches this format. */
  detect: (headerRow: string[]) => boolean;
  /** Map data rows (rows after the detected header) to transactions. */
  map: (rows: unknown[][]) => ParsedImportRow[];
}

/** User-facing import failure (bad format, unrecognized columns, ...). */
export class ImportFileError extends Error {}
