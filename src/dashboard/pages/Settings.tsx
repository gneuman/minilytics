import { useEffect, useState, type ReactNode } from 'react';
import { navigate } from '../App';
import { Favicon } from '../components/Icons';
import { CurrencySelect, TimezoneSelect } from '../components/SiteFields';
import { Setup } from '../components/SeoPanel';
import { DataForSeoSection } from '../components/DataForSeoSection';
import { useApi } from '../lib/useApi';
import { buildAiPrompt } from '../lib/aiPrompt';
import { api, type Site } from '../lib/api';
import { useT } from '../lib/i18n';

const slug = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^\d+\.\s*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function Section({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section id={slug(title)} data-indice={title.replace(/^\d+\.\s*/, '')} className="card scroll-mt-28 p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {desc && <p className="mt-1 text-sm text-stone-500">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** El enlace público de solo lectura del panel. Apagarlo lo revoca; encenderlo otra vez da uno nuevo. */
function ShareSection({ site, onChange }: { site: Site; onChange: (token: string | null) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const url = site.share_token ? `${window.location.origin}/share/${site.share_token}/` : '';
  const toggle = async () => {
    if (site.share_token && !confirm(t('settings.share.offConfirm'))) return;
    setBusy(true);
    try {
      const r = await api<{ share_token: string | null }>(`/api/sites/${site.id}/share`, { method: 'POST', json: { enabled: !site.share_token } });
      onChange(r.share_token);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={t('settings.share.title')} desc={t('settings.share.desc')}>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={!!site.share_token} disabled={busy} onChange={toggle} />
        {site.share_token ? t('settings.share.on') : t('settings.share.off')}
      </label>
      {url && (
        <div className="mt-3">
          <Code>{url}</Code>
          <p className="mt-2 text-xs text-stone-500">{t('settings.share.note')}</p>
        </div>
      )}
    </Section>
  );
}

function Code({ children }: { children: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <code className="code">{children}</code>
      <button
        className="absolute right-2 top-2 rounded-lg bg-white/10 px-2 py-1 text-xs text-white hover:bg-white/20"
        onClick={() => {
          navigator.clipboard.writeText(children);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? t('common.copied') : t('common.copy')}
      </button>
    </div>
  );
}

export function Settings({ siteId }: { siteId: string }) {
  const t = useT();
  const [site, setSite] = useState<Site | null>(null);
  const [form, setForm] = useState<Partial<Site>>({});
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const origin = window.location.origin;

  useEffect(() => {
    api<Site>(`/api/sites/${siteId}`).then((s) => {
      setSite(s);
      setForm({
        name: s.name,
        domain: s.domain,
        timezone: s.timezone,
        currency: s.currency,
        dodo_webhook_secret: s.dodo_webhook_secret ?? '',
        stripe_webhook_secret: s.stripe_webhook_secret ?? '',
      });
    });
  }, [siteId]);

  async function save(patch: Partial<Site>, msg = t('settings.saved')) {
    setError('');
    try {
      const s = await api<Site>(`/api/sites/${siteId}`, { method: 'PATCH', json: patch });
      setSite(s);
      setSaved(msg);
      setTimeout(() => setSaved(''), 2000);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!site) return null;
  const snippet = `<script\n  defer\n  data-website-id="${site.id}"\n  src="${origin}/js/script.js"\n></script>`;
  const webhookUrl = `${origin}/api/webhooks/dodo/${site.id}`; // Dodo, configuración anterior

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:py-12">
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <Favicon domain={site.domain} size={22} /> {t('settings.title')} <span className="font-normal text-stone-400">· {site.name}</span>
      </h1>
      <Indice />

      <AiSetup site={site} origin={origin} />

      <Section title={t('settings.s1.title')} desc={<>{t('settings.s1.descPre')} <code>&lt;head&gt;</code> {t('settings.s1.descPost', { domain: site.domain })}</>}>
        <Code>{snippet}</Code>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium">{t('settings.s1.nextjsExample')}</summary>
          <div className="mt-3">
            <Code>{`// app/layout.tsx
import Script from 'next/script';

<head>
  <Script defer data-website-id="${site.id}" src="${origin}/js/script.js" strategy="afterInteractive" />
</head>`}</Code>
          </div>
        </details>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">{t('settings.s1.beatAdblockers')}</summary>
          <p className="mt-2 text-stone-600">
            {t('settings.s1.beatAdblockersDesc')}
          </p>
          <div className="mt-3">
            <Code>{`// next.config.js
async rewrites() {
  return [
    { source: '/stats/script.js', destination: '${origin}/js/script.js' },
    { source: '/stats/event', destination: '${origin}/api/event' },
  ];
}

<script defer data-website-id="${site.id}" data-api="/stats/event" src="/stats/script.js"></script>`}</Code>
          </div>
        </details>
        <p className="mt-4 text-sm text-stone-500">
          {t('settings.s1.excludePre')} <code>https://{site.domain}/?ml_ignore=true</code> {t('settings.s1.excludePost')}
        </p>
      </Section>

      <Section title={t('settings.s2.title')} desc={t('settings.s2.desc')}>
        <Code>{`<!-- Any element: a click sends the goal -->
<button data-ml-goal="signup_click">Get started</button>

<!-- Extra details are attached as properties -->
<a href="/pricing" data-ml-goal="pricing_click" data-ml-goal-plan="pro">Pricing</a>

<script>
  // From your own code
  window.minilytics('goal', 'signup', { plan: 'pro' });

  // After login: attach a name/email to the visitor
  window.minilytics('identify', { user_id: '123', email: 'jane@acme.com', name: 'Jane' });
</script>`}</Code>
        <p className="mt-3 text-sm text-stone-500">{t('settings.s2.outbound')}</p>
      </Section>

      <Section title={t('settings.stripe.title')} desc={t('settings.stripe.desc')}>
        <ol className="list-decimal space-y-4 pl-5 text-sm">
          <li>
            {t('settings.stripe.step1Pre')} <b>{t('settings.stripe.step1DevWebhooks')}</b>{t('settings.stripe.step1Mid')} <code>payment_intent.succeeded</code>, <code>checkout.session.completed</code>, <code>invoice.paid</code> {t('settings.stripe.step1And')}{' '}
            <code>charge.refunded</code>{t('settings.stripe.step1End')}
            <div className="mt-2">
              <Code>{`${origin}/api/webhooks/stripe/${site.id}`}</Code>
            </div>
          </li>
          <li>
            {t('settings.stripe.step2Pre')} <b>{t('settings.stripe.step2SigningSecret')}</b> {t('settings.stripe.step2Mid')} <code>whsec_</code>{t('settings.stripe.step2End')}
            <div className="mt-2 flex gap-2">
              <input
                className="input font-mono"
                type="password"
                placeholder="whsec_…"
                value={form.stripe_webhook_secret ?? ''}
                onChange={(e) => setForm({ ...form, stripe_webhook_secret: e.target.value })}
              />
              <button className="btn-dark" onClick={() => save({ stripe_webhook_secret: form.stripe_webhook_secret ?? '' }, t('settings.s3.secretSaved'))}>
                {t('common.save')}
              </button>
            </div>
            {site.stripe_webhook_secret && <p className="mt-1 text-xs text-emerald-600">{t('settings.s3.secretConfigured')}</p>}
          </li>
          <li>
            {t('settings.stripe.step3')}
            <div className="mt-2">
              <Code>{`import Stripe from 'stripe';
import { cookies } from 'next/headers';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
const jar = await cookies();

const ml = {
  ml_visitor_id: jar.get('ml_vid')?.value ?? '',
  ml_session_id: jar.get('ml_sid')?.value ?? '',
  ml_site_id: '${site.id}', // solo si una cuenta de Stripe vende para varios sitios
};

const session = await stripe.checkout.sessions.create({
  mode: 'payment', // o 'subscription'
  line_items: [{ price: 'price_xxx', quantity: 1 }],
  success_url: 'https://${site.domain}/thanks?session_id={CHECKOUT_SESSION_ID}',
  metadata: ml,
  payment_intent_data: { metadata: ml }, // con mode 'subscription': subscription_data: { metadata: ml }
});`}</Code>
            </div>
            <p className="mt-2 text-stone-500">{t('settings.stripe.step3Note')}</p>
          </li>
        </ol>
      </Section>

      <Section
        title={t('settings.s3.title')}
        desc={t('settings.s3.desc')}
      >
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">{t('settings.s3.show')}</summary>
        <ol className="mt-3 list-decimal space-y-4 pl-5 text-sm">
          <li>
            {t('settings.s3.step1Pre')} <b>{t('settings.s3.step1DevWebhooks')}</b>{t('settings.s3.step1Mid')} <code>payment.succeeded</code> {t('settings.s3.step1And')}{' '}
            <code>refund.succeeded</code>{t('settings.s3.step1End')}
            <div className="mt-2">
              <Code>{webhookUrl}</Code>
            </div>
          </li>
          <li>
            {t('settings.s3.step2Pre')} <b>{t('settings.s3.step2SigningSecret')}</b> {t('settings.s3.step2Mid')} <code>whsec_</code>{t('settings.s3.step2End')}
            <div className="mt-2 flex gap-2">
              <input
                className="input font-mono"
                type="password"
                placeholder={t('settings.s3.secretPlaceholder')}
                value={form.dodo_webhook_secret ?? ''}
                onChange={(e) => setForm({ ...form, dodo_webhook_secret: e.target.value })}
              />
              <button className="btn-dark" onClick={() => save({ dodo_webhook_secret: form.dodo_webhook_secret ?? '' }, t('settings.s3.secretSaved'))}>
                {t('common.save')}
              </button>
            </div>
            {site.dodo_webhook_secret && <p className="mt-1 text-xs text-emerald-600">{t('settings.s3.secretConfigured')}</p>}
          </li>
          <li>
            {t('settings.s3.step3')}
            <div className="mt-2">
              <Code>{`import DodoPayments from 'dodopayments';
import { cookies } from 'next/headers';

const dodo = new DodoPayments({ bearerToken: process.env.DODO_PAYMENTS_API_KEY });
const jar = await cookies();

const session = await dodo.checkoutSessions.create({
  product_cart: [{ product_id: 'pdt_xxx', quantity: 1 }],
  return_url: 'https://${site.domain}/thanks',
  metadata: {
    ml_visitor_id: jar.get('ml_vid')?.value ?? '',
    ml_session_id: jar.get('ml_sid')?.value ?? '',
  },
});`}</Code>
            </div>
            <p className="mt-2 text-stone-500">
              {t('settings.s3.step3NotePre')} <b>{t('settings.s3.step3NotePaymentLinks')}</b> {t('settings.s3.step3NoteMid')} <code>window.minilytics.attribution()</code>{t('settings.s3.step3NoteEnd')}
            </p>
            <p className="mt-2 text-stone-500">
              {(() => {
                const parts = t('settings.s3.step3Note2').split('{identify}');
                return (
                  <>
                    {parts[0]}
                    <code>identify()</code>
                    {parts[1] ?? ''}
                  </>
                );
              })()}
            </p>
          </li>
          <li>
            <b>{t('settings.s3.step4Recommended')}</b> {t('settings.s3.step4Mid')} <b>{t('settings.s3.step4ReturnUrl')}</b>{' '}
            {(() => {
              const parts = t('settings.s3.step4End').split(/\{url\}|\{param\}/);
              return (
                <>
                  {parts[0]}
                  <code>https://{site.domain}/thanks</code>
                  {parts[1]}
                  <code>?payment_id=…</code>
                  {parts[2] ?? ''}
                </>
              );
            })()}
          </li>
        </ol>
        </details>
      </Section>

      <Section title={t('settings.api.title')} desc={t('settings.api.desc')}>
        <div className="mb-3 flex gap-2">
          <input className="input font-mono" readOnly value={site.api_key} />
          <button
            className="btn"
            onClick={async () => {
              if (!confirm(t('settings.api.rotateConfirm'))) return;
              const r = await api<{ api_key: string }>(`/api/sites/${siteId}/rotate-key`, { method: 'POST' });
              setSite({ ...site, api_key: r.api_key });
            }}
          >
            {t('common.rotate')}
          </button>
        </div>
        <Code>{`curl -X POST ${origin}/api/v1/payments \\
  -H "Authorization: Bearer ${site.api_key}" \\
  -H "Content-Type: application/json" \\
  -d '{"transaction_id":"txn_123","amount":29.99,"currency":"${site.currency}","visitor_id":"<ml_vid cookie>","email":"jane@acme.com"}'

curl -X POST ${origin}/api/v1/goals \\
  -H "Authorization: Bearer ${site.api_key}" \\
  -H "Content-Type: application/json" \\
  -d '{"visitor_id":"<ml_vid cookie>","name":"signup"}'`}</Code>
      </Section>

      <Section title={t('settings.bots.title')} desc={t('settings.bots.desc')}>
        <p className="mb-3 text-sm text-stone-500">{t('settings.bots.note1')}</p>
        <Code>{`await fetch('${origin}/api/v1/bots', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer YOUR_SITE_API_KEY',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    url: request.url,
    user_agent: request.headers.get('user-agent') || '',
  }),
});`}</Code>
        <p className="mt-3 text-sm text-stone-500">{t('settings.bots.note2')}</p>
      </Section>

      <LinkBuilder domain={site.domain} />

      <SearchConsoleSection site={site} onSave={(p) => save(p)} />

      <DataForSeoSection />

      <Section title={t('settings.general.title')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">{t('settings.general.name')}</label>
            <input className="input" value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="label">{t('settings.general.domain')}</label>
            <input className="input" value={form.domain ?? ''} onChange={(e) => setForm({ ...form, domain: e.target.value })} />
          </div>
          <div>
            <label className="label">{t('settings.general.timezone')}</label>
            <TimezoneSelect value={form.timezone ?? 'UTC'} onChange={(timezone) => setForm({ ...form, timezone })} />
          </div>
          <div>
            <label className="label">{t('settings.general.currency')}</label>
            <CurrencySelect value={form.currency ?? 'USD'} onChange={(currency) => setForm({ ...form, currency })} />
          </div>
        </div>
        <button className="btn-dark mt-4" onClick={() => save({ name: form.name, domain: form.domain, timezone: form.timezone, currency: form.currency })}>
          {t('settings.general.saveChanges')}
        </button>
      </Section>

      {(saved || error) && (
        <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 rounded-xl px-4 py-2 text-sm text-white shadow-lg ${error ? 'bg-red-600' : 'bg-ink'}`}>
          {error || saved}
        </div>
      )}

      <ShareSection site={site} onChange={(share_token) => setSite({ ...site, share_token })} />

      <Section title={t('settings.danger.title')}>
        <button
          className="btn border-red-200 text-red-600"
          onClick={async () => {
            const escrito = prompt(t('settings.danger.deleteConfirm', { domain: site.domain }));
            if (escrito === null) return;
            if (escrito.trim().toLowerCase() !== site.domain) return setError(t('settings.danger.noCoincide'));
            try {
              await api(`/api/sites/${siteId}`, { method: 'DELETE' });
              navigate('/');
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {t('settings.danger.delete')}
        </button>
      </Section>
    </div>
  );
}

/** One-click prompt for the owner's coding AI, so it can install everything in their codebase. */
function AiSetup({ site, origin }: { site: Site; origin: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const prompt = buildAiPrompt(site, origin);
  return (
    <section className="card border-violet-200 bg-gradient-to-br from-violet-50 to-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('settings.ai.title')}</h2>
          <p className="mt-1 max-w-lg text-sm text-stone-600">
            {t('settings.ai.desc')}
          </p>
        </div>
        <button
          className="btn-dark shrink-0"
          onClick={() => {
            navigator.clipboard.writeText(prompt);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? t('settings.ai.copied') : t('settings.ai.copy')}
        </button>
      </div>
      <button className="mt-3 text-sm font-medium text-violet-700 hover:underline" onClick={() => setOpen((o) => !o)}>
        {open ? t('settings.ai.hidePrompt') : t('settings.ai.previewPrompt')}
      </button>
      {open && <pre className="code mt-3 max-h-96 whitespace-pre-wrap">{prompt}</pre>}
      <p className="mt-3 text-xs text-stone-500">
        {t('settings.ai.note')}
      </p>
    </section>
  );
}

const PRESETS = [
  { label: 'X / Twitter', source: 'x', medium: 'social' },
  { label: 'LinkedIn', source: 'linkedin', medium: 'social' },
  { label: 'Reddit', source: 'reddit', medium: 'social' },
  { label: 'YouTube', source: 'youtube', medium: 'video' },
  { label: 'Medium', source: 'medium', medium: 'article' },
  { label: 'Newsletter', source: 'newsletter', medium: 'email' },
  { label: 'Product Hunt', source: 'producthunt', medium: 'referral' },
];

/** Build a tagged link per tweet / article, so each one shows up separately in Campaign. */
function LinkBuilder({ domain }: { domain: string }) {
  const t = useT();
  const [url, setUrl] = useState(`https://${domain}/`);
  const [preset, setPreset] = useState(PRESETS[0]);
  const [campaign, setCampaign] = useState('');
  let built = '';
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', preset.source);
    u.searchParams.set('utm_medium', preset.medium);
    if (campaign) u.searchParams.set('utm_campaign', campaign.trim().toLowerCase().replace(/\s+/g, '-'));
    built = u.toString();
  } catch {}
  return (
    <Section
      title={t('settings.link.title')}
      desc={t('settings.link.desc')}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label className="label">{t('settings.link.page')}</label>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>
        <div>
          <label className="label">{t('settings.link.whereYouPost')}</label>
          <select className="input" value={preset.label} onChange={(e) => setPreset(PRESETS.find((p) => p.label === e.target.value)!)}>
            {PRESETS.map((p) => (
              <option key={p.label}>{p.label}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="label">{t('settings.link.postName')}</label>
          <input className="input" placeholder={t('settings.link.postNamePlaceholder')} value={campaign} onChange={(e) => setCampaign(e.target.value)} />
        </div>
      </div>
      {built && (
        <div className="mt-4">
          <Code>{built}</Code>
        </div>
      )}
      <p className="mt-2 text-xs text-stone-500">
        {t('settings.link.shorterPre')} <code>?ref=launch-tweet</code> {t('settings.link.shorterPost')}
      </p>
    </Section>
  );
}

function SearchConsoleSection({ site, onSave }: { site: Site; onSave: (p: Partial<Site>) => Promise<void> }) {
  const t = useT();
  const [refresh, setRefresh] = useState(0);
  const { data, loading } = useApi<{ configured: boolean; email: string | null; properties: { siteUrl: string; permissionLevel: string }[]; error?: string }>(
    `/api/gsc/properties${refresh ? '?refresh=1' : ''}`,
    refresh,
  );
  const [value, setValue] = useState(site.gsc_property ?? '');
  return (
    <Section title={t('settings.gsc.title')} desc={t('settings.gsc.desc')}>
      {data && !data.configured ? (
        <div className="-m-6">
          <Setup kind="gsc" />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex gap-2">
            <select className="input" value={value} onChange={(e) => setValue(e.target.value)} disabled={loading}>
              <option value="">{t('settings.gsc.auto', { domain: site.domain })}</option>
              {data?.properties.map((p) => (
                <option key={p.siteUrl} value={p.siteUrl}>
                  {p.siteUrl}
                </option>
              ))}
              {value && !data?.properties.some((p) => p.siteUrl === value) && <option value={value}>{value}</option>}
            </select>
            <button className="btn" onClick={() => setRefresh((r) => r + 1)} disabled={loading}>
              ↻
            </button>
            <button className="btn-dark" onClick={() => onSave({ gsc_property: value || null })}>
              {t('common.save')}
            </button>
          </div>
          {data?.error && <p className="text-sm text-red-600">{data.error}</p>}
          {data && !data.error && !data.properties.length && <p className="text-sm text-stone-500">{t('settings.gsc.none')}</p>}
          <p className="text-xs text-stone-500">{t('settings.gsc.history')}</p>
          {data?.email && (
            <div className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
              <div className="font-medium text-ink">¿El Search Console es de otra cuenta (un cliente)?</div>
              Que el dueño entre a Search Console → Configuración → Usuarios y permisos → Agregar usuario, ponga este correo con permiso
              «Restringido», y luego aquí dale ↻ y elige su propiedad:
              <code className="mt-1 block select-all break-all rounded-lg bg-white px-2 py-1 font-mono text-[12px] text-ink">{data.email}</code>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

/**
 * Ajustes is one long page (install, payments, API, Search Console, DataForSEO…): a sticky row of
 * links to each section so you jump instead of scrolling past ten code blocks.
 */
function Indice() {
  const [items, setItems] = useState<{ id: string; texto: string }[]>([]);
  useEffect(() => {
    const leer = () => setItems([...document.querySelectorAll<HTMLElement>('[data-indice]')].map((el) => ({ id: el.id, texto: (el.dataset.indice ?? '').split(' (')[0] })));
    leer();
    const t = setTimeout(leer, 500); // sections that load their own data appear a bit later
    return () => clearTimeout(t);
  }, []);
  if (!items.length) return null;
  return (
    <nav className="sticky top-[49px] z-20 -mx-4 flex gap-1 overflow-x-auto border-b border-stone-200 bg-[#f8f6f3]/95 px-4 py-2 backdrop-blur sm:top-[53px]" aria-label="Secciones de ajustes">
      {items.map((x) => (
        <a key={x.id} href={`#${x.id}`} className="shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-white hover:text-ink">
          {x.texto}
        </a>
      ))}
    </nav>
  );
}
