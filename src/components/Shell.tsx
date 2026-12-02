"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, createContext, useContext } from "react";
import { ArchitectureDrawer } from "./ArchitectureDrawer";
import { AccessibleDialog } from "./AccessibleDialog";

const NAV = [
  { href: "/agent", label: "Capture", shortLabel: "Capture" },
  { href: "/rituals", label: "Workflows", shortLabel: "Work" },
  { href: "/pipeline", label: "Stitching", shortLabel: "Stitch" },
  { href: "/evals", label: "Quality", shortLabel: "Quality" },
];

interface Byok {
  key: string;
  setKey: (k: string) => void;
}
const ByokContext = createContext<Byok>({ key: "", setKey: () => {} });
export const useByok = () => useContext(ByokContext);

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [archOpen, setArchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [byokKey, setByokKey] = useState("");

  return (
    <ByokContext.Provider value={{ key: byokKey, setKey: setByokKey }}>
      <div className="min-h-screen flex flex-col">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-telemetry focus:px-3 focus:py-2 focus:text-obsidian focus:font-semibold">
          Skip to content
        </a>
        <header className="border-b border-edge/80 bg-obsidian/92 backdrop-blur sticky top-0 z-40">
          <div className="max-w-[1500px] mx-auto px-3 md:px-6 min-h-[68px] py-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <Link href="/rituals" className="flex items-center gap-2.5 justify-self-start">
              <div className="w-7 h-7 rounded-lg bg-telemetry/15 border border-telemetry/45 flex items-center justify-center shadow-[0_0_20px_rgba(66,214,202,0.12)]">
                <div className="w-2.5 h-2.5 rounded-full bg-telemetry" />
              </div>
              <span className="font-semibold tracking-tight text-[16px]">RitualLens</span>
            </Link>
            <nav className="hidden md:flex min-w-0 items-center justify-center gap-1 rounded-full border border-edge/70 bg-surface/50 p-1" aria-label="Primary navigation">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={pathname.startsWith(n.href) ? "page" : undefined}
                  className={`px-4 py-2 rounded-full text-[13px] whitespace-nowrap transition-colors ${
                    pathname.startsWith(n.href)
                      ? "bg-telemetry text-obsidian font-semibold shadow-[0_6px_20px_rgba(66,214,202,0.18)]"
                      : "text-muted hover:text-ink hover:bg-white/[0.04]"
                  }`}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="justify-self-end flex items-center gap-2.5">
              <span className="hidden lg:inline-flex"><span className="badge badge-cyan"><span className="livedot" />Demo data</span></span>
              <span className="hidden sm:inline-flex"><span className="badge badge-pass !text-[10px] md:!text-[11px]">Privacy on</span></span>
              <button className="btn !min-h-9 !py-1.5 !text-xs" onClick={() => setSettingsOpen(true)}><span className="sm:hidden">AI key</span><span className="hidden sm:inline">Use my AI key</span></button>
              <button className="btn !min-h-9 !py-1.5 !text-xs" onClick={() => setArchOpen(true)}><span className="sm:hidden">Help</span><span className="hidden sm:inline">How it works</span></button>
            </div>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="flex-1 max-w-[1500px] w-full mx-auto px-3 md:px-5 py-4 md:py-5 pb-24 md:pb-5">{children}</main>
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-edge bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)]" aria-label="Primary navigation">
          <div className="grid grid-cols-4 max-w-[520px] mx-auto">
            {NAV.map((n) => {
              const active = pathname.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${active ? "text-telemetry" : "text-muted"}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${active ? "bg-telemetry" : "bg-edge"}`} aria-hidden="true" />
                  {n.label}
                </Link>
              );
            })}
          </div>
        </nav>
        <footer className="hidden md:block border-t border-edge py-3 px-3 text-center text-[11px] text-muted">
          RitualLens shows how work really happens. Sensitive text stays on the device. This workspace uses synthetic demo data.
        </footer>
      </div>
      {archOpen && <ArchitectureDrawer onClose={() => setArchOpen(false)} />}
      {settingsOpen && (
        <AccessibleDialog
          onClose={() => setSettingsOpen(false)}
          labelledBy="ai-key-dialog-title"
          panelClassName="panel p-5 w-[min(420px,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto"
        >
          <h3 id="ai-key-dialog-title" className="font-semibold mb-1">Use your own AI key (advanced)</h3>
          <p className="text-xs text-muted mb-3">
            Optional. Use this only if you want AI-written guides and captions billed to your own AI provider. The key stays in this browser tab, is sent only with those requests, and is not saved on the server.
          </p>
          <label htmlFor="openrouter-key" className="block text-[11px] font-medium text-muted mb-1.5">AI provider key</label>
          <input
            id="openrouter-key"
            type="password"
            value={byokKey}
            onChange={(e) => setByokKey(e.target.value)}
            placeholder="sk-or-…"
            className="w-full min-h-11 bg-obsidian border border-edge rounded-md px-3 py-2 text-sm font-mono focus:border-telemetry"
          />
          <div className="flex justify-end gap-2 mt-4">
            <button className="btn" onClick={() => { setByokKey(""); setSettingsOpen(false); }}>Clear</button>
            <button className="btn btn-primary" onClick={() => setSettingsOpen(false)}>Done</button>
          </div>
        </AccessibleDialog>
      )}
    </ByokContext.Provider>
  );
}
