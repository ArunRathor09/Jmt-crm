"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Search, Users } from "lucide-react";

type SearchResult = {
  id: string;
  leadNumber: string;
  name: string;
  status: string;
};

export function LeadPhoneSearch() {
  const [phone, setPhone] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submitSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setSearched(true);

    try {
      const response = await fetch("/api/leads/phone-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Search failed.");
      setResults(data.results ?? []);
    } catch (searchError) {
      setResults([]);
      setError(searchError instanceof Error ? searchError.message : "Search failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="border-b px-5 py-4 sm:px-6">
        <h2 className="font-semibold tracking-tight">Find lead by number</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the complete phone number to find the matching lead.
        </p>
      </div>
      <form onSubmit={submitSearch} className="flex flex-col gap-2 p-4 sm:flex-row sm:p-5">
        <label className="sr-only" htmlFor="lead-phone-search">
          Complete phone number
        </label>
        <div className="relative flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            id="lead-phone-search"
            name="phone"
            type="search"
            inputMode="tel"
            maxLength={30}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="Enter complete phone number"
            className="field-control h-11 w-full pl-10 pr-3 text-sm outline-none"
            required
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          <Search aria-hidden="true" className="h-4 w-4" />
          {loading ? "Searching..." : "Search"}
        </button>
      </form>
      {searched && (
        <div className="border-t">
          {error ? (
            <p className="px-5 py-8 text-center text-sm text-destructive">{error}</p>
          ) : results.length > 0 ? (
            <div className="divide-y">
              {results.map((lead) => (
                <Link
                  key={lead.id}
                  href={`/leads/${lead.id}`}
                  className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-muted/30 sm:px-6"
                >
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Users className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{lead.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{lead.leadNumber}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                    {lead.status.replaceAll("_", " ")}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              No lead found for this phone number.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
