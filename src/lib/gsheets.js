// Мини-клиент Google Sheets API v4 через сервисный аккаунт (JWT RS256 на встроенном crypto) — без googleapis.
// Таблицу нужно открыть на редактирование почте сервисного аккаунта (client_email из ключа).
const crypto = require('crypto');
const { AppError } = require('../middleware/errorHandler');

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
let token = null;                                        // { value, exp } — живёт час, берём новый за минуту до конца

const b64url = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** Access token сервисного аккаунта (кэш до истечения). */
async function accessToken(cfg) {
  if (token && token.key === cfg.email && token.exp > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iss: cfg.email, scope: SCOPE, aud: cfg.tokenUrl, iat: now, exp: now + 3600 })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(cfg.privateKey).toString('base64url');
  const res = await fetch(cfg.tokenUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new AppError(502, `Google: не удалось войти сервисным аккаунтом (${body.error_description || body.error || res.status})`);
  token = { key: cfg.email, value: body.access_token, exp: Date.now() + (body.expires_in || 3600) * 1000 };
  return token.value;
}

/** Клиент одной таблицы: get / batchGetValues / batchUpdate / batchUpdateValues. */
exports.client = cfg => {
  const base = `${cfg.apiBase}/v4/spreadsheets/${encodeURIComponent(cfg.spreadsheetId)}`;
  async function call(method, path, body, attempt = 0) {
    const res = await fetch(base + path, {
      method, headers: { Authorization: `Bearer ${await accessToken(cfg)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    // Лимит Google (60 запросов в минуту) или сбой у них — ждём и повторяем: 5, 10, 20, 40, 60 с.
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise(r => setTimeout(r, Math.min(60_000, 5000 * 2 ** attempt)));
      return call(method, path, body, attempt + 1);
    }
    if (!res.ok) {
      const msg = json.error?.message || res.status;
      if (res.status === 403 || res.status === 404) throw new AppError(502, `Google: нет доступа к таблице — откройте её на редактирование для ${cfg.email} (${msg})`);
      throw new AppError(502, `Google Sheets: ${msg}`);
    }
    return json;
  }
  return {
    get: (fields, ranges = []) => call('GET', `?fields=${encodeURIComponent(fields)}${ranges.map(r => `&ranges=${encodeURIComponent(r)}`).join('')}`),
    // render — FORMATTED_VALUE (как видно в таблице) или UNFORMATTED_VALUE (даты — серийным числом).
    batchGetValues: (ranges, render = 'FORMATTED_VALUE') => call('GET', `/values:batchGet?${ranges.map(r => `ranges=${encodeURIComponent(r)}`).join('&')}`
      + `&majorDimension=ROWS&valueRenderOption=${render}&dateTimeRenderOption=SERIAL_NUMBER`),
    batchUpdate: requests => call('POST', ':batchUpdate', { requests }),
    batchUpdateValues: data => call('POST', '/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data }),
  };
};

/** Имя листа в A1-нотации: 'Посещ по преподам'!A1. */
exports.a1 = (title, range) => `'${title.replace(/'/g, "''")}'!${range}`;

exports._resetToken = () => { token = null; };
