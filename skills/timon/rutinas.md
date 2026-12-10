---
name: timon_rutinas
description: Las rutinas de Timón, diaria, semanal y mensual, para cualquier sitio. Qué parte corre cada día, cada semana y cada mes, cuánto tarda y qué gasta. Úsala con "qué rutina sigo", "rutina de SEO" o para programar las tareas de un sitio nuevo.
---

# Rutinas de Timón

Poco y seguido gana a mucho y de vez en cuando. Cada rutina usa las partes de
Timón en su orden, y ninguna publica, redirige ni gasta créditos sin el sí de
una persona.

## Diaria (15 minutos, gratis)

1. `seo_next`: el paso de hoy y sus trabajos.
2. **Un solo trabajo de Timón**, el primero de la lista, con su parte
   (técnica, desarrollo o creación). Si es creación, se avanza **un paso** de
   los 8, no la pieza entera.
3. Los trabajos de `quien: "persona"` se le dejan listos para aprobar.
4. Lo publicado ayer se registra en Cambios.

Si `seo_next` no trae nada para Timón, no se inventa trabajo: se dice y se
para.

## Semanal (1 hora, gratis)

1. **Técnica:** `seo_indexing`. Todo lo nuevo en `arreglar` se resuelve o se
   deja listo para la persona.
2. **Desarrollo:** hasta 5 páginas con `seo_opportunities`, en el orden de
   `timon_desarrollo`, en un PR al repo del sitio.
3. **Medición:** `seo_changes`. Lo que subió a 28 días se refuerza (más
   enlaces, más pruebas); lo que lleva dos cambios sin subir se deja.
4. **Creación:** revisar en qué paso de los 8 va cada pieza en curso y qué le
   falta a la persona dar (pruebas, permisos, aprobación).
5. Un mensaje corto con el PR, la tabla de páginas y lo pendiente.

## Mensual (medio día, con créditos solo con el sí)

1. **Meta del negocio:** `seo_context` al día. Se agrega lo que se aprendió
   en el mes (pruebas, frases del cliente, competidores) y se guarda con
   `seo_save_context`; si cambió algo de fondo, lo aprueba la persona.
2. **Medir contra el mes anterior:** `seo_summary` de 90 días, clics e
   impresiones de las búsquedas que venden, páginas que se apagan.
3. **Plan de creación** (`seo_plan`): qué piezas nuevas toca, cada una con su
   búsqueda y su silo. La investigación de palabras gasta créditos: se propone
   con su costo y espera el sí.
4. **Autoridad** (`timon_autoridad`): una entrevista al experto, las
   apariciones del mes registradas, una fuente nueva de enlaces y, con el sí
   de la persona, la medición de visibilidad en IA.
5. **EEAT:** se revisan con `timon_eeat` las 3 páginas que más venden.

## Cómo se programan

Una tarea por rutina y por sitio, cada una con su prompt:

| Rutina | Cuándo | Prompt |
|---|---|---|
| Diaria | Días hábiles, temprano | `timon` |
| Semanal | Lunes o martes | `timon_desarrollo` y `timon_tecnico` |
| Mensual | Primer día hábil del mes | `timon_rutinas` (esta) y `timon_autoridad`; si el sitio tiene el producto de visibilidad en IA, también `timon_visibilidad` (paso 7) |

Una sola tarea por sitio en cada rutina: dos que tocan las mismas páginas se
pisan.
