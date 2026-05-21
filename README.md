# Agente WhatsApp (Cloud API + Next.js)

Dashboard local para operar un número real de WhatsApp vía **API oficial de Meta** (Cloud API), con respuestas automáticas por LLM (OpenRouter) y modo manual por chat.

## Qué hace

- Recibe mensajes por webhook (`/api/webhook`) con verificación de firma `X-Hub-Signature-256`.
- Guarda conversaciones y mensajes en SQLite local (`data/messages.db`).
- Deduplica eventos por `message.id` de Meta.
- Responde con IA cuando el chat está en modo `AI`.
- Permite modo `HUMAN` para responder desde el dashboard.
- Permite borrar conversaciones desde el panel.
- Sin QR, sin WhatsApp Web, sin Baileys.

## Stack

- Next.js 16 App Router + TypeScript + React 19
- Tailwind CSS 4
- better-sqlite3
- OpenAI SDK contra OpenRouter (`baseURL`)

## Requisitos

- Node.js 20+ (recomendado 22)
- npm
- Cuenta de Meta con WhatsApp Cloud API habilitada

## Variables de entorno

Crear `.env.local` tomando `.env.example` como base:

```env
# Meta WhatsApp Cloud API
META_ACCESS_TOKEN=EAAG...
META_PHONE_NUMBER_ID=1234567890
META_WABA_ID=1234567890
META_APP_SECRET=abcdef...
META_VERIFY_TOKEN=algo-aleatorio-que-vos-elegis
META_GRAPH_VERSION=v21.0

# OpenRouter
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=openai/gpt-4o-mini
```

Notas importantes:

- `META_ACCESS_TOKEN` debe ser **System User Token permanente**. El token de test dura 24h y luego falla.
- `META_VERIFY_TOKEN` lo eliges tú. Debe coincidir exactamente con el valor en el panel de Meta al configurar el webhook.
- `META_APP_SECRET` está en App Dashboard → Settings → Basic.
- `META_GRAPH_VERSION` hoy usa `v21.0`.

## Quickstart local

```bash
npm install
npm run dev
```

Abrir `http://localhost:3000`.

Para que Meta entregue webhooks, tu endpoint debe ser HTTPS público. En desarrollo usa ngrok:

```bash
ngrok http 3000
```

Luego toma la URL (por ejemplo `https://abc123.ngrok-free.app`) y configúrala en Meta como:

- Webhook URL: `https://abc123.ngrok-free.app/api/webhook`
- Verify token: el valor de `META_VERIFY_TOKEN`

No olvides suscribir el webhook al campo `messages`.

## Configuración en Meta (resumen)

1. Crear app en https://developers.facebook.com/
2. Agregar producto WhatsApp.
3. Copiar `PHONE_NUMBER_ID`, `WABA_ID`, `APP_SECRET`.
4. Generar un **System User Token permanente** con permisos de WhatsApp.
5. Configurar webhook con `/api/webhook` y `META_VERIFY_TOKEN`.
6. Suscribir al campo `messages`.

## Flujo del dashboard

- Si falta config o Graph API falla: aparece `Configura tu API de WhatsApp`.
- Si todo está bien: entra al dashboard real automáticamente (sin recarga).
- Polling cada 2s a conversaciones y mensajes.
- Por chat se puede alternar `AI`/`HUMAN`.
- En `HUMAN` se habilita el input para enviar mensajes por Graph API.

## Seguridad

- `POST /api/webhook` valida firma HMAC SHA-256 con `META_APP_SECRET`.
- Si la firma no coincide, responde `401`.
- El dashboard **no tiene auth**. Si lo expones a internet, agrega Basic Auth en proxy o Cloudflare Access.

## Ventana de 24h de WhatsApp

WhatsApp solo permite texto libre dentro de las 24h desde el último mensaje del cliente.

- Si envías fuera de ventana, Graph puede responder error `131047` (re-engagement).
- La UI muestra aviso de "fuera de la ventana de 24h".
- Templates (`type: template`) quedan fuera del alcance v1.

## Prompt del asistente

Puedes personalizar el comportamiento del bot editando:

- `src/lib/system-prompt.ts`

## Estructura de datos (SQLite)

Archivo: `data/messages.db`

- `conversations`
- `messages`
- `processed_webhook_messages`

Con `WAL`, claves foráneas y deduplicación por `wa_message_id`.

## Troubleshooting rápido

- `GET /api/webhook` devuelve `403`: `META_VERIFY_TOKEN` no coincide con el panel de Meta.
- `POST /api/webhook` devuelve `401`: `META_APP_SECRET` incorrecto o body alterado antes de hashear.
- Error `401 OAuth` al enviar: token expirado/sin permisos; generar token permanente.
- Mensaje manual falla con `131047`: fuera de ventana de 24h.

## Deploy (EasyPanel, sin Docker)

- App única Next.js.
- `Procfile`: `web: npm run start`
- `nixpacks.toml` preparado para Node 22 y build de `better-sqlite3`.
- Montar volumen persistente en `/app/data`.
- HTTPS obligatorio para webhook en producción.

## Mejoras pendientes

- Cola persistente de trabajos (worker separado) para mayor resiliencia.
- Soporte de templates de WhatsApp para re-engagement fuera de 24h.
- Autenticación del dashboard (Basic Auth, Access o SSO).
- Soporte multimodal (audio/imagen/documento) con parseo adicional.
