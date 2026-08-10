import "server-only";

import * as XLSX from "xlsx";
import { ImportFileError, type ImportFormat, type ParsedImportRow } from "./types";
import { leumiAccountFormat } from "./formats/leumi";
import { oneZeroMovementsFormat } from "./formats/one-zero";

export const IMPORT_FORMATS: ImportFormat[] = [
  leumiAccountFormat,
  oneZeroMovementsFormat,
];

export function importFormatsForProvider(provider: string): ImportFormat[] {
  return IMPORT_FORMATS.filter((f) => f.provider === provider);
}

function looksLikeHtml(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 2048).toString("utf8").trimStart().toLowerCase();
  return head.startsWith("<!doctype") || head.startsWith("<html") || head.includes("<html ");
}

/**
 * Parse an uploaded CSV/XLS/XLSX file and map it via the provider's format.
 * HTML files saved with an .xls extension (a common bank-export bug) are
 * rejected with instructions to convert, per design.
 */
export function parseImportFile(
  buffer: Buffer,
  provider: string
): ParsedImportRow[] {
  const formats = importFormatsForProvider(provider);
  if (formats.length === 0) {
    throw new ImportFileError(
      `File import isn't supported for this provider yet (supported: ${IMPORT_FORMATS.map((f) => f.name).join(", ")}).`
    );
  }

  if (looksLikeHtml(buffer)) {
    throw new ImportFileError(
      "This file is an HTML page saved with a spreadsheet extension (a quirk of the bank's export tool). Open it in Excel and save it as .xlsx or .csv, then import that file."
    );
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer" });
  } catch {
    throw new ImportFileError(
      "Could not read the file. Supported formats: .csv, .xls, .xlsx."
    );
  }

  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) {
    throw new ImportFileError("The file contains no sheets.");
  }

  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
  });

  // The header row is not necessarily first (exports often start with a
  // title row); scan for the first row a format recognizes.
  for (const format of formats) {
    const headerIndex = grid.findIndex((row) =>
      format.detect(row.map((c) => (c == null ? "" : String(c))))
    );
    if (headerIndex >= 0) {
      return format.map(grid.slice(headerIndex));
    }
  }

  throw new ImportFileError(
    `The file's columns don't match a known ${formats.map((f) => f.name).join(" / ")} layout.`
  );
}
