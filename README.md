# Minilytics

Revenue-first web analytics for your own websites, inspired by DataFast. It shows where visitors came from (which
tweet, article, Google page or AI assistant), what they did, and **which source made you money**. It runs on
Cloudflare's free plan.

![Dashboard](docs/dashboard.png)

## What it tracks

- **Visitors, revenue, conversion rate, revenue per visitor, bounce rate, session time, online now**, each with a % change against the previous period
- A chart of visitors (line) and revenue (bars), hourly, daily, weekly or monthly
- Date ranges: today, yesterday, last 24h, last 2 days, 7/30/90 days, 12 months, all time and custom, with ‹ › to step back and forward
- **Where visitors come from**: channel, referrer (X, Google, ChatGPT, Reddit…), campaign (`utm_campaign`), keyword (`utm_term`), `?ref=` tags
- **Where they are and what they use**: country, region, city, browser, OS, device
- **What they did**: pages, entry pages, exit links (outbound clicks), button clicks and custom goals, funnels
- **Who paid**: a Journey list of every customer with their source, amount, time to convert, and a full visitor timeline (visit → pages → clicks → payment)
- **Visibilidad en IA** (`/site/:id/ia`): your buyer questions asked to ChatGPT, Claude, Gemini and Perplexity (with web search, through DataForSEO, under the month's spend cap). Named in X of N questions, cited as a source in Y, whom they cite instead, month by month, plus the visits that already arrive from AI
- **Live globe** (press `M`): every visitor on your site right now, on a 3D globe or 2D map, with a live feed of page views, goals and payments, optional sounds, light/dark map and fullscreen. Map tiles from [OpenFreeMap](https://openfreemap.org), free with no API key
- Anonymous visitors get friendly, stable names like "brown fox"
- Click any row to filter the whole dashboard (for example "only visitors from the launch tweet")
- Multiple websites, one login

## Deploy for free (about 10 minutes)

Every person deploys **their own copy** on their own free Cloudflare account. Your data stays on your account, and you
get your own dashboard with its own password.

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up), [Node.js 20+](https://nodejs.org) and Git.
Run these commands in a terminal on your computer. You only do this once; afterwards the app runs on Cloudflare.

**1. Download the code and log in to Cloudflare**

```bash
git clone https://github.com/surendrapandar/minilytics.git
cd minilytics
npm install
npx wrangler login          # opens your browser; click "Allow"
```

**2. Create the database**

```bash
npx wrangler d1 create minilytics
```

If Wrangler asks *"Would you like Wrangler to add it on your behalf?"*, answer **No**. Answer **No** to the optional
"Cloudflare skills" questions too. Then copy the printed `database_id` and paste it into `wrangler.jsonc`, replacing
`00000000-0000-0000-0000-000000000000`. There must be exactly **one** entry under `d1_databases`, with `"binding": "DB"`.

**3. Set your password and a signing secret**

```bash
npx wrangler secret put ADMIN_PASSWORD     # the password you'll log in with (use a strong one)
npx wrangler secret put SESSION_SECRET     # any long random text, e.g. the output of: openssl rand -hex 32
```

Typing is hidden; that's normal. If asked *"There doesn't seem to be a Worker called minilytics… create it?"*, answer **Yes**.

**4. Deploy**

```bash
npm run deploy
```

This builds the dashboard, creates the database tables and deploys. It prints your link, e.g.
`https://minilytics.<you>.workers.dev`. Open it, log in, add a website and copy its script tag. Each site's Settings
page also has a **Copy AI prompt** button that lets Claude Code / Cursor do the install in your codebase for you.

If you see `fetch failed`, it's a network hiccup (VPN, proxy, Wi-Fi). Run `npm run deploy` again.

You can attach a custom domain such as `analytics.yourdomain.com` in Cloudflare → Workers & Pages → minilytics →
Settings → Domains & Routes.

**Updating later**

```bash
git stash          # keeps your database_id edit in wrangler.jsonc safe
git pull
git stash pop
npm run deploy
```

### Deploy on every push (Cloudflare Git integration)

Instead of running `npm run deploy` from your computer, Cloudflare can build and deploy each push to `main`:

1. Cloudflare → Workers & Pages → **minilytics** → Settings → **Build** → connect your GitHub repo.
2. Fill in:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `/` (leave empty) |
| Build command | `npm run build` |
| Deploy command | `npm run deploy:ci` |

`deploy:ci` applies new database migrations (from `migrations/`) and then deploys, so you never run migrations by
hand. Migrations that already ran are skipped. If the build fails at the migrations step with a permissions error,
give the build's API token the **D1: Edit** permission (My Profile → API Tokens). Secrets such as `ADMIN_PASSWORD`
stay in the Worker's Settings → Variables and Secrets; they don't go in these commands.

### What the free plan covers

| Cloudflare free limit | What it means here |
| --- | --- |
| 100,000 Worker requests/day | About 100k tracked events per day across all sites. The script and dashboard files are static and don't count. |
| 100,000 D1 rows written/day | About 10k pageviews per day |
| 5M D1 rows read/day | A dashboard load reads roughly 10 times the sessions in the range, so with 10k visitors/month that's hundreds of loads a day |
| 5 GB D1 storage | Years of data at side-project traffic |

At 5–10k visitors a month you'll use a few percent of this. If you outgrow it, Cloudflare's Workers Paid plan is $5/month.

## Install on a website

```html
<script defer data-website-id="SITE_ID" src="https://YOUR-MINILYTICS-HOST/js/script.js"></script>
```

- **Button clicks / goals:** `<button data-ml-goal="signup_click">`, or `window.minilytics('goal', 'signup', { plan: 'pro' })`
- **Identify logged-in users:** `window.minilytics('identify', { user_id, email, name })`
- **Ignore your own visits:** open `https://yoursite.com/?ml_ignore=true` once per browser
- **Single-page apps** (Next.js, React Router…) are handled automatically
- **Subdomains:** `app.yoursite.com` and `yoursite.com` share the same visitor, because the cookie is set on the root domain

### Referrals and first touch in your forms (CRM)

Give each person who refers clients their own link: `https://yoursite.com/?ref=maria-lopez` (or `utm_medium=referral&utm_source=maria-lopez`).
Sales from those visits show up under **Quién te refiere ventas** on the dashboard.

The script remembers the visitor's **first touch** (ref, UTMs, referring site, landing page) for a year, and fills hidden
inputs in any form so your CRM gets it with the lead. Supported names (a value already set is never overwritten):

```html
<input type="hidden" name="referido_por">     <!-- ref of the first visit, e.g. maria-lopez -->
<input type="hidden" name="primera_fuente">   <!-- "/landing/ · referido: maria-lopez · campaign" -->
<input type="hidden" name="ultima_fuente">    <!-- same, for the latest visit that had a source -->
<input type="hidden" name="utm_source">       <!-- also utm_medium, utm_campaign, utm_term, utm_content, landing, ml_visitor_id -->
```

Any other input can opt in with `data-ml-fill="ref"` (or any key above). From code: `window.minilytics.firstTouch()`.

### Tracking a specific tweet / article

X, Medium, LinkedIn and others hide which exact post sent someone; the referrer only says `t.co` or `medium.com`.
To see the exact post, tag each link. Settings has a link builder for this:

```
https://yoursite.com/?utm_source=x&utm_medium=social&utm_campaign=launch-tweet
https://yoursite.com/?ref=launch-tweet            (short version)
```

For SEO, Google never shares the search keyword, but **Entry page** with the **Google** referrer tells you which
article people found you through.

## SEO: Google Search Console and Ahrefs Domain Rating (optional)

Each site's dashboard gets a **Google Search** panel (clicks, impressions, CTR, average position, top queries and
pages, each against the previous period) and a **Domain Rating** card (Ahrefs DR4 and DR3, with history). The
websites list shows all sites at a glance with their trend, a sparkline against the previous period, and a
"Needs attention" row for big drops.

**Search Console** (uses a service account, no OAuth screen):

1. In Google Cloud, create a service account, enable the *Google Search Console API*, and download its JSON key.
2. In Search Console → Settings → Users and permissions, add the service account's email (Restricted is enough) to each property.
3. `npx wrangler secret put GSC_SERVICE_ACCOUNT < service-account.json`, then `npm run deploy`.

The first sync imports the last 16 months of daily clicks, so you see search history from before Minilytics was
installed. A site uses `sc-domain:<domain>` (or the matching URL-prefix property) automatically; pick another in
the site's Settings.

**Domain Rating**: Ahrefs' free Domain Rating endpoint needs an API v3 key but doesn't use API units.
`npx wrangler secret put AHREFS_API_KEY`. Minilytics saves DR3 and DR4 once a day (DR4 is Ahrefs' new model, the
default in Ahrefs from December 1, 2026). Show "Domain Rating by Ahrefs" wherever the number is shown; the
dashboard already does.

A daily cron (`triggers` in `wrangler.jsonc`) refreshes both for every site.

## Revenue attribution with Stripe

1. In Stripe → Developers → Webhooks, add `https://YOUR-HOST/api/webhooks/stripe/SITE_ID` and subscribe to
   `payment_intent.succeeded`, `checkout.session.completed`, `invoice.paid` and `charge.refunded`. Paste the signing
   secret (`whsec_…`) into the site settings.
2. Pass the visitor cookies as metadata when creating a checkout. Stripe doesn't copy a Checkout Session's metadata to
   the payment, so put it on the session and on `payment_intent_data` (one-off) or `subscription_data` (subscriptions):

```ts
const jar = await cookies(); // next/headers
const ml = { ml_visitor_id: jar.get('ml_vid')?.value ?? '', ml_session_id: jar.get('ml_sid')?.value ?? '' };
await stripe.checkout.sessions.create({
  mode: 'payment',
  line_items: [{ price: 'price_xxx', quantity: 1 }],
  success_url: 'https://example.com/thanks?session_id={CHECKOUT_SESSION_ID}',
  metadata: ml,
  payment_intent_data: { metadata: ml }, // subscriptions: subscription_data: { metadata: ml }
});
```

Only the PaymentIntent counts as money; `checkout.session.completed` and `invoice.paid` only say who bought, so a
sale is never counted twice and links up whichever event arrives first.

Using Stripe **Payment Links**? The script adds the visitor as `client_reference_id` to any `buy.stripe.com` link
(unless you set one), which reaches `checkout.session.completed`.

3. Recommended: make the `success_url` (or a Payment Link's after-payment redirect) a page on your site that loads the
   script and carries `{CHECKOUT_SESSION_ID}` in any query param. Minilytics uses that checkout id to link the payment
   to the exact visitor even when metadata doesn't come through.

Still on Dodo Payments? `POST /api/webhooks/dodo/SITE_ID` (events `payment.succeeded`, `refund.succeeded`) keeps
working, the script still tags `checkout.dodopayments.com` links and the return page reads `?payment_id=`.

**How credit is given:** a payment goes to the paying visitor's last visit that came from a real source (last non-direct
touch). So "clicked a tweet, came back directly 17 days later and paid" is credited to the tweet. If metadata is
missing, Minilytics tries, in order: the return page (`?session_id=cs_…`, or Dodo's `?payment_id=`), an earlier payment by the same customer
(renewals), an email you `identify()`'d, and finally checkout timing (used only when exactly one visitor clicked a Stripe or Dodo
checkout link in the 3 hours before the payment). The Journey tab shows how each payment was matched, and **Try
matching again** re-runs this for older payments.
Refunds are subtracted from revenue.

Other providers can use the generic API (the key is in site settings):

```bash
curl -X POST https://YOUR-HOST/api/v1/payments -H "Authorization: Bearer ml_..." -H "Content-Type: application/json" \
  -d '{"transaction_id":"txn_1","amount":29.99,"currency":"USD","visitor_id":"<ml_vid cookie>","email":"jane@acme.com"}'
```

## Data API (read your data from scripts and AI agents)

Every endpoint under `/api/v1` is authenticated with the site's **API key** (the same `ml_...` key as the payments
API, found in site settings), passed as `Authorization: Bearer ml_...`. No dashboard login needed — a key gives access
to that one site. The read and summary endpoints accept the same `?range=` / `?filters=` query params as the dashboard
(e.g. `?range=30d`, `?range=today`), so an agent can ask for any window.

