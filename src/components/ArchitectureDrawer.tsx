"use client";

const SECTIONS = [
  {
    title: "Privacy boundary",
    body: `Raw desktop content never leaves the collector. Tier 1 is a deterministic always-on regex/Luhn/IBAN scrubber (sub-millisecond to a few ms per event) that tokenizes emails, SSNs, EINs, IBANs, payment cards, phones, IPs, invoice/PO ids and currency amounts — amounts into five order-of-magnitude buckets. Tier 2 is a lazy-loaded on-device Transformer NER model (Xenova/bert-base-NER) that catches arbitrary PER/ORG names Tier 1 cannot know. Only redacted telemetry with deterministic salted entity anchors and 384-dim embeddings crosses the network. The server re-audits every batch and hard-rejects residual PII with HTTP 422 — nothing partial is persisted.`,
  },
  {
    title: "Telemetry + vision fusion rationale",
    body: `Accessibility-style telemetry (role, path, action hints) carries precise interaction semantics but no visual context; pixels carry layout and state but no intent. RitualLens fuses the two: redacted keyframes are captured only when the pixel-diff exceeds 4%, dense form/table zones are over-redacted before encoding, and captions are produced by a modality-aware vision chain — never the text-only models. Image data is never persisted in Neon or the LLM cache; only validated caption text survives. The browser sandbox is honest about its limits: it emulates the collector contract — real macOS Accessibility capture happens in the desktop daemon, not in a browser tab.`,
  },
  {
    title: "Hybrid disentanglement architecture",
    body: `Naive sessionization splits streams at inactivity gaps and inevitably shreds interrupted work or over-merges interleaved threads. The hybrid pipeline is pure declarative Postgres (sql/002_hybrid_sessionize.sql): Stage 1 window functions build contiguous same-app microbursts, additionally bounded by entity-anchor transitions — a change in the active business object is a hard task boundary. Stage 2 scores candidate parent fragments within a 15-minute lookback: 0.72·cosine + 0.20·anchor-Jaccard + 0.08·app-overlap, with decisive anchor evidence overriding weak cosine, a terminal-to-trigger guard preventing distinct ritual instances from merging, and a hard anchor-exclusion rule — fragments anchored to different business objects never stitch. Stage 3 is a WITH RECURSIVE root-pointer walk that reconstructs non-contiguous threads: NetSuite → Slack interruption → Excel FX workaround → NetSuite approval stitches A+C+D while B stays separate.`,
  },
  {
    title: "HNSW filtered-search caveat",
    body: `pgvector approximate indexes can silently miss rows when a vector search is combined with restrictive filters — the post-filter may discard most of the approximate candidate set. This deployment runs pgvector 0.8.x on Neon, where hnsw.iterative_scan = strict_order is verified available and keeps scanning until enough post-filter rows exist. At benchmark scale the sessionizer deliberately uses exact cosine scans over per-dataset CTEs — correctness over speed. The production-scale strategy is: strict iterative scan inside a transaction with SET LOCAL, partition-ordered index build, and periodic recall audits against exact baselines. No hidden approximate behavior.`,
  },
  {
    title: "Eval-gate philosophy",
    body: `Session reconstruction is a probabilistic component in a deterministic pipeline, so it ships with regression gates, not vibes. B-Cubed Thread F1 is the primary metric because it simultaneously penalizes over-splitting interrupted work and over-merging unrelated interruptions. Boundary F1 is diagnostic-only — it over-rewards fragmented predictions in interleaved streams. Damerau-Levenshtein trace similarity captures order-aware conformance that ARI misses. npm run eval:ci fails the build when PII leakage exceeds zero, hybrid B-Cubed drops below 0.80, or the hybrid margin over naive falls under +0.15. The same gates are enforced in GitHub Actions on every push.`,
  },
  {
    title: "Production hardening notes",
    body: `This is a synthetic demo tenant. Hardening required before real deployment: tenant-scoped LLM caches (the shared demo cache must never mix customer contexts), customer-held HMAC pepper for entity anchors (low-entropy invoice numbers are otherwise reversible), per-tenant rate limiting backed by a durable store instead of best-effort in-memory buckets, deployment protection on the ingest endpoint with collector authentication, and CDC-driven sessionizer invalidation rather than recompute-on-ingest. Generated Playwright blueprints are scaffolding for human review — they are never executed by the application.`,
  },
];

export function ArchitectureDrawer({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="relative w-full max-w-[520px] h-full bg-surface border-l border-edge overflow-y-auto scrollthin p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-1">
          <h2 className="text-lg font-semibold tracking-tight">Engineering notes</h2>
          <button className="btn !px-2.5 !py-1 !text-xs" onClick={onClose}>Close</button>
        </div>
        <p className="text-xs text-muted mb-5">The concise version of how RitualLens actually works — no marketing abstraction.</p>
        {SECTIONS.map((s) => (
          <section key={s.title} className="mb-5">
            <h3 className="text-[13px] font-semibold text-telemetry mb-1.5 font-mono">{s.title}</h3>
            <p className="text-[12.5px] leading-relaxed text-muted">{s.body}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
