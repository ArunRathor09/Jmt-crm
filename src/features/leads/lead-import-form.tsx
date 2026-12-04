"use client";

import { useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import Link from "next/link";
import {
  importLeadsAction,
  previewLeadImportAction,
  type LeadImportPreviewState,
  type LeadImportState,
} from "./actions";
import {
  leadImportColumns,
  leadImportColumnValues,
  type LeadImportColumn,
} from "./import-mapping";

export function LeadImportForm({
  packages,
}: {
  packages: { id: string; name: string; price: number }[];
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<LeadImportPreviewState | null>(null);
  const [mapping, setMapping] = useState<LeadImportColumn[]>([]);
  const [result, setResult] = useState<LeadImportState | null>(null);
  const [defaultPackageId, setDefaultPackageId] = useState("");
  const [clientError, setClientError] = useState("");
  const [pending, startTransition] = useTransition();
  const hasRequiredMappings = mapping.includes("name") && mapping.includes("phone");

  const previewFile = () => {
    if (!file) {
      setClientError("Choose a CSV, TSV, or Excel .xlsx file.");
      return;
    }

    const formData = new FormData();
    formData.set("file", file);
    setClientError("");
    setResult(null);
    startTransition(async () => {
      const nextPreview = await previewLeadImportAction(formData);
      setPreview(nextPreview);
      setMapping(nextPreview.autoMapping);
    });
  };

  const importFile = () => {
    if (!file || !preview || !hasRequiredMappings) return;

    const formData = new FormData();
    formData.set("file", file);
    formData.set("mapping", JSON.stringify(mapping));
    formData.set("defaultPackageId", defaultPackageId);
    setClientError("");
    setResult(null);
    startTransition(async () => {
      setResult(await importLeadsAction(formData));
    });
  };

  const error = clientError || preview?.error || result?.error;

  return (
    <section id="csv-import" className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="border-b bg-muted/20 px-5 py-5 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold tracking-tight">Advanced lead import</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              Preview and map spreadsheet columns before importing.
            </span>
          </span>
          <span className="hidden rounded-full border bg-background px-3 py-1 text-xs font-medium text-muted-foreground sm:inline-flex">
            Up to 500 leads
          </span>
        </div>
      </div>
      <div className="space-y-5 px-5 py-5 sm:px-7">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(16rem,0.8fr)]">
          <label className="flex min-h-32 cursor-pointer flex-col justify-center rounded-xl border border-dashed bg-muted/10 p-4 transition-colors hover:border-primary/50 hover:bg-primary/[0.03]">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Upload className="h-4 w-4 text-primary" />
              Choose a CSV, TSV, or Excel workbook
            </span>
            <span className="mt-1 text-xs text-muted-foreground">
              .csv, .tsv, .txt, or .xlsx · Maximum file size: 512 KB
            </span>
            <input
              type="file"
              name="file"
              accept=".csv,.tsv,.txt,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              required
              disabled={pending}
              onChange={(event) => {
                setFile(event.currentTarget.files?.[0] ?? null);
                setPreview(null);
                setMapping([]);
                setResult(null);
                setClientError("");
              }}
              className="mt-3 block max-w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:bg-background file:px-3 file:py-2 file:text-sm file:font-medium file:text-foreground"
            />
          </label>
          <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4">
            <label className="grid gap-2 text-sm font-medium">
              Default package
              <span className="text-xs font-normal text-muted-foreground">
                Used when a row has no mapped Package value.
              </span>
              <select
                value={defaultPackageId}
                onChange={(event) => setDefaultPackageId(event.currentTarget.value)}
                disabled={pending}
                className="field-control h-10 w-full px-3 text-sm outline-none"
              >
                <option value="">No default package</option>
                {packages.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} — ₹{item.price.toLocaleString("en-IN")}
                  </option>
                ))}
              </select>
            </label>
            <a
              href="/templates/leads-import-template.csv"
              download
              className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
            >
              <Download className="h-4 w-4" />
              Download CSV template
            </a>
          </div>
        </div>

        <div className="rounded-xl border border-sky-500/20 bg-sky-500/[0.04] px-4 py-3 text-xs leading-5 text-muted-foreground">
          <p className="font-semibold text-foreground">Your sheet data stays with the lead</p>
          <p className="mt-0.5">
            Name and phone are required. Known columns are mapped automatically; review or change
            mappings before import. All filled columns—including Reference A–Z—are saved in
            the lead&apos;s additional details. Existing phone numbers are skipped, not updated.
          </p>
          <p>Hot and Cold are supported as separate priorities. The first worksheet is used for .xlsx files.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <button
            type="button"
            onClick={previewFile}
            disabled={pending || !file}
            className="inline-flex h-10 items-center gap-2 rounded-lg border bg-background px-4 text-sm font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {pending && !result ? "Reading sheet..." : "Preview columns"}
          </button>
          {preview && !preview.error && (
            <button
              type="button"
              onClick={importFile}
              disabled={pending || !hasRequiredMappings}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              {pending && result === null ? "Working..." : `Import ${preview.totalRows} rows`}
            </button>
          )}
          {preview && !hasRequiredMappings && (
            <p className="text-xs text-amber-700">
              Map one column to Lead name and one to Phone number to continue.
            </p>
          )}
          {error && (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}
        </div>

        {preview && !preview.error && (
          <section className="space-y-3 rounded-xl border p-4" aria-label="Spreadsheet column mapping">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Review column mapping</h3>
                <p className="text-xs text-muted-foreground">
                  {preview.fileName}
                  {preview.sheetName ? ` · Worksheet: ${preview.sheetName}` : ""}
                  {` · ${preview.totalRows} data rows`}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                Unmapped fields are retained as additional details.
              </p>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[42rem] text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Sheet column</th>
                    <th scope="col" className="px-3 py-2 font-medium">Sample values</th>
                    <th scope="col" className="w-56 px-3 py-2 font-medium">Import as</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {preview.headers.map((header, index) => (
                    <tr key={`${header}-${index}`}>
                      <th scope="row" className="max-w-52 truncate px-3 py-2 font-medium">
                        {header}
                      </th>
                      <td className="max-w-72 truncate px-3 py-2 text-muted-foreground">
                        {preview.sampleRows
                          .map((row) => row[index])
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </td>
                      <td className="px-3 py-2">
                        <label className="sr-only" htmlFor={`lead-import-column-${index}`}>
                          Map {header}
                        </label>
                        <select
                          id={`lead-import-column-${index}`}
                          value={mapping[index] ?? "custom"}
                          disabled={pending}
                          onChange={(event) => {
                            const value =
                              leadImportColumnValues.find(
                                (column) => column === event.currentTarget.value,
                              ) ?? "custom";
                            setMapping((current) =>
                              current.map((column, columnIndex) =>
                                columnIndex === index ? value : column,
                              ),
                            );
                          }}
                          className="field-control h-9 w-full px-2 text-xs outline-none"
                        >
                          {leadImportColumns.map((column) => (
                            <option key={column.value} value={column.value}>
                              {column.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {result && !result.error && (result.imported > 0 || result.skipped > 0) && (
          <div className="space-y-2">
            <p role="status" className="flex items-center gap-2 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {result.imported > 0
                ? `Imported ${result.imported} new ${result.imported === 1 ? "lead" : "leads"}`
                : "No new leads to import"}
              ; skipped {result.skipped} existing, repeated, or invalid{" "}
              {result.skipped === 1 ? "row" : "rows"}.
              {result.imported > 0 && (
                <Link href="/leads" className="ml-2 font-semibold underline underline-offset-2">
                  View the new leads
                </Link>
              )}
            </p>
            {result.errors.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-50/60 p-4">
                <p className="text-sm font-semibold text-amber-900">Some rows need attention</p>
                <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-800">
                  {result.errors.map((rowError) => (
                    <li key={rowError}>{rowError}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
