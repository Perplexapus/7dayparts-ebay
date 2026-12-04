// Shared settings and helpers for talking to eBay.

export const SCOPES = [
  'https://api.ebay.com/oauth/api_scope',
  'https://api.ebay.com/oauth/api_scope/sell.inventory.readonly',
].join(' ');

export const TOKEN_URL = 'https://api.ebay.com/identity/v1/oauth2/token';
export const AUTH_URL = 'https://auth.ebay.com/oauth2/authorize';

export function need(name) {
  const v = (process.env[name] || '').trim();
  if (!v) {
    console.error(`\n✖ Missing ${name}. See the setup guide.\n`);
    process.exit(1);
  }
  return v;
}

function basicAuth(clientId, clientSecret) {
  return 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
}

// Ask eBay for a token. `form` is the body of the request.
export async function requestToken(clientId, clientSecret, form) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: basicAuth(clientId, clientSecret),
    },
    body: new URLSearchParams(form).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = body.error_description || body.error || `HTTP ${res.status}`;
    const err = new Error(why);
    err.code = body.error;
    throw err;
  }
  return body;
}
