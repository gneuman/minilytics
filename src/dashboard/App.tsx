import { useEffect, useState } from 'react';
import { api } from './lib/api';
import { YoContext, type Yo } from './lib/yo';
import { MenuSuperior } from './components/MenuSuperior';
import { Agentes } from './pages/Agentes';
import { Cerebro } from './pages/Cerebro';
import { Atribuir } from './pages/Atribuir';
import { Clientes } from './pages/Clientes';
import { Referidor } from './pages/Referidor';
import { ReportesSeo } from './pages/ReportesSeo';
import { Flujos } from './pages/Flujos';
import { Guardian404 } from './pages/Guardian404';
import { PaginasSeo } from './pages/PaginasSeo';
import { PorAprobar } from './pages/PorAprobar';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Settings } from './pages/Settings';
import { Sites } from './pages/Sites';
import { VisibilidadIa } from './pages/VisibilidadIa';

export function navigate(to: string) {
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

export function App() {
  const path = usePath();
  const [auth, setAuth] = useState<boolean | null>(null);
  const [yo, setYo] = useState<Yo>({ role: 'admin', name: null });

  function cargar() {
    api<{ loggedIn: boolean; role: 'admin' | 'client' | null; name: string | null }>('/api/auth/me').then(
      (r) => {
        setYo({ role: r.role ?? 'admin', name: r.name });
        setAuth(r.loggedIn);
      },
      () => setAuth(false),
    );
  }
  useEffect(() => {
    cargar();
    const out = () => setAuth(false);
    window.addEventListener('ml:logout', out);
    return () => window.removeEventListener('ml:logout', out);
  }, []);

  // Quien entra desde /entrar/ (el login) aterriza en sus sitios.
  useEffect(() => {
    if (auth && /^\/entrar\/?$/.test(path)) navigate('/');
  }, [auth, path]);

  // A referrer's private page needs no login.
  const ref = /^\/r\/([\w-]+)\/?$/.exec(path);
  if (ref) return <Referidor token={ref[1]} />;
  // Un panel público de solo lectura tampoco: se ve como cliente (sin nada de administrador).
  const share = /^\/share\/([a-z0-9]+)\/?$/.exec(path);
  if (share)
    return (
      <YoContext.Provider value={{ role: 'client', name: null }}>
        <Dashboard shareToken={share[1]} />
      </YoContext.Provider>
    );
  if (auth === null) return null;
  if (!auth) return <Login onLogin={cargar} />;
  return (
    <YoContext.Provider value={yo}>
      <MenuSuperior path={path} />
      <Rutas path={path} admin={yo.role === 'admin'} />
    </YoContext.Provider>
  );
}

function Rutas({ path, admin }: { path: string; admin: boolean }) {
  if (admin && /^\/clientes\/?$/.test(path)) return <Clientes />;
  if (admin && /^\/agentes\/?$/.test(path)) return <Agentes />;

  if (/^\/paginas\/?$/.test(path)) return <PaginasSeo key="todos" />;
  const paginas = /^\/site\/([\w-]+)\/paginas\/?$/.exec(path);
  if (paginas) return <PaginasSeo key={paginas[1]} siteId={paginas[1]} />;

  // Settings and attribution are for the admin; a client reading a link to them lands on the dashboard.
  const settings = /^\/site\/([\w-]+)\/settings\/?$/.exec(path);
  if (settings) return admin ? <Settings siteId={settings[1]} /> : <Dashboard siteId={settings[1]} />;
  const atribuir = /^\/site\/([\w-]+)\/atribuir\/?$/.exec(path);
  if (atribuir) return admin ? <Atribuir siteId={atribuir[1]} /> : <Dashboard siteId={atribuir[1]} />;
  const porAprobar = /^\/site\/([\w-]+)\/por-aprobar(?:\/([\w-]+)\/(\d+))?\/?$/.exec(path);
  if (porAprobar) return <PorAprobar siteId={porAprobar[1]} reporteId={porAprobar[2]} n={porAprobar[3] ? Number(porAprobar[3]) : undefined} />;
  const reportes = /^\/site\/([\w-]+)\/seo\/reportes(?:\/([\w-]+))?\/?$/.exec(path);
  if (reportes) return <ReportesSeo siteId={reportes[1]} reporteId={reportes[2]} />;
  const flujos = /^\/site\/([\w-]+)\/flujos\/?$/.exec(path);
  if (flujos) return <Flujos siteId={flujos[1]} />;
  const ia = /^\/site\/([\w-]+)\/ia\/?$/.exec(path);
  if (ia) return <VisibilidadIa siteId={ia[1]} />;
  const cerebro = /^\/site\/([\w-]+)\/cerebro\/?$/.exec(path);
  if (cerebro) return <Cerebro siteId={cerebro[1]} />;
  const g404 = /^\/site\/([\w-]+)\/404\/?$/.exec(path);
  if (g404) return <Guardian404 siteId={g404[1]} />;
  const site = /^\/site\/([\w-]+)\/?$/.exec(path);
  if (site) return <Dashboard siteId={site[1]} />;
  return <Sites />;
}
