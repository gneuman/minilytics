import { createContext, useContext } from 'react';
import type { Query, Site } from './api';

export interface Dash {
  site: Site;
  q: Query;
  reloadKey: number;
  /** Prefijo de la API de este panel: /api/sites/<id>, o /api/share/<token> en un enlace público. */
  base: string;
  /** Panel público de solo lectura: sin identidades, sin editar y sin las secciones privadas. */
  shared: boolean;
  decimals: number;
  money: (minor: number, compact?: boolean) => string;
  addFilter: (key: string, value: string) => void;
  openVisitor: (visitorId: string) => void;
}

export const DashContext = createContext<Dash | null>(null);

export function useDash(): Dash {
  const d = useContext(DashContext);
  if (!d) throw new Error('useDash outside dashboard');
  return d;
}
