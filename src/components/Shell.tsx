"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, createContext, useContext } from "react";
import { ArchitectureDrawer } from "./ArchitectureDrawer";

const NAV = [
  { href: "/rituals", label: "Rituals", shortLabel: "Rituals" },
  { href: "/agent", label: "Live Agent & Ingest", shortLabel: "Agent" },
  { href: "/pipeline", label: "Sessionizer", shortLabel: "Sessionizer" },
  { href: "/evals", label: "Eval & CI Gate", shortLabel: "Evals" },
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
        <header className="border-b border-edge bg-surface/80 backdrop-blur sticky top-0 z-40">
          <div className="max-w-[1500px] mx-auto px-3 md:px-5 min-h-14 py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Link href="/rituals" className="flex items-center gap-2.5 mr-2">
              <div className="w-6 h-6 rounded-md bg-telemetry/20 border border-telemetry/50 flex items-center justify-center">
                <div className="w-2 h-2 rounded-full bg-telemetry" />
              </div>
              <span className="font-semibold tracking-tight text-[15px]">RitualLens</span>
            </Link>
            <nav className="order-3 md:order-none w-full md:w-auto min-w-0 flex items-center gap-1 overflow-x-auto scrollthin">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`px-2 md:px-3 py-1.5 rounded-md text-[12px] md:text-[13px] whitespace-nowrap transition-colors ${
                    pathname.startsWith(n.href)
                      ? "bg-white/8 text-ink font-medium"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <span className="md:hidden">{n.shortLabel}</span>
                  <span className="hidden md:inline">{n.label}</span>
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2.5">
              <span className="hidden sm:inline-flex"><span className="badge badge-cyan"><span className="livedot" />Synthetic Demo Tenant</span></span>
              <span className="hidden md:inline-flex"><span className="badge badge-pass">Local Scrubbing ON</span></span>
              <button className="btn !py-1.5 !text-xs" onClick={() => setSettingsOpen(true)}>BYOK</button>
              <button className="btn !py-1.5 !text-xs" onClick={() => setArchOpen(true)}>Architecture</button>
            </div>
          </div>
        </header>
        <main className="flex-1 max-w-[1500px] w-full mx-auto px-3 md:px-5 py-4 md:py-5">{children}</main>
        <footer className="border-t border-edge py-3 px-3 text-center text-[11px] text-muted">
          RitualLens — privacy-first process intelligence · raw PII never leaves the device · synthetic demo tenant
        </footer>
      </div>
      {archOpen && <ArchitectureDrawer onClose={() => setArchOpen(false)} />}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center" onClick={() => setSettingsOpen(false)}>
          <div className="panel p-5 w-[420px]" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold mb-1">Bring your own OpenRouter key</h3>
            <p className="text-xs text-muted mb-3">
              Optional. Sent only as an <code className="font-mono">x-openrouter-key</code> header with synthesis requests — never logged, never persisted server-side.
            </p>
            <input
              type="password"
              value={byokKey}
              onChange={(e) => setByokKey(e.target.value)}
              placeholder="sk-or-…"
              className="w-full bg-obsidian border border-edge rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-telemetry"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button className="btn" onClick={() => { setByokKey(""); setSettingsOpen(false); }}>Clear</button>
              <button className="btn btn-primary" onClick={() => setSettingsOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </ByokContext.Provider>
  );
}
