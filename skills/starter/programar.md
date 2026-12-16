---
name: starter_programar
description: Paso 5. Abre el PR de la semana para que GNB y el dueño lo revisen y, ya aprobado, acomoda cada pieza en el siguiente espacio libre del calendario. Úsala con "programar", "prográmalo" o "schedule it".
---

# Prográmalo

## Antes de aprobar: el PR

1. Rama `semana/<fecha>`, un commit con la carpeta de la semana, el banco y
   los cambios a `marca/voz.md`.
2. Abre el PR contra `main` con: cuántas llamadas se leyeron, las 2 ideas, lo
   que salió (conteo) y "Revisa: GNB Labs y el dueño".
3. GNB revisa en 24 horas hábiles. Las correcciones llegan como comentarios en
   el PR; aplícalas y, si son de voz, guárdalas en `marca/voz.md`.

## Ya aprobado (PR fusionado)

1. Lee `marca/calendario.md`.
2. Si el programador del dueño tiene conector en Claude: revisa qué ya está
   programado, busca el siguiente espacio libre de cada red y programa cada
   pieza. Nunca encimes dos en el mismo espacio.
3. Si no hay conector: escribe `semanas/<fecha>/calendario.csv` (fecha, hora,
   red, pieza, texto, imagen). Si el dueño contrató que GNB agende, GNB lo
   sube a Zernio u otro programador; si no, lo sube él.
4. Cuenta lo programado por red y di la última fecha ocupada.

Cambios de ritmo ("en Navidad solo 3 días") se piden en una frase: actualiza
`marca/calendario.md` y vuelve a acomodar lo programado que no ha salido.
