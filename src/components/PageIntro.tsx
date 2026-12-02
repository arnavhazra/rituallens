import Link from "next/link";
import type { ReactNode } from "react";

const JOURNEY = [
  { label: "Capture", shortLabel: "Capture", href: "/agent" },
  { label: "Workflows", shortLabel: "Work", href: "/rituals" },
  { label: "Stitching", shortLabel: "Stitch", href: "/pipeline" },
  { label: "Quality", shortLabel: "Quality", href: "/evals" },
];

export function PageIntro({
  step,
  title,
  children,
  actions,
}: {
  step: string;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const activeIndex = Math.max(0, JOURNEY.findIndex((item) => item.label === step));
  return (
    <section className="panel relative overflow-hidden px-4 py-4 md:px-6 md:py-5">
      <div className="absolute inset-y-0 left-0 w-1 bg-telemetry/80" aria-hidden="true" />
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="max-w-3xl">
          <p className="text-[12px] font-medium text-telemetry mb-1.5">{step}</p>
          <h1 className="text-[24px] md:text-[30px] font-semibold tracking-[-0.03em] leading-tight">{title}</h1>
          <div className="text-[13px] md:text-[14px] text-muted leading-relaxed mt-2 max-w-2xl">{children}</div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      <nav className="mt-4 pt-3 border-t border-edge/70 overflow-x-auto scrollthin" aria-label="Product tour progress">
        <ol className="flex min-w-max items-center gap-1.5 md:gap-2">
          {JOURNEY.map((item, index) => {
            const active = index === activeIndex;
            const complete = index < activeIndex;
            return (
              <li key={item.label} className="flex items-center gap-1.5 md:gap-2">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`group flex min-h-9 items-center gap-2 rounded-full border px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? "border-telemetry/60 bg-telemetry/[0.09] text-ink"
                      : complete
                        ? "border-pass/25 bg-pass/[0.04] text-muted hover:text-ink"
                        : "border-transparent text-muted hover:border-edge hover:text-ink"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                      active ? "bg-telemetry text-obsidian" : complete ? "bg-pass/20 text-pass" : "bg-edge/70 text-muted"
                    }`}
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <span className="text-[11px] font-medium leading-none">
                    <span className="sm:hidden">{item.shortLabel}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </span>
                </Link>
                {index < JOURNEY.length - 1 && <span className="hidden md:block h-px w-5 shrink-0 bg-edge" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>
      </nav>
    </section>
  );
}
