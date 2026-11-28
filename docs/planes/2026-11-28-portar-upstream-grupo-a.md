---
titulo: Portar mejoras del upstream a minilytics (Grupo A)
fecha: 2026-11-28
proyecto: minilytics (fork GNB)
estado: completado (falta MCP, en otra sesión)
tipo: integración / mantenimiento
tags: [upstream, fork, migraciones, i18n, globo, seguridad, moneda]
---

## Objetivo

Traer al fork GNB (`gneuman/minilytics`) las mejoras netas que acumuló el
original (`surendrapandar/minilytics`, +23 commits), **sin perder** nada del
trabajo GRO-1084 ni la capa GNB (Dodo/Stripe, i18n es/en, MXN, rebrand, clientes,
SEO, agentes, portafolio).

## Medir / Analizar / Actuar (MAA)

- **Medir:** features del upstream integradas y verdes (typecheck + tests + build)
  sin romper los 101 tests del fork. Sensor de uso real del globo: visitas con
  `sessions.lat/lon` pobladas (mide 0 hasta que llegue tráfico con geo).
- **Analizar:** base = fork antes del port (101 tests). Tras el port: 111 tests.
- **Actuar:** 5 features portadas, 2 migraciones de datos, 10 tests nuevos.

## Lo que se hizo

Rama `port/upstream-grupo-a` (respaldo `backup-main-pre-merge`). Un merge directo
daba 82 conflictos y dejaba migraciones inconsistentes; se portó por lotes
temáticos, cada uno verificado.

**Portado (verde):**
1. **Seguridad** (`3243342`): headers de seguridad en Worker y `_headers`, carrera
   en bloqueo de login arreglada (conteo atómico), borrado de sitio incluye
   `payment_claims`, alcance de Stripe por sitio (una cuenta, varios sitios). +4 tests.
2. **UX** (`121ce55`, `93ac684`, `a89ce37`): recordar periodo/filtros/pestañas por
   sitio (`prefs.ts`), granularidad limitada por periodo, selectores de zona
   horaria/moneda (`SiteFields.tsx`, con MXN y CDMX). +2 tests.
3. **No contar al dueño** (`c5f0774`): tabla `owner_devices` (migración **0020**),
   adaptada al modelo admin/cliente del fork (llave `''`, no `owner_id` hosted).
4. **Conversión de moneda** (`6e90d00`): `fx.ts` convierte pagos extranjeros a la
   moneda del sitio (BCE/frankfurter + respaldo), columnas `original_*` y tabla
   `fx_rates` (migración **0022**). `currencyDecimals` centralizado en
   `src/shared/currency.ts`. Complementa (no duplica) la conversión Dodo por
   `settlement_currency` del fork. +4 tests.
5. **Globo en vivo** (`5842c4f`): MapLibre + OpenFreeMap, feed en tiempo real,
   nombres de animal estables (`names.ts`), sonidos, endpoint `/realtime`,
   `sessions.lat/lon` (migración **0019**). Chunk lazy: bundle principal intacto.
6. **robots.txt**: del commit SEO (`adfa9cc`) solo esto; invertido para **prohibir**
   indexar (es dashboard privado, no el sitio público del upstream).

**Descartado por redundante (el fork ya lo supera):**
- Avatares ilustrados (`6b86fc3`): el fork ya tiene `Avatar`; el globo lo mejoró
  haciéndolo coincidir con el nombre de animal.
- Botón atrás (`1717d3f`): el fork ya tiene `MenuSuperior` fijo.
- Sparklines all-sites (`15fa89c`): el fork tiene `/api/portfolio`, muy superior.
- SEO público (favicons, og-image, sitemap, Landing): branding minilytics, no
  aplica al dashboard interno GNB.

**Pendiente (otra sesión):**
- **Servidor MCP** (`da22a80`): 1513 líneas, depende del modelo hosted de auth
  (`users`, OAuth multi-usuario). Requiere reimplementar la capa de identidad
  sobre el modelo admin/cliente del fork. Cruza frontera de confianza.

## Archivos modificados (resumen)

- Worker: `index.ts`, `payments.ts`, `collect.ts`, `stats.ts`, `owner.ts` (nuevo),
  `fx.ts` (nuevo), `lib/time.ts`.
- Compartido: `src/shared/currency.ts` (nuevo), `src/shared/names.ts` (nuevo).
- Dashboard: `Dashboard.tsx`, `Settings.tsx`, `Sites.tsx`, `Toolbar.tsx`,
  `OverviewCard.tsx`, `GoalsPanel.tsx`, `Panel.tsx`, `VisitorModal.tsx`,
  `LiveView.tsx` (nuevo), `SiteFields.tsx` (nuevo), `lib/prefs.ts` (nuevo),
  `lib/sounds.ts` (nuevo), `lib/useQueryState.ts`, `lib/format.ts`, `lib/i18n.tsx`.
- Migraciones: `0019_session_location.sql`, `0020_owner_devices.sql`,
  `0022_payment_fx.sql` (renumeradas desde la secuencia upstream).
- Tests: `stripe-ownership.test.ts`, `fx.test.ts` (nuevos), `core.test.ts` (+2).
- Config: `package.json` (+maplibre-gl), `vite.config.ts`, `public/_headers`,
  `public/robots.txt` (nuevo).

## Verificación

- `npm run typecheck`: limpio.
- `npm test`: 111 tests verdes (101 base + 10 nuevos).
- `npm run build`: OK; `LiveView` en chunk lazy (no infla el bundle principal).
- `npm run db:migrate:local`: 0019/0020/0022 aplicadas sin colisión.

### Pendiente de verificar en runtime (requiere deploy o `npm run dev`)
- Globo: abrir con tecla M / botón Live, ver avatares en el mapa y el feed.
- Conversión de moneda: un pago en EUR vía Dodo/Stripe debe guardarse en MXN con
  el original visible (`fmtPaidIn`), sin doble conversión con `settlement_currency`.
- No contar dueño: tras cargar el dashboard, las visitas propias no deben aparecer.

## Siguiente paso

PR de `port/upstream-grupo-a` → `main`, o merge directo. Luego sesión dedicada
para el servidor MCP.
