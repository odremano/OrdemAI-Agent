"use client";

interface DashboardHeaderProps {
  phoneLabel: string;
  verifiedName?: string;
  quality?: string;
  onTestConnection: () => Promise<void>;
  testing: boolean;
}

export default function DashboardHeader({
  phoneLabel,
  verifiedName,
  quality,
  onTestConnection,
  testing,
}: DashboardHeaderProps) {
  return (
    <header className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-base font-bold text-slate-900">Agente WhatsApp Cloud API</p>
          <p className="text-sm text-slate-600">
            Número: <span className="font-semibold text-slate-900">{phoneLabel}</span>
            {verifiedName ? ` · ${verifiedName}` : ""}
            {quality ? ` · calidad ${quality}` : ""}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void onTestConnection();
          }}
          disabled={testing}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {testing ? "Probando..." : "Probar conexión"}
        </button>
      </div>
    </header>
  );
}
