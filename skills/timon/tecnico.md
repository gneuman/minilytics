---
name: timon_tecnico
description: Parte 1 de Timón, la técnica. Que Google y los asistentes de IA puedan leer, indexar y entender cada página. Indexación, 404 y 301, canónicas, noindex, sitemap, robots, velocidad y datos estructurados. Úsala cuando seo_next diga "desbloquear" o con "por qué no aparece X" o "errores de Search Console".
---

# Timón, parte 1: técnica

Lo que nadie ve hasta que falla. Si Google no puede leer una página, no
importa qué tan buena sea. Esta parte no escribe contenido: lo destapa.

## Puerta

Para empezar se necesita `seo_indexing` y el paso `desbloquear` (o `ia`) de
`seo_next`, o una URL concreta que la persona trae. Si `seo_summary` trae
`no-property`, para: falta dar de alta la cuenta de servicio de Minilytics en
Search Console.

## 1. Lee el estado de cada URL

`seo_indexing` agrupa las URLs en cuatro etiquetas:

| Etiqueta | Qué significa | Qué haces |
|---|---|---|
| `arreglar` | Google no puede leerla o la está sacando | Va primero |
| `revisar` | Puede ser normal o un problema | Confirma con el código y el sitio |
| `esperado` | Fuera a propósito (un 301, un `noindex` puesto por nosotros) | Nada |
| `indexada` | Bien | Nada |

## 2. Arregla por causa, en este orden

| Causa | Arreglo |
|---|---|
| 404 de una página que tenía tráfico | 301 a la página que la sustituye. **A dónde va lo decide una persona**: propón el destino y detente |
| 404 sin sustituto | 410 o dejarla en 404, nunca un 301 a la home. No se bloquea en robots.txt |
| Cadena de redirecciones (A→B→C) | Que A vaya directo a C |
| Rastreada sin indexar | Casi siempre es la página, no el código: mándala a `timon_desarrollo` (contenido delgado, duplicado o sin enlaces) |
| Descubierta sin indexar | Le faltan enlaces internos o el sitio es lento al responder: enlázala desde su pilar |
| Canónica alternativa | Revisa que la canónica apunte a la URL que quieres que gane, con o sin diagonal y sin parámetros |
| Excluida por `noindex` | Si no la pusimos a propósito, quítala |
| Soft 404 | Página casi vacía o que dice "no encontrado" con código 200: dale contenido o devuelve 404 |
| La misma ruta dos veces (con y sin www, con y sin diagonal, con `?utm`) | Un 301 a la forma única. Suele arreglarse fuera del código (Cloudflare o Search Console): va como pendiente para la persona |

Hay una guía por cada error de Search Console en
https://analitica.gnb.mx/guias/.

## 3. Revisa lo que hace que la página se entienda

Una vez por página que toques:

- **Un solo H1**, encabezados en orden, `lang` del país (`es-MX`).
- **`<title>`** de 60 caracteres o menos y **descripción** de 120 a 160.
- **Canónica** a sí misma, salvo que otra página deba ganar.
- **Está en el sitemap** y robots.txt no la bloquea.
- **Datos estructurados** que digan la verdad: `Organization` o
  `LocalBusiness` con datos reales, `Person` del autor con `sameAs`,
  `Article` o `BlogPosting` con fecha de publicación y de actualización,
  `BreadcrumbList`, y `FAQPage` solo si las preguntas están visibles.
- **Velocidad:** imágenes en WebP con `width` y `height`, la del header de
  menos de 200 KB, fuentes con `display=swap`, nada de scripts que no se usan.
- **Para asistentes de IA:** el texto importante está en el HTML (no solo
  después de JavaScript) y existe `/llms.txt` si el sitio lo maneja.
- **Para compartir:** `og:title`, `og:description` y `og:image` de 1200×630.

## EEAT en la parte técnica

La confianza también es técnica: HTTPS, aviso de privacidad enlazado si hay
formulario, datos de contacto reales en el pie, fecha de actualización
verdadera (no la de hoy en todas las páginas) y el autor marcado en el schema.

## Cerrar

Un PR al repo del sitio con los arreglos de código, y una lista aparte con lo
que solo puede hacer una persona (un 301 que decidir, Cloudflare, Search
Console). Cuando se publique, se registra en Cambios. Lo que ya se puede
indexar pasa a `timon_desarrollo`.
