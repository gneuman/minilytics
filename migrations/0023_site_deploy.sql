-- Cada sitio dice a qué repo de GitHub commitea el agente y a qué proyecto de
-- Cloudflare se despliega. Antes vivía hardcodeado en la skill de Simón (solo
-- gnb-website); con esto el publicador sirve a cualquier sitio sin tocar código.
-- Los secretos (PAT de GitHub, token de Cloudflare) NO viven aquí: van en n8n /
-- GitHub Secrets. Aquí solo el destino, que no es secreto.
ALTER TABLE sitio_ficha ADD COLUMN repo_github TEXT;     -- "gneuman/gnb-website"
ALTER TABLE sitio_ficha ADD COLUMN repo_ruta_blog TEXT;  -- "src/content/blog"
ALTER TABLE sitio_ficha ADD COLUMN cf_account_id TEXT;   -- cuenta de Cloudflare
ALTER TABLE sitio_ficha ADD COLUMN cf_proyecto TEXT;     -- nombre del Worker/Pages
