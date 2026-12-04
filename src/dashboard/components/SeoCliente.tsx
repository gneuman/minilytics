import { useState } from 'react';
import { api } from '../lib/api';

interface ClienteSeo {
  id: string;
  name: string;
  seo_incluido: number;
  seo_activo: number;
  creditos: number;
  llave_propia: number;
}

const usd = (n: number) => '$' + n.toFixed(2);

/**
 * SEO of a client: whether it's on (off = nothing that costs runs), whether their analyses are included in the service, their credits in USD (loaded
 * by hand for now) and their own DataForSEO key (BYOK), saved encrypted and never shown again.
 */
export function SeoCliente({ c, onChange }: { c: ClienteSeo; onChange: () => void }) {
  const [recarga, setRecarga] = useState({ monto: '', concepto: '' });
  const [llave, setLlave] = useState({ login: '', password: '' });
  const [abierto, setAbierto] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  async function hacer(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      const r: any = await fn();
      const err = r?.cuenta && 'error' in r.cuenta ? r.cuenta.error : null;
      setMsg(err ? { ok: false, texto: `Guardada, pero DataForSEO contesta: ${err}` } : { ok: true, texto: ok });
      onChange();
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-stone-100 bg-stone-50/60 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="font-medium">SEO con DataForSEO</span>
        <label className="flex items-center gap-1.5" title="Apagado, en sus sitios no corre nada que cueste (salud, competencia, investigación, agentes)">
          <input
            type="checkbox"
            checked={!!c.seo_activo}
            onChange={(e) =>
              hacer(
                () => api(`/api/clients/${c.id}`, { method: 'PATCH', json: { seo_activo: e.target.checked } }),
                e.target.checked ? 'SEO prendido: lo que cuesta se toma de sus créditos antes de correr.' : 'SEO apagado: no corre nada que cueste.',
              )
            }
          />
          SEO activo
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={!!c.seo_incluido}
            onChange={(e) =>
              hacer(() => api(`/api/clients/${c.id}`, { method: 'PATCH', json: { seo_incluido: e.target.checked } }), e.target.checked ? 'Incluido en su servicio.' : 'Ya no está incluido.')
            }
          />
          Incluido en su servicio (no paga créditos)
        </label>
        <span className="text-stone-600">
          Créditos: <b className="text-ink">{usd(c.creditos)} USD</b>
        </span>
        <span className="text-stone-600">Llave: {c.llave_propia ? 'la suya ✓' : 'la tuya'}</span>
        <button className="ml-auto text-xs text-stone-500 underline" onClick={() => setAbierto(!abierto)}>
          {abierto ? 'Cerrar' : 'Cargar créditos o su llave'}
        </button>
      </div>

      {abierto && (
        <div className="mt-4 space-y-4">
          <div>
            <div className="label">Cargar créditos (USD)</div>
            <div className="grid gap-2 sm:grid-cols-[120px_1fr_auto]">
              <input className="input" inputMode="decimal" placeholder="25" value={recarga.monto} onChange={(e) => setRecarga({ ...recarga, monto: e.target.value })} />
              <input
                className="input"
                placeholder="Concepto (ej. pago de transferencia 28-nov)"
                value={recarga.concepto}
                onChange={(e) => setRecarga({ ...recarga, concepto: e.target.value })}
              />
              <button
                className="btn"
                disabled={!Number(recarga.monto)}
                onClick={() =>
                  hacer(
                    () => api(`/api/clients/${c.id}/creditos`, { method: 'POST', json: { monto_usd: Number(recarga.monto), concepto: recarga.concepto || 'Recarga manual' } }),
                    'Créditos cargados.',
                  ).then(() => setRecarga({ monto: '', concepto: '' }))
                }
              >
                Cargar
              </button>
            </div>
            <p className="mt-1 text-xs text-stone-500">Para corregir, carga un monto negativo con su concepto.</p>
          </div>

          <div>
            <div className="label">Su propia llave de DataForSEO (opcional)</div>
            <p className="mb-2 text-xs text-stone-500">
              Con su llave, DataForSEO le cobra a su cuenta y tú le cobras el servicio (costo × el multiplicador de Ajustes). Se guarda cifrada y no se vuelve a mostrar.
            </p>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input className="input" placeholder="API login" autoComplete="off" value={llave.login} onChange={(e) => setLlave({ ...llave, login: e.target.value })} />
              <input
                className="input"
                type="password"
                placeholder="API password"
                autoComplete="new-password"
                value={llave.password}
                onChange={(e) => setLlave({ ...llave, password: e.target.value })}
              />
              <button
                className="btn"
                disabled={!llave.login || !llave.password}
                onClick={() => hacer(() => api(`/api/clients/${c.id}/dataforseo`, { method: 'PUT', json: llave }), 'Llave guardada.').then(() => setLlave({ login: '', password: '' }))}
              >
                Guardar
              </button>
            </div>
            {!!c.llave_propia && (
              <button
                className="mt-2 text-xs text-red-600 underline"
                onClick={() => confirm(`¿Quitar la llave de ${c.name}? Usará la tuya.`) && hacer(() => api(`/api/clients/${c.id}/dataforseo`, { method: 'DELETE' }), 'Llave quitada.')}
              >
                Quitar su llave
              </button>
            )}
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.texto}</p>}
    </div>
  );
}
