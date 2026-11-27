import { createContext, useContext } from 'react';

/** Who is logged in: the admin, or a client who only sees (read-only) their own sites. */
export interface Yo {
  role: 'admin' | 'client';
  name: string | null;
}

export const YoContext = createContext<Yo>({ role: 'admin', name: null });
export const useYo = () => useContext(YoContext);
export const useEsAdmin = () => useContext(YoContext).role === 'admin';
