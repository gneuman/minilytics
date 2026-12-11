---
name: timon_visibilidad
description: Visibilidad en IA, el producto mensual. Que ChatGPT, Claude, Gemini, Perplexity y Google nombren al negocio cuando un comprador pregunta. Prueba base, menú para robots, páginas de respuesta, bots y buscadores, reseñas y menciones, «¿cómo nos encontraste?» y el reporte mensual contra el mes anterior. Úsala con "visibilidad en IA", "que la IA nos recomiende", "AI visibility", "reporte mensual de IA" o al dar de alta un cliente de este producto.
---

# Timón: visibilidad en IA

La IA recomienda a quien otros mencionan y a quien ya tiene escrita la
respuesta a la pregunta exacta del comprador. Este método hace las dos cosas,
honesto y sin spam, y lo mide cada mes con las mismas preguntas. Viene del
caso Tally: 43% de sus clientes nuevos llegaron porque una IA los nombró.
La medición (nombrado, citado, recomendado) y el diagnóstico de las cinco
razones vienen del AEO playbook de OpenSEO, reescritos.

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
- **Preguntas por trabajo del comprador, no por palabra clave.** Escribe lo
  que el negocio resuelve como trabajos («guardar mis muebles mientras
  remodelo», «automatizar la cobranza de mi despacho») y por cada trabajo
  hasta cinco preguntas, cada una desde otro ángulo: «mejor», caso de uso,
  función, tipo de cliente y presupuesto. Cinco versiones de «mejor X» miden
  lo mismo cinco veces.
- **Cada «mejor» lleva una restricción real** del comprador: tamaño, ciudad,
  giro, herramienta que ya usa. «Mejor consultor de IA» es una moneda al aire;
  «consultor de IA para una empresa de 40 personas que vende por WhatsApp» es
  un comprador.
- Unas en las palabras de la categoría y otras de quien no conoce la
  categoría (describe el problema). Se reportan en dos grupos.
- Pocas de «X vs. Y» entre dos competidores: casi nunca agregan un tercero.
- **De 12 a 20 preguntas sin la marca** son la visibilidad. Aparte, de 3 a 5
  **con la marca** («¿cuánto cuesta X?», «¿X es confiable?»): sirven para ver
  si la IA describe bien al negocio y **nunca cuentan** en los números de
  visibilidad.
- **Los dos idiomas.** Si el negocio vende en inglés y en español, arma una
  lista en cada idioma (de 12 a 20 cada una) y repórtalas por separado: la
  IA contesta distinto en cada idioma y se puede ganar en uno y no existir en
  el otro.
- Sumar frases reales: búsquedas de Search Console con forma de pregunta (a
  veces llega tal cual lo que alguien le escribió a una IA) y lo que contestan
  en «¿cómo nos encontraste?».
- Muéstralas, ajusta y guárdalas con `ai_add_questions`. Desde ahí la lista
  **se congela**: lo nuevo se agrega al lado, nunca se reescribe una pregunta.
- `ai_quote` con los cuatro asistentes. Pide el sí. Corre `ai_check` pregunta
  por pregunta y asistente por asistente.
- Google (AI Overviews y AI Mode) sale del export «IA generativa» de Search
  Console que se sube en Visibilidad en IA. Si no está, dilo.
- Lee cada respuesta con `ai_answer` (nunca la parafrasees de memoria) y
  anota **tres cosas distintas**, sin que una sustituya a otra:
  - **Nombrado:** la respuesta menciona al negocio (aunque sea de pasada o
    con una advertencia).
  - **Citado:** usa una página del sitio como fuente.
  - **Recomendado:** le dice al comprador que lo elija o lo ofrece como
    opción. Este es el que trae clientes.
  Anota también **a quién nombra cuando no te nombra**: esa es la
  competencia real en IA, que no siempre es la del cliente. Una respuesta
  que no nombra a nadie es terreno libre: ahí conviene publicar primero.
- Una corrida es una muestra: busca patrones entre preguntas y asistentes,
  no titules con una sola respuesta.
- Con `ai_visibility` arma el reporte `linea_base`: nombrado, citado y
  recomendado (X de N) por asistente, a quién nombran en tu lugar y qué
  páginas citan, separando las de la competencia, las de terceros y las
  propias. Las preguntas con marca van en su propia tabla: qué dijo la IA y
  si es cierto contra el sitio y la meta del negocio.

### Por qué gana otro (diagnóstico de cada pregunta perdida)
Lee las páginas que citó la respuesta y decide cuál de estas cinco es:

| Razón | Qué se ve | Arreglo |
|---|---|---|
| No estás en la lista que cita | Un «mejores de» citado nombra a la competencia y a ti no | Pedir que te agreguen (paso 5) |
| Estás, pero abajo | La lista citada te pone séptimo | Darle al editor una razón: un dato corregido, una comparación nueva |
| Leyó tu página y ganó otro | Tu página es fuente y recomienda a otro | Arriba de esa página: para quién es, precio y cómo se compara |
| No hay página para la pregunta | Nada del sitio la contesta | Escribirla, del tipo que pide la pregunta (paso 3) |
| La IA no puede leer el sitio | robots.txt bloquea o el contenido pide login o JavaScript | Paso 4 |

**Brecha de citas.** Junta las fuentes de todas las respuestas donde NO te
nombraron (`ai_answer`, campo de fuentes) y cuéntalas por dominio. Los
dominios de terceros más citados (listas, medios, directorios, YouTube,
LinkedIn) son donde la IA confía y tú faltas: son la lista del paso 5. Si hay
una herramienta para leer páginas (Firecrawl, Exa u otra con llave), lee
cada página citada y separa las que nombran a la competencia y no a ti.

