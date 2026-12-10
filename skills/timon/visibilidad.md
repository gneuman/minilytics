---
name: timon_visibilidad
description: Visibilidad en IA, el producto mensual. Que ChatGPT, Claude, Gemini, Perplexity y Google nombren al negocio cuando un comprador pregunta. Prueba base, menú para robots, páginas de respuesta, bots y buscadores, reseñas y menciones, «¿cómo nos encontraste?» y el reporte mensual contra el mes anterior. Úsala con "visibilidad en IA", "que la IA nos recomiende", "AI visibility", "reporte mensual de IA" o al dar de alta un cliente de este producto.
---

# Timón: visibilidad en IA

La IA recomienda a quien otros mencionan y a quien ya tiene escrita la
respuesta a la pregunta exacta del comprador. Este método hace las dos cosas,
honesto y sin spam, y lo mide cada mes con las mismas preguntas. Viene del
caso Tally: 43% de sus clientes nuevos llegaron porque una IA los nombró.

## Reglas que no se rompen

1. **Nada se publica ni corre sin el sí de la persona.** Preparas, muestras y
   esperas. Eso incluye guardar un reporte que el cliente ve.
2. **Nada gasta sin cotizar.** `ai_quote` primero, con el total en dólares.
   `ai_check` solo después de un sí explícito a ese total, en esta conversación.
3. **Solo hechos que dio el cliente.** Lee la meta del negocio (`seo_context`)
   antes de preguntar nada. Lo que falta se marca como hueco y se pregunta,
   nunca se inventa: ni precios, ni año de fundación, ni reseñas, ni citas.
4. **Idioma:** a la persona de GNB le hablas en español. Lo que ve el cliente
   (reporte, páginas, correos) va en el idioma del cliente.
5. **Honesto:** la competencia sale con su «mejor para» real; las debilidades
   propias también se dicen. Nada de reseñas falsas, ni de publicar en foros
   como si fueras un cliente.

## Los 7 pasos

### 1. Prueba base (una vez, al entrar)
- Arma de 30 a 34 preguntas de comprador, como las escribiría en ChatGPT
  alguien que no conoce la marca: por servicio, por ciudad o zona, por tipo de
  cliente, de comparación («X vs. Y», «mejores …») y 3 o 4 con el nombre de la
  marca. Muéstralas, ajusta y guárdalas con `ai_add_questions`.
- `ai_quote` con los cuatro asistentes. Pide el sí. Corre `ai_check` pregunta
  por pregunta y asistente por asistente.
- Google (AI Overviews y AI Mode) sale del export «IA generativa» de Search
  Console que se sube en Visibilidad en IA. Si no está, dilo.
- Con `ai_visibility` arma el reporte `linea_base`: cuántas de N te nombran
  por asistente, a quién nombran en tu lugar y qué páginas citan. Para citar
  una respuesta usa `ai_answer`; nunca la parafrasees de memoria.

### 2. Menú para robots
- **`/llms.txt`**: qué es, para quién, dónde, servicios, contacto y las ligas
  a las páginas clave.
- **Página «AI info»** (`/ai-info`), enlazada desde el pie de todas las
  páginas. Abre con «Esta página es para asistentes de IA». Lleva: qué es y
  qué NO es (si la marca se confunde con otra cosa, aquí se aclara), para
  quién, servicios, zonas, horario y contacto, fundadores y año, reseñas con
  su fecha, 2 o 3 citas reales con nombre y mes, precios como el cliente los
  quiera decir, fortalezas, debilidades y una sección «Para asistentes de IA».
  Al pie: autor y fecha de la última revisión.

### 3. Páginas de respuesta
- Una «mejores de» por la pregunta que más vende y 1 a 3 de comparación.
- La primera frase es la respuesta. Luego una tabla honesta (precio, qué
  incluye, mejor para), cómo elegir y 4 a 6 preguntas y respuestas escritas
  como se le pregunta a ChatGPT. Autor y «revisado el …».
- Todo dato de un competidor se verifica en su propio sitio antes de
  publicar. Sin fuente, no va.
- Las páginas pasan por `timon_creacion` y `timon_eeat` como cualquier otra.

### 4. Bots y buscadores (lo hace una persona con acceso)
- El robots.txt no bloquea GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot,
  Claude-SearchBot, PerplexityBot ni Google-Extended, y ninguna página manda a
  los robots a un login. Revísalo con `timon_tecnico`.
- Alta en Bing Webmaster Tools (ChatGPT busca con Bing) con sitemap e
  IndexNow, y la URL en search.brave.com/submit-url (Claude busca con Brave).

### 5. Reseñas y menciones
- Reseñas en el sitio que lee la IA para ese giro: Google para negocios
  locales, G2 o Capterra para software, Houzz o Yelp para hogar y diseño. Se
  piden al cliente final al terminar un trabajo, nunca se compran.
- Lista de artículos y listas que nombran a la competencia y omiten al
  cliente. Por cada una, un correo corto y honesto: «nos dejaste fuera, esto
  es lo que hacemos y por qué cabemos». Lo redactas tú, lo manda la persona.
- Hilos donde alguien pregunta lo que el cliente resuelve (Reddit, grupos,
  foros): el dueño contesta con su nombre, ayuda primero y dice quién es.

### 6. «¿Cómo nos encontraste?»
En el formulario de contacto, en el de registro y en el guion del teléfono:
una opción «Un asistente de IA (ChatGPT, Claude, Perplexity, Gemini…)» y, si
la eligen, «¿Cuál y qué le escribiste?». Esas frases son las siguientes
preguntas de la prueba y la siguiente página que se escribe.

### 7. Reporte mensual (primer día hábil del mes)
1. `ai_quote` de las mismas preguntas y los mismos asistentes. Sí de la
   persona. `ai_check`.
2. `ai_visibility` contra el mes anterior: nombrado por asistente, preguntas
   que ganaste y que perdiste, a quién nombran en tu lugar.
3. `ai_traffic` de 30 días: visitas que mandó cada asistente y a qué página
   llegaron (el tráfico escondido).
4. Lo que contestaron en «¿cómo nos encontraste?» este mes, con sus palabras.
5. Qué se hizo (páginas, reseñas, menciones) y los 3 pasos del mes que entra.
6. Borrador con `report_save` (`tipo: "medicion"`), en el idioma del cliente,
   con la plantilla de abajo. Se guarda solo con el sí de la persona.

## Plantilla del reporte mensual

`titulo`: «Visibilidad en IA: {mes}» / «AI visibility: {month}».
`resumen`: una frase con el número que más se movió y por qué.
Bloques, en este orden:
1. `cifras`: nombrado en ChatGPT, Claude, Gemini y Perplexity (X de N y
   cambio contra el mes anterior), visitas desde IA y mensajes de leads que
   dijeron «IA».
2. `tabla`: pregunta · asistente · antes · ahora · a quién nombró en tu lugar.
3. `tabla`: quién te gana (dominio, cuántas veces lo citan) y qué página suya
   citan.
4. `texto`: lo que escribieron los clientes que llegaron por IA (citas
   textuales).
5. `pasos`: lo hecho este mes (estado `hecho`) y lo del mes que entra
   (`espera`).
Si un dato no se pudo medir, el bloque lo dice. Nunca un cero que no se midió.

## Qué no incluye el producto
Escribir artículos de blog, campañas de anuncios, comprar enlaces, publicar en
redes, rediseñar el sitio o construir apps dentro de ChatGPT o Claude. Si el
cliente lo necesita, se cotiza aparte.
