---
name: timon_desarrollo
description: Parte 2 de Timón, el desarrollo. Ordenar y construir el sitio para que cada página gane su búsqueda. Silos y pilares, una búsqueda por URL, enlaces internos, títulos que se ganan el clic, páginas que se apagan, plantillas y páginas programáticas. Úsala cuando seo_next diga "mejorar" o con "ordena el SEO de X" o "por qué esta página no sube".
---

# Timón, parte 2: desarrollo

Antes de buscar palabras nuevas, ordena lo que ya hay. Casi siempre hay más
tráfico escondido en páginas que ya posicionan que en páginas por escribir.

## Puerta

Para empezar se necesita `seo_summary` (90 días), `seo_opportunities` y
`seo_changes`. La parte técnica de esas URLs debe estar limpia: si una está en
`arreglar` en `seo_indexing`, va primero a `timon_tecnico`.

## 1. El mapa: una búsqueda por URL

1. De `seo_summary`, la lista de URLs con clics, impresiones, posición y CTR.
2. **Silos:** de 3 a 7 temas, cada uno con su página pilar. Si el repo del
   sitio ya los define (un tablero SEO), se usan esos.
3. **Una búsqueda principal por URL.** Dos URLs con la misma búsqueda
   (`canibalizacion` en oportunidades, o evidente por el slug) es un choque.
4. **Fuera:** las URLs con un cambio de hace menos de 28 días en
   `seo_changes`. Se están midiendo.

## 2. Hasta 5 páginas, en este orden

1. **`se_apaga`** con más clics perdidos. Confirma antes en `seo_indexing`
   que siga indexada.
2. **Pilares y páginas que venden sin enlaces** desde sus hijas.
3. **`casi_primera`** (posición 4 a 15) y **`ctr_bajo`** (muchas
   impresiones, pocos clics) con más impresiones, si la búsqueda es de un
   cliente posible. Nombres de otras marcas o búsquedas raras se descartan.
4. **Choques de canibalización.**

## 3. Qué cambia en cada página

| Problema | Cambio |
|---|---|
| CTR bajo | `<title>` con la búsqueda al frente, 60 caracteres o menos, que prometa lo que la página sí da. Descripción de 120 a 160 con la búsqueda. Da 3 opciones |
| Casi primera | Respuesta directa de 1 a 2 frases arriba; las preguntas que hace la gente como H2, cada una contestada en su primera oración; lo que le falta contra las que le ganan |
| Se apaga | Ponerla al día: datos con fecha nueva, lo que cambió en el tema, `updated` real. No cambiar la URL |
| Sin enlaces | La hija liga a su pilar y el pilar a la hija, con la búsqueda como texto del enlace. Cada página liga al menos a 2 del mismo silo |
| Choque | La que pierde liga a la que se queda. Juntarlas con un 301 o un `noindex` se propone y **lo aprueba una persona** |

## 4. Construir páginas nuevas en código

Cuando el sitio necesita algo que no existe (una plantilla por ciudad, un
directorio, una herramienta gratis, una página por servicio):

- **Una plantilla solo si cada página aporta algo propio.** Páginas
  programáticas que solo cambian el nombre de la ciudad son contenido
  delgado y Google las ignora o castiga. Cada una necesita datos o pruebas que
  solo esa página tiene.
- **Herramientas gratis** (calculadora, diagnóstico, plantilla): ganan
  enlaces y capturan correos. Cada una con su búsqueda y su página.
- **Diseño después del texto.** El orden del curso: texto aprobado, boceto en
  blanco y negro, estilo del sitio, diseño sección por sección, visuales
  reales, pulir en celular. Usa el sistema de diseño del repo.
- **Toda página nueva pasa los 8 pasos de `timon_creacion`** antes de
  diseñarse, y `timon_tecnico` antes de publicarse. Una plantilla pasa los 8
  pasos una vez, con su primera página, y cada página que sale de ella
  necesita sus propias pruebas.

## EEAT en el desarrollo

{{eeat-corto}}

## Reglas

- Diseño y precios no se tocan sin que lo pidan.
- Antes del push, el build y los checks del repo salen en verde.
- Si el repo tiene tablero SEO, se actualiza su bitácora en el mismo PR.

## Cerrar

Un PR al repo del sitio. La tabla: URL, búsqueda, impresiones, posición, CTR,
qué cambió. Cuando se fusione, cada URL se registra en Cambios. La corrida
siguiente lee `seo_changes`: lo que subió se refuerza; lo que lleva dos
cambios sin subir se deja (otra búsqueda, juntarlo o quitarlo).
