"use client";

import { useState } from "react";

export function ProvenanceBadge({ provenance, className = "" }: { provenance: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const fallback = provenance.toLowerCase().includes("fallback");
  const cache = provenance.toLowerCase().includes("cache");
  const cls = fallback ? "badge-warn" : cache ? "badge-pass" : "badge-cyan";
  const label = fallback ? "Local backup draft" : cache ? "Saved AI draft" : "AI-written draft";
  const explanation = fallback
    ? "Written locally from verified workflow measurements because the AI writing service was unavailable. The structure was still checked before display."
    : cache
      ? "A previously checked AI draft was reused so the page stays fast and consistent."
      : "Written by the configured AI service, then checked against the required structure before display.";
  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        type="button"
        className={`badge ${cls} !text-[10px]`}
        aria-expanded={open}
        aria-label={`${label}. ${explanation}`}
        onClick={() => setOpen((cur) => !cur)}
      >
        {fallback ? "⚠ " : cache ? "⚡ " : "● "}{label}
      </button>
      {open && (
        <span role="tooltip" className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-lg border border-edge bg-obsidian p-3 text-left text-[11px] leading-relaxed text-muted shadow-2xl">
          {explanation}
        </span>
      )}
    </span>
  );
}
