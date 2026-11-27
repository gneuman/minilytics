import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../App';
import { Favicon } from '../components/Icons';
import { api, type Cliente, type CobroAtribucion, type Pieza, type Site } from '../lib/api';
import { currencyDecimals, fmtDateTime, fmtMoney } from '../lib/format';
import { useApi } from '../lib/useApi';

/**
 * "Por atribuir": payments with no visitor (Zoho, Deel, transfers). Pick the channel and the
 * D100 content pieces the sale came from; revenue is split equally between pieces.
 */
export function Atribuir({ siteId }: { siteId: string }) {
  const { data: sites } = useApi<Site[]>('/api/sites');
  const site = sites?.find((s) => s.id === siteId);
  const [tab, setTab] = useState<'pendientes' | 'hechas'>('pendientes');
  const [reload, setReload] = useState(0);
  const { data, loading } = useApi<{ pendientes: number; canales: string[]; referidos: string[]; cobros: CobroAtribucion[] }>(
    `/api/sites/${siteId}/atribucion?estado=${tab}`,
    reload,
  );
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:py-12">
      <div className="flex items-center justify-between gap-3">
        <button className="btn" onClick={() => navigate(`/site/${siteId}`)}>
          ← Dashboard
        </button>
        {site && (
          <div className="flex items-center gap-2 font-semibold">
            <Favicon domain={site.domain} size={22} /> {site.name}
          </div>
        )}
      </div>
      <div>
        <h1 className="text-2xl font-semibold">Ventas por atribuir</h1>
        <p className="mt-1 text-sm text-stone-500">
          Cobros que no se pudieron ligar a un visitante de la web. Elige de qué canal y de qué piezas de contenido salió cada venta; si
          eliges varias piezas, el ingreso se reparte en partes iguales.
        </p>
      </div>
      <div className="tabs">
        <button className={`tab ${tab === 'pendientes' ? 'tab-active' : ''}`} onClick={() => setTab('pendientes')}>
          Por atribuir {data && tab === 'pendientes' ? <span className="text-stone-400">{data.pendientes}</span> : null}
        </button>
        <button className={`tab ${tab === 'hechas' ? 'tab-active' : ''}`} onClick={() => setTab('hechas')}>
          Ya atribuidas
        </button>
      </div>

      <div className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
        {data?.cobros.map((c) => (
          <Cobro
            key={c.id}
            c={c}
            site={site}
            canales={data.canales}
            referidos={data.referidos}
            open={open === c.id}
            onToggle={() => setOpen(open === c.id ? null : c.id)}
            onDone={() => {
              setOpen(null);
              setReload((r) => r + 1);
            }}
          />
        ))}
        {data && !data.cobros.length && (
          <div className="card p-10 text-center text-stone-500">{tab === 'pendientes' ? 'No hay ventas por atribuir. 🎉' : 'Aún no atribuyes ninguna venta.'}</div>
        )}
        {!data && <div className="card h-24 animate-pulse bg-stone-50" />}
      </div>
    </div>
  );
}

