import "server-only";

import { ImportFileError, type ImportFormat, type ParsedImportRow } from "../types";

// Leumi checking-account export columns (RTL Hebrew):
// תאריך | תאריך ערך | תיאור | אסמכתא | בחובה | בזכות | היתרה בש"ח | הערה
const HEADER = {
  date: "תאריך",
  valueDate: "תאריך ערך",
  description: "תיאור",
  reference: "אסמכתא",
  debit: "בחובה",
  credit: "בזכות",
};

function cellText(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/**
 * Excel stores dates either as text or as a serial day number depending on
 * how the sheet was saved; handle both, plus the DD/MM/YYYY text Leumi uses.
 */
function toIsoDate(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    // Excel serial date (days since 1899-12-30)
    const ms = Math.round((v - 25569) * 86400 * 1000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
  }
  const text = cellText(v);
  const m = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/);
  if (!m) return null;
  const [, dd, mm, yyRaw] = m;
  const yy = yyRaw.length === 2 ? `20${yyRaw}` : yyRaw;
  const day = dd.padStart(2, "0");
  const month = mm.padStart(2, "0");
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) {
    return null;
  }
  return `${yy}-${month}-${day}T00:00:00.000Z`;
}

function toAmount(v: unknown): number {
  if (typeof v === "number") return v;
  const text = cellText(v).replace(/[,₪\s]/g, "");
  if (text === "") return 0;
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
}

export const leumiAccountFormat: ImportFormat = {
  provider: "leumi",
  name: "Leumi account export",
  detect: (headerRow) => {
    const cells = headerRow.map(cellText);
    return (
      cells.includes(HEADER.date) &&
      cells.includes(HEADER.description) &&
      cells.includes(HEADER.debit) &&
      cells.includes(HEADER.credit)
    );
  },
  map: (rows) => {
    // Column positions are resolved from the header by the caller passing
    // rows that start with the header row itself.
    const header = (rows[0] ?? []).map(cellText);
    const col = (name: string) => header.indexOf(name);
    const iDate = col(HEADER.date);
    const iValueDate = col(HEADER.valueDate);
    const iDesc = col(HEADER.description);
    const iRef = col(HEADER.reference);
    const iDebit = col(HEADER.debit);
    const iCredit = col(HEADER.credit);
    if (iDate < 0 || iDesc < 0 || iDebit < 0 || iCredit < 0) {
      throw new ImportFileError(
        "The file is missing expected Leumi columns (date, description, debit, credit)."
      );
    }

    const out: ParsedImportRow[] = [];
    for (const row of rows.slice(1)) {
      const date = toIsoDate(row[iDate]);
      if (!date) continue; // footer/summary rows
      const description = cellText(row[iDesc]);
      if (!description) continue;
      const debit = toAmount(row[iDebit]);
      const credit = toAmount(row[iCredit]);
      const amount = debit > 0 ? -debit : credit;
      const processedDate =
        (iValueDate >= 0 ? toIsoDate(row[iValueDate]) : null) ?? date;
      const identifier = iRef >= 0 ? cellText(row[iRef]) : "";
      out.push({
        date,
        processedDate,
        originalAmount: amount,
        originalCurrency: "ILS",
        chargedAmount: amount,
        description,
        identifier: identifier || undefined,
        type: "normal",
        status: "completed",
      });
    }
    if (out.length === 0) {
      throw new ImportFileError("No transaction rows were found in the file.");
    }
    return out;
  },
};
