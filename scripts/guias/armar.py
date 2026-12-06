# Arma las guías estáticas de Timón (public/guias/) desde guias.json. Correr: python3 scripts/guias/armar.py
import json, html, os
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT=os.path.join(ROOT,'public','guias')
os.makedirs(OUT, exist_ok=True)
CSS='''*{box-sizing:border-box}body{margin:0;background:#f8f6f3;color:#1c1917;font-family:"Bricolage Grotesque",ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased;line-height:1.6}
a{color:#1c1917}a:hover{color:#9a3412}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}.texto{max-width:720px;margin:0 auto;padding:0 24px}
header.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;padding:20px 0}
.logo{display:flex;align-items:center;gap:10px;font-weight:600;font-size:19px;text-decoration:none}
nav{display:flex;flex-wrap:wrap;gap:22px;align-items:center;font-size:15px}nav a{text-decoration:none}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 18px;border-radius:12px;font-weight:600;text-decoration:none;border:1px solid #e7e5e4;background:#fff}
.btn-dark{background:#1c1917;color:#fff;border-color:#1c1917}.btn-dark:hover{color:#fff;background:#44403c}
.migas{font-size:14px;color:#78716c;margin:24px 0 8px}.migas a{color:#78716c}
h1{font-size:clamp(32px,5vw,46px);line-height:1.1;margin:0 0 16px}
.corto{background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:20px 22px;margin:24px 0}
.corto b{display:block;margin-bottom:6px}
h2{font-size:26px;line-height:1.25;margin:40px 0 10px}
p,li{font-size:18px;color:#292524}ul,ol{padding-left:22px}
code{background:#efedea;border-radius:6px;padding:1px 6px;font-size:16px}
.tabla{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:16px;background:#fff;border:1px solid #e7e5e4;border-radius:12px}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #e7e5e4;vertical-align:top}th{font-weight:600}
.cta{background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:24px;margin:40px 0;display:flex;flex-direction:column;gap:12px}
.cta p{margin:0}
details{border-bottom:1px solid #e7e5e4;padding:14px 0}summary{font-size:18px;font-weight:600;cursor:pointer}details p{margin:8px 0 0}
.lista-guias{list-style:none;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.lista-guias a{display:block;height:100%;background:#fff;border:1px solid #e7e5e4;border-radius:14px;padding:18px;text-decoration:none}
.lista-guias b{display:block;font-size:18px;margin-bottom:4px}.lista-guias span{font-size:15px;color:#57534e}
footer{border-top:1px solid #e7e5e4;margin-top:72px}footer .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;padding:24px;font-size:14px;color:#78716c}
@media (max-width:720px){.lista-guias{grid-template-columns:minmax(0,1fr)}}
'''
open(f'{OUT}/estilo.css','w').write(CSS)

