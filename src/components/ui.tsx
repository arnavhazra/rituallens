"use client";

import { useId, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function Button({
  variant = "secondary",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" | "danger" }) {
  return <button type={type} className={cx("btn", variant === "primary" && "btn-primary", variant === "quiet" && "btn-quiet", variant === "danger" && "btn-danger", className)} {...props} />;
}

export function Panel({ children, className, tone, ...props }: HTMLAttributes<HTMLElement> & { children: ReactNode; tone?: "default" | "elevated" | "inset" }) {
  return <section className={cx("panel", tone === "elevated" && "panel-elevated", tone === "inset" && "panel-inset", className)} {...props}>{children}</section>;
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "pass" | "warn" | "danger" | "cyan"; className?: string }) {
  return <span className={cx("badge", tone === "pass" && "badge-pass", tone === "warn" && "badge-warn", tone === "danger" && "badge-pii", tone === "cyan" && "badge-cyan", className)}>{children}</span>;
}

export function PageHeader({ title, subtitle, actions, meta }: { title: string; subtitle?: ReactNode; actions?: ReactNode; meta?: ReactNode }) {
  return (
    <section aria-labelledby="page-title" className="mb-8">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 max-w-3xl">
          <h1 id="page-title" className="text-[30px] leading-tight font-semibold tracking-tight text-ink">
            {title}
          </h1>
          {subtitle && <div className="mt-2 text-base leading-relaxed text-muted">{subtitle}</div>}
          {meta && <div className="mt-3 text-sm text-muted">{meta}</div>}
        </div>
        {actions && <div className="flex min-h-11 flex-wrap items-center justify-end gap-3">{actions}</div>}
      </div>
    </section>
  );
}

export function StatePanel({
  title,
  children,
  tone = "neutral",
  actions,
}: {
  title: string;
  children?: ReactNode;
  tone?: "neutral" | "pass" | "warn" | "danger";
  actions?: ReactNode;
}) {
  const color = tone === "pass" ? "border-pass/35" : tone === "warn" ? "border-bottleneck/40" : tone === "danger" ? "border-pii/45" : "border-edge";
  return (
    <Panel className={cx("p-5", color)}>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children && <div className="mt-2 text-sm leading-relaxed text-muted">{children}</div>}
      {actions && <div className="mt-5 flex flex-wrap gap-3">{actions}</div>}
    </Panel>
  );
}

export function Progress({ value, label, indeterminate = false }: { value?: number; label?: string; indeterminate?: boolean }) {
  return (
    <div>
      <div className="progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : Math.round(value ?? 0)}>
        <div className={indeterminate ? "progress-indeterminate" : "progress-fill"} style={indeterminate ? undefined : { width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
      </div>
      {label && <div className="mt-2 text-xs text-muted">{label}</div>}
    </div>
  );
}

export function Disclosure({
  title,
  children,
  defaultOpen = false,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={cx("panel overflow-hidden", className)}>
      <button type="button" className="flex min-h-[52px] w-full items-center justify-between gap-4 px-5 text-left text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-telemetry" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <span>{title}</span>
        <Icon name={open ? "chevron-up" : "chevron-down"} className="h-4 w-4 text-muted" />
      </button>
      {open && <div id={id} className="border-t border-edge px-5 py-4">{children}</div>}
    </div>
  );
}

const ICON_PATHS: Record<string, string> = {
  play: "M8 5v14l11-7z",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  stop: "M6 6h12v12H6z",
  refresh: "M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z",
  download: "M5 20h14v-2H5zM12 2v10.17l3.59-3.58L17 10l-5 5-5-5 1.41-1.41L11 12.17V2z",
  check: "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  info: "M11 7h2V5h-2zm0 10h2v-8h-2zm1-15a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
  lock: "M17 9V7A5 5 0 0 0 7 7v2H5v12h14V9zm-8-2a3 3 0 1 1 6 0v2H9z",
  shield: "M12 2 4 5v6c0 5 3.4 9.74 8 11 4.6-1.26 8-6 8-11V5z",
  arrow: "M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z",
  "chevron-down": "M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z",
  "chevron-up": "M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z",
  spark: "M12 2 9.6 8.6 3 11l6.6 2.4L12 20l2.4-6.6L21 11l-6.6-2.4z",
  bell: "M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5a6 6 0 0 0-4.5-5.8V4a1.5 1.5 0 0 0-3 0v1.2A6 6 0 0 0 6 11v5l-2 2v1h16v-1z",
  table: "M4 4h16v16H4zm2 4h4V6H6zm6 0h6V6h-6zm-6 4h4v-2H6zm6 0h6v-2h-6zm-6 4h4v-2H6zm6 0h6v-2h-6z",
  file: "M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.5V9h5.5z",
};

export function Icon({ name, className }: { name: keyof typeof ICON_PATHS | string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cx("h-[18px] w-[18px] shrink-0", className)} fill="currentColor">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.info} />
    </svg>
  );
}
