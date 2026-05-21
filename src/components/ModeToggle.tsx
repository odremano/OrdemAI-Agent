"use client";

import type { ConversationMode } from "@/lib/db";

interface ModeToggleProps {
  mode: ConversationMode;
  disabled?: boolean;
  onChange: (mode: ConversationMode) => void;
}

export default function ModeToggle({ mode, disabled = false, onChange }: ModeToggleProps) {
  return (
    <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("AI")}
        className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
          mode === "AI"
            ? "bg-emerald-600 text-white"
            : "text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
        }`}
      >
        IA
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("HUMAN")}
        className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
          mode === "HUMAN"
            ? "bg-amber-600 text-white"
            : "text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
        }`}
      >
        HUMANO
      </button>
    </div>
  );
}
