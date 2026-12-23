import { useEffect, useMemo, useState } from 'react';
import { navigate } from '../App';
import { Delta, DeltaAbs } from '../components/Delta';
import { api, type SeoPagina, type SeoPaginas, type Site } from '../lib/api';
import { bucketLabel, fmtNumber } from '../lib/format';

type Vista = 'prioridad' | 'cuidar' | 'todas' | 'baja' | 'sube' | 'nueva';
type Orden = 'prioridad' | 'cambio' | 'impresiones' | 'clics' | 'posicion';
type Fila = SeoPagina & { sitio: SeoPaginas['sitio']; rangos: SeoPaginas['semanas'] };

const ESTADO: Record<SeoPagina['estado'], [string, string]> = {
  pagina1: ['Página 1', 'bg-emerald-50 text-emerald-700 ring-emerald-200'],
  pagina2: ['Página 2', 'bg-amber-50 text-amber-700 ring-amber-200'],
  lejos: ['Página 3 o más', 'bg-stone-100 text-stone-600 ring-stone-200'],
  sin_aparecer: ['Ya no aparece', 'bg-red-50 text-red-700 ring-red-200'],
};
const TENDENCIA: Record<SeoPagina['tendencia'], [string, string]> = {
  baja: ['▼ Baja', 'text-red-600'],
  sube: ['▲ Sube', 'text-emerald-600'],
  nueva: ['★ Nueva', 'text-violet-600'],
  estable: ['Estable', 'text-stone-500'],
  pocos_datos: ['Pocos datos', 'text-stone-400'],
};
const PRIORIDAD: Record<NonNullable<SeoPagina['prioridad']>['tipo'], string> = { recuperar: 'Recuperar', cuidar: 'Cayó esta semana', clic: 'Mejorar título', subir: 'Empujar' };
const ORDENES: [Orden, string][] = [
  ['prioridad', 'Qué va primero'],
  ['cambio', 'Mayor cambio'],
  ['impresiones', 'Impresiones'],
  ['clics', 'Clics'],
  ['posicion', 'Mejor posición'],
];
const PAGINA = 50;
const plural = (n: number, uno: string, varios: string) => `${fmtNumber(n)} ${n === 1 ? uno : varios}`;

const enAlerta = (p: Fila) => p.cuidar?.estado === 'alerta';
const pertenece: Record<Vista, (p: Fila) => boolean> = {
  prioridad: (p) => !!p.prioridad,
  cuidar: (p) => !!p.cuidar,
  todas: () => true,
  baja: (p) => p.tendencia === 'baja',
  sube: (p) => p.tendencia === 'sube',
  nueva: (p) => p.tendencia === 'nueva',
};

const comparar: Record<Orden, (a: Fila, b: Fila) => number> = {
  // El mismo orden que recibe Simón (src/worker/lib/prioridades.ts).
  prioridad: (a, b) =>
    Number(!!b.prioridad) - Number(!!a.prioridad) ||
    b.nivel - a.nivel ||
    (b.prioridad?.clicsEnJuego ?? 0) - (a.prioridad?.clicsEnJuego ?? 0) ||
    b.actual.impresiones - a.actual.impresiones,
  cambio: (a, b) => Math.abs(b.cambio) - Math.abs(a.cambio),
  impresiones: (a, b) => b.actual.impresiones - a.actual.impresiones,
  clics: (a, b) => b.actual.clics - a.actual.clics || b.actual.impresiones - a.actual.impresiones,
  posicion: (a, b) => (a.actual.posicion ?? 999) - (b.actual.posicion ?? 999),
};

/** En «Por cuidar», primero las que están cayendo. */
const porCuidar = (a: Fila, b: Fila) => Number(enAlerta(b)) - Number(enAlerta(a)) || b.nivel - a.nivel || comparar.clics(a, b);

/**
 * Qué páginas suben y cuáles bajan en Google, de un sitio o de todos: 28 días contra los 28
 * anteriores, 10 semanas de impresiones y qué conviene hacer. Solo Search Console, sin créditos.
 */
