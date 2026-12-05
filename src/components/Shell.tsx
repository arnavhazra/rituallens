"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { AccessibleDialog } from "./AccessibleDialog";
import { ARCHITECTURE_SECTIONS } from "./ArchitectureDrawer";
import { Button, Disclosure } from "./ui";

const NAV = [
  { href: "/agent", label: "Capture" },
  { href: "/rituals", label: "Workflows" },
  { href: "/pipeline", label: "Stitching" },
  { href: "/evals", label: "Quality" },
];

interface Byok {
  key: string;
  setKey: (k: string) => void;
}
const ByokContext = createContext<Byok>({ key: "", setKey: () => {} });
export const useByok = () => useContext(ByokContext);

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [helpOpen, setHelpOpen] = useState(false);
  const [byokKey, setByokKey] = useState("");

  return (
    <ByokContext.Provider value={{ key: byokKey, setKey: setByokKey }}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[80] focus:rounded focus:bg-telemetry focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-obsidian"
      >
        Skip to content
      </a>
      <div className="flex min-h-screen flex-col bg-obsidian text-ink antialiased">
        <header className="h-16 w-full border-b border-edge bg-obsidian">
          <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-8">
            <div className="flex min-w-0 items-center gap-4 sm:gap-10">
              <Link href="/rituals" className="inline-flex min-h-11 items-center rounded px-1 text-lg font-semibold tracking-tight text-ink">
                RitualLens
              </Link>
              <nav aria-label="Primary" className="flex min-w-0 items-center gap-3 overflow-x-auto sm:gap-7">
                {NAV.map((item) => {
                  const active = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`inline-flex min-h-11 shrink-0 items-center rounded border-b-2 pb-1 text-sm transition-colors ${
                        active ? "border-telemetry font-semibold text-telemetry" : "border-transparent font-medium text-muted hover:text-ink"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="flex items-center gap-6">
              <span className="hidden text-sm font-medium text-muted sm:inline">Demo data</span>
              <button type="button" className="inline-flex min-h-11 items-center rounded px-2 text-sm font-medium text-muted transition-colors hover:text-ink" onClick={() => setHelpOpen(true)}>
                Help
              </button>
            </div>
          </div>
        </header>
        <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-12 pt-10 sm:px-8" tabIndex={-1}>
          {children}
        </main>
      </div>
      {helpOpen && (
        <AccessibleDialog title="How this demo handles data" onClose={() => setHelpOpen(false)}>
          <div className="mt-3 text-sm leading-relaxed text-muted">
            <p>
              This design target uses synthetic invoice activity. In RitualLens, detected sensitive details are replaced locally before activity is saved. Stitching shows how grouping works; Quality checks grouping accuracy and private-detail leakage.
            </p>
          </div>
          <div className="mt-5 flex justify-end">
            <Button variant="secondary" onClick={() => setHelpOpen(false)} className="!border-telemetry !text-telemetry">
              Close
            </Button>
          </div>
          <div className="mt-5 space-y-3 border-t border-edge pt-4">
            <Disclosure title="Advanced connection settings">
              <label className="block text-sm font-medium text-ink" htmlFor="byok-key">
                Bring your own OpenRouter key
              </label>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Optional. Sent only as an <code className="font-mono">x-openrouter-key</code> header with synthesis requests — never logged or persisted server-side.
              </p>
              <div className="mt-3 flex gap-2">
                <input
                  id="byok-key"
                  type="password"
                  value={byokKey}
                  onChange={(event) => setByokKey(event.target.value)}
                  placeholder="sk-or-…"
                  className="input min-w-0 flex-1 font-mono"
                />
                <Button variant="quiet" onClick={() => setByokKey("")}>Clear</Button>
              </div>
            </Disclosure>
            <Disclosure title="How RitualLens works in detail">
              <div className="space-y-3">
                {ARCHITECTURE_SECTIONS.map((section) => (
                  <section key={section.title} className="rounded-md border border-edge bg-obsidian/60 p-3">
                    <h3 className="text-sm font-semibold text-ink">{section.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{section.body}</p>
                    <p className="mt-2 border-t border-edge/70 pt-2 font-mono text-[11px] leading-relaxed text-telemetry">{section.proof}</p>
                  </section>
                ))}
              </div>
            </Disclosure>
          </div>
        </AccessibleDialog>
      )}
    </ByokContext.Provider>
  );
}
