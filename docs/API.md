# Minilytics API

All programmatic access lives under `/api/v1`. Every endpoint is authenticated with a site's
**API key** — the `ml_...` value shown in the site's Settings in the dashboard. Pass it as a Bearer
token:

```
Authorization: Bearer ml_xxxxxxxxxxxxxxxx
```

One site key grants access to **one site**. If a key leaks, rotate it from Settings (**Rotate key**)
— the old one stops working immediately.

To read **every site with one key** (n8n, reports), use the **agents key** (`mla_…`, see
[Agents](#agents-apiv1agentes)) plus the site id in `x-sitio` (or `?sitio=`). It works on every route that takes
a site key: `/api/v1/summary`, `/api/v1/read/*`, `/api/v1/seo/*` and ingest (`/payments`, `/goals`,
`/events`). `x-sitio` takes the site id or its domain. Without `x-sitio` the answer is 400; with a
site that does not exist, 404.

Base URL for this deployment: `https://minilytics.gneuman.workers.dev`

There are three groups of endpoints:

- **Read** — pull a site's stats (for scripts, dashboards, AI agents).
- **Summary** — one compact, AI-ready snapshot.
- **Ingest** — push payments, goals and external events in.

Separately, **payment webhooks** (Stripe, Dodo) are configured per site and do not use the API key —
see [Payments & revenue](#payments--revenue).

---

## Authentication

```bash
# Missing or wrong key → 401
curl https://minilytics.gneuman.workers.dev/api/v1/summary
# {"error":"invalid api key"}

# With the key → 200
curl https://minilytics.gneuman.workers.dev/api/v1/summary \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx"
```

### Call limits (INT-2426)

Every keyed route (`/api/v1/read/*`, `/api/v1/summary`, `/api/v1/seo/*`, `/api/v1/ia*`, `/mcp`)
allows **60 calls per minute** and **3,000 calls per day (UTC)** per key and site. Past either,
the answer is `429` with `Retry-After` (seconds) and an `error` that says which limit. The limits
live in `src/worker/lib/tope-llave.ts`; don't raise them to make a loop fit. If you need data for
many pages, ask once for the aggregate (`breakdown` with `dim` and `limit`).

On top of that, each call counts the **D1 rows it actually read**: **1,000,000 rows per key and site per day**
and **2,500,000 rows per day for the whole keyed API**. Past either, `429`
with `Retry-After`. Why: D1's free limit (5 M rows/day) is for the whole Cloudflare account, and
when it runs out the booking page (gnb-agenda) and the other apps go down too (2026-12-25). Lives in
`src/worker/lib/filas-leidas.ts`.

### Shared query parameters (read + summary)

These accept the same range/filter params the dashboard uses:

| Param | Example | Meaning |
|---|---|---|
| `range` | `today`, `yesterday`, `24h`, `2d`, `7d`, `30d`, `90d`, `12mo`, `all` | Time window. Default: `7d`. |
| `from` / `to` | `?from=1790575200000&to=1793110725925` | Custom range in epoch ms (overrides `range`). |
| `posibles_bots` | `?posibles_bots=1` | Include the visits counted as likely bots (desktop, Singapore, 1 page, no goal; `src/worker/lib/bots-probables.ts`). Off by default: use it to inspect them, not to report. |
| `filters` | `?filters={"channel":"Organic Search"}` | URL-encoded JSON; restricts to matching sessions. Keys: `channel`, `source`, `referrer_domain`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `ref`, `country`, `region`, `city`, `browser`, `os`, `device`, `entry_page`, `exit_page`, `hostname`, `page`, `goal`. |

Money in responses is in **major currency units** (e.g. `29.99`, not `2999`) for the summary
endpoint; the raw read endpoints return minor units as stored — see each endpoint.

---

## Summary — `GET /api/v1/summary`

One call for the whole picture of a site in a window: KPIs now vs the previous period, plus top
sources, channels and entry pages ranked by revenue. Built for an AI agent deciding what to publish.
All money is in major units.

```bash
curl "https://minilytics.gneuman.workers.dev/api/v1/summary?range=30d" \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx"
```

Response (abridged):

```json
{
  "site": { "id": "5p22002i1r1g6u4h", "name": "Gabriel Neuman", "domain": "gabrielneuman.com" },
  "range": { "from": 1790575200000, "to": 1793110725925, "granularity": "day" },
  "currency": "MXN",
  "kpis": {
    "current":  { "visitors": 125, "sessions": 134, "pageviews": 151,
                  "bounceRate": 0.925, "avgDuration": 41361,
                  "revenue": 0, "payments": 0, "customers": 0,
                  "conversionRate": 0, "revenuePerVisitor": 0 },
    "previous": { "visitors": 0, "...": 0 },
    "online": 2
  },
  "topSources":   [ { "label": "Direct/None", "visitors": 89, "revenue": 0, "customers": 0, "revenuePerVisitor": 0 } ],
  "topChannels":  [ { "label": "Organic Search", "visitors": 37, "revenue": 0, "customers": 0, "revenuePerVisitor": 0 } ],
  "topEntryPages":[ { "label": "/modelos-ia-gratuitos", "visitors": 18, "revenue": 0, "customers": 0, "revenuePerVisitor": 0 } ]
}
```

Notes:
- `bounceRate` and `conversionRate` are fractions (0–1). `avgDuration` is in milliseconds.
- `previous` is the immediately preceding window of the same length — for change %.
- `revenue` stays `0` until a payment source is connected (see below).

---

## Read endpoints

Same data the dashboard renders. Money is in **minor units** (cents) unless noted; the dashboard
divides by `decimals` (returned by `overview`). Accept the shared query params above.

### `GET /api/v1/read/overview`
KPIs (current + previous), `online` count, and a time series for charting.

### `GET /api/v1/read/breakdown?dim=<dimension>&limit=<n>`
Rows for one dimension, ranked by visitors. `limit` default 100, max 500.

`dim` values: `source`, `channel`, `campaign`, `keyword`, `utm_source`, `utm_medium`, `utm_content`,
`ref`, `country`, `region`, `city`, `browser`, `os`, `device`, `entry_page`, `exit_page`, `hostname`,
`referrer`, `red` (network the visit came from, Cloudflare's `asOrganization`, recorded since 2026-12-26).

```bash
curl "https://minilytics.gneuman.workers.dev/api/v1/read/breakdown?dim=entry_page&limit=20" \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx"
```

```json
[ { "label": "/modelos-ia-gratuitos", "visitors": 18, "pageviews": 24, "revenue": 0, "customers": 0, "extra": null } ]
```

> **No la llames en un ciclo, una vez por página.** El 16-dic-2026 un script pidió `dim=goal` y `dim=exit_link`
> con `filters={"entry_page": …}` para cada una de las ~3,300 páginas de entrada y agotó el límite diario de D1
> (5 M de filas) en 5 minutos. Para «qué páginas traen metas» pide una sola vez `dim=entry_page` o `dim=goal`;
> para el detalle, filtra solo las 10–20 páginas que importan.

### `GET /api/v1/read/ai`
Traffic from AI assistants (channel `AI`: ChatGPT, Perplexity, Gemini, Copilot, Claude, Grok, DeepSeek,
Meta AI, Mistral, You.com, Poe, Phind, Duck.ai), current window vs the previous one of the same length.
Every count comes with its denominator. `change` is `null` when the previous window had 0 AI visitors.

```bash
curl "https://minilytics.gneuman.workers.dev/api/v1/read/ai?range=30d" \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx"
```

```json
{
  "current":  { "visitors": 8, "sessions": 9, "pageviews": 14 },
  "previous": { "visitors": 2, "sessions": 2, "pageviews": 3 },
  "change": 3,
  "share": { "current": { "ai": 8, "of": 410 }, "previous": { "ai": 2, "of": 380 } },
  "sources": [ { "label": "ChatGPT", "visitors": 6, "previousVisitors": 2 } ],
  "entryPages": [ { "label": "/consultor-de-ia/", "visitors": 3 } ],
  "series": [ { "bucket": 1790575200000, "visitors": 1 } ]
}
```

Limits: a visit counts as AI only when the assistant sends a referrer or a `utm_source` (ChatGPT adds
`utm_source=chatgpt.com`). Google AI Overviews and AI Mode arrive as `google.com` and count as Organic
Search; there is no way to tell them apart from the browser. The channel is set when the visit is
recorded, so new sources only count from the day they were added. `/api/v1/summary` carries the same
numbers, shorter, under `aiTraffic`.

### `GET /api/v1/read/cambios`

The changelog: every event named `cambio` in the period (see `POST /api/v1/events`), newest
first, up to 2,000. Each row has `dia` (site timezone), `titulo`, `area`, `origen`
(`props.origen`, else `props.repo`), `link`, `detalle` and `impacto`: average visitors per day
the 7 days before the change day vs the days after it that already ended (`despues` is `null`
and `diasDespues` 0 when none has). The change day itself is left out, synthetic `ext:`
visitors are not counted, and dashboard `filters` do not apply. The dashboard shows it as the
"Cambios" card under the chart, with search, origin filter and CSV download.

### `GET /api/v1/read/customers`
Up to 200 recent payments with attribution: who paid, how much, the source/channel credited, and how
the payment was matched (`matched_by`).

### `GET /api/v1/read/visitors`
Up to 200 recent visitors with sessions, pageviews, duration, source and total `spent`.

### `GET /api/v1/read/visitors/:visitorId`
Everything one visitor did: profile, sessions, events (pages/clicks/goals) and payments. Includes
`currency` and `decimals`.

---

## MCP for AI assistants — `POST /mcp`

An [MCP](https://modelcontextprotocol.io) server, read-only except for one tool that runs a paid audit, (Streamable HTTP, stateless, JSON responses) so Claude, ChatGPT
or Cursor can read **one site**: the one the key belongs to. Same keys as the read endpoints: the site key
(`Authorization: Bearer ml_…`), or the agents key (`mla_…`) plus `x-sitio: <site id>`. The site never comes from a
tool argument.

Tools: `get_overview` (KPIs vs the previous period, series with `cambios`; `compare: true` adds `prevVisitors` per
bucket), `get_breakdown`, `get_realtime`, `list_customers`, `list_visitors`, `get_visitor`, `list_funnels`,
`get_funnel`, `get_bot_traffic` (crawlers by bot, page and trend; `group`: answers, indexing, training, other).
Technical SEO audit (`salud_mes`): `get_site_audit` reads the latest one (free); `quote_site_audit` says what a new one
would cost the owner in credits (the prepaid maximum, DataForSEO cost × the client's multiplier), their balance, whether
it covers it, whether SEO is on and whether this month's already exists, without spending, and when it can run returns a
`quote_id` (15 minutes, one use, stored in `seo_cache` and deleted as it's used). `run_site_audit` needs that `quote_id`:
without it, or if it expired, was used, is another site's, the price went up, SEO is off or the credits fall short,
nothing runs and nothing is charged. It is marked `destructiveHint` so MCP clients ask the person before calling it.
This month's existing audit comes back free, without a quote.
Money is in major units, durations in seconds, dates in ISO. 150 calls per 5 minutes per site.

```bash
curl -X POST https://analitica.gnb.mx/mcp \
  -H "Authorization: Bearer ml_..." -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_bot_traffic","arguments":{"period":"30d","group":"answers"}}}'
```

Ported from surendrapandar/minilytics (MIT) without its OAuth layer: here the identity is the site key.

**SEO (Timón).** Ten more free tools that answer exactly what the matching `/api/v1/seo/*` route answers (the MCP
calls it inside with the same key): `seo_next` (start here), `seo_context` (the business meta), `seo_summary`,
`seo_opportunities`, `seo_indexing`, `seo_changes`, `seo_positions`, `seo_redirects`, `seo_plan`, and
`seo_save_context` (`PUT /seo/contexto`: a new version of the business meta, older ones kept), the only one that
writes. Nothing that spends credits is exposed.

**Prompts.** The Timón skill, in four parts that never mix, its routines and its EEAT checklist: `timon` (the entry
point: reads `seo_next` and routes each job), `timon_tecnico` (Google can read the page), `timon_desarrollo` (the
site is ordered so each page wins its search), `timon_creacion` (every new page goes through the course's 8 steps,
with EEAT), `timon_autoridad` (the team's knowledge into proof, content and outside mentions), `timon_marca` (brand kit and
DESIGN.md once per business, each page's design), `timon_rutinas` (daily, weekly, monthly) and `timon_eeat`. Each
takes an optional `tarea` argument. The source is `skills/timon/*.md`; after editing, run
`node scripts/skills/armar.mjs` (a test fails if `src/worker/timon-skills.gen.ts` is stale).

`/mcp` is in `run_worker_first` (wrangler.jsonc): without it the static assets answer `POST /mcp` with 405.

## Ingest endpoints

### `POST /api/v1/events` — external metrics
Push metrics from other platforms (LinkedIn impressions, newsletter opens…) to sit alongside your
traffic.

| Field | Required | Notes |
|---|---|---|
| `name` | yes | What happened, e.g. `linkedin_impressions`. |
| `type` | no | Default `external`. The reserved tracker types `pageview`/`goal`/`outbound` are rejected (coerced to `external`). |
| `value` | no | Number; stored inside `props.value`. |
| `path` | no | A URL path to associate. |
| `visitor_id` | no | A real `ml_vid`; attaches to that visitor's latest session. |
| `timestamp` | no | ISO string; default now. |
| `props` | no | Any JSON object; `props.platform` names the synthetic visitor. |

Without a `visitor_id`, the event is filed under a synthetic visitor `ext:<platform-or-name>` (and a
matching synthetic session with `source=external`, `channel=External`), so aggregate platform metrics
stay groupable without touching real visitor data.

```bash
curl -X POST https://minilytics.gneuman.workers.dev/api/v1/events \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx" -H "Content-Type: application/json" \
  -d '{"name":"linkedin_impressions","value":1234,"props":{"platform":"linkedin","post":"/p/abc"}}'
# {"ok":true,"visitor_id":"ext:linkedin","synthetic":true}
```

### `POST /api/v1/goals` — server-side goals
Record a goal (e.g. `signup`) from your backend against a known visitor.

```bash
curl -X POST https://minilytics.gneuman.workers.dev/api/v1/goals \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx" -H "Content-Type: application/json" \
  -d '{"visitor_id":"<ml_vid>","name":"signup","props":{"plan":"pro"}}'
```
Returns `404` if the visitor has no session yet.

If the goal happens on another tool that only knows the person's email (a
booking page, a CRM), send `email` instead of `visitor_id`. It matches the
visitor your site identified with `minilytics('identify', { email })`:

```bash
curl -X POST https://minilytics.gneuman.workers.dev/api/v1/goals \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx" -H "Content-Type: application/json" \
  -d '{"email":"jane@acme.com","name":"reserva_completada"}'
# {"ok":true,"visitor_id":"...","matched_by":"email"}
```
Returns `404` if no identified visitor has that email.

### `POST /api/v1/payments` — generic payment
For any payment provider without a native webhook. Amount in **major units**.

| Field | Required | Notes |
|---|---|---|
| `transaction_id` | yes | Unique id for the payment. |
| `amount` | yes | Number in major units, e.g. `29.99`. |
| `currency` | no | ISO code; default the site's currency. |
| `visitor_id` | no | `ml_vid` cookie, for direct attribution. |
| `email` / `name` | no | Used to match the payment to a visitor. |
| `customer_id` | no | For linking renewals. |
| `deal_id` | no | CRM deal the payment belongs to (e.g. HubSpot). Used to remember a manual attribution per client. |
| `timestamp` | no | ISO string; default now. |
| `refunded` | no | `true` records a refund (negative amount). |
| `renewal` | no | `true` marks a subscription renewal. |

```bash
curl -X POST https://minilytics.gneuman.workers.dev/api/v1/payments \
  -H "Authorization: Bearer ml_xxxxxxxxxxxxxxxx" -H "Content-Type: application/json" \
  -d '{"transaction_id":"txn_1","amount":29.99,"currency":"MXN","email":"jane@acme.com"}'
# {"ok":true,"attributed":true,"visitor_id":"..."}
```

---

## Payments & revenue

`revenue` in the stats stays `0` until payments flow in. Three ways in, in order of preference:

1. **Stripe webhook** (native, no code): `POST /api/webhooks/stripe/:siteId`. Configure the endpoint
   in Stripe with events `payment_intent.succeeded`, `checkout.session.completed`, `invoice.paid`,
   `charge.refunded`, then paste the signing secret into the site's Settings. Pass `ml_visitor_id` /
   `ml_session_id` in the Checkout metadata (plus `payment_intent_data` / `subscription_data`), or
   `client_reference_id`, so a payment links to the visitor who clicked. A `success_url` with
   `?session_id={CHECKOUT_SESSION_ID}` on a page with the script links it when metadata is missing.
   Only `payment_intent.succeeded` records money; the checkout and invoice events only attribute it.
2. **Dodo webhook** (previous setup, still works): `POST /api/webhooks/dodo/:siteId`. Paste the Dodo
   webhook secret into Settings.
3. **Generic API** (`POST /api/v1/payments`, above) for anything else — e.g. a Zoho Books custom
   function that POSTs when an invoice is marked paid. See `docs/planes/` for the Zoho integration
   plan once decided.

### Manual attribution (`/api/v1/atribucion/*`)

Payments with no visitor wait in **Por atribuir** until someone says where they came from. The same
list and save work with the site key, for the daily Slack question and the Radar desktop app.

- `POST /api/v1/atribucion/preguntar?dias=14`: new pending payments not asked about yet (marks them
  as asked). Returns `{ path, pendientes, nuevos }`.
- `GET /api/v1/atribucion/pendientes?limit=20`: pending payments, newest first, with no side effect.
  Returns `{ pendientes, canales, referidos, cobros: [{ id, ts, amount, currency, name, email, claves, cliente }] }`.
- `PUT /api/v1/atribucion/:paymentId` with `{ "status": "attributed", "channel": "LinkedIn", "referido": null, "note": null, "claves": ["email:a@b.mx"] }`
  or `{ "status": "unknown" }`. Optional `pieces: [{ ref, titulo, canal, link }]` (content that brought the sale).
  `claves` takes the `key` of each item the list returns (not the `{ key, label }` object) and remembers the
  decision for the client's other sales.
  400 without a channel or piece, 404 for an unknown payment.

---

## Errors

| Status | Body | Meaning |
|---|---|---|
| `400` | `{"error":"..."}` | Bad input (missing required field, unknown `dim`). |
| `401` | `{"error":"invalid api key"}` | Missing or wrong Bearer key. |
| `404` | `{"error":"..."}` | Visitor not found / unknown route under `/api`. |

## SEO: the single source (`/api/v1/seo/*`)

Agents (the daily SEO, Grok, n8n, the prospect file) read SEO **only from here**: never from Search
Console, Ahrefs or DataForSEO directly. Same `Authorization: Bearer <site api key>`. Add
`x-quien: simon` (or `?quien=`) so the spend report says who asked.

| Call | What you get | Cost |
|---|---|---|
| `GET /api/v1/seo/resumen?period=30d` | Search Console (clicks, impressions, CTR, position vs previous period, top 50 searches and pages), Domain Rating DR4/DR3 with history, weekly Google positions. `&series=1` adds the daily series; `&limite=N` changes the top size. | free |
| `GET /api/v1/seo/serp?q=<search>&profundidad=20` | Google México organic results + "people also ask", and whether an AI Overview shows on top (`iaArriba`, `iaFuentes`: the domains it cites), and whether it shows videos (`hayVideos`, `videos`: the video carousel plus YouTube results). **200** when it's cached; **202** `{ "pendiente": true, "tarea", "pedida" }` when it was just queued (or is still in the queue): ask again later. | DataForSEO standard queue, cached 7 days |
| `POST /api/v1/seo/volumen` `{"keywords":["…"]}` | Monthly search volume in Mexico, CPC and competition. `palabras` has the cached ones; `pendientes` lists the ones queued (answer **202** while any is pending). Only keywords not cached in the last 30 days are paid, and one already in the queue is not posted again. | DataForSEO standard queue, cached 30 days |
| `GET /api/v1/seo/dr?dominio=empresa.com` | DR4 and DR3 of any domain (prospects). Show "Domain Rating by Ahrefs" next to it. | free, cached 7 days |
| `GET /api/v1/seo/posiciones` | Latest weekly position per search (Mondays) and the one before, plus `enGsc` (Search Console's 30-day average) and `dudosa` when DataForSEO's SERP disagrees with it (poisoned SERP); `dudosas` and `confiable` for the whole check. | (paid by the Monday cron) |
| `GET /api/v1/seo/blitz` | The 3 Blitz candidates: pages averaging position 5-20 in Search Console with 30+ impressions, biggest prize (`clicsPorGanar`) first. | free |
| `GET /api/v1/seo/gasto` | DataForSEO spend this month with the admin's key, cap, calls served from cache, tasks still in the queue, by caller, and the balance clients can spend (`cuenta.saldo`, already divided by the client multiplier; never the full credit, and the response doesn't say it was divided). | free |
| `POST /api/v1/seo/investigar` `{"semillas":["…"],"competidores":["otro.mx"],"limiteIdeas":500,"limiteDominio":300}` | Keyword research for a content plan: ideas around up to 20 seeds plus the searches where up to 3 competitors and the site itself rank, each with volume, CPC, difficulty (0–100), intent and every domain's Google position. `hueco` counts the searches where a competitor is in the top 20 and the site isn't. **Two steps:** without `"aprobar": true` it spends nothing and answers `estado: "estimado"` with the maximum cost per part (and, on a client's site, what the client pays and whether their credits cover it); send the same body with `"aprobar": true` to run it. The same request is answered from cache for 30 days. | DataForSEO Labs (live: it has no queue). Max $0.012/task + $0.00012/item; ×5 in credits on a client's site (×4 with their own key, $0 if included) |
| `POST /api/v1/seo/reportes` `{"tipo":"linea_base","titulo":"…","fecha":"2026-11-28","resumen":"…","bloques":[…],"fuentes":"…"}` | Saves an SEO report of the site (`linea_base`, `plan` or `medicion`) that shows in the dashboard under **SEO → Reportes**, to the client too. `bloques` are typed and rendered as text: `texto` (`tono`: `nota`/`alerta`), `cifras` (`items`: `etiqueta`, `valor`, `detalle`, `tono`), `barras` (`items`: `etiqueta`, `valor`, `detalle`, `destacar`), `tabla` (`columnas`, `filas`), `pasos` (`items`: `titulo`, `texto`, `estado` hecho/espera/despues), `herramientas` (`items`: `nombre`, `url`, `problema`, `busqueda`, `volumen`, `estado` existe/mejorar/nueva, `captura`, `porQue`), `articulos` (`ctrMax`, `ctrEsperado`; `items`: `titulo`, `busqueda`, `volumen`, `dificultad`, `angulo`, `herramienta`, `semana`, `iaArriba`, `formato` articulo/video, `clicsMax`, `clicsEsperados`; the dashboard adds the totals) and `objetivo` (`titulo`, `items`, `estado` borrador/aprobado). Unknown fields are dropped. Answers `{ id, url }`. `GET /api/v1/seo/reportes` lists them; `GET /api/v1/seo/reportes/:id` reads one. | free |
| `POST /api/v1/seo/recoger` | Collects now whatever DataForSEO finished in its queue (the daily cron and every `serp`/`volumen` call also do it). | free |

**Standard queue, never live** (Gabriel, 2026-11-28: "nunca necesito inmediato"). Every paid call is
posted to DataForSEO's standard queue (SERP $0.0006 vs $0.002 live) and collected later: it usually
takes 5 to 45 minutes. Agents ask, get 202, and ask again later; the second ask is free.

**The key.** The admin sets it in the dashboard → Ajustes → DataForSEO (saved encrypted with
`SESSION_SECRET`, never shown again), or as `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD` **Secrets in
Runtime** on Cloudflare, which win if present. Plain-text (Variable) values get wiped on every
deploy from Git: use Secret. The monthly cap (USD, default 20) is set in Ajustes or with
`DATAFORSEO_MONTHLY_BUDGET`; past it, paid calls answer 429. Without a key they answer 503 and the
free parts keep working. A client can bring their own key (Clientes → their card): what's spent
with it is charged to their DataForSEO account and doesn't count in the admin's cap.

**What a client pays** for a paid run: DataForSEO cost × 5 with the admin's key, × 4 with their own
key (they already paid the ×1), $0 if the client is marked "incluido". Both multipliers are in
Ajustes. Credits are in USD, loaded by hand in Clientes for now.

### The plan's articles: nothing goes live without approval

Each article of a `plan` report has a state: `por_escribir` → `borrador` (the agent wrote it) →
`aprobado` (Gabriel, in **Por aprobar**) → `publicado`; Gabriel can also send it back as `cambios` (with a
comment) or mark it `descartado`. **The draft lives in Minilytics** (`contenido`, the whole post in
Markdown with its frontmatter), so Gabriel reads and comments it in the dashboard and the agent takes it
from here whenever it runs. The agent can never approve, and can only mark `publicado` what was approved
(409 otherwise). Gabriel can mark one `publicado` when he uploaded it by hand.

| Call | What it does |
|---|---|
| `GET /api/v1/seo/plan` | The site's latest plan: `{ reporte_id, titulo, fecha, siguiente, articulos }`. `siguiente.accion` says what to do: `publicar` (an approved one, with its `contenido` and `comentarios`), `corregir` (Gabriel asked for changes: read `comentarios`, fix `contenido`) or `escribir` (the next one, videos skipped). `null` when there is nothing to do. `publica_sin_aprobar`: on this site a draft goes live on its date even if nobody approved it. `por_actualizar` (`[{ reporte_id, n, url }]`, any plan): published articles a person fixed afterwards; take the fix to the site and mark them `publicado` again. |
| `GET /api/v1/seo/reportes/:id/articulos` | The plan's articles with `estado`, `url`, `tiene_contenido` (no text). |
| `GET /api/v1/seo/reportes/:id/articulos/:n` | One article with `contenido` and `comentarios` (oldest first). |
| `POST /api/v1/seo/reportes/:id/articulos/:n` `{"estado":"borrador","contenido":"---\ntitle: …\n---\n\nTexto…"}` | Leaves the draft for approval (also after `cambios`). A new `contenido` replaces the old one; changing only `estado` keeps it. Header `x-quien` names the agent. |
| `POST /api/v1/seo/reportes/:id/articulos/:n` with `"distribucion": { "piezas": [{ "tipo": "li"|"tip"|"pregunta", "texto": "…" }], "newsletter": { "asunto", "asuntoB", "tituloLargo", "preheader", "bloquePrincipal", "behindTheBuild", "estaSemana", "trabajaConmigo", "ctaTexto" } }` | The social pieces and the newsletter draft that go out with the post (same shape `scripts/distribuir-seo.mjs` reads). Send them with the draft. Gabriel can correct the text and the pieces in **Por aprobar** without moving the state; when he does, a comment says so: publish his version, never your copy. |
| `POST /api/v1/seo/reportes/:id/articulos/:n` `{"estado":"publicado","url":"https://…"}` | Only if it is `aprobado` (409 otherwise). On a site with `publica_sin_aprobar` a `borrador` goes too, with `"correccion":"what was checked and fixed"` (required; saved as a comment), and it stays under **Por aprobar** as published without review. Send `"leido": <actualizado>` of the version you published: if a person changed it meanwhile, it comes back in `por_actualizar`. |
| `PUT /api/v1/seo/reportes/:id/articulos/:n/imagenes/<archivo>.webp` (body: the image bytes, up to 900 KB) | Saves one image of the draft (cover, diagrams, social images) under the file name it will have on the site, so Gabriel sees it in Por aprobar. `GET` the same path downloads it to publish. `leerArticulo` lists them in `imagenes`. |
| `POST /api/v1/seo/reportes/:id/articulos/:n/comentarios` `{"texto":"…"}` | The agent answers in the thread (what it changed, a question). |
| `POST /api/v1/seo/reportes/:id/articulos/:n` with `"afirmaciones": [{ "texto", "fuente", "localizador", "tipo": "textual"\|"resumen", "nivel": "medido"\|"plataforma"\|"autorreporte"\|"proveedor"\|"producto"\|"inferencia", "revisado" }]` | The claim ledger, sent with the draft (replaces the previous one). `fuente` is a URL or `archivo:<ruta>` and needs a `localizador`; only `inferencia` goes without. A figure in the text that no claim backs, a `[TK: …]` or a `resumen` in quotation marks holds the draft. |
| `GET /api/v1/seo/calidad/prompt` | The reviewer's prompt for the cross-check with another model (`prompt`), the anti-injection sentence, the rubric axes and the minimum (6 of 8, no zero). |
| `POST /api/v1/seo/reportes/:id/articulos/:n/revision` `{"ronda":1,"escritor":"Claude Opus 5.5","revisor":"GPT-5","revision":"todo","resumen":"…","hallazgos":[{"gravedad":"alta","cita":"…","problema":"…","arreglo":"…","fuente":"…"}],"rubrica":{"tarea":2,"novedad":1,"fuentes":2,"producto":1}}` | Records one round of the cross-check. The reviewer must be another model; round 2 needs round 1, the same reviewer, the triage of every round-1 finding and `anteriores` (`arreglado`/`no_arreglado`/`rechazo_valido`/`rechazo_invalido`/`sigue_abierto`); there is no round 3. `{"triage":[{"cita":"…","triage":"aceptado"\|"rechazado"\|"abierto","fuente":"…"}]}` records the writer's triage (a rejection needs a source). `"reiniciar": true` starts over only after Gabriel or D100 asked for changes. `GET` of the article returns `calidad`: `retenido`, `razones`, `avisos`, the ledger, the rounds and the verdict. |

**Review from the Dream 100** (Gabriel, 2026-12-15: «aprueba quien revisa en D100»). Whoever reviews in
d100.gnb.mx (Publicaciones → Artículos) can approve a `borrador` or send it back as `cambios` with a
comment; their yes counts as Gabriel's and the agent publishes it on its next run. Since 2026-12-16 they can also
fix the text and the social pieces of a `borrador`, or of an `aprobado` not yet published, (Gabriel: «tener todo en este flujo por
revisar listos para publicar»). They can't publish, discard or change the links. Auth: `Authorization: Bearer <REVISOR_TOKEN>` (Worker secret, 32+ characters) and the
site in `x-sitio` (id or domain). Without the secret every call gets 503.

| Call | What it does |
|---|---|
| `GET /api/v1/revision/por-aprobar` | Same list as **Por aprobar**: `borrador`, `cambios` and `aprobado` articles of every plan, with `reporte_id` and `n`. |
| `GET /api/v1/revision/articulos/:rid/:n` | One article with `contenido`, `distribucion`, `imagenes` and `comentarios`. |
| `GET /api/v1/revision/articulos/:rid/:n/imagenes/:nombre` | One image of the draft. |
| `POST /api/v1/revision/articulos/:rid/:n` `{"accion":"aprobar"\|"cambios","comentario":"…","quien":"Ana"}` | Approves, or sends back (`comentario` required). Only from `borrador` (409 otherwise). A draft whose `calidad.retenido` is true can't be approved here (409 with the reasons): send it back; Gabriel can still approve it in Minilytics. The comment is saved first, signed with `quien`. |
| `PUT /api/v1/revision/articulos/:rid/:n` `{"contenido":"…","distribucion":{…},"quien":"Ana"}` | Fixes the draft's Markdown and/or its pieces and newsletter (send either or both; `distribucion` replaces the whole object). Only while `borrador` or `aprobado` (409 otherwise); the state doesn't move. Leaves «Ana editó … Usa esta versión.» in the thread so the agent publishes that version. |

`GET /api/v1/seo/reporte-todos?dias=7` returns the weekly SEO summary of **every** site (clicks and
impressions vs the previous week, searches that rose and fell, DR, positions, client if any) for the
Monday report. Only the key of one of the admin's own sites can read it; a client site's key gets 403.

### SEO with control: what to touch, what changed, did it work (GRO-1093)

All free (Search Console only). They work for any site whose Search Console property has the service
account as a user; if it doesn't, they answer **409** saying so. Ideas from
[iannuttall/seo](https://github.com/iannuttall/seo) (Apache-2.0).

| Endpoint | Returns |
|---|---|
| `GET /api/v1/seo/oportunidades?dias=28&limite=20&min=30&marca=acme,acme labs` | The last `dias` (ending 3 days ago) against the same span before, as query × page. `curva`: the site's own CTR by position band (1-3, 4-6, 7-10, 11-20, 21+; a generic number where the band has under 300 impressions). `casiPrimera` (average position 4–20), `ctrBajo` (page one but under half the site's CTR at that position), `seApagan` (pages that lost 30% of clicks or 40% of impressions), `canibalizacion` (2+ pages with 10%+ of a search's impressions) and `acciones` (all of them; `nivel` first when the site has its buyer set, then `clicsExtra`: extra clicks over the same `dias`, an estimate from the site's own curve). Brand searches (the domain name plus `marca`) are left out. Dismissed ones never come back. |
| `POST /api/v1/seo/oportunidades/descartar` `{"tipo":"ctr_bajo","clave":"…","nota":"why"}` | Dismisses an opportunity for the site, with its reason. `GET …/oportunidades/descartes` lists them. |
| `GET\|PUT /api/v1/seo/comprador` `{"venta":["/diagnostico/"],"temas":["automatiz*","cuanto cuesta"],"fuera":["airtable"]}` | Who buys on this site. Each opportunity gets a `nivel`: 3 the page is in `venta`, 0 the search or path has a word of `fuera`, 2 it has one of `temas`, 1 the rest. Whole words, accents ignored, `*` for any ending. Opportunities, the next step, the weekly move and the month's plan go by `nivel` and then clicks; buyer searches need 10 impressions instead of 30, and level 0 never becomes a job. Not set (or empty lists): by clicks only. PUT replaces everything. |
| `POST /api/v1/seo/cambios` `{"url":"/blog/x/","que":"new title","dia":"2026-11-30","busqueda":"…","tipo":"ctr_bajo"}` | Records an SEO change on a page (`dia` defaults to today). Answers `seMideEl`: 28 days later + 3 for Search Console. |
| `GET /api/v1/seo/cambios` | Every change, newest first. The ones that are ready get measured on the call (28 days before vs 28 after, by clicks: 2 or more and at least 20% is `subio` or `bajo`; otherwise `igual`, or `poco_trafico` when both windows add up to under 10 clicks and nothing can be said). Older measurements are judged with the same rule. `actualizaciones`: Google's ranking updates that overlap the measured days, so the result may be Google's and not the change's. `atoradas`: pages whose last two judged changes did not go up (`poco_trafico` doesn't count); try something else there. |
| `GET /api/v1/seo/comparar?fecha=2026-05-21&dias=14` | The `dias` before vs after `fecha` (default: the latest core update), whether that change is outside the site's normal movement (5th–95th percentile of the same comparison through its history), and Google's ranking updates in the window. Timing, never the cause. |
| `GET /api/v1/seo/indexacion` | The latest Google URL Inspection of each checked URL, labelled `arreglar`, `revisar`, `esperado` or `indexada`, with the label before it and `nuevo` when it got worse. A daily cron checks one site per day (the one tried longest ago; pages changed in 60 days first, then its top 40 pages by clicks; 8 per run to stay under the free plan's subrequests). `POST …/indexacion/revisar?limite=20` checks now. |

### Timón: the next step (INT-2310)

One call tells an agent (or the dashboard) the single step that is due for the site and up to 5 jobs,
each with who does it: `timon` (the agent does it and asks for approval) or `persona` (someone on the
owner's team). Free: it reads Search Console (12 h cache) and the database, never DataForSEO.

| Method | Path | What |
|---|---|---|
| GET | `/api/v1/seo/siguiente` | `{paso, titulo, porque, trabajos[], luego}`. Steps in order: `contexto` (none or older than 90 days), `desbloquear` (URL Inspection says «arreglar»), `mejorar` (Search Console opportunities), `crear` (plan articles to approve or publish, or make the plan). Jobs on a page changed in the last 28 days go last, with a `nota`. |
| GET | `/api/v1/seo/contexto` | The current business context (`?versiones=1` lists the earlier ones). |
| PUT | `/api/v1/seo/contexto` | `{texto}`: what the site sells, to whom, conversion pages, competitors and goals. Every save is a new version. |

The loop: call `siguiente`, do the `timon` jobs (asking before anything goes live), ask the person for
theirs, record each change with `POST /api/v1/seo/cambios`, and call `siguiente` again.

### Redirects 301: the old URL counts inside the new one

Search Console measures `/old/` and `/new/` as two pages. With the 301 saved here, the old URL adds up inside the page its chain ends on (`/a/` → `/b/` → `/c/` counts in `/c/`), once: every Search Console row goes to one destination, so the site total doesn't change. Applies to the dashboard's Pages tab, `searchConsole.paginas` of `/seo/resumen` (each page brings `hijos`: `{key, dia, via[], clicks, impressions, position, prevClicks, prevImpressions}` and `propia`, the URL alone; `?agrupar=0` gives the raw rows) and `/seo/oportunidades` (an old and a new URL are not cannibalization, and the old one fading is not «se apaga»).

| Method | Path | What |
| --- | --- | --- |
| GET | `/api/v1/seo/redirects` | `{total, redirects:[{desde, hacia, dia, fuente, destino, cadena}]}`. `destino` is where the chain ends; `cadena` lists it when there's more than one hop. |
| POST | `/api/v1/seo/redirects` | `{redirects:[{desde, hacia, dia?}], dia?, fuente?}` or `{archivo: "<text of a _redirects file>", dia?, fuente?}`. Only 301/308 without wildcards; a redirect that would close a cycle is refused. Same `desde` again updates it. `dia` defaults to today. |
| DELETE | `/api/v1/seo/redirects?desde=/old/` | Removes one. |

`scripts/redirects-desde-git.mjs` builds the list from a site repo's `_redirects` with the date each old URL first appeared as a 301 on the main branch, and `--enviar` loads it. Seeds in `scripts/semillas/`.

### Flujos: weekly report, monthly plan and calendar (INT-2284)

Ready-made SEO jobs, free (the site's own Search Console and Minilytics). Three of them build a report and
save it to SEO → Reportes; the other four are lists the agent works on (copy the prompt from the Flujos page).
Nothing runs inside the Worker on a schedule: **n8n** runs them with the agents key (`mla_` + `x-sitio`).

| Endpoint | Returns |
|---|---|
| `GET /api/v1/agentes/sitios` (agents key, no `x-sitio`) | Every site (`id`, `nombre`, `dominio`, `cliente`, `seo`), so n8n can loop them one call each. `seo` is `apagado` (the site's SEO switch is off, own sites too), `propio`, `activo` (a client who pays with credits) or `incluido` (INT-2288): n8n skips `apagado` before calling a flujo that costs. |
| `GET /api/v1/flujos` | The catalog for the site: each flujo with `cadencia` (`semana`/`mes`/`cuando`), its steps and cost, `cuenta` (how much work is pending; `null` without Search Console), `clicsPosibles`, a `muestra` of 5 and the `ultimo` report. `siguiente`: the one to do next. `searchConsole`: why there are no counts, when there aren't. |
| `POST /api/v1/flujos/reporte_semanal/correr` | One per period: if this week's (or month's) report already exists, answers it with `yaExistia: true` instead of building another; delete it to redo it. Builds and saves the weekly report: the last full Monday–Sunday Search Console has (it lags ~3 days) against the week before, plus Minilytics visits and revenue, pages that won and lost clicks, changes whose 28-day measurement came in the last 7 days, and one move. Without Search Console it still saves visits and says what's missing. Answers `{id, tipo, titulo, resumen, url}`. |
| `POST /api/v1/flujos/plan_mes/correr` | The month's plan: up to 8 moves from the opportunities (3 close-to-top, 2 low CTR, 2 decaying, 1 cannibalization, filled with the best leftovers), skipping pages with a change still being measured. **400** without Search Console. |
| `POST /api/v1/flujos/calendario_mes/correr` | The month from today in days: the weekly report every Wednesday, two moves a week (Tuesday and Thursday), articles of the latest SEO plan on the Friday of their week and the day each change gets measured. Uses the month's saved plan, or a fresh one. |
| `POST /api/v1/flujos/salud_mes/correr` | Site health (INT-2287, ideas from OpenSEO). Crawls up to 20 pages of the sitemap (or the home page's links) for free and runs 27 checks on them (ideas from conqueror-seo's audit list, rewritten): broken, blocked or erroring pages, redirects, redirect chains and loops, internal links to broken pages, noindex (meta or `X-Robots-Tag`), canonical conflicts (several canonicals, HTML vs `Link` header, pointing to a non-200 or noindex page) and canonicals to another page, duplicate content, titles and descriptions (missing, repeated, too long or short), H1 and heading-level jumps, thin content (<200 words), pages with no links, images without alt and slow server response (>1.5 s). Redirect hops and the internal links it didn't crawl share a cap of 15 extra requests. Orphan and deep pages are not checked: they need a full crawl. Measures 3 key pages on a phone with Lighthouse and reads the backlinks summary (DataForSEO, at most ~$0.08 per run, under the month's cap); backlinks are compared with last month's run. A client's site is prepaid (INT-2288): the maximum leaves their credits before any call and what wasn't used comes back (everything, if the run fails). Refused before spending when the site's SEO is off or the credits don't cover the maximum. The report never shows the DataForSEO cost. |
| `POST /api/v1/flujos/competencia_mes/correr` | Competition (INT-2287, idea from OpenSEO). DataForSEO Labs, Google Mexico in Spanish: the 3 closest organic competitors (platforms like YouTube, social networks and marketplaces left out) and up to 200 searches per domain, by volume. Lists the gaps (a competitor in the top 10, the site outside the top 20, shared ones first), 3 easy ones to start with (difficulty under 30) and where the site already wins. At most ~$0.16 per run, under the month's cap; prepaid like `salud_mes`. The report never shows the cost. |

n8n schedule (Mexico City time): Wednesdays 7:00 `reporte_semanal` (Search Console needs ~3 days to close the week) for every site; the 1st of the month 7:30 `plan_mes`, then `calendario_mes`; the 2nd at 7:00 `salud_mes`, then `competencia_mes`.

---

## Marketing brain (`/api/v1/cerebro`, GRO-1447)

Every site is born with its marketing brain, empty: on day 0 its first step is the goal. It is the same method as
the free «cerebro de marketing» folder and Gabriel's own brain in gnb-meta, with the **same judge**: `src/worker/lib/juez.ts`
is `juez.py` (version 1.0) in TypeScript, and `test/juez.test.ts` demands the same words and numbers on 40 cases that
`juez.py` generated (`python3 scripts/cerebro/paridad.py` regenerates them; `scripts/cerebro/juez.py` is the copy).

Five drawers:

| Drawer | Where |
|---|---|
| What is true | The business meta of Timón (`seo_contexto`, `/api/v1/seo/contexto`). Not repeated here. |
| The goal | `cerebro_metas`: a number and a date. Only the owner sets it, so every save carries who approved it. |
| The memory | `cerebro_pruebas` (the notebook: written **before** something goes out, never rewritten), `cerebro_ideas`, and «lo aprendido» (`cerebro_textos`). |
| The judge | `lib/juez.ts`. Code, not AI. A day that is missing is a day not known: never a zero. |
| The numbers | Counted by Minilytics itself: `visitantes` (unique people per day, without likely bots) and `meta:<goal name>` (goals per day). From outside (meetings booked, new contacts…): `cerebro_numeros`, one row per day. |

Same keys as the rest of `/api/v1`: the site key, or the agents key plus `x-sitio`. Each key sees and writes only its site.

| Method | Path | What |
|---|---|---|
| GET | `/api/v1/cerebro` | **Start here.** `{siguiente: {paso, quien, que}, metas, pruebas_en_curso, ideas_abiertas, aprendido, ultima_semana, numeros, veredictos, cuantas}`. Steps in order: `verdad` (no business meta), `meta` (no goal: the owner decides), `numeros` (the goal's number has no data), `prueba` (no test running), `semana` (no page for this Monday), `trabajar`. `?hoy=` to look as of another day. |
| PUT | `/api/v1/cerebro/metas` | `{metas: [{meta, numero, cuenta?, inicio?, objetivo, fecha}], aprobada_por}`. Replaces the goals (1 to 5). Without `aprobada_por`, 400. |
| POST | `/api/v1/cerebro/pruebas` | `{que, por_que?, numero, espera: sube\|baja, dias, fecha, meta?, quien?, id?}`. 409 if the id exists. |
| POST | `/api/v1/cerebro/ideas` | `{idea, trabajo?, por_que?, meta?, quien?}`; with `id` + `estado` (nueva, aprobada, probada, descartada) it changes an idea's state. |
| PUT | `/api/v1/cerebro/aprendido` | `{texto}` (markdown). |
| GET/PUT | `/api/v1/cerebro/semanas/:lunes` | The Monday page (`{texto}`); the date must be a Monday. |
| POST | `/api/v1/cerebro/numeros` | `{filas: [{fecha, numero, valor, fuente?}], corregir?}`. A day with another value is refused (409) unless `corregir: true`; an empty value is refused (never a zero for an unknown day); `visitantes` and `meta:*` are refused (Minilytics counts them). |
| GET | `/api/v1/cerebro/juez` | The verdicts (`metas`, `pruebas`, `cortadas`, `texto` = the same `veredictos.md` the Python judge writes). `?hoy=`, `?picos=1`. |
| GET | `/api/v1/cerebro/exportar` | The whole brain as the installable JSON. |
| PUT | `/api/v1/cerebro/importar` | Installs that JSON: goals, tests, ideas and «lo aprendido» it brings are replaced; weekly pages and numbers are added or corrected day by day; what it doesn't bring is left alone; everything is validated before anything is written. Installing the same JSON twice changes nothing. |

**Installable JSON** (`docs/cerebro/plantilla.json` is the onboarding template):
`{cerebro: 1, aprobada_por, verdad?, metas[], pruebas[], ideas[], aprendido?, semanas[{fecha, texto}], numeros[{fecha, numero, valor, fuente}]}`.
`POST /api/sites` accepts it as `cerebro` to install it on the day of the alta (`cerebro_error` in the answer if it was refused; the site is created anyway).

**Gabriel's brain** lives in gnb-meta (`operacion/areas/growth/cerebro/`) and that is the source: it is copied here every day
and on every change (n8n «Cerebro de marketing · gnb-meta → Minilytics»), one way. Clients' brains are written here directly.

**MCP.** Ten tools that call these routes inside with the same key: `cerebro_next` (start here), `cerebro_set_goal`,
`cerebro_log_test`, `cerebro_add_idea`, `cerebro_verdict`, `cerebro_save_learned`, `cerebro_week`, `cerebro_save_week`,
`cerebro_add_numbers`, `cerebro_export`. None spends, publishes or deletes. Client rule in the descriptions: reports in the
client's language, without technical words, never naming the measuring tool; changes on a recurring client's site are approved first.

The dashboard shows it in **Cerebro** (`/site/<id>/cerebro`, `GET /api/sites/:id/cerebro`), to the admin and to the client who owns the site.

## AI visibility (`/api/v1/ia`, GRO-1166)

Whether ChatGPT, Claude, Gemini and Perplexity name the site when a buyer asks. Same data as the dashboard's
«Visibilidad en IA» page. Site key, or the master key plus `x-sitio`.

| Method | Path | What |
|---|---|---|
| GET | `/api/v1/ia` | Saved questions with their `etiqueta` (`ganando`, `oportunidad`, `falta`, `sin_revisar`), the latest answer of each assistant (`nombrado`, `citado`, `menciona` = the text names you, `lugar` in its list, `frase` about you, cited domains) and `resumen` (adds `mencionado`, `etiquetas`, `paginasCitadas`, `perdidas`). Google's redirect domains are replaced by the real one. Free. |
| GET | `/api/v1/ia/respuesta?pregunta=&motor=` | Full text and sources of one answer. Free. |
| GET | `/api/v1/ia/citadas` | The external pages cited in the latest answer of each question and assistant: `tipo`, `preguntas`, `motores`, `sinTi` (answers that cite it and don't name you), `menciona` (`si`/`no`/`no_se`/`null` not checked), `enlaza` and `estado` (`contactada`, `ganada`, `descartada`). Pages where an editor can add you go first. Free. |
| POST | `/api/v1/ia/citadas/revisar` `{"url"?}` | Reads up to 8 of those pages (contacted first, then never read; again after 7 days) and saves whether they name or link to you. A contacted page that now names you becomes `ganada`. `faltan`: how many are left. Free. |
| PUT | `/api/v1/ia/citadas` `{"url","estado","nota"?}` | Follow-up of one page. `estado: null` clears it. It never writes to anybody. |
| PUT | `/api/v1/ia/preguntas` `{"texto": "one per line"}` | Replaces the list: a question that is left out is deleted **with its history**. The MCP's `ai_add_questions` only adds. Max 50. |
| POST | `/api/v1/ia/revisar` `{"pregunta": id, "motor": "chat_gpt"\|"claude"\|"gemini"\|"perplexity"}` | Asks one assistant one question. **Spends** the site's prepaid credits (estimate $0.02, cap $0.10 per answer). Asks from Mexico for MXN or Mexican-timezone sites, from the US for the rest. |
| PUT | `/api/sites/:id/ia/semanal` `{"topeUsd": 2}` (admin) | Turns on the Monday run for the site with that weekly cap (max 50); `null` or `0` turns it off. Off by default: nothing is spent until an admin sets it. |

In the MCP: `ai_visibility`, `ai_answer`, `ai_traffic`, `ai_add_questions`, `ai_quote` (free estimate),
`ai_check` (refused without `confirm: true`) and `report_save`. The method is the `timon_visibilidad` prompt.

## 404 guardian (`/api/v1/guardian404/*`, GRO-1099)

The site's 404 page sends the goal `404` (`minilytics('goal', '404', { referer, redirigida_a })`; the path is the event's own `path`, and short props keep the JSON readable). Every hit is counted;
only a path that crosses the threshold becomes a question. Same auth as SEO: the site key, or the agents key plus `x-sitio`.

| Call | What it does |
|---|---|
| `GET /api/v1/guardian404/lista?dias=30` | Every 404 path in the last `dias`: `visitas`, `personas` (distinct visitors), `externas` (people who came from another site), top `referers`, and its `situacion`: `contando` (under the threshold), `ruido` (bots and scanners, never asked), `avisar`, `avisada`, `ignorar`, `atendida` or `patron` (covered by an accepted pattern). Also in the dashboard under «Páginas 404». |
| `POST /api/v1/guardian404/barrido` | What to ask today: at most 10 `avisos` (`clave`, `tipo` ruta/patron, `personas`, `externas`, `referers`, `rutas`, `issue`, `titulo`, `url`), proposed patterns first. Marks them as asked, so a second run returns nothing new (two runs in the same minute don't both get it). An asked path comes back (with its `issue`, to comment) only if its people double, or after 20 h if n8n never linked its issue. |
| `POST /api/v1/guardian404/issue` `{"clave":"/x","issue":"GRO-123"}` | The Linear issue n8n opened for that key. |
| `POST /api/v1/guardian404/decisiones` `{"decisiones":[{"issue":"GRO-123","estadoLinear":"canceled"}]}` (or `clave` instead of `issue`) | Linear's state becomes the rule. Path: canceled/duplicate = let it pass (never asked again, still counted); started/completed = someone creates or redirects it. Pattern: canceled = rejected (never proposed again); started/completed = accepted (covers new paths). Triage, backlog and todo = no decision yet. |
| `GET\|PUT /api/v1/guardian404/umbral` `{"personas":10,"externas":3,"dias":7}` | The threshold (those are the defaults). |

A pattern is proposed once when 3 paths that were let pass share an extension (`ext:.html`) or a first segment (`pre:/eventos`).

## Agents (`/api/v1/agentes/*`)

The same monthly work (SEO plan, backlinks…) for every site. **Nothing runs by itself:** each month
a job is proposed per site and active agent («propuesto»), Gabriel approves or discards it in
**Agentes** (dashboard, `/agentes`), and the worker only takes «aprobado» jobs.

One **agents key** (`mla_…`, generated once in Agentes; only its hash is stored) works for every
site: send `Authorization: Bearer mla_…` plus `x-sitio: <site id>` and every `/api/v1/seo/*`,
`/api/v1/read/*` and `/api/v1/summary` route acts on that site (on a client's site, research charges
the client's credits as usual).

| Endpoint (agents key) | What it does |
|---|---|
| `POST /api/v1/agentes/proponer` | Creates this month's jobs, «propuesto», one per site × active agent (once per month). Approves nothing. For the monthly n8n flow. |
| `GET /api/v1/agentes/trabajos?estado=aprobado` | The jobs the worker may run: site, agent, skill, cap (`costo_estimado`). |
| `GET /api/v1/agentes/sitios/:id` | The site's file (ideal client, offer, topics, competitors) and its agents with their caps. |
| Price | Each agent on each site has a monthly price for the client (default **10 USD**, editable in Agentes; 0 on own sites or when the client has SEO «incluido»). Approving a client's job checks their credits cover it; when the job ends «listo», the price is taken from their credits once. Research done with the agents key doesn't charge the client per run on top. |
| `POST /api/v1/agentes/trabajos/:id` `{"estado":"corriendo"}` then `{"estado":"listo","costo_real":0.25,"costo_agente":1.4,"reporte_id":"…","nota":"…"}` | Progress: aprobado → corriendo → listo \| error. `costo_real` is the DataForSEO spend of the run, `costo_agente` what the agent's run cost. They feed «Lo que cuesta cada sitio». |