**AI-ready summary** — one call for the whole picture (KPIs now vs the previous period, plus top sources, channels and
entry pages ranked by revenue, all in major currency units):

```bash
curl https://YOUR-HOST/api/v1/summary?range=30d -H "Authorization: Bearer ml_..."
```

**Raw reads** (same shapes the dashboard uses):

```bash
curl https://YOUR-HOST/api/v1/read/overview            -H "Authorization: Bearer ml_..."
curl "https://YOUR-HOST/api/v1/read/breakdown?dim=source&limit=20" -H "Authorization: Bearer ml_..."
curl https://YOUR-HOST/api/v1/read/customers           -H "Authorization: Bearer ml_..."
curl https://YOUR-HOST/api/v1/read/visitors            -H "Authorization: Bearer ml_..."
curl https://YOUR-HOST/api/v1/read/visitors/<visitorId> -H "Authorization: Bearer ml_..."
```

`dim` accepts `source`, `channel`, `campaign`, `keyword`, `country`, `region`, `city`, `browser`, `os`, `device`,
`entry_page`, `exit_page`, `referrer`, and more.

**Push external metrics** — enrich your traffic with data from other platforms (LinkedIn post impressions, a newsletter
open rate…) so you can see which content earned attention next to which content earned money:

```bash
curl -X POST https://YOUR-HOST/api/v1/events -H "Authorization: Bearer ml_..." -H "Content-Type: application/json" \
  -d '{"name":"linkedin_impressions","value":1234,"props":{"platform":"linkedin","post":"/p/abc"}}'
```

