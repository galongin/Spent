import "server-only";

import { ImportFileError, type ImportFormat, type ParsedImportRow } from "../types";

// OneZero movements export (genuine .xls). Columns:
// תאריך תנועה | תאריך ערך | סוג פעולה | תיאור | סכום פעולה | מטבע | חיוב/זיכוי | יתרה | אסמכתא
const HEADER = {
  date: "תאריך תנועה",
  valueDate: "תאריך ערך",
  description: "תיאור",
  amount: "סכום פעולה",
  currency: "מטבע",
  reference: "אסמכתא",
};

const HEBREW_RUN = /[֐-׿]/;

function cellText(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/**
 * OneZero stores descriptions in visual (reversed) order with bidi control
 * marks. Reverse the whole string so Hebrew reads correctly, then re-reverse
 * each non-Hebrew run so Latin words and digit groups read correctly again.
 */
function fixVisualHebrew(v: unknown): string {
  const s = cellText(v).replace(/[‪-‮⁦-⁩‎‏]/g, "");
  if (!HEBREW_RUN.test(s)) return s;
  const reversed = [...s].reverse().join("");
  return reversed.replace(/[^֐-׿]+/g, (m) => [...m].reverse().join(""));
}

function toIsoDate(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    const ms = Math.round((v - 25569) * 86400 * 1000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
  }
  const m = cellText(v).match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/);
  if (!m) return null;
  const [, dd, mm, yyRaw] = m;
  const yy = yyRaw.length === 2 ? `20${yyRaw}` : yyRaw;
  return `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}T00:00:00.000Z`;
}

function toAmount(v: unknown): number {
  if (typeof v === "number") return v;
  const text = cellText(v).replace(/[,₪\s]/g, "");
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
}

export const oneZeroMovementsFormat: ImportFormat = {
  provider: "oneZero",
  name: "One Zero movements export",
  detect: (headerRow) => {
    const cells = headerRow.map(cellText);
    return (
      cells.includes(HEADER.date) &&
      cells.includes(HEADER.description) &&
      cells.includes(HEADER.amount)
    );
  },
  map: (rows) => {
    const header = (rows[0] ?? []).map(cellText);
    const col = (name: string) => header.indexOf(name);
    const iDate = col(HEADER.date);
    const iValueDate = col(HEADER.valueDate);
    const iDesc = col(HEADER.description);
    const iAmount = col(HEADER.amount);
    const iCurrency = col(HEADER.currency);
    const iRef = col(HEADER.reference);
    if (iDate < 0 || iDesc < 0 || iAmount < 0) {
      throw new ImportFileError(
        "The file is missing expected One Zero columns (transaction date, description, amount)."
      );
    }

    const out: ParsedImportRow[] = [];
    for (const row of rows.slice(1)) {
      const date = toIsoDate(row[iDate]);
      if (!date) continue;
      const description = fixVisualHebrew(row[iDesc]);
      if (!description) continue;
      const amount = toAmount(row[iAmount]);
      const processedDate =
        (iValueDate >= 0 ? toIsoDate(row[iValueDate]) : null) ?? date;
      const currency =
        (iCurrency >= 0 ? cellText(row[iCurrency]) : "") || "ILS";
      const identifier = iRef >= 0 ? cellText(row[iRef]) : "";
      out.push({
        date,
        processedDate,
        originalAmount: amount,
        originalCurrency: currency,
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
