"use client";

export const ARCHITECTURE_SECTIONS = [
  {
    title: "1 · Private capture at the edge",
    body: "Raw desktop content stays on the operator workstation. A deterministic regex/Luhn/IBAN scrubber tokenizes high-risk identifiers in milliseconds, while optional on-device Transformer NER catches names the rules cannot know. Only redacted events, salted entity anchors, and embeddings cross the network.",
    proof: "Server-side residual-PII audit returns HTTP 422 before any row is persisted.",
  },
  {
    title: "2 · Telemetry plus pixels — honestly scoped",
    body: "Accessibility-style events explain intent; pixels explain visual state. RitualLens captions sparse keyframes only after local over-redaction and persists only validated caption text. This browser console emulates the production collector contract; a browser tab cannot access macOS Accessibility APIs.",
    proof: "Image bytes are never written to Neon or the LLM cache.",
  },
  {
    title: "3 · Declarative hybrid sessionization",
    body: "Postgres first builds contiguous same-app microbursts, then scores candidate parents with 0.72·cosine + 0.20·entity-anchor + 0.08·app-overlap. A recursive root-pointer CTE reconstructs non-contiguous threads while hard entity exclusions prevent unrelated business objects from merging.",
    proof: "The exact SQL is inspectable in /pipeline — JavaScript maps rows but does not orchestrate sessions.",
  },
  {
    title: "4 · Correct vector search under filters",
    body: "Approximate HNSW scans can miss rows after restrictive filters. The canonical SQL enables hnsw.iterative_scan = strict_order where a transaction-scoped vector scan is used; benchmark execution deliberately prefers exact per-dataset scans at demo scale so recall remains auditable.",
    proof: "No hidden approximate behavior in the correctness benchmark.",
  },
  {
    title: "5 · Regression gates, not vibes",
    body: "B-Cubed Thread F1 is the primary gate because it penalizes both over-splitting interrupted work and over-merging unrelated interruptions. Boundary F1 and Damerau-Levenshtein similarity expose ordering and fragmentation diagnostics.",
    proof: "eval:ci fails on any PII leakage, hybrid F1 below 0.80, or less than +0.15 lift over naive.",
  },
  {
    title: "6 · Production hardening boundary",
    body: "This is a synthetic demo tenant. Real deployment still requires tenant-scoped caches, customer-held anchor pepper, durable rate limiting, authenticated collector ingress, and CDC-driven invalidation. Generated automation blueprints are review scaffolding, never executable agents.",
    proof: "These constraints are intentionally visible rather than hidden behind demo polish.",
  },
];

export function ArchitectureDrawer({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" />
      <div
        className="relative w-full max-w-[560px] h-full bg-surface border-l border-edge overflow-y-auto scrollthin p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] font-mono text-telemetry mb-1">Architecture drawer</div>
            <h2 className="text-xl font-semibold tracking-tight">How RitualLens works</h2>
          </div>
          <button className="btn !px-2.5 !py-1 !text-xs" onClick={onClose}>Close</button>
        </div>
        <p className="text-[12.5px] text-muted mb-5">A concise product-level explanation of the privacy boundary, declarative SQL pipeline, and proof model.</p>

        <div className="panel !bg-obsidian p-4 mb-5 font-mono text-[10.5px] leading-relaxed text-muted">
          <div className="text-telemetry mb-1">capture → privacy boundary → Neon pgvector → evidence</div>
          <div>AX events + sparse keyframes</div>
          <div className="pl-3">↓ local scrub / optional NER / MiniLM-q8</div>
          <div>redacted events + entity anchors</div>
          <div className="pl-3">↓ declarative hybrid SQL</div>
          <div>ritual clusters → SOPs → ROI → CI-gated eval proof</div>
        </div>

        {ARCHITECTURE_SECTIONS.map((s) => (
          <section key={s.title} className="panel !bg-obsidian p-4 mb-3">
            <h3 className="text-[13px] font-semibold text-ink mb-1.5">{s.title}</h3>
            <p className="text-[12.5px] leading-relaxed text-muted">{s.body}</p>
            <p className="text-[10.5px] leading-relaxed font-mono text-pass/90 mt-2.5 border-t border-edge/60 pt-2">{s.proof}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
