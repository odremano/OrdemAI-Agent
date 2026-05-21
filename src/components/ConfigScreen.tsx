"use client";

import { useEffect, useMemo, useState } from "react";

type ConnectionStatusResponse = {
  status: "missing_config" | "error" | "connected";
  missing?: string[];
  message?: string;
  verify_token?: string | null;
};

interface ConfigScreenProps {
  status: ConnectionStatusResponse;
}

const REQUIRED_ENV = [
  "META_ACCESS_TOKEN",
  "META_PHONE_NUMBER_ID",
  "META_WABA_ID",
  "META_APP_SECRET",
  "META_VERIFY_TOKEN",
  "OPENROUTER_API_KEY",
] as const;

export default function ConfigScreen({ status }: ConfigScreenProps) {
  const missingSet = useMemo(() => new Set(status.missing ?? []), [status.missing]);
  const [origin, setOrigin] = useState("https://TU_DOMINIO");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const webhookUrl = `${origin}/api/webhook`;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-10">
      <section className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <header className="mb-6">
          <p className="text-sm font-semibold text-emerald-700">WhatsApp Cloud API</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">Configura tu API de WhatsApp</h1>
          <p className="mt-2 text-sm text-slate-600">
            Este proyecto no usa QR ni WhatsApp Web. Necesita credenciales oficiales de Meta for Developers.
          </p>
        </header>

        {status.status === "error" ? (
          <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Error al validar contra Graph API: {status.message}
          </div>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
          <div className="rounded-2xl border border-slate-200 p-4">
            <p className="mb-3 text-sm font-semibold text-slate-900">Variables requeridas</p>
            <ul className="space-y-2">
              {REQUIRED_ENV.map((envName) => {
                const missing = missingSet.has(envName);
                return (
                  <li key={envName} className="flex items-center justify-between gap-3 text-sm">
                    <code className="rounded bg-slate-100 px-2 py-1 text-slate-700">{envName}</code>
                    <span className={missing ? "font-semibold text-red-600" : "font-semibold text-emerald-700"}>
                      {missing ? "✗" : "✓"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 p-4">
            <p className="mb-2 text-sm font-semibold text-slate-900">Datos para configurar el webhook</p>
            <p className="text-xs text-slate-500">
              Usa esta URL pública y este token en Meta panel → WhatsApp → Configuration.
            </p>
            <div className="mt-3 rounded-xl bg-slate-900 p-3 text-xs text-slate-100">
              <p>Webhook URL:</p>
              <p className="mt-1 break-all font-mono">{webhookUrl}</p>
              <p className="mt-3">Verify Token:</p>
              <p className="mt-1 break-all font-mono">{status.verify_token || "(define META_VERIFY_TOKEN en .env.local)"}</p>
            </div>
            <p className="mt-3 text-xs text-slate-500">Guía completa en `README.md`.</p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 p-4">
          <p className="mb-2 text-sm font-semibold text-slate-900">Pasos en Meta for Developers</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li>Crear app en https://developers.facebook.com/</li>
            <li>Agregar el producto WhatsApp.</li>
            <li>Copiar Phone Number ID, WABA ID y App Secret.</li>
            <li>Generar un System User Token permanente.</li>
            <li>Configurar webhook con la URL y `META_VERIFY_TOKEN`.</li>
            <li>Suscribir el webhook al campo `messages`.</li>
          </ol>
        </div>
      </section>
    </main>
  );
}
