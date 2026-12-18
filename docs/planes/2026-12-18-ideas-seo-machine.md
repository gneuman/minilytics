# Ideas robadas de seo-machine (2026-12-18)

Gabriel: «roba lo que creas mejor». Fuentes: [kirillgreen/seo-machine](https://github.com/kirillgreen/seo-machine)
(MIT) y [kirillgreen/skills](https://github.com/kirillgreen/skills) (CC0). Se reescribió todo en español para
Minilytics; donde se tradujo texto (el prompt del revisor) va el aviso MIT en `src/worker/lib/calidad.ts`.
No se adoptaron sus scripts de PR, publicación ni demanda (pesados y atados a su flujo de GitHub).

| # | Idea | Dónde quedó |
|---|---|---|
| 1 | Libro de afirmaciones con fuente y localizador; `[TK]` si falta | `afirmaciones` con el borrador; cifras sin respaldo, `[TK]` y resúmenes entre comillas retienen |
| 2 | Revisión cruzada con otro modelo, JSON, máx. 2 rondas | `POST …/articulos/:n/revision`, prompt en `GET /api/v1/seo/calidad/prompt` |
| 3 | Rúbrica de utilidad 0-2 en 4 ejes (6/8, ningún cero) | `veredictoRubrica`; D100 no aprueba un borrador retenido |
| 4 | Respuesta en las primeras 120 palabras y barrido de muletillas | `respuestaArriba`, `barrerMuletillas` (con voseo), avisos en Por aprobar |
| 5 | Cinco estados honestos para números | `src/worker/lib/estados.ts`; usado en la calidad y en «Sitios que te enlazan» de Salud |
| 6 | Auditoría con control que debe fallar | `controlSalud()` antes de cobrar y rastrear en Salud del sitio |
| 7 | Frase y prueba contra inyección de prompts | `FRASE_INYECCION` en el prompt y en `timon_creacion`; `buscarInyeccion` retiene |

De `kirillgreen/skills` no se tomó nada: son skills de desarrollo (TDD, ship-it, naming) sin relación con SEO.

## Sin hacer

- Libro y revisión cruzada siguen como **aviso**, no obligatorios: si fueran obligatorios, los borradores de
  hoy (#11-13) quedarían retenidos. Se vuelven obligatorios cuando la skill `seo-diario` (gnb-meta) los mande.
- La skill `seo-diario` de gnb-meta no se tocó (repo fuera de este hilo): hay que decirle que llame a
  `/calidad/prompt`, mande `afirmaciones` y registre las rondas.
- Los estados honestos solo se aplicaron en dos lugares; falta pasar el resumen de Search Console, posiciones y
  Visibilidad en IA por `cifra()`.
- El MCP (`seo_plan`) solo lee: no hay herramienta MCP para registrar la revisión.