Ordena los arreglos por cuántas preguntas y asistentes mueve cada uno, y pesa
más las cercanas a comprar (precio, alternativas, «vs.»). Donde ya ganas, no
se hace nada. Lo que la IA dice mal en las preguntas con marca se rastrea a
la página que cita: primero se pide la corrección a su dueño y, de respaldo,
el dato correcto va en texto en el sitio.

### 2. Menú para robots
- **`/llms.txt`**: qué es, para quién, dónde, servicios, contacto y las ligas
  a las páginas clave.
- **Página «AI info»** (`/ai-info`), enlazada desde el pie de todas las
  páginas. Abre con «Esta página es para asistentes de IA». Lleva: qué es y
  qué NO es (si la marca se confunde con otra cosa, aquí se aclara), para
  quién, servicios, zonas, horario y contacto, fundadores y año, reseñas con
  su fecha, 2 o 3 citas reales con nombre y mes, precios como el cliente los
  quiera decir, fortalezas, debilidades y una sección «Para asistentes de IA».
  Al pie: autor y fecha de la última revisión. Si vende en dos idiomas, una
  página por idioma con `hreflang` entre las dos y los precios en la moneda
  de quien lee cada una.
- **Lo mismo en texto.** Cada página clave (la «AI info» primero) tiene su
  versión en Markdown (`/<ruta>.md`). El servidor la entrega a quien la pide
  (`Accept: text/markdown`) y a los robots de IA por su user-agent, con el
  **mismo contenido** que ve una persona: darle al robot algo distinto es
  cloaking. A Googlebot y Bingbot se les deja el HTML.
- **Que el sitio avise de los robots.** Los robots no corren JavaScript: el
  servidor del sitio manda cada visita de un rastreador a `POST /api/v1/bots`
  (con la llave del sitio, que la pone la persona) y el panel de robots de
  Minilytics se llena. Sin eso, el panel marca cero aunque los robots sí
  entren.

### 3. Páginas de respuesta
- El tipo de página sigue a la pregunta: precio pide página de precios,
  «alternativas a X» pide alternativas, «mejor X para Y» pide un ranking. Una
  sección de preguntas en la página equivocada no sirve.
- Una «mejores de» por la pregunta que más vende y 1 a 3 de comparación.
- La primera frase es la respuesta. Luego una tabla honesta (precio, qué
  incluye, mejor para), cómo elegir y 4 a 6 preguntas y respuestas escritas
  como se le pregunta a ChatGPT. Autor y «revisado el …».
- Todo dato de un competidor se verifica en su propio sitio antes de
  publicar. Sin fuente, no va.
- Las páginas pasan por `timon_creacion` y `timon_eeat` como cualquier otra.

### 4. Bots y buscadores (lo hace una persona con acceso)
- Para las respuestas en vivo importan OAI-SearchBot (ChatGPT) y
  PerplexityBot; GPTBot y Google-Extended tocan el entrenamiento.
- El robots.txt no bloquea GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot,
  Claude-SearchBot, PerplexityBot ni Google-Extended, y ninguna página manda a
  los robots a un login. Revísalo con `timon_tecnico`.
- Alta en Bing Webmaster Tools (ChatGPT busca con Bing) con sitemap e
  IndexNow, y la URL en search.brave.com/submit-url (Claude busca con Brave).

### 5. Reseñas y menciones
- Reseñas en el sitio que lee la IA para ese giro: Google para negocios
  locales, G2 o Capterra para software, Houzz o Yelp para hogar y diseño. Se
  piden al cliente final al terminar un trabajo, nunca se compran.
- Lista de artículos y listas que **citan las respuestas** donde gana la
  competencia y omiten al cliente (empieza por las más citadas). Solo
  terceros neutrales: medios, autores, directorios. El «mejores de» de un
  competidor no es destino. Por cada una, un correo corto y honesto: «nos dejaste fuera, esto
  es lo que hacemos y por qué cabemos». Lo redactas tú, lo manda la persona.
- **Que otros hablen del dueño.** Para la IA pesan más las menciones de
  marca que los enlaces, y las de YouTube son las que más pesan. Busca
  podcasts y canales del tema del cliente y redacta la propuesta para que lo
  inviten; cada episodio es una mención y da cortos para sus redes. Lo
  redactas tú, lo manda la persona.
- Hilos donde alguien pregunta lo que el cliente resuelve (Reddit, grupos,
  foros): el dueño contesta con su nombre, ayuda primero y dice quién es.

### 6. «¿Cómo nos encontraste?»
En el formulario de contacto, en el de registro y en el guion del teléfono:
una opción «Un asistente de IA (ChatGPT, Claude, Perplexity, Gemini…)» y, si
la eligen, «¿Cuál y qué le escribiste?». Esas frases son las siguientes
preguntas de la prueba y la siguiente página que se escribe.

### 7. Reporte mensual (primer día hábil del mes)
1. `ai_quote` de las mismas preguntas, los mismos asistentes y el mismo país
   (si algo de eso cambia, la comparación no vale y se dice). Sí de la
   persona. `ai_check`.
2. `ai_visibility` contra el mes anterior: nombrado, citado y recomendado
   por asistente, preguntas que ganaste y que perdiste, a quién nombran en tu
   lugar y la razón de cada pérdida. Se juzga la tendencia de varios meses,
   no el salto de uno.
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
1. `cifras`: nombrado, citado y recomendado en ChatGPT, Claude, Gemini y
   Perplexity (X de N, sin las preguntas con marca, y cambio contra el mes
   anterior), visitas desde IA y mensajes de leads que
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
