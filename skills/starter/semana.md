---
name: starter_semana
description: Paso 4. Del guion largo saca la semana completa: 5 guiones cortos, 5 tarjetas con frase, 5 posts con imagen, un artículo de blog, el título y la idea de miniatura de YouTube. Úsala con "semana", "saca los cortos" o "la semana de posts".
---

# Un video, una semana de posts

Lee `semanas/<fecha>/<slug>/guion.md` y escribe en la misma carpeta:

1. `cortos.md`: 5 guiones de 30 a 60 segundos, **una idea cada uno**, que se
   entiendan sin ver el largo. Gancho en la primera frase. El dueño los graba
   todos en una sola toma; deja una pausa marcada `[CORTE]` entre cada uno.
2. `tarjetas.md`: 5 frases textuales del guion para tarjeta (menos de 20
   palabras cada una).
3. `posts.md`: 5 textos cortos para post con imagen (menos de 80 palabras),
   cada uno con la imagen descrita en una línea.
4. `articulo.md`: el artículo de blog del mismo tema (800 a 1,200 palabras),
   con título, descripción y las preguntas que contesta.
   Antes de escribirlo, ofrece el análisis de la búsqueda (qué tanto se busca,
   quién aparece arriba y qué preguntas hace la gente): `quote_post_analysis`
   con la búsqueda del artículo, di el precio y su saldo, y solo con su sí
   `run_post_analysis`. Si no lo quiere, escribe sin él.
5. `youtube.md`: 3 títulos (el mejor primero, con sus estrellas), la idea de
   miniatura en una línea y la descripción con capítulos.

Si el repo tiene `marca/plantilla-tarjeta.html`, arma las tarjetas como
imágenes en `semanas/<fecha>/<slug>/imagenes/` y una página `revisar.html` con
todas: el dueño palomea y lo no palomeado se borra.

Al terminar, cuenta lo que salió ("2 videos, 10 cortos, 10 tarjetas, 10 posts,
2 artículos") y sigue con `programar`.
