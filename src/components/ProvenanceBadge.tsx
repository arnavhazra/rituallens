"use client";

export function ProvenanceBadge({ provenance, className = "" }: { provenance: string; className?: string }) {
  const fallback = provenance.toLowerCase().includes("fallback");
  const cache = provenance.toLowerCase().includes("cache");
  const cls = fallback ? "badge-warn" : cache ? "badge-pass" : "badge-cyan";
  const title = fallback
    ? "Synthesized locally from verified session metrics because the live free-tier LLM chain was unavailable. Output is deterministic and schema-validated."
    : cache
      ? "Served from the Neon llm_cache using the exact task, prompt, message and model-chain key."
      : "Generated live through the configured OpenRouter model chain and schema-validated.";
  return (
    <span className={`badge ${cls} !text-[10px] ${className}`} title={title}>
      {fallback ? "⚠ " : cache ? "⚡ " : "● "}{provenance}
    </span>
  );
}
