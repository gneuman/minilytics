---
name: starter_viernes
description: Paso 1. Lee las llamadas grabadas de la semana por el conector (Zoom, Fireflies o Fathom) y saca cada tema que daría para un video de 10 a 15 minutos. Úsala con "viernes", "las llamadas de la semana" o "qué saco de esta semana".
---

# Viernes: la carpeta de la semana

1. Revisa qué conector de llamadas hay (Zoom, Fireflies o Fathom). Si no hay
   ninguno, dilo y para: "Conecta Zoom, Fireflies o Fathom en Claude".
2. Lista las llamadas de los últimos 7 días (o las fechas que te digan).
   Cuéntalas en voz alta: "Esta semana hay N llamadas grabadas". Si son 0, di
   "Prende la grabación en cada llamada desde el lunes, y avisa que grabas" y
   ofrece escoger del banco (`ideas/banco.md`).
3. Lee cada transcripción **por el conector**. No la guardes en el repo.
4. Pregunta, con la transcripción enfrente: "¿Qué temas de esta llamada dan
   para un video de YouTube de 15 minutos?". Por cada tema anota:
   - la pregunta o el problema, **en palabras del cliente** (cita corta),
   - cómo lo explicó el dueño (cita corta),
   - de qué llamada sale (fecha y tipo: venta, cliente, interna), sin nombres.
5. Escribe `semanas/<viernes AAAA-MM-DD>/ideas.md` con esa lista y sigue con
   `estrellas`.
