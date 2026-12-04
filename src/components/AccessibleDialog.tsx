"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function AccessibleDialog({
  title,
  children,
  onClose,
  labelledBy = "dialog-title",
  widthClass = "max-w-[520px]",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  labelledBy?: string;
  widthClass?: string;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((el) => !el.hasAttribute("hidden") && el.offsetParent !== null);
    const initial = focusable()[0] ?? dialog;
    initial?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      restoreRef.current?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 px-6" role="presentation" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`w-full ${widthClass} overflow-y-auto scrollthin rounded-lg border border-edge bg-panel p-6 shadow-2xl outline-none`}
        style={{ maxHeight: "85vh" }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id={labelledBy} className="text-lg font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