`name` is required; `type` defaults to `external` (the reserved tracker types `pageview`/`goal`/`outbound` are not
allowed). Pass a real `visitor_id` to attach the event to that visitor's latest session; omit it and the event is filed
under a synthetic `ext:<platform>` visitor, so aggregate platform metrics stay groupable. `value` and anything in
`props` are stored as JSON.

## Accuracy notes

No analytics tool is 100% accurate. These are the main gaps and how this project handles them:

- **Ad blockers** block some analytics domains. Proxy the script through your own domain (Settings shows a Next.js
  rewrite). Payments are always recorded by the webhook, even when the visitor's browser blocked tracking.
- **Safari** keeps cookies set by JavaScript for at most 7 days. A Safari visitor who returns after more than a week counts as new. The
  email fallback above recovers most of these payments.
- **Bots** are filtered by user agent and the `navigator.webdriver` flag.
- Revenue in a different currency than the site's is converted only when Dodo gives a settlement amount in the site's currency.

## Local development

```bash
cp .dev.vars.example .dev.vars        # password: change-me
npm run db:migrate:local
npm run build && npm run dev:api      # http://localhost:8787
npm run dev:web                       # optional: hot-reloading dashboard on http://localhost:5173

npm run seed                          # optional: 30 days of demo data ("ShipKit" site)
npm test                              # unit tests
npm run smoke                         # end-to-end test against the running dev server
```

## How it's built

- `public/js/script.js`: the tracker, 9 KB (about 3.5 KB gzipped). It handles cookies, pageviews, engaged time, goals, outbound links and Stripe/Dodo link tagging
- `src/worker`: a Hono app on Cloudflare Workers that handles event ingestion, the Stripe and Dodo webhooks, the payments and goals API, and stats queries on D1 (SQLite)
- `src/dashboard`: the React dashboard (Vite, Tailwind, Recharts), served as static files by the same Worker
- `migrations/`: the database schema

## Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm run typecheck && npm test`.

## License

[MIT](LICENSE): free to use, modify and self-host, including commercially.
