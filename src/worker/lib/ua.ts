export interface ParsedUA {
  browser: string;
  os: string;
  device: 'Desktop' | 'Mobile' | 'Tablet';
}

const BOT_RE =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|preview|headless|phantom|puppeteer|playwright|selenium|lighthouse|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch|go-http|java\/|okhttp|httpclient|vercel|chatgpt-user|gptbot|claudebot|claude-user|perplexity|bytespider|meta-external|mistralai-user|ahrefs|semrush|mj12|dotbot/i;

export function isBot(ua: string): boolean {
  return !ua || BOT_RE.test(ua);
}

// Hosting networks. A browser-looking UA coming from here is almost always a scraper
// or a headless crawler (they inflate "Direct", Singapore/US and the bounce rate).
// Real people on a VPN hosted in a datacenter are dropped too: an accepted trade-off.
// 2027-01-02 (INT-2527): redes vistas en sessions.red detrás de visitas de EE. UU. de 1 página: escáneres de
// ligas de correo (Palo Alto Networks, Bird.com) y proxies/hosting (HostRoyale, code200, Packethub, IPNetZone, NetLab).
const DATACENTER_RE =
  /amazon|aws|google cloud|google llc|microsoft|azure|digitalocean|linode|akamai|ovh|hetzner|alibaba|tencent|huawei cloud|oracle|vultr|choopa|contabo|leaseweb|m247|scaleway|online s\.a\.s|hostinger|datacamp|cdn77|zenlayer|psychz|colocrossing|g-core|byteplus|bytedance|palo alto networks|bird\.com|hostroyale|code200|packethub|ipnetzone|netlab global|aceville/i;

/** Does the request come from a hosting provider rather than a consumer ISP? `asOrg` is Cloudflare's `cf.asOrganization`. */
export function isDatacenter(asOrg: string | null | undefined): boolean {
  return !!asOrg && DATACENTER_RE.test(asOrg);
}

// Order matters: in-app browsers and Chromium forks before Chrome, Chrome before Safari.
const BROWSERS: [RegExp, string][] = [
  [/Instagram/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB/i, 'Facebook'],
  [/Twitter/i, 'Twitter'],
  [/LinkedInApp/i, 'LinkedIn'],
  [/Threads/i, 'Threads'],
  [/TikTok|musical_ly|Bytedance/i, 'TikTok'],
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser/, 'Samsung Internet'],
  [/YaBrowser/, 'Yandex'],
  [/Vivaldi/, 'Vivaldi'],
  [/Brave/, 'Brave'],
  [/DuckDuckGo/, 'DuckDuckGo'],
  [/Arc\//, 'Arc'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/; wv\)/, 'Chrome WebView'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Mobile\/\w+ Safari|Version\/[\d.]+ Mobile/, 'Mobile Safari'],
  [/Safari/, 'Safari'],
  [/AppleWebKit/, 'WebKit'],
];

const OSES: [RegExp, string][] = [
  [/iPhone|iPod/, 'iOS'],
  [/iPad/, 'iPadOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'Chrome OS'],
  [/Mac OS X|Macintosh/, 'Mac OS'],
  [/Linux/, 'Linux'],
];

export function parseUA(ua: string, screenWidth?: number): ParsedUA {
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? 'Other';
  const os = OSES.find(([re]) => re.test(ua))?.[1] ?? 'Other';
  let device: ParsedUA['device'] = 'Desktop';
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) device = 'Tablet';
  else if (/Mobi|iPhone|iPod|Android/.test(ua)) device = 'Mobile';
  if (device === 'Desktop' && screenWidth && screenWidth < 600) device = 'Mobile';
  return { browser, os, device };
}

/**
 * Combinación que ningún aparato real da (2026-12-29): un navegador que dice ser de escritorio
 * (Windows, o Mac/Linux con Chrome o Edge) con una pantalla de menos de 600 px. Los bots que el filtro
 * de Singapur ya tiraba (`bots-probables.ts`) cambiaron a pantalla chica para pasar como «celular».
 * Un iPhone o Android con «ver versión de escritorio» manda Mac/Linux con Safari o sin «Chrome/», y queda fuera.
 */
export function esCombinacionImposible(ua: string, screenWidth?: number): boolean {
  if (!screenWidth || screenWidth >= 600) return false;
  if (/Mobi|iPhone|iPad|iPod|Android|CrOS/.test(ua)) return false;
  if (/Windows/.test(ua)) return true;
  return /Macintosh|Mac OS X|Linux/.test(ua) && /Chrome\/|Edg\//.test(ua) && !/CriOS|EdgiOS/.test(ua);
}

/** Chrome automático que esconde «HeadlessChrome» en el user agent, pero no en la pista de marca (`sec-ch-ua`). */
export function esHeadlessPorPista(secChUa: string | null | undefined): boolean {
  return !!secChUa && /headless/i.test(secChUa);
}
