---
name: timon_marca
description: La base de Timón fuera del SEO, la marca. Arma una vez por negocio su kit de marca (logo, colores, tipografía, fotos, plantillas) y su design system (DESIGN.md en el repo del sitio), y guía el diseño de cada página (boceto, diseño, visuales, celular). Úsala con "kit de marca", "design system", "DESIGN.md", "cómo se ve la página" o antes de diseñar la primera página de un negocio.
---

# Timón: marca y design system

Esto no es SEO, pero sin esto no se construye nada: cada página nueva
dibujaría su propio estilo y el sitio se vería armado por diez personas. Se
hace **una vez por negocio**, igual que la meta, y todas las páginas lo usan.

## Reglas

- **No se inventa una marca.** Sale de lo que el negocio ya tiene (sitio,
  logo, local, redes, papelería). Si no hay nada, se proponen tres direcciones
  y la persona elige.
- **No se diseñan logos.** Sin logo, el nombre en la tipografía principal.
- **El estilo sale del cliente, no de la moda:** de la meta (`## Cliente` e
  `## Historia y voz`), de en quién se quiere convertir el cliente.
- **Una sola fuente por dato.** Colores, letras y radios viven en el
  `DESIGN.md` del repo; un color nuevo entra ahí antes que al código.
- **Contraste de al menos 4.5:1** entre texto y fondo.
- **Fuentes de Google Fonts** para un estilo nuevo; un estilo que ya existe
  conserva las suyas.
- Lo que decide la persona (dirección, logo, colores) se pregunta y espera.

## 1. Kit de marca (una vez)

| Pieza | Qué lleva |
|---|---|
| Nombre | Cómo se escribe, con y sin acentos, y cómo no |
| Logo | Las versiones que existan: color, blanco, negro e ícono, en SVG o PNG grande, y su espacio libre |
| Colores | Cada uno con su papel (tinta, fondo, acento, suave, éxito, error) |
| Tipografía | Títulos y texto, con la escala de tamaños |
| Fotos | Las propias primero (equipo, trabajos, local) y cómo se toman: luz, encuadre, qué no |
| Íconos e ilustración | Un solo estilo |
| Voz | La de la meta: frase única, pilares, palabras que sí y que no |
| Plantillas | Imagen para compartir (1200×630), favicon, portada de artículo, post cuadrado (1080×1080), vertical (1080×1920) y firma de correo |

Los archivos viven en el repo del sitio (por ejemplo `public/marca/`), nunca
en un chat.

## 2. Design system (una vez): `DESIGN.md`

En la raíz del repo del sitio. Si el repo ya tiene uno, se usa y se completa.
Si no, se arma con la plantilla de la fábrica de GNB y estas secciones:

1. **Overview:** la sensación en dos líneas, sacada de la meta.
2. **Colors:** los tokens con su papel y las reglas de uso.
3. **Typography:** familias, escala, pesos y alturas de línea.
4. **Layout:** ancho máximo, rejilla y escala de espacios (4, 8, 16, 24, 40, 64, 96).
5. **Elevation & Depth:** bordes, radios y sombras.
6. **Components:** botón, tarjeta, hero, sección, FAQ, prueba o testimonio,
   llamada a la acción, **caja de autor** (EEAT), tabla y pie, cada uno con su
   ejemplo.
7. **Do's and Don'ts:** lo que la persona rechazó al elegir la dirección.
8. **Responsive Behavior:** qué cambia en celular.
9. **Guía para el agente:** un párrafo que cualquier IA lee antes de diseñar
   en este estilo, más las variables CSS de `:root`.

Al terminar, en la meta del negocio se agrega la sección `## Marca` con dónde
está el kit, dónde está el `DESIGN.md`, los colores y fuentes en una línea, y
se guarda con `seo_save_context`. Así nadie vuelve a preguntar por la marca.

## 3. El diseño de cada página

Solo después de que el texto de la página está aprobado (paso 6 de
`timon_creacion`). Primero las palabras, después el diseño.

1. **Boceto** en blanco y negro con el texto real y una caja gris por cada
   visual. La persona aprueba el acomodo.
2. **Diseño** sección por sección con el `DESIGN.md`: para las secciones
   importantes (sobre todo el hero), tres variantes lado a lado y la persona
   elige.
3. **Visuales:** cada caja gris se cambia por algo real (foto propia, captura
   limpia, una pantalla o un mensaje dibujado en HTML). Nada de fotos de banco
   que finjan ser el negocio.
4. **Pulir:** que se vea como un solo diseño, y revisar celular y tableta
   sección por sección.
5. Pasa a la revisión técnica de `timon_tecnico` (paso 3) y a la tabla de
   `timon_eeat`.

Un artículo del blog no se diseña uno por uno: usa la plantilla de post del
sitio. Solo lleva su portada y, si ayudan, diagramas con el estilo del kit.

## Antes y después

Todo cambio visible de un sitio lleva dos capturas de la misma pantalla, al
mismo tamaño y lado a lado, con cada diferencia marcada y explicada en
palabras simples.
