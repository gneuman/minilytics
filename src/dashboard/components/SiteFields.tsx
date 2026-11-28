// Selectores de zona horaria y moneda de un sitio, para que no se puedan escribir mal.

const FALLBACK_TIMEZONES = ['UTC', 'America/Mexico_City', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Sao_Paulo', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];

let timezones: { value: string; label: string }[] | undefined;

/** Toda zona horaria IANA que el navegador conoce, etiquetada con su offset UTC actual ("Europe/Paris (GMT+1)"). */
function timezoneOptions() {
  if (timezones) return timezones;
  let names: string[];
  try {
    names = Intl.supportedValuesOf('timeZone');
  } catch {
    names = FALLBACK_TIMEZONES;
  }
  if (!names.includes('UTC')) names = ['UTC', ...names];
  const now = new Date();
  timezones = names.map((tz) => {
    const offset = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value;
    return { value: tz, label: offset ? `${tz.replace(/_/g, ' ')} (${offset})` : tz };
  });
  return timezones;
}

export function TimezoneSelect({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const options = timezoneOptions();
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {/* Conserva un valor guardado que el navegador no lista (alias viejo como "Asia/Calcutta"). */}
      {!options.some((o) => o.value === value) && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const CURRENCIES = ['MXN', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'SGD', 'JPY', 'BRL'];

export function CurrencySelect({ value, onChange }: { value: string; onChange: (currency: string) => void }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {!CURRENCIES.includes(value) && <option value={value}>{value}</option>}
      {CURRENCIES.map((c) => (
        <option key={c}>{c}</option>
      ))}
    </select>
  );
}
