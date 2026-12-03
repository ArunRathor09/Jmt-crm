"use client";

import { useState } from "react";

export type LeadDateRange = "today" | "yesterday" | "last7days" | "thisMonth" | "custom";
type SelectedLeadDateRange = LeadDateRange | "";

export function LeadDateFilter({
  selectedRange,
  fromDate,
  toDate,
}: {
  selectedRange: SelectedLeadDateRange;
  fromDate: string;
  toDate: string;
}) {
  const [range, setRange] = useState(selectedRange);
  const [fromDateValue, setFromDateValue] = useState(fromDate);
  const [toDateValue, setToDateValue] = useState(toDate);

  return (
    <>
      <select
        name="dateRange"
        value={range}
        onChange={(event) => {
          const value = event.target.value;
          if (
            value === "" ||
            value === "today" ||
            value === "yesterday" ||
            value === "last7days" ||
            value === "thisMonth" ||
            value === "custom"
          ) {
            setRange(value);
          }
        }}
        className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
        aria-label="Filter leads by date"
      >
        <option value="">All dates</option>
        <option value="today">Today</option>
        <option value="yesterday">Yesterday</option>
        <option value="last7days">Last 7 days</option>
        <option value="thisMonth">This month</option>
        <option value="custom">Custom dates</option>
      </select>
      {range === "custom" && (
        <div className="flex w-full min-w-0 flex-col items-stretch gap-2 sm:flex-row">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-xl border bg-background px-2 text-xs font-medium text-muted-foreground shadow-sm transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
            From
            <input
              type="date"
              name="fromDate"
              value={fromDateValue}
              max={toDateValue || undefined}
              onChange={(event) => setFromDateValue(event.target.value)}
              aria-label="From date"
              className="w-full min-w-0 bg-transparent text-sm text-foreground focus-visible:outline-none"
            />
          </label>
          <label className="flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-xl border bg-background px-2 text-xs font-medium text-muted-foreground shadow-sm transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
            To
            <input
              type="date"
              name="toDate"
              value={toDateValue}
              min={fromDateValue || undefined}
              onChange={(event) => setToDateValue(event.target.value)}
              aria-label="To date"
              className="w-full min-w-0 bg-transparent text-sm text-foreground focus-visible:outline-none"
            />
          </label>
        </div>
      )}
    </>
  );
}
