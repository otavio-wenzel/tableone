"use client";

import { useEffect } from "react";

export interface ToastMessage {
  type: "success" | "error";
  text: string;
}

interface ActionToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  durationMs?: number;
}

export function ActionToast({
  toast,
  onClose,
  durationMs = 4000,
}: ActionToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      onClose();
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast, durationMs, onClose]);

  if (!toast) return null;

  const isError = toast.type === "error";

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-16 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-50"
    >
      <div
        className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur-md ${
          isError
            ? "border-red-500/50 bg-zinc-950/95 text-red-200"
            : "border-emerald-500/50 bg-zinc-950/95 text-emerald-200"
        }`}
      >
        <div className="flex items-start gap-2 min-w-0">
          <span className="shrink-0 font-bold">{isError ? "⚠" : "✔"}</span>
          <p className="leading-snug">{toast.text}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar notificação"
          className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          ✕
        </button>
      </div>
    </div>
  );
}