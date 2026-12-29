import { useEffect, useState } from 'react';
import { navigate } from '../App';
import { api, type Site } from '../lib/api';
import { useT } from '../lib/i18n';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';
import { Favicon } from './Icons';
import { Logo } from './Logo';

/**
 * The menu that is always on top, on every page: the site picker (to jump between sites fast),
 * the site's own sections when you are in one, agents and clients (admin), and log out.
 * Pages don't repeat these buttons; they only add their own actions.
 */
export function MenuSuperior({ path }: { path: string }) {
  const esAdmin = useEsAdmin();
  const t = useT();
  const { data: sites } = useApi<Site[]>('/api/sites');
  const m = /^\/site\/([\w-]+)(\/.*)?$/.exec(path);
  const siteId = m?.[1] ?? null;
  const resto = m?.[2] ?? '';
  const site = sites?.find((s) => s.id === siteId);
  // How many drafts wait on Gabriel in this site: shown on the «Por aprobar» tab.
  const [aviso, setAviso] = useState(0);
  useEffect(() => {
    const f = () => setAviso((x) => x + 1);
    window.addEventListener('ml:por-aprobar', f);
    return () => window.removeEventListener('ml:por-aprobar', f);
  }, []);
  const { data: pendientes } = useApi<Array<{ estado: string }>>(siteId && esAdmin ? `/api/sites/${siteId}/seo/por-aprobar` : null, aviso);
  const esperan = pendientes?.filter((p) => p.estado === 'borrador').length ?? 0;

  const generales = [
    { a: '/', texto: t('nav.sites'), activo: path === '/' },
    { a: '/paginas', texto: t('nav.allPages'), activo: path.startsWith('/paginas') },
    ...(esAdmin
      ? [
          { a: '/agentes', texto: t('nav.agents'), activo: path.startsWith('/agentes') },
          { a: '/clientes', texto: t('nav.clients'), activo: path.startsWith('/clientes') },
        ]
      : []),
  ];
  const delSitio = siteId
    ? [
        { a: `/site/${siteId}`, texto: t('nav.overview'), activo: resto === '' || resto === '/' },
        { a: `/site/${siteId}/cerebro`, texto: t('nav.brain'), activo: resto.startsWith('/cerebro') },
        { a: `/site/${siteId}/paginas`, texto: t('nav.pages'), activo: resto.startsWith('/paginas') },
        { a: `/site/${siteId}/flujos`, texto: t('nav.flows'), activo: resto.startsWith('/flujos') },
        { a: `/site/${siteId}/seo/reportes`, texto: t('nav.reports'), activo: resto.startsWith('/seo/reportes') },
        { a: `/site/${siteId}/ia`, texto: t('nav.aiVisibility'), activo: resto.startsWith('/ia') },
        { a: `/site/${siteId}/404`, texto: t('nav.404'), activo: resto.startsWith('/404') },
        ...(esAdmin
          ? [
              { a: `/site/${siteId}/por-aprobar`, texto: t('nav.toApprove'), activo: resto.startsWith('/por-aprobar'), cuenta: esperan },
              { a: `/site/${siteId}/atribuir`, texto: t('nav.attribution'), activo: resto.startsWith('/atribuir') },
              { a: `/site/${siteId}/settings`, texto: t('nav.settings'), activo: resto.startsWith('/settings') },
            ]
          : []),
      ]
    : [];

  /** Switching site keeps you in the same section (reports stay reports, settings stay settings). */
  function cambiarSitio(id: string) {
    if (!id) return;
    const seccion = resto.startsWith('/paginas') ? '/paginas' : resto.startsWith('/flujos') ? '/flujos' : resto.startsWith('/seo/reportes') ? '/seo/reportes' : resto.startsWith('/ia') ? '/ia' : resto.startsWith('/404') ? '/404' : resto.startsWith('/cerebro') ? '/cerebro' : resto.startsWith('/por-aprobar') ? '/por-aprobar' : resto.startsWith('/atribuir') ? '/atribuir' : resto.startsWith('/settings') ? '/settings' : '';
    navigate(`/site/${id}${seccion}`);
  }

  async function salir() {
    await api('/api/auth/logout', { method: 'POST' });
    window.dispatchEvent(new Event('ml:logout'));
  }

  const boton = (activo: boolean) =>
    `shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${activo ? 'bg-white text-ink shadow-sm ring-1 ring-stone-200' : 'text-stone-600 hover:bg-white/70 hover:text-ink'}`;

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#f8f6f3]/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-2 px-3 py-2 sm:flex-nowrap sm:gap-3 sm:px-6">
        <button className="shrink-0" onClick={() => navigate('/')} aria-label="Inicio">
          <span className="hidden lg:block">
            <Logo small />
          </span>
          <svg className="lg:hidden" width={24} height={24} viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1c1917" />
            <path d="M8 22l5-7 4 4 7-10" stroke="#e07b5f" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {sites && sites.length > 0 && (
          <label className="flex min-w-0 shrink items-center gap-1.5 rounded-lg bg-white px-2 py-1 shadow-sm ring-1 ring-stone-200">
            {site ? <Favicon domain={site.domain} size={16} /> : null}
            <select
              className="min-w-0 max-w-[11rem] cursor-pointer truncate bg-transparent py-0.5 text-sm font-medium outline-none sm:max-w-[16rem]"
              value={siteId ?? ''}
              onChange={(e) => cambiarSitio(e.target.value)}
              aria-label="Cambiar de sitio"
            >
              {!siteId && <option value="">Ir a un sitio…</option>}
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.client_id ? ` · ${t('nav.client')}` : ''}
                </option>
              ))}
            </select>
          </label>
        )}

        <nav className="order-last -mx-1 flex w-full min-w-0 gap-1 overflow-x-auto px-1 sm:order-none sm:mx-0 sm:w-auto sm:flex-1 sm:px-0">
          {delSitio.map((e) => (
            <button key={e.a} onClick={() => navigate(e.a)} className={boton(e.activo)}>
              {e.texto}
              {'cuenta' in e && !!e.cuenta && <span className="ml-1.5 rounded-full bg-[#e07b5f] px-1.5 py-0.5 text-[11px] font-semibold text-white">{e.cuenta}</span>}
            </button>
          ))}
          {delSitio.length > 0 && <span className="mx-1 my-1.5 w-px shrink-0 bg-stone-200" />}
          {generales.map((e) => (
            <button key={e.a} onClick={() => navigate(e.a)} className={boton(e.activo)}>
              {e.texto}
            </button>
          ))}
        </nav>
        <button className="ml-auto shrink-0 text-sm text-stone-500 hover:text-ink sm:ml-0" onClick={salir}>
          {t('sites.logOut')}
        </button>
      </div>
    </header>
  );
}
