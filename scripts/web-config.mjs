import { normalizeApiUrl } from "../app/leaderboard.js";

export function contentSecurityPolicy(apiUrl = "", { allowLocal = false } = {}) {
  const origin = normalizeApiUrl(apiUrl, { allowLocal });
  if (apiUrl && !origin) throw new Error("Use an HTTPS Worker origin without credentials, query, fragment or path.");
  return [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https://raw.githubusercontent.com https://pubchem.ncbi.nlm.nih.gov",
    `connect-src 'self' https://pokeapi.co${origin ? ` ${origin}` : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

export function configuredHtml(html, apiUrl = "", options) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(apiUrl, options)}">`;
  const pattern = /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i;
  return pattern.test(html) ? html.replace(pattern, meta) : html.replace(/<head>/i, `<head>\n  ${meta}`);
}

export function publicConfig(apiUrl) {
  return `// Public API origin; this file contains no credentials.\nexport const LEADERBOARD_API_URL = ${JSON.stringify(apiUrl)};\n`;
}
