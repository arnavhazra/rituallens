"use client";

import { AccessibleDialog } from "./AccessibleDialog";

const SECTIONS = [
  {
    title: "1 · Private details stay on the device",
    body: "RitualLens looks at which app and control someone is using, not at the raw contents of their screen. Before anything leaves the device, fast privacy rules hide names, email addresses, account numbers, and amounts. An optional local AI scan can catch names the rules miss. Only cleaned steps, timing, and anonymous number-codes that capture what the work was about, never the words themselves are uploaded.",
    proof: "The server checks every batch again and rejects uncleaned data before anything is saved.",
  },
  {
    title: "2 · Screenshots are optional and heavily protected",
    body: "App actions usually explain enough. When visual context is needed, the collector masks the image locally and keeps only a short text description. Image bytes are not uploaded or stored. This browser demo simulates that collector because a normal browser tab cannot read macOS accessibility data.",
    proof: "No screenshot bytes are written to the database or sent to an AI provider.",
  },
  {
    title: "3 · Interrupted work is stitched back together",
    body: "People pause, answer Slack, read email, and return to the real task. A time-only system mistakes those pauses for separate work. RitualLens compares cleaned business references, app context, meaning, and order so the interruption can be linked back to the invoice or workflow it interrupted.",
    proof: "The exact SQL is available on the Stitching page for technical review.",
  },
  {
    title: "4 · Evidence stays inspectable",
    body: "Every node in the workflow map can be opened to show the anonymized desktop activity behind it. Reviewers do not have to trust a black-box summary; they can inspect the cleaned evidence, timing, apps, and step sequence themselves.",
    proof: "Raw window contents never appear in the evidence drawer.",
  },
  {
    title: "5 · Quality is measured before release",
    body: "The benchmark checks whether interrupted work is reconnected correctly, whether step order is preserved, and whether any private details leak. A release fails automatically if privacy leakage is nonzero or context-aware stitching is not clearly better than the time-only baseline.",
    proof: "The same checks run locally and in GitHub Actions.",
  },
  {
    title: "6 · Demo boundaries are explicit",
    body: "This workspace uses synthetic data. A production rollout still needs the usual production safeguards: separate customer data, customer-held keys, signed-in collectors, usage limits, and operational review. Automation plans are drafts for people to inspect; RitualLens does not execute them by itself.",
    proof: "These limits are shown deliberately so the demo does not overclaim production readiness.",
  },
];

export function ArchitectureDrawer({ onClose }: { onClose: () => void }) {
  return (
    <AccessibleDialog
      onClose={onClose}
      labelledBy="architecture-drawer-title"
      overlayClassName="flex justify-end"
      panelClassName="relative w-full max-w-[560px] h-full bg-surface border-l border-edge overflow-y-auto scrollthin p-6 shadow-2xl"
    >
        <div className="flex items-start justify-between mb-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] font-mono text-telemetry mb-1">Architecture drawer</div>
            <h2 id="architecture-drawer-title" className="text-xl font-semibold tracking-tight">How RitualLens works</h2>
          </div>
          <button className="btn !px-2.5 !py-1 !text-xs" onClick={onClose}>Close</button>
        </div>
        <p className="text-[12.5px] text-muted mb-5">A plain-English tour of what leaves the device, how interrupted work is reconstructed, and why the results can be trusted.</p>

        <div className="panel !bg-obsidian p-4 mb-5 font-mono text-[10.5px] leading-relaxed text-muted">
          <div className="text-telemetry mb-1">capture → privacy filter → safe workflow evidence</div>
          <div>app actions + optional masked visual context</div>
          <div className="pl-3">↓ hide private details on the device</div>
          <div>clean steps + anonymous business references</div>
          <div className="pl-3">↓ context-aware stitching</div>
          <div>workflow maps → step-by-step guides → time savings → quality proof</div>
        </div>

        {SECTIONS.map((s) => (
          <section key={s.title} className="panel !bg-obsidian p-4 mb-3">
            <h3 className="text-[13px] font-semibold text-ink mb-1.5">{s.title}</h3>
            <p className="text-[12.5px] leading-relaxed text-muted">{s.body}</p>
            <p className="text-[10.5px] leading-relaxed font-mono text-pass/90 mt-2.5 border-t border-edge/60 pt-2">{s.proof}</p>
          </section>
        ))}
    </AccessibleDialog>
  );
}
