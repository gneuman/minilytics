/** Dígitos decimales de una moneda (USD=2, JPY=0, etc.). Compartido por worker y dashboard. */
export function currencyDecimals(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
