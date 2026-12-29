/**
 * Tablas con `site_id`: borrar un sitio limpia todas, para no dejar datos huérfanos.
 * Al agregar una tabla con `site_id` en una migración, agrégala aquí (test/borrar-sitio.test.ts lo revisa).
 */
export const TABLAS_DEL_SITIO = [
  'events', 'sessions', 'visitors', 'payments', 'payment_claims', 'stripe_checkouts', 'funnels', 'bot_requests', 'bot_hits', 'gsc_daily',
  'domain_ratings', 'payment_attribution', 'payment_questions', 'client_attribution', 'rankings', 'referrers',
  'ia_preguntas', 'ia_respuestas', 'gsc_ia_diario', 'gsc_ia_paginas',
  'guardian404', 'guardian404_umbral',
  'seo_reportes', 'seo_articulos', 'seo_comentarios', 'seo_imagenes', 'seo_cambios', 'seo_descartes', 'seo_indexacion',
  'seo_contexto', 'seo_redirects', 'seo_comprador', 'ia_citadas',
  'sitio_agentes', 'sitio_ficha', 'trabajos',
  'cerebro_metas', 'cerebro_pruebas', 'cerebro_ideas', 'cerebro_numeros', 'cerebro_textos',
] as const;