function Cobro({
  c,
  site,
  canales,
  referidos,
  open,
  onToggle,
  onDone,
}: {
  c: CobroAtribucion;
  site?: Site;
  canales: string[];
  referidos: string[];
  open: boolean;
  onToggle: () => void;
  onDone: () => void;
}) {
  const money = fmtMoney(c.amount, c.currency, currencyDecimals(c.currency));
  const hecha = !!c.status;
  return (
    <div className="card overflow-hidden">
      <button className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-stone-50" onClick={onToggle}>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{c.name || c.email || 'Sin nombre'}</div>
          {c.cliente && <LtvLinea cliente={c.cliente} currency={c.currency} />}
          <div className="text-xs text-stone-500">
            {fmtDateTime(c.ts, site?.timezone ?? 'UTC')} · {c.provider}
            {c.email && c.email !== c.name ? ` · ${c.email}` : ''}
          </div>
          {hecha && (
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
              {c.via === 'cliente' && <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-700">Por cliente</span>}
              {c.status === 'unknown' ? (
                <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-stone-600">No sé</span>
              ) : (
                <>
                  {c.channel && (
                    <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-violet-700">
                      {c.channel}
                      {c.referido ? ` · ${c.referido}` : ''}
                    </span>
                  )}
                  {c.pieces?.map((p) => (
                    <span key={p.ref} className="max-w-[260px] truncate rounded-md bg-orange-50 px-1.5 py-0.5 text-orange-700" title={p.titulo}>
                      {p.titulo}
                    </span>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="font-semibold tabular-nums">{money}</div>
          <div className="text-xs text-stone-500">{open ? 'Cerrar' : hecha ? 'Cambiar' : 'Atribuir →'}</div>
        </div>
      </button>
      {open && <Editor c={c} canales={canales} referidos={referidos} siteId={site?.id ?? ''} onDone={onDone} />}
    </div>
  );
}

const TIPO_CLAVE: Record<string, string> = { cliente: 'Cliente', deal: 'Deal HubSpot', email: 'Correo', empresa: 'Empresa' };

/** Channels that ask who: the person who referred the sale, or where it came from. */
const PREGUNTA_QUIEN: Record<string, { label: string; placeholder: string }> = {
  Referido: { label: '¿Quién te refirió?', placeholder: 'Ej. Moshe Drezner' },
  Otro: { label: '¿De dónde vino?', placeholder: 'Ej. directorio de proveedores, grupo de WhatsApp…' },
  'Evento o plática': { label: '¿Qué evento o quién te invitó?', placeholder: 'Ej. plática en Canacintra' },
};

export function Editor({
  c,
  canales,
  referidos = [],
  siteId,
  onDone,
}: {
  c: CobroAtribucion;
  canales: string[];
  referidos?: string[];
  siteId: string;
  onDone: () => void;
}) {
  const [referido, setReferido] = useState(c.referido ?? '');
  const { data: piezas } = useApi<(Pieza & { ts: number })[]>(`/api/sites/${siteId}/atribucion/piezas?antes=${c.ts}&dias=120`);
  const [canal, setCanal] = useState<string>(c.channel ?? '');
  const [elegidas, setElegidas] = useState<Pieza[]>(c.pieces ?? []);
  const [buscar, setBuscar] = useState('');
  const [nota, setNota] = useState(c.note ?? '');
  // Remember for the client by default, so recurring payments don't need to be attributed again.
  const [claves, setClaves] = useState<string[]>(c.status ? [] : c.claves.map((k) => k.key));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Picking a piece fills the channel when it's still empty.
  useEffect(() => {
    if (!canal && elegidas[0]?.canal) {
      const match = canales.find((x) => x.toLowerCase() === String(elegidas[0].canal).toLowerCase());
      if (match) setCanal(match);
    }
  }, [elegidas, canal, canales]);

  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (piezas ?? []).filter((p) => !q || p.titulo.toLowerCase().includes(q) || (p.canal ?? '').toLowerCase().includes(q));
  }, [piezas, buscar]);

  const toggle = (p: Pieza) =>
    setElegidas((e) => (e.some((x) => x.ref === p.ref) ? e.filter((x) => x.ref !== p.ref) : [...e, { ref: p.ref, titulo: p.titulo, canal: p.canal, link: p.link }]));

  async function guardar(status: 'attributed' | 'unknown') {
    setError('');
    setSaving(true);
    try {
      await api(`/api/sites/${siteId}/atribucion/${encodeURIComponent(c.id)}`, {
        method: 'PUT',
        json: { status, channel: canal || null, pieces: elegidas, note: nota, claves, referido: PREGUNTA_QUIEN[canal] ? referido.trim() || null : null },
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function quitar() {
    const regla = c.via === 'cliente' && c.client_key ? `?cliente=${encodeURIComponent(c.client_key)}` : '';
    await api(`/api/sites/${siteId}/atribucion/${encodeURIComponent(c.id)}${regla}`, { method: 'DELETE' });
    onDone();
  }

  const parte = elegidas.length ? fmtMoney(Math.round(c.amount / elegidas.length), c.currency, currencyDecimals(c.currency)) : null;

  return (
    <div className="space-y-4 border-t border-stone-100 bg-stone-50/50 px-5 py-4">
      <div>
        <div className="label">Canal</div>
        <div className="flex flex-wrap gap-1.5">
          {canales.map((x) => (
            <button
              key={x}
              className={`rounded-lg border px-2.5 py-1 text-sm ${canal === x ? 'border-ink bg-ink text-white' : 'border-stone-200 bg-white hover:bg-stone-100'}`}
              onClick={() => setCanal(canal === x ? '' : x)}
            >
              {x}
            </button>
          ))}
        </div>
      </div>

      {PREGUNTA_QUIEN[canal] && (
        <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3">
          <label className="label">{PREGUNTA_QUIEN[canal].label}</label>
          <input
            className="input"
            list={`referidos-${c.id}`}
            placeholder={PREGUNTA_QUIEN[canal].placeholder}
            value={referido}
            onChange={(e) => setReferido(e.target.value)}
            autoFocus
          />
          <datalist id={`referidos-${c.id}`}>
            {referidos.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-stone-500">Así ves cuánto te genera cada persona. Si la venta llegó con ?ref= o una UTM de referido, se pone solo.</p>
        </div>
      )}

      <div>
        <div className="flex items-end justify-between gap-3">
          <div className="label mb-0">
            Piezas de contenido <span className="font-normal text-stone-400">(publicadas en los 120 días antes de la venta)</span>
          </div>
          {parte && <span className="text-xs text-stone-500">{parte} a cada una</span>}
        </div>
        {elegidas.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {elegidas.map((p) => (
              <button key={p.ref} className="max-w-[320px] truncate rounded-md bg-orange-100 px-2 py-0.5 text-xs text-orange-800" onClick={() => toggle(p)} title="Quitar">
                {p.titulo} ✕
              </button>
            ))}
          </div>
        )}
        <input className="input mt-2" placeholder="Buscar por título o red" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <div className="mt-2 max-h-[280px] overflow-y-auto rounded-xl border border-stone-200 bg-white">
          {!piezas && <div className="p-4 text-sm text-stone-400">Cargando…</div>}
          {piezas && !lista.length && <div className="p-4 text-sm text-stone-400">No hay piezas de D100 en esas fechas.</div>}
          {lista.map((p) => {
            const on = elegidas.some((x) => x.ref === p.ref);
            return (
              <label key={p.ref} className={`flex cursor-pointer items-start gap-3 border-b border-stone-100 px-3 py-2 text-sm last:border-0 ${on ? 'bg-orange-50' : 'hover:bg-stone-50'}`}>
                <input type="checkbox" className="mt-1" checked={on} onChange={() => toggle(p)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{p.titulo}</span>
                  <span className="text-xs text-stone-400">
                    {new Date(p.ts).toLocaleDateString()} · {p.canal ?? '—'}
                    {p.link && (
                      <>
                        {' · '}
                        <a className="underline" href={p.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                          ver
                        </a>
                      </>
                    )}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <div className="label">Nota (opcional)</div>
        <input className="input" placeholder="Ej. nos conoció en la plática de Canacintra" value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>

      {c.claves.length > 0 && (
        <div>
          <div className="label">Aplicar a todas las ventas de este cliente</div>
          <p className="mb-2 text-xs text-stone-500">Las ventas pasadas y futuras que coincidan en cualquiera de estos datos quedan atribuidas igual, sin volver a preguntar.</p>
          <div className="flex flex-wrap gap-1.5">
            {c.claves.map((k) => {
              const on = claves.includes(k.key);
              return (
                <label key={k.key} className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${on ? 'border-sky-300 bg-sky-50' : 'border-stone-200 bg-white'}`}>
                  <input type="checkbox" checked={on} onChange={() => setClaves((x) => (on ? x.filter((y) => y !== k.key) : [...x, k.key]))} />
                  <span className="text-stone-400">{TIPO_CLAVE[k.key.split(':')[0]] ?? k.key.split(':')[0]}</span> {k.label}
                </label>
              );
            })}
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {c.status && (
          <button className="btn mr-auto" onClick={quitar}>
            {c.via === 'cliente' ? 'Quitar la regla del cliente' : 'Regresar a por atribuir'}
          </button>
        )}
        <button className="btn" onClick={() => guardar('unknown')} disabled={saving}>
          No sé
        </button>
        <button className="btn-dark" onClick={() => guardar('attributed')} disabled={saving || (!canal && !elegidas.length)}>
          Guardar
        </button>
      </div>
    </div>
  );
}

/** "LTV 245,000 MXN · 7 ventas desde mar 2025" */
export function LtvLinea({ cliente, currency }: { cliente: Cliente; currency: string }) {
  if (cliente.ventas < 1) return null;
  return (
    <div className="text-xs text-emerald-700">
      LTV {fmtMoney(cliente.ltv, currency, currencyDecimals(currency))} · {cliente.ventas} {cliente.ventas === 1 ? 'venta' : 'ventas'} desde{' '}
      {new Date(cliente.desde).toLocaleDateString('es-MX', { month: 'short', year: 'numeric' })}
    </div>
  );
}
