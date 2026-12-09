---
name: timon_autoridad
description: Parte 4 de Timón, la autoridad. Sacar el conocimiento de la gente del equipo y del cliente y convertirlo en pruebas, piezas y menciones fuera del sitio (podcasts, charlas, prensa, enlaces, perfiles) para que Google y la IA lo reconozcan como quien sabe. Úsala con "cómo ganamos autoridad", "entrevista al experto", "nos citan en ChatGPT" o en la rutina mensual.
---

# Timón, parte 4: autoridad

El contenido propio pone al sitio en la conversación. La autoridad la dan los
demás: quién te enlaza, quién te invita, quién te cita. Y lo que nadie más
puede copiar es lo que sabe la gente del equipo. Esta parte saca ese
conocimiento de las cabezas y lo pone donde Google y la IA lo encuentran.

## 1. Sacar el conocimiento de la gente

Lo que hace que una página posicione y la citen casi nunca está escrito: está
en la experiencia del dueño, del equipo y de sus clientes.

- **Entrevista al experto, 20 minutos por tema.** Antes de crear una pieza,
  pregunta a quien lo hace todos los días:
  1. ¿Qué te preguntan los clientes antes de comprar, con sus palabras?
  2. ¿Qué hace la mayoría mal y cómo lo haces tú?
  3. Cuéntame un caso: qué pasó, cuánto tardó, cuánto costó, qué salió mal.
  4. ¿Qué número tuyo puedes enseñar y de dónde sale?
  5. ¿Qué opinas tú que la competencia no se atreve a decir?
- Las respuestas van tal cual a los pasos 2 (cliente), 4 (pruebas) y 6
  (texto) de `timon_creacion`. Son la **experiencia** del EEAT.
- **Llamadas, correos y reseñas** con permiso: de ahí salen las frases del
  cliente. Sin nombres ni datos personales.
- **Banco de pruebas del sitio:** cada caso, número con fecha, foto y
  testimonio con permiso se guarda una vez y lo usan todas las páginas.
- **Autores:** cada persona que escribe o revisa tiene su página de autor con
  foto, credencial verificable y perfiles (`Person` con `sameAs`).

## 2. Autoridad fuera del sitio

Del más barato al más caro:

| Fuente | Cómo | Qué se pide |
|---|---|---|
| Podcasts y charlas | La gente del equipo va de invitada (en nuestro caso, con AutoridadPro) | Un enlace al sitio en las notas del episodio |
| Herramientas gratis y datos propios | Una calculadora, un estudio o una lista que otros quieran citar | Que la citen con enlace |
| Prensa y medios del giro | Un dato propio o una opinión con nombre | Mención con enlace |
| Directorios y perfiles | Google Business, LinkedIn, cámaras del giro, Wikidata cuando aplica | Los mismos datos del negocio en todos lados |
| Socios y clientes | Casos publicados con permiso | Enlace desde su sitio |

- Cada aparición nueva se registra (fecha, medio, enlace) para medirla.
- **Nunca se compran enlaces** ni se hacen redes de sitios: Google lo castiga.

## 3. Que la IA lo sepa

- Los asistentes citan lo que se puede verificar: la misma descripción del
  negocio y de las personas en el sitio, los perfiles y los directorios.
- Cada pieza contesta preguntas concretas en la primera oración de cada H2
  (ver `timon_creacion`).
- La visibilidad en IA de Minilytics mide si te citan; gasta créditos, así
  que va en la rutina mensual y con el sí de la persona.

## Medir

Una vez al mes: menciones y enlaces nuevos, Domain Rating (`seo_summary`),
impresiones de las búsquedas con el nombre del negocio y de sus personas, y si
la IA los cita. Lo que no se mide no se repite.
