import ExcelJS from "exceljs";
import { normalizeCsvHeader, parseCsv } from "./csv";

export type LeadImportRecord = {
  row: string[];
  rowNumber: number;
};

export type ParsedLeadImportFile = {
  headers: string[];
  records: LeadImportRecord[];
  sheetName: string | null;
};

function isNonEmptyRow(row: string[]) {
  return row.some((cell) => cell.trim() !== "");
}

function normalizeRows(rows: LeadImportRecord[], sheetName: string | null): ParsedLeadImportFile {
  const nonEmptyRows = rows.filter(({ row }) => isNonEmptyRow(row));
  if (nonEmptyRows.length < 2) {
    throw new Error("The file needs a header row and at least one lead.");
  }

  const headers = nonEmptyRows[0].row.map(
    (header, index) => header.trim() || `Column ${index + 1}`,
  );
  if (headers.length > 200) {
    throw new Error("Import up to 200 columns at a time.");
  }

  return {
    headers,
    records: nonEmptyRows.slice(1).map(({ row, rowNumber }) => ({ row, rowNumber })),
    sheetName,
  };
}

export async function parseLeadImportFile(file: File): Promise<ParsedLeadImportFile> {
  const extension = file.name.toLowerCase().split(".").pop();

  if (extension === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(await file.arrayBuffer());
    } catch {
      throw new Error("Could not read this Excel workbook. Check that the .xlsx file is valid.");
    }

    const worksheet = workbook.worksheets[0];
    if (!worksheet) throw new Error("The Excel workbook does not contain a worksheet.");

    const rows: LeadImportRecord[] = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const values: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
        values[columnNumber - 1] = cell.text ?? "";
      });
      rows.push({ row: values, rowNumber });
    });

    return normalizeRows(rows, worksheet.name);
  }

  if (extension !== "csv" && extension !== "tsv" && extension !== "txt") {
    throw new Error("Choose a CSV, TSV, or Excel .xlsx file.");
  }

  const text = (await file.text()).replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter =
    extension === "tsv" || (firstLine.includes("\t") && !firstLine.includes(","))
      ? "\t"
      : ",";
  const rows = parseCsv(text, delimiter).map((row, index) => ({
    row,
    rowNumber: index + 1,
  }));
  return normalizeRows(rows, null);
}

export function normalizeImportPriority(value: string) {
  const normalized = normalizeCsvHeader(value);
  const aliases: Record<string, string> = {
    COLD: "COLD",
    HOT: "HOT",
    WARM: "MEDIUM",
    NORMAL: "MEDIUM",
    URGENT: "HOT",
    VERYHOT: "HOT",
    COLDLEAD: "COLD",
    HOTLEAD: "HOT",
  };
  const candidate = aliases[normalized] ?? normalized.toUpperCase();
  return ["LOW", "MEDIUM", "HIGH", "HOT", "COLD"].includes(candidate)
    ? candidate
    : "MEDIUM";
}
