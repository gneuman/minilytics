import { useState } from 'react';
import { navigate } from '../App';
import { Favicon } from '../components/Icons';
import { Logo } from '../components/Logo';
import { SeoCliente } from '../components/SeoCliente';
import { api, type Site } from '../lib/api';
import { useApi } from '../lib/useApi';

interface Cliente {
  id: string;
  name: string;
  email: string;
  created_at: number;
  last_login_at: number | null;
  sitios: number;
  seo_incluido: number;
  creditos: number;
  llave_propia: number;
}

/** A readable password the admin can pass on (12 chars, no look-alike letters). */
function generarContrasena() {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(r, (n) => abc[n % abc.length]).join('');
}

/**
 * Client accounts: each client logs in with their email and a password you give them, and only
 * sees the sites you assign them, read-only. Their sites don't add up in your totals.
 */
export function Clientes() {
  const [reload, setReload] = useState(0);
  const { data: clientes } = useApi<Cliente[]>('/api/clients', reload);
  const { data: sites } = useApi<Site[]>('/api/sites', reload);
  const [nuevo, setNuevo] = useState({ name: '', email: '', password: generarContrasena() });
  const [creado, setCreado] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState('');
  const refrescar = () => setReload((r) => r + 1);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/clients', { method: 'POST', json: nuevo });
      setCreado({ email: nuevo.email.trim().toLowerCase(), password: nuevo.password });
      setNuevo({ name: '', email: '', password: generarContrasena() });
      refrescar();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function asignar(siteId: string, clientId: string | null) {
    await api(`/api/sites/${siteId}`, { method: 'PATCH', json: { client_id: clientId } });
    refrescar();
  }

  async function nuevaContrasena(c: Cliente) {
    const password = generarContrasena();
    await api(`/api/clients/${c.id}`, { method: 'PATCH', json: { password } });
    setCreado({ email: c.email, password });
  }

  async function borrar(c: Cliente) {
    if (!confirm(`¿Quitar el acceso de ${c.name}? Sus sitios regresan a tus sitios; no se borra ningún dato.`)) return;
    await api(`/api/clients/${c.id}`, { method: 'DELETE' });
    refrescar();
  }

  const libres = (sites ?? []).filter((s) => !s.client_id);
  const liga = window.location.origin;

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:py-12">
      <div className="flex items-center justify-between">
        <Logo />
        <button className="btn" onClick={() => navigate('/')}>
          ← Tus sitios
        </button>
      </div>
      <div>
        <h1 className="text-2xl font-semibold">Clientes</h1>
        <p className="mt-1 text-sm text-stone-500">
          Cada cliente entra a {liga} con su correo y la contraseña que le des, y solo ve los sitios que le asignes, sin poder cambiar nada. Sus
          sitios no se suman a tus totales.
        </p>
      </div>

      {creado && (
        <div className="card border-emerald-200 bg-emerald-50 p-4 text-sm">
          <div className="font-medium">Acceso listo. Mándale esto por un canal privado (no queda guardada la contraseña):</div>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 font-mono text-[13px]">{`Entra a ${liga}\nCorreo: ${creado.email}\nContraseña: ${creado.password}`}</pre>
          <button className="mt-2 text-xs text-stone-500 underline" onClick={() => setCreado(null)}>
            Ya lo copié
          </button>
        </div>
      )}

      <form onSubmit={crear} className="card grid gap-3 p-5 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <div>
          <label className="label">Nombre</label>
          <input className="input" value={nuevo.name} onChange={(e) => setNuevo({ ...nuevo, name: e.target.value })} placeholder="Ej. Ana López" />
        </div>
        <div>
          <label className="label">Correo</label>
          <input className="input" type="email" value={nuevo.email} onChange={(e) => setNuevo({ ...nuevo, email: e.target.value })} />
        </div>
        <div>
          <label className="label">Contraseña</label>
          <input className="input font-mono" value={nuevo.password} onChange={(e) => setNuevo({ ...nuevo, password: e.target.value })} />
        </div>
        <button className="btn-dark" disabled={!nuevo.name || !nuevo.email || nuevo.password.length < 10}>
          Crear acceso
        </button>
        {error && <p className="text-sm text-red-600 sm:col-span-4">{error}</p>}
      </form>

      {clientes?.map((c) => {
        const suyos = (sites ?? []).filter((s) => s.client_id === c.id);
        return (
          <div key={c.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{c.name}</div>
                <div className="text-sm text-stone-500">
                  {c.email} · {c.last_login_at ? `entró el ${new Date(c.last_login_at).toLocaleDateString('es-MX')}` : 'no ha entrado'}
                </div>
              </div>
              <div className="flex gap-2">
                <button className="btn text-xs" onClick={() => nuevaContrasena(c)}>
                  Nueva contraseña
                </button>
                <button className="btn text-xs text-red-600" onClick={() => borrar(c)}>
                  Quitar acceso
                </button>
              </div>
            </div>
            <div className="mt-4 space-y-2">
              {suyos.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-lg border border-stone-100 px-3 py-2 text-sm">
                  <Favicon domain={s.domain} size={16} />
                  <span className="flex-1 truncate">{s.domain}</span>
                  <button className="text-xs text-stone-500 hover:text-ink" onClick={() => asignar(s.id, null)}>
                    Regresar a mis sitios
                  </button>
                </div>
              ))}
              {!suyos.length && <div className="text-sm text-stone-400">Todavía no tiene sitios.</div>}
              {libres.length > 0 && (
                <select className="input w-auto" value="" onChange={(e) => e.target.value && asignar(e.target.value, c.id)}>
                  <option value="">+ Asignarle un sitio…</option>
                  {libres.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.domain}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <SeoCliente c={c} onChange={refrescar} />
          </div>
        );
      })}
      {clientes && !clientes.length && <div className="card p-8 text-center text-sm text-stone-500">Aún no tienes clientes con acceso.</div>}
    </div>
  );
}