export function PaginasSeo({ siteId }: { siteId?: string }) {
  const [sitios, setSitios] = useState<SeoPaginas[]>([]);
  const [faltan, setFaltan] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>('prioridad');
  const [orden, setOrden] = useState<Orden>('prioridad');
  const [estado, setEstado] = useState('');
  const [sitio, setSitio] = useState('');
  const [buscar, setBuscar] = useState('');
  const [ver, setVer] = useState(PAGINA);

  // Un sitio por llamada: lo que ya llegó se ve mientras cargan los demás.
  useEffect(() => {
    let vivo = true;
    (siteId ? Promise.resolve([{ id: siteId, name: '', domain: '' }]) : api<Site[]>('/api/sites'))
      .then((lista) => {
        if (!vivo) return;
        setFaltan(lista.length);
        for (const s of lista) {
          api<SeoPaginas>(`/api/sites/${s.id}/seo/paginas`)
            .catch((e): SeoPaginas => ({ sitio: { id: s.id, nombre: s.name, dominio: s.domain }, error: (e as Error).message, datosHasta: null, semanas: [], total: 0, paginas: [] }))
            .then((r) => {
              if (!vivo) return;
              setSitios((x) => [...x, r]);
              setFaltan((n) => (n ?? 1) - 1);
            });
        }
      })
      .catch((e) => vivo && setError((e as Error).message));
    return () => {
      vivo = false;
    };
  }, [siteId]);

  useEffect(() => setVer(PAGINA), [vista, orden, estado, sitio, buscar]);

  const conDatos = sitios.filter((s) => !s.error).sort((a, b) => a.sitio.nombre.localeCompare(b.sitio.nombre));
  const sinConectar = sitios.filter((s) => s.error === 'no-property' || s.error === 'not-configured');
  const conError = sitios.filter((s) => s.error && !sinConectar.includes(s));

  const base = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return sitios
      .filter((s) => !sitio || s.sitio.id === sitio)
      .flatMap((s) => s.paginas.map((p): Fila => ({ ...p, sitio: s.sitio, rangos: s.semanas })))
      .filter((p) => (!estado || p.estado === estado) && (!q || p.pagina.toLowerCase().includes(q)));
  }, [sitios, sitio, estado, buscar]);
  const filas = useMemo(() => base.filter(pertenece[vista]).sort(vista === 'cuidar' && orden === 'prioridad' ? porCuidar : comparar[orden]), [base, vista, orden]);

  const grupo = (v: Vista) => base.filter(pertenece[v]);
  const alertas = grupo('cuidar').filter(enAlerta).length;
  const irA = (v: Vista) => {
    setVista(v);
    setOrden(v === 'prioridad' || v === 'cuidar' ? 'prioridad' : 'cambio');
  };
  const suma = (fs: Fila[]) => fs.reduce((a, p) => a + p.cambio, 0);
  const conSigno = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtNumber(Math.abs(n))} impresiones`;
  const tarjetas: { v: Vista; titulo: string; n: number; detalle: string; color: string }[] = [
    { v: 'prioridad', titulo: 'Qué hacer primero', n: grupo('prioridad').length, detalle: `${fmtNumber(grupo('prioridad').reduce((a, p) => a + p.prioridad!.clicsEnJuego, 0))} clics en juego`, color: 'text-ink' },
    { v: 'cuidar', titulo: 'Por cuidar', n: grupo('cuidar').length, detalle: alertas ? `${fmtNumber(alertas)} en alerta` : 'Ninguna en alerta', color: alertas ? 'text-amber-700' : 'text-ink' },
    { v: 'baja', titulo: 'Bajan', n: grupo('baja').length, detalle: conSigno(suma(grupo('baja'))), color: 'text-red-600' },
    { v: 'sube', titulo: 'Suben', n: grupo('sube').length, detalle: conSigno(suma(grupo('sube'))), color: 'text-emerald-600' },
    { v: 'nueva', titulo: 'Nuevas', n: grupo('nueva').length, detalle: conSigno(suma(grupo('nueva'))), color: 'text-violet-600' },
    { v: 'todas', titulo: 'Todas', n: base.length, detalle: `${fmtNumber(base.filter((p) => p.estado === 'pagina1').length)} en la página 1`, color: 'text-ink' },
  ];
  const hasta = conDatos.map((s) => s.datosHasta ?? '').sort().pop();
  const cargando = !error && faltan !== 0;

  return (
    <div className="mx-auto max-w-[1240px] space-y-4 px-3 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Páginas que suben y bajan</h1>
          <p className="mt-1 text-sm text-stone-600">Últimos 28 días en Google contra los 28 anteriores.</p>
        </div>
        <div className="text-xs text-stone-500">
          {cargando ? `Leyendo Search Console…${faltan ? ` ${plural(faltan, 'sitio', 'sitios')} por llegar` : ''}` : hasta ? `Datos hasta el ${bucketLabel(hasta, 'day', true)}` : ''}
        </div>
      </div>

      {error && <div className="card p-4 text-sm text-red-600">{error}</div>}
      {conError.map((s) => (
        <div key={s.sitio.id} className="card p-4 text-sm text-red-600">
          No se pudo leer {s.sitio.dominio || 'el sitio'}: {s.error}
        </div>
      ))}

      {(conDatos.length > 0 || cargando) && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tarjetas.map((x) => (
              <button
                key={x.v}
                aria-pressed={vista === x.v}
                onClick={() => irA(x.v)}
                className={`card px-4 py-3 text-left transition hover:bg-stone-50 ${vista === x.v ? 'ring-2 ring-stone-400' : ''}`}
              >
                <div className="text-sm text-stone-500">{x.titulo}</div>
                <div className={`text-2xl font-semibold ${x.color}`}>{fmtNumber(x.n)}</div>
                <div className="text-xs text-stone-500">{x.detalle}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <input className="input col-span-2 sm:w-56" type="search" placeholder="Buscar una página" aria-label="Buscar una página" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            {!siteId && (
              <select className="input col-span-2 sm:w-auto" aria-label="Sitio" value={sitio} onChange={(e) => setSitio(e.target.value)}>
                <option value="">Todos los sitios</option>
                {conDatos.map((s) => (
                  <option key={s.sitio.id} value={s.sitio.id}>
                    {s.sitio.nombre}
                  </option>
                ))}
              </select>
            )}
            <select className="input sm:w-auto" aria-label="Lugar en Google" value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="">Cualquier lugar</option>
              {Object.entries(ESTADO).map(([k, [texto]]) => (
                <option key={k} value={k}>
                  {texto}
                </option>
              ))}
            </select>
            <select className="input sm:w-auto" aria-label="Ordenar por" value={orden} onChange={(e) => setOrden(e.target.value as Orden)}>
              {ORDENES.map(([k, texto]) => (
                <option key={k} value={k}>
                  Orden: {texto.toLowerCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="card overflow-hidden">
            {filas.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">{cargando ? 'Leyendo Search Console…' : 'No hay páginas con estos filtros.'}</div>
            ) : (
              <>
                <table className="hidden w-full table-fixed text-sm lg:table">
                  <thead>
                    <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                      <th className="px-5 py-3 font-medium">Página</th>
                      <th className="w-32 py-3 font-medium">Estado</th>
                      <Col orden={orden} poner={setOrden} k="impresiones" texto="Impr. 28 días" />
                      <Col orden={orden} poner={setOrden} k="clics" texto="Clics" />
                      <Col orden={orden} poner={setOrden} k="posicion" texto="Posición" />
                      <th className="w-44 px-5 py-3 font-medium">Impresiones, 10 semanas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.slice(0, ver).map((p) => (
                      <tr key={p.sitio.id + p.pagina} className="border-b border-stone-100 align-top last:border-0">
                        <td className="px-5 py-3">
                          <Pagina p={p} conSitio={!siteId} />
                        </td>
                        <td className="py-3">
                          <Lugar p={p} />
                        </td>
                        <td className="py-3 text-right tabular-nums">
                          <div className="font-medium">{fmtNumber(p.actual.impresiones)}</div>
                          <Delta cur={p.actual.impresiones} prev={p.anterior.impresiones} />
                        </td>
                        <td className="py-3 text-right tabular-nums">
                          <div className="font-medium">{fmtNumber(p.actual.clics)}</div>
                          <DifClics p={p} />
                        </td>
                        <td className="py-3 text-right tabular-nums">
                          <div className="font-medium">{p.actual.posicion?.toFixed(1) ?? '—'}</div>
                          <DeltaAbs cur={p.actual.posicion} prev={p.anterior.posicion} invert />
                        </td>
                        <td className="px-5 py-3">
                          <Semanas p={p} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <ul className="divide-y divide-stone-100 lg:hidden">
                  {filas.slice(0, ver).map((p) => (
                    <li key={p.sitio.id + p.pagina} className="space-y-2 px-4 py-3 text-sm">
                      <Pagina p={p} conSitio={!siteId} />
                      <div className="flex items-center justify-between gap-3">
                        <Lugar p={p} />
                        <Semanas p={p} />
                      </div>
                      <div className="grid grid-cols-3 gap-2 tabular-nums">
                        <Dato titulo="Impresiones" valor={fmtNumber(p.actual.impresiones)}>
                          <Delta cur={p.actual.impresiones} prev={p.anterior.impresiones} />
                        </Dato>
                        <Dato titulo="Clics" valor={fmtNumber(p.actual.clics)}>
                          <DifClics p={p} />
                        </Dato>
                        <Dato titulo="Posición" valor={p.actual.posicion?.toFixed(1) ?? '—'}>
                          <DeltaAbs cur={p.actual.posicion} prev={p.anterior.posicion} invert />
                        </Dato>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {filas.length > ver && (
              <div className="border-t border-stone-100 p-3 text-center">
                <button className="btn py-1.5" onClick={() => setVer((n) => n + PAGINA)}>
                  Ver {Math.min(PAGINA, filas.length - ver)} más de {fmtNumber(filas.length - ver)}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {sinConectar.length > 0 && !cargando && (
        <p className="text-sm text-stone-500">
          Sin Search Console conectado: {sinConectar.map((s) => s.sitio.dominio).join(', ')}.{' '}
          {siteId && (
            <button className="underline" onClick={() => navigate(`/site/${siteId}/settings`)}>
              Elegir la propiedad en Ajustes
            </button>
          )}
        </p>
      )}
      {conDatos.length > 0 && (
        <p className="text-xs text-stone-500">
          «Qué hacer primero» ordena por lo que vende y luego por clics en juego (un estimado cada 28 días); deja fuera lo que no es de tu cliente y lo que se está midiendo. «Por cuidar» son las páginas con 5 clics
          o más y las que venden: entran en alerta si caen más que el resto del sitio en la última semana. Sube o baja cuando los clics cambian 30% o más (mínimo 5 clics); si no, cuando las impresiones cambian 20% o más. Con menos de 30 impresiones en ambos periodos se marca «Pocos datos». Las páginas con
          redirección suman en la página a la que llegan.
        </p>
      )}
    </div>
  );
}

function Col({ k, texto, orden, poner }: { k: Orden; texto: string; orden: Orden; poner: (o: Orden) => void }) {
  return (
    <th className="w-24 py-3 text-right font-medium" aria-sort={orden === k ? (k === 'posicion' ? 'ascending' : 'descending') : undefined}>
      <button className={`hover:text-ink ${orden === k ? 'font-semibold text-ink' : ''}`} onClick={() => poner(k)}>
        {texto}
        {orden === k ? (k === 'posicion' ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );
}

function Pagina({ p, conSitio }: { p: Fila; conSitio: boolean }) {
  const url = /^https?:\/\//.test(p.pagina) ? p.pagina : `https://${p.sitio.dominio}${p.pagina}`;
  return (
    <div className="min-w-0">
      <a className="block truncate font-medium underline-offset-2 hover:underline" href={url} target="_blank" rel="noopener noreferrer" title={url}>
        {p.pagina === '/' ? 'Página de inicio' : p.pagina.replace(/^https?:\/\//, '')}
      </a>
      {conSitio && <div className="truncate text-xs text-stone-400">{p.sitio.dominio}</div>}
      {(p.nivel === 3 || p.nivel === 2) && <span className="mr-1.5 text-xs font-medium text-violet-700">{p.nivel === 3 ? 'Página que vende' : 'Tema de tu cliente'}</span>}
      {p.prioridad && (
        <span className="text-xs font-medium text-ink">
          {PRIORIDAD[p.prioridad.tipo]}
          {p.prioridad.clicsEnJuego > 0 && ` · ${plural(p.prioridad.clicsEnJuego, 'clic', 'clics')} en juego`}
        </span>
      )}
      {!p.enMedicion && <Consejo p={p} />}
      {p.enMedicion && (
        <div className="mt-0.5 text-xs text-violet-700" title={p.enMedicion.que}>
          Se cambió el {bucketLabel(p.enMedicion.dia, 'day')}: todavía se está midiendo, mejor no tocarla.
        </div>
      )}
    </div>
  );
}

function Consejo({ p }: { p: Fila }) {
  const texto = p.prioridad?.que ?? p.cuidar?.motivo ?? p.sugerencia;
  if (!texto) return null;
  return <div className={`mt-0.5 text-xs ${enAlerta(p) ? 'text-amber-700' : 'text-stone-600'}`}>{texto}</div>;
}

function Lugar({ p }: { p: Fila }) {
  const [texto, color] = ESTADO[p.estado];
  const [tendencia, tono] = TENDENCIA[p.tendencia];
  return (
    <div className="flex items-center gap-2 lg:block">
      <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${color}`}>{texto}</span>
      <div className={`whitespace-nowrap text-xs font-medium lg:mt-1 ${tono}`}>{tendencia}</div>
    </div>
  );
}

function DifClics({ p }: { p: Fila }) {
  const d = p.actual.clics - p.anterior.clics;
  return <span className={`text-xs font-medium ${d > 0 ? 'text-emerald-600' : d < 0 ? 'text-red-500' : 'text-stone-400'}`}>{d ? `${d > 0 ? '+' : '−'}${fmtNumber(Math.abs(d))}` : '±0'}</span>;
}

function Dato({ titulo, valor, children }: { titulo: string; valor: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-stone-500">{titulo}</div>
      <span className="font-medium">{valor}</span> {children}
    </div>
  );
}

const W = 130;
const H = 32;

/** La línea de 10 semanas; al pasar el cursor o tocarla dice las fechas y el número de esa semana. */
function Semanas({ p }: { p: Fila }) {
  const [i, setI] = useState<number | null>(null);
  const max = Math.max(...p.semanas, 1);
  const x = (n: number) => 4 + (n * (W - 8)) / (p.semanas.length - 1);
  const y = (v: number) => H - 4 - (v / max) * (H - 8);
  const cual = i ?? p.semanas.length - 1;
  const r = p.rangos[cual];
  return (
    <div className="w-[130px] shrink-0">
      <svg
        width={W}
        height={H}
        role="img"
        aria-label={`Impresiones por semana: ${p.semanas.join(', ')}`}
        onPointerMove={(e) => {
          const pos = e.clientX - e.currentTarget.getBoundingClientRect().left;
          setI(Math.min(p.semanas.length - 1, Math.max(0, Math.round(((pos - 4) / (W - 8)) * (p.semanas.length - 1)))));
        }}
        onPointerLeave={() => setI(null)}
      >
        <polyline points={p.semanas.map((v, n) => `${x(n)},${y(v)}`).join(' ')} fill="none" stroke="#1f5f7a" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(cual)} cy={y(p.semanas[cual])} r={3.5} fill="#1f5f7a" stroke="#fff" strokeWidth={1.5} />
      </svg>
      <div className="h-4 whitespace-nowrap text-[11px] tabular-nums text-stone-500">
        {i !== null && r && `${bucketLabel(r.inicio, 'day')} a ${bucketLabel(r.fin, 'day')}: ${fmtNumber(p.semanas[i])}`}
      </div>
    </div>
  );
}
