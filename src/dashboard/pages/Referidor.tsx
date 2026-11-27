import { useEffect, useState } from 'react';
import { currencyDecimals, fmtMoney } from '../lib/format';

interface Datos {
  nombre: string;
  codigo: string;
  liga: string;
  dominio: string;
  moneda: string;
  ventas: number;
  ingresos: number;
  clientes: number;
  ultima: number | null;
}

/** A referrer's private page: their link to share and what they've brought in. No login; the token is the key. */
export function Referidor({ token }: { token: string }) {
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState(false);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    fetch(`/api/public/referidor/${encodeURIComponent(token)}`)
      .then((r) => (r.ok ? (r.json() as Promise<Datos>) : Promise.reject()))
      .then((x: Datos) => setD(x), () => setError(true));
  }, [token]);

  if (error) return <div className="p-10 text-center text-stone-500">Esta liga no existe o ya no está activa.</div>;
  if (!d) return null;
  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <div className="card p-6 sm:p-8">
        <div className="text-sm text-stone-500">Referidos para {d.dominio}</div>
        <h1 className="mt-1 text-2xl font-semibold">Hola, {d.nombre}</h1>
        <p className="mt-2 text-sm text-stone-600">Comparte esta liga. Cada persona que llegue por ella y compre cuenta como tuya.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-xl bg-stone-100 px-3 py-2 font-mono text-sm">{d.liga}</code>
          <button
            className="btn-dark"
            onClick={() => {
              navigator.clipboard.writeText(d.liga);
              setCopiado(true);
              setTimeout(() => setCopiado(false), 1500);
            }}
          >
            {copiado ? '¡Copiada!' : 'Copiar'}
          </button>
        </div>
        <div className="mt-1 text-xs text-stone-400">Tu clave: {d.codigo}</div>
        <div className="mt-6 grid grid-cols-3 gap-3 border-t border-stone-100 pt-5 text-center">
          <div>
            <div className="text-2xl font-semibold">{d.clientes}</div>
            <div className="text-xs text-stone-500">{d.clientes === 1 ? 'cliente' : 'clientes'}</div>
          </div>
          <div>
            <div className="text-2xl font-semibold">{d.ventas}</div>
            <div className="text-xs text-stone-500">{d.ventas === 1 ? 'venta' : 'ventas'}</div>
          </div>
          <div>
            <div className="text-2xl font-semibold">{fmtMoney(d.ingresos, d.moneda, currencyDecimals(d.moneda), true)}</div>
            <div className="text-xs text-stone-500">generado</div>
          </div>
        </div>
        {d.ultima && <p className="mt-4 text-center text-xs text-stone-400">Última venta: {new Date(d.ultima).toLocaleDateString('es-MX')}</p>}
      </div>
    </div>
  );
}
