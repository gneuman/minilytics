import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

interface DfsEstado {
  configurado: boolean;
  origen: 'cloudflare' | 'minilytics' | 'cliente' | null;
  presupuesto: number;
  gasto: number;
  llamadas: number;
  deCache: number;
  pendientes: number;
  cuenta: { saldo: number } | { error: string } | null;
  topeEnCloudflare: boolean;
  llaveEnCloudflare: boolean;
  llaveEnMinilytics: boolean;
  tope: number | null;
  multiplicador: number;
  multiplicadorByok: number;
}

const usd = (n: number) => '$' + n.toFixed(2);

/**
 * DataForSEO for every site: the key (saved encrypted, never shown again), the monthly cap, what a
 * client pays (cost × 5 with your key, × 4 with theirs) and the balance ÷ that × (never the full credit).
 */
export function DataForSeoSection() {
  const esAdmin = useEsAdmin();
  const [reload, setReload] = useState(0);
  const { data } = useApi<DfsEstado>('/api/dataforseo', reload);
  const [llave, setLlave] = useState({ login: '', password: '' });
  const [num, setNum] = useState<{ tope: string; multiplicador: string; multiplicadorByok: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  useEffect(() => {
    if (data && !num) setNum({ tope: data.tope ? String(data.tope) : '', multiplicador: String(data.multiplicador), multiplicadorByok: String(data.multiplicadorByok) });
  }, [data, num]);

  async function guardar(body: Record<string, unknown>, ok: string) {
    setMsg(null);
    try {
      const r = await api<{ cuenta: DfsEstado['cuenta'] }>('/api/dataforseo', { method: 'PUT', json: body });
      const err = r.cuenta && 'error' in r.cuenta ? r.cuenta.error : null;
      setMsg(err ? { ok: false, texto: `Guardado, pero DataForSEO contesta: ${err}` } : { ok: true, texto: ok });
      setLlave({ login: '', password: '' });
      setReload((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    }
  }

  const cuenta = data?.cuenta;
  const saldoTexto = !cuenta ? '—' : 'error' in cuenta ? <span className="text-sm text-red-600">No se pudo leer</span> : `${usd(cuenta.saldo)} USD`;
  // A client sees only the balance: nothing about the spend, the cap, the key or what it's multiplied by.
  if (!esAdmin)
    return (
      <section className="card p-6">
        <h2 className="text-lg font-semibold">Saldo para SEO</h2>
        <div className="mt-2 text-2xl font-semibold">{data ? saldoTexto : '…'}</div>
      </section>
    );
  return (
    <section className="card p-6">
      <h2 className="text-lg font-semibold">DataForSEO</h2>
      <p className="mt-1 text-sm text-stone-500">
        Una sola llave para todo el SEO (posiciones, volumen, análisis). Todo va por la cola estándar: se pide y se recoge después, lo más barato.
      </p>
      {!data ? (
        <div className="mt-4 h-20 animate-pulse rounded-xl bg-stone-50" />
      ) : (
        <div className="mt-4 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Saldo para SEO</div>
              <div className="text-lg font-semibold">
                {saldoTexto}
              </div>
              {cuenta && 'error' in cuenta && <div className="mt-1 text-xs text-red-600">{cuenta.error}</div>}
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Gastado este mes (tu llave)</div>
              <div className="text-lg font-semibold">
                {usd(data.gasto)} <span className="text-sm font-normal text-stone-500">de {usd(data.presupuesto)}</span>
              </div>
              <div className="text-xs text-stone-500">
                {data.deCache} de {data.llamadas} respuestas sin costo (caché)
              </div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-xs text-stone-500">En cola</div>
              <div className="text-lg font-semibold">{data.pendientes}</div>
              <div className="text-xs text-stone-500">Se recogen solas cada día, o al volver a pedirlas</div>
            </div>
          </div>

          <div>
            <div className="label">Llave</div>
            {data.llaveEnCloudflare ? (
              <p className="text-sm text-stone-600">
                Se usa la llave puesta en Cloudflare (DATAFORSEO_LOGIN y DATAFORSEO_PASSWORD). Si la quitas de ahí, se usa la de aquí.
              </p>
            ) : (
              <p className="text-sm text-stone-600">
                {data.llaveEnMinilytics ? 'Guardada ✓ (cifrada; no se vuelve a mostrar). Para cambiarla, pon una nueva. ' : 'Todavía no hay llave. '}
                Está en app.dataforseo.com → API Access: el «API login» y la «API password», tal cual (no el Base64 ni la contraseña de tu cuenta).
              </p>
            )}
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input className="input" placeholder="API login" autoComplete="off" value={llave.login} onChange={(e) => setLlave({ ...llave, login: e.target.value })} />
              <input
                className="input"
                type="password"
                placeholder="API password"
                autoComplete="new-password"
                value={llave.password}
                onChange={(e) => setLlave({ ...llave, password: e.target.value })}
              />
              <button className="btn-dark" disabled={!llave.login || !llave.password} onClick={() => guardar(llave, 'Llave guardada. DataForSEO la aceptó.')}>
                Guardar
              </button>
            </div>
            {data.llaveEnMinilytics && (
              <button
                className="mt-2 text-xs text-red-600 underline"
                onClick={() => confirm('¿Quitar la llave guardada aquí?') && guardar({ borrarLlave: true }, 'Llave quitada.')}
              >
                Quitar la llave guardada aquí
              </button>
            )}
          </div>

          {num && (
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
              <div>
                <label className="label">Tope al mes (USD)</label>
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder="20"
                  value={num.tope}
                  disabled={data.topeEnCloudflare}
                  onChange={(e) => setNum({ ...num, tope: e.target.value })}
                />
                {data.topeEnCloudflare && <div className="mt-1 text-xs text-stone-500">Lo manda Cloudflare (DATAFORSEO_MONTHLY_BUDGET)</div>}
              </div>
              <div>
                <label className="label">Cliente con tu llave: costo ×</label>
                <input className="input" inputMode="decimal" value={num.multiplicador} onChange={(e) => setNum({ ...num, multiplicador: e.target.value })} />
              </div>
              <div>
                <label className="label">Cliente con su llave: costo ×</label>
                <input className="input" inputMode="decimal" value={num.multiplicadorByok} onChange={(e) => setNum({ ...num, multiplicadorByok: e.target.value })} />
              </div>
              <button
                className="btn"
                onClick={() =>
                  guardar(
                    { ...(data.topeEnCloudflare ? {} : { tope: num.tope }), multiplicador: num.multiplicador, multiplicadorByok: num.multiplicadorByok },
                    'Guardado.',
                  )
                }
              >
                Guardar
              </button>
            </div>
          )}
          <p className="text-xs text-stone-500">
            Con su propia llave el cliente paga DataForSEO directo; el ×{data.multiplicadorByok} es tu servicio. Un cliente «incluido» no paga créditos.
          </p>
          {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.texto}</p>}
        </div>
      )}
    </section>
  );
}
