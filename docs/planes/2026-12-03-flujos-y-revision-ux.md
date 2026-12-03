---
fecha: 2026-12-03
issue: INT-2284
estado: en revisión (PR)
---

# Flujos de análisis y revisión de UX/UI

## Qué entró en este PR

**Flujos** (`/site/:id/flujos`), con la idea de los «Workflows» de ContextBolt SEO: trabajos de SEO ya
escritos, agrupados por cada cuánto corren, que dicen qué hacen, qué cuestan y sobre qué datos del
propio sitio van a trabajar antes de correr.

| Flujo | Cada cuánto | Lo hace | Deja |
|---|---|---|---|
| Reporte semanal | miércoles (n8n) | el servidor | reporte «Semanal» en Reportes |
| Plan del mes | día 1 (n8n) | el servidor | reporte «Plan del mes»: 8 jugadas |
| Calendario del mes | día 1 (n8n) | el servidor | reporte «Calendario» en cuadrícula |
| Empujar páginas casi en primera | cuando haga falta | el agente (prompt) | cambios registrados para medir a 28 días |
| Arreglar títulos sin clics | cuando haga falta | el agente | ídem |
| Rescatar páginas que se apagan | cuando haga falta | el agente | ídem |
| Juntar páginas que compiten | cuando haga falta | el agente | ídem |

Lo que ContextBolt cobra en créditos aquí es gratis: todo sale de Search Console (lo que ya armó
GRO-1093: oportunidades y cambios medidos a 28 días) y de Minilytics. Los flujos que gastarían
DataForSEO («qué escribo después», «¿vale la pena esta búsqueda?», competidores, IA) no entraron:
ya viven en la skill `estrategia-seo` y en Visibilidad en IA.

Mejoras rápidas de UX que también entraron:

1. Menú: entra «Flujos»; «Reportes SEO» pasa a «Reportes».
2. Reportes y Atribución: fuera el botón «← Dashboard» y el nombre del sitio repetidos (el menú de
   arriba ya los tiene).
3. Reportes vacío: lleva a Flujos en vez de nombrar una skill que el cliente no conoce.
4. Ajustes: título e índice fijo con ligas a cada sección (la página mide ~5,700 px).
5. Changelog vacío: el cliente ya no ve `POST /api/v1/events`; el admin sí, en gris.
6. Domain Rating: una frase («No se pudo leer…») en vez del error crudo de Ahrefs en rojo.

## Lo que propongo después (no entró)

Ordenado por lo que más ahorra a quien usa Minilytics cada semana.

1. **Idioma.** La app decide el idioma por el navegador, y hay textos fijos que no pasan por i18n:
   el login dice «Welcome back / Password» con «Correo (si te dieron acceso de cliente)» en medio, y
   en inglés la mitad del menú está en español. Propuesta: español por omisión en esta instancia y
   pasar los textos fijos (menú, Flujos, Reportes, Atribución) por `t()`.
2. **Menú agrupado.** Son 10 botones en una barra (7 del sitio + 3 generales); en el celular se
   desliza de lado y «Ajustes» queda fuera de la vista. Propuesta: Resumen · SEO ▾ (Flujos,
   Reportes, Visibilidad en IA, Páginas 404) · Atribución · Ajustes, con «Por aprobar» como aviso
   con número junto al selector de sitio.
3. **Resumen más corto.** Mide ~4,000 px. El bloque de bots vacío ocupa ~600 px con «No matching
   requests»; la tarjeta de Google Search le muestra al cliente los pasos para crear una cuenta de
   servicio. Propuesta: ocultar paneles vacíos (con una línea que diga que no hay datos) y mostrar
   los pasos de configuración solo al admin.
4. **Ajustes que se pliegan solos.** Los pasos ya hechos (script instalado, webhook de Dodo o
   Stripe con secreto guardado, Search Console conectado) se muestran plegados con un ✓; los
   pendientes, abiertos arriba.
5. **Flujos, segunda vuelta.** Desde la tarjeta: descartar una oportunidad con su razón y registrar
   el cambio hecho sin pasar por el agente (hoy solo por API). Y «Correr ahora» para todos los sitios
   desde /agentes.
6. **Sitios.** «+ Add website» queda solo en una franja vacía arriba; subirlo junto a «Your
   websites» ahorra 80 px y deja los KPIs arriba del pliegue.

## Horarios (n8n, con la credencial «SEO BOT»)

Sin crons nuevos en el Worker. Dos flujos en n8n, que recorren `GET /api/v1/agentes/sitios` y hacen
una llamada por sitio (cada una se queda bajo los 50 subrequests del plan gratis):

- Miércoles 7:00 (CDMX): `POST /api/v1/flujos/reporte_semanal/correr` (Search Console tarda ~3 días en cerrar la semana; un lunes todavía daría la de antes).
- Día 1, 7:30: `POST /api/v1/flujos/plan_mes/correr` y luego `calendario_mes`.

Se arman después del deploy (`npm run deploy` desde la PC de Gabriel), porque antes el endpoint no
existe en producción.