HEAD='''<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{meta}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="https://analitica.gnb.mx{ruta}">
<meta property="og:title" content="{meta}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="https://analitica.gnb.mx{ruta}">
<meta property="og:type" content="{ogtype}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%231c1917'/><path d='M8 22l5-7 4 4 7-10' stroke='%23e07b5f' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,500;12..96,600;12..96,700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/guias/estilo.css">
{schema}
</head>
<body>
<div class="wrap">
<header class="top">
<a class="logo" href="/" aria-label="Timón, inicio"><svg aria-hidden="true" width="30" height="30" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#1c1917"/><path d="M8 22l5-7 4 4 7-10" stroke="#e07b5f" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Timón</a>
<nav aria-label="Principal"><a href="/#como-funciona">Cómo funciona</a><a href="/guias/">Guías</a><a class="btn" href="/entrar/">Entrar</a></nav>
</header>
</div>
<main class="texto">
'''
FOOT='''</main>
<footer><div class="wrap"><span>Timón, de GNB Analytics · <a href="https://www.gabrielneuman.com/aviso-de-privacidad/">Aviso de privacidad</a></span><span><a href="/guias/">Todas las guías</a></span></div></footer>
</body>
</html>
'''
CTA='''<div class="cta">
<p><b>¿Quieres que te digan cuáles de tus páginas tienen este problema y qué hacer con cada una?</b></p>
<p>Timón revisa tus páginas importantes con la inspección de URLs de Google cada semana, separa lo que hay que arreglar de lo que es normal y te lo pone como el siguiente paso, con quién lo hace.</p>
<div><a class="btn btn-dark" href="/">Conoce Timón</a></div>
</div>
'''
G=json.load(open(os.path.join(ROOT,'scripts','guias','guias.json')))
def esc(s): return html.escape(s, quote=True)
for g in G:
    ruta=f"/guias/{g['slug']}/"
    faq={"@context":"https://schema.org","@graph":[
      {"@type":"Article","headline":g['h1'],"description":g['desc'],"inLanguage":"es-MX","url":"https://analitica.gnb.mx"+ruta,"author":{"@type":"Person","name":"Gabriel Neuman","url":"https://www.gabrielneuman.com/"},"datePublished":"2026-12-06","dateModified":"2026-12-06"},
      {"@type":"FAQPage","mainEntity":[{"@type":"Question","name":q,"acceptedAnswer":{"@type":"Answer","text":a}} for q,a in g['faq']]},
      {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Timón","item":"https://analitica.gnb.mx/"},{"@type":"ListItem","position":2,"name":"Guías","item":"https://analitica.gnb.mx/guias/"},{"@type":"ListItem","position":3,"name":g['corto'],"item":"https://analitica.gnb.mx"+ruta}]}]}
    s=HEAD.format(meta=esc(g['meta']),desc=esc(g['desc']),ruta=ruta,ogtype='article',schema='<script type="application/ld+json">'+json.dumps(faq,ensure_ascii=False)+'</script>')
    s+=f'<p class="migas"><a href="/">Timón</a> › <a href="/guias/">Guías</a></p>\n<h1>{g["h1"]}</h1>\n'
    s+='<div class="corto"><b>En corto</b>'+''.join(f'<p style="margin:0 0 6px">{x}</p>' for x in g['resumen'])+'</div>\n'
    s+=g['cuerpo']+'\n'+CTA
    s+='<h2>Preguntas frecuentes</h2>\n'+''.join(f'<details><summary>{esc(q)}</summary><p>{a}</p></details>\n' for q,a in g['faq'])
    rel=[x for x in G if x['slug']!=g['slug']][:4]
    s+='<h2>Otras guías de Search Console</h2>\n<ul class="lista-guias">'+''.join(f'<li><a href="/guias/{x["slug"]}/"><b>{x["corto"]}</b><span>{x["sub"]}</span></a></li>' for x in rel)+'</ul>\n'
    s+=FOOT
    os.makedirs(f'{OUT}/{g["slug"]}',exist_ok=True); open(f'{OUT}/{g["slug"]}/index.html','w').write(s)
# índice
meta='Errores de Search Console en español: qué significan'
desc='Guías en español de los estados de indexación de Google Search Console: qué significa cada uno, cuándo es normal y qué hacer para que tu página aparezca.'
s=HEAD.format(meta=meta,desc=desc,ruta='/guias/',ogtype='website',schema='')
s+='<p class="migas"><a href="/">Timón</a> › Guías</p>\n<h1>Errores de Search Console, explicados en español</h1>\n<p>Cada estado del informe de indexación de páginas, qué quiere decir, cuándo es normal y qué hacer cuando no lo es. Sin tecnicismos de más.</p>\n'
s+='<ul class="lista-guias">'+''.join(f'<li><a href="/guias/{x["slug"]}/"><b>{x["corto"]}</b><span>{x["sub"]}</span></a></li>' for x in G)+'</ul>\n'+CTA+FOOT
open(f'{OUT}/index.html','w').write(s)
print('ok', len(G), [len(g['meta']) for g in G], [len(g['desc']) for g in G], len(meta), len(desc))
