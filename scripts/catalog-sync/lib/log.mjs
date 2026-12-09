/**
 * Structured logs (one JSON object per line on stderr) with secret redaction. Access tokens, API keys and
 * Authorization headers never reach the log, even if an error message echoes them.
 */
const SECRET_PATTERNS = [
  /ya29\.[0-9A-Za-z_\-.]+/g, // Google OAuth access tokens
  /Bearer\s+[0-9A-Za-z_\-.=]+/gi,
  /Basic\s+[0-9A-Za-z+/=]{8,}/gi,
  /"private_key"\s*:\s*"[^"]+"/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function redact(value) {
  let s = typeof value === 'string' ? value : JSON.stringify(value);
  for (const env of ['GOOGLE_ACCESS_TOKEN', 'CLOUDFLARE_API_TOKEN', 'STAGING_AUTH', 'GH_TOKEN', 'GITHUB_TOKEN']) {
    const v = process.env[env];
    if (v && v.length >= 8) s = s.split(v).join(`[${env}]`);
  }
  for (const re of SECRET_PATTERNS) s = s.replace(re, '[redacted]');
  return s;
}

const quiet = () => process.env.CATALOG_SYNC_QUIET === '1';

export function log(level, event, fields = {}) {
  if (quiet() && level === 'debug') return;
  const line = { t: new Date().toISOString(), level, event, ...fields };
  process.stderr.write(redact(line) + '\n');
}

export const logger = {
  debug: (e, f) => log('debug', e, f),
  info: (e, f) => log('info', e, f),
  warn: (e, f) => log('warn', e, f),
  error: (e, f) => log('error', e, f),
};
