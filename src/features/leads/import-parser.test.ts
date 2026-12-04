import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import {
  autoMapLeadImportColumn,
  autoMapLeadImportColumns,
} from "./import-mapping";
import { normalizeImportPriority, parseLeadImportFile } from "./import-parser";
import { readImportSourceData } from "./source-fields";

test("parses the first worksheet and keeps its populated columns", async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Leads").addRows([
    ["Full Name", "Phone", "Temperature", "Reference A"],
    ["Asha", "+919876543210", "Cold", "Campaign 1"],
  ]);
  const file = new File([await workbook.xlsx.writeBuffer()], "leads.xlsx");

  const parsed = await parseLeadImportFile(file);

  assert.equal(parsed.sheetName, "Leads");
  assert.deepEqual(parsed.headers, ["Full Name", "Phone", "Temperature", "Reference A"]);
  assert.deepEqual(parsed.records[0].row, ["Asha", "+919876543210", "Cold", "Campaign 1"]);
});

test("continues to parse CSV and tab-separated uploads", async () => {
  const csv = await parseLeadImportFile(
    new File(["Name,Phone\nAsha,+919876543210"], "leads.csv"),
  );
  const tsv = await parseLeadImportFile(
    new File(["Name\tPhone\nAsha\t+919876543210"], "leads.tsv"),
  );

  assert.deepEqual(csv.headers, ["Name", "Phone"]);
  assert.deepEqual(tsv.records[0].row, ["Asha", "+919876543210"]);
});

test("auto-maps common lead headers and leaves reference columns custom", () => {
  assert.equal(autoMapLeadImportColumn("Full Name"), "name");
  assert.equal(autoMapLeadImportColumn("WhatsApp Number"), "phone");
  assert.equal(autoMapLeadImportColumn("Lead Temperature"), "priority");
  assert.equal(autoMapLeadImportColumn("Reference A"), "custom");
  assert.deepEqual(
    autoMapLeadImportColumns(["Phone", "WhatsApp Number"]),
    ["phone", "alternatePhone"],
  );
  assert.deepEqual(
    autoMapLeadImportColumns(["Status"], [["Cold"], ["Hot"]]),
    ["priority"],
  );
  assert.deepEqual(
    autoMapLeadImportColumns(["Category"], [["Hot"], ["Cold"]]),
    ["priority"],
  );
});

test("normalizes hot and cold values to distinct priorities", () => {
  assert.equal(normalizeImportPriority("Hot"), "HOT");
  assert.equal(normalizeImportPriority("Cold"), "COLD");
});

test("preserves populated sheet values, long text, and duplicate column names", () => {
  const longValue = "x".repeat(2501);
  const sourceData = readImportSourceData(
    ["Category", "Reference A", "Reference A"],
    ["Holiday", longValue, "Campaign 2"],
  );

  assert.equal(sourceData.Category, "Holiday");
  assert.equal(sourceData["Reference A"], longValue);
  assert.equal(sourceData["Reference A (2)"], "Campaign 2");
});
