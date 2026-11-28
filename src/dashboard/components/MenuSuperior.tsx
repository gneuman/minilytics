import { navigate } from '../App';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { useEsAdmin } from '../lib/yo';
import { Logo } from './Logo';

/**
 * The menu that is always on top, on every page: sites, agents and clients (admin), and log out.
 * Pages don't repeat these buttons; they only add their own actions.
 */
export function MenuSuperior({ path }: { path: string }) {
  const esAdmin = useEsAdmin();
  const t = useT();
  const enlaces = [
    { a: '/', texto: 'Sitios', activo: path === '/' || path.startsWith('/site/') },
    ...(esAdmin
      ? [
          { a: '/agentes', texto: 'Agentes', activo: path.startsWith('/agentes') },
          { a: '/clientes', texto: 'Clientes', activo: path.startsWith('/clientes') },
        ]
      : []),
  ];

  async function salir() {
    await api('/api/auth/logout', { method: 'POST' });
    window.dispatchEvent(new Event('ml:logout'));
  }

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#f8f6f3]/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1480px] items-center gap-3 px-3 py-2.5 sm:px-6">
        <button className="shrink-0" onClick={() => navigate('/')} aria-label="Inicio">
          <span className="hidden sm:block">
            <Logo small />
          </span>
          <svg className="sm:hidden" width={24} height={24} viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1c1917" />
            <path d="M8 22l5-7 4 4 7-10" stroke="#e07b5f" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {enlaces.map((e) => (
            <button
              key={e.a}
              onClick={() => navigate(e.a)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium ${e.activo ? 'bg-white text-ink shadow-sm ring-1 ring-stone-200' : 'text-stone-600 hover:bg-white/70 hover:text-ink'}`}
            >
              {e.texto}
            </button>
          ))}
        </nav>
        <button className="shrink-0 text-sm text-stone-500 hover:text-ink" onClick={salir}>
          {t('sites.logOut')}
        </button>
      </div>
    </header>
  );
}
