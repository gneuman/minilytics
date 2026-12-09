---
name: timon_creacion
description: Parte 3 de Timón, la creación. Escribir un artículo o una página que merezca aparecer y que la citen, con EEAT en cada paso y el método del curso LATAM (oferta, cliente, competencia, pruebas, búsqueda, texto, voz, revisión). Úsala cuando seo_next diga "crear" o con "escribe el artículo de X" o "haz la página de X".
---

# Timón, parte 3: creación

Una pieza nueva entra solo si se gana su lugar: contesta una búsqueda real de
un cliente posible mejor que lo que ya aparece, y demuestra que la hizo
alguien que sabe. El orden viene del curso de landings de LATAM (nuestra
versión de lo aprendido con Danny Postma): **primero las palabras, después
el diseño; primero las pruebas, después las promesas.**

## Puerta

**Toda página nueva pasa los 8 pasos, en orden, sin atajos**: un artículo,
una página de servicio, una landing o una página por ciudad. Saltarse uno es
lo que hace que una página no posicione o no venda. Si la persona pide
"solo escríbela", se le explica qué paso falta y qué se pierde, y se hace ese
paso primero. Las páginas que ya existen no empiezan aquí: se mejoran en
`timon_desarrollo`.

Para empezar se necesita:

- **Contexto del negocio** (`seo_context`) de menos de 90 días.
- **Un trabajo de `seo_next`** en el paso `crear`, o un artículo del plan
  (`seo_plan`). Si es un artículo en borrador o con cambios, lo aprueba una
  persona: prepáralo y detente.
- **Ninguna página del sitio que ya quiera esa búsqueda** (revísalo en
  `seo_summary`). Si existe, esto es `timon_desarrollo`, no creación.

Si falta algo que solo la persona puede dar (una prueba, un permiso, el
autor), pregúntalo y espera. No escribas "por confirmar" para avanzar.

## Los 8 pasos, uno a la vez

| Paso | Qué sale | SEO | EEAT |
|---|---|---|---|
| 1. Oferta | A quién ayuda la pieza y la **una** acción que se pide al final | La acción lleva a la página que vende del silo | Para qué existe la pieza |
| 2. Cliente | 5 a 8 frases textuales de clientes (llamadas, reseñas, preguntas reales) y la entrevista al experto de `timon_autoridad` | Son las palabras con las que busca | Se nota que se habló con gente |
| 3. Competencia | Lo que aparece hoy para esa búsqueda y lo que le falta | El hueco que esta pieza llena | Qué sabemos que ellos no |
| 4. Pruebas | Cada promesa con su prueba: lista, falta permiso o se quita | Datos que nadie más tiene ganan enlaces | Experiencia y confianza |
| 5. Búsqueda | Una palabra principal (con fuente, país y mes) y las preguntas que la pieza contesta | Una búsqueda por URL | — |
| 6. Texto | La pieza completa | Ver abajo | Autor, pruebas y fuentes en su lugar |
| 7. Voz | Una pasada de un lector nuevo que quita lo que suena a IA o a folleto | — | Suena a una persona del país |
| 8. Revisión | La lista técnica y la de EEAT, aprobadas | `timon_tecnico`, paso 3 | La tabla de abajo |

El volumen de búsqueda gasta créditos: si no hay en Search Console, se
propone con su costo y espera el sí. Sin volumen, la palabra sale de las
frases del cliente y de las preguntas que Google ya muestra.

Cada paso termina con lo que salió escrito (en el PR o en el borrador) y la
persona lo ve antes del siguiente. Un paso que necesita algo que solo ella
puede dar (una prueba, un permiso) espera.

## Cómo se escribe (paso 6)

- **Dos aperturas, la persona elige.** Por servicio (qué es, para quién, cómo
  funciona) para quien llega de Google y compara; por historia (el problema
  del cliente) para quien llega de redes o anuncios.
- **Respuesta directa arriba,** en 1 o 2 frases.
- **Cada H2 es una pregunta** que haría el cliente, y la primera oración
  debajo la contesta. Así la citan Google y los asistentes de IA.
- **La palabra principal** en el H1, el `<title>` y la primera frase, solo si
  cabe natural. Nunca tuerce una oración.
- **Al menos un número propio con fuente** y una prueba de primera mano.
- **FAQ de 3 a 5 preguntas** visibles (y su `FAQPage`).
- **Enlaces:** a su pilar, a 2 o más del mismo silo y a fuentes primarias.
  Una sola llamada a la acción.
- **Autor** con nombre y su línea de credencial; fecha de publicación y de
  actualización.
- Lo que falta queda como `TODO:` visible, nunca relleno.

## EEAT

{{eeat}}

## Cerrar

La pieza va como borrador (PR o el borrador del plan en Minilytics). Una
persona la aprueba. Al publicarse se registra en Cambios con su búsqueda, y
la página nueva entra al mapa de `timon_desarrollo`: su pilar y sus hermanas
le ponen enlaces en la siguiente corrida.
