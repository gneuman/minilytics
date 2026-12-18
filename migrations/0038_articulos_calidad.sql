-- 2026-12-18: calidad del borrador antes de Por aprobar (ideas de kirillgreen/seo-machine, MIT).
-- JSON { afirmaciones: [...] | null, rondas: [...] }: el libro de afirmaciones con fuente y localizador y
-- las rondas de revisión con otro modelo (máximo 2). El veredicto se calcula al leer (src/worker/lib/calidad.ts).
ALTER TABLE seo_articulos ADD COLUMN calidad TEXT;
