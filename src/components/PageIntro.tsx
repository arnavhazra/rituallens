import type { ReactNode } from "react";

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
  return (
    <section className="pt-2 md:pt-4">
      <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="max-w-3xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-telemetry mb-2">{step}</p>
          <h1 className="text-[32px] md:text-[42px] font-semibold tracking-[-0.04em] leading-[1.05]">{title}</h1>
          <div className="text-[15px] md:text-[17px] text-muted leading-relaxed mt-3 max-w-2xl">{children}</div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3 shrink-0">{actions}</div>}
      </div>
    </section>
  );
}
