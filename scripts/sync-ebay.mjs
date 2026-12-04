// Hourly sync: reads every live listing in the shop and saves them to
// data/listings.json, which the website's catalogue reads.
//
// Needs EBAY_CLIENT_ID, EBAY_CLIENT_SECRET and EBAY_REFRESH_TOKEN (GitHub secrets).
// Safety: if eBay suddenly returns far fewer listings than last time, it stops
// without saving, so the website keeps showing the last good list.
// Set FORCE=1 to save anyway (e.g. after a genuine big clear-out).

import fs from 'node:fs/promises';
import path from 'node:path';
import { SCOPES, need, requestToken } from './ebay-common.mjs';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'data', 'listings.json');
const SITE_OUT = path.join(ROOT, 'site', 'listings.json');
const TRADING_URL = 'https://api.ebay.com/ws/api.dll';
const SITE_ID = '3'; // eBay UK
const PER_PAGE = 200; // eBay's maximum
const MAX_PAGES = 100;

// Makes we look for in titles, in priority order. Aliases map to one name.
const MAKES = [
  'Toyota', 'Lexus', 'Nissan', 'Infiniti', 'Honda', 'Mazda', 'Mitsubishi', 'Subaru',
  'Suzuki', 'Daihatsu', 'Isuzu', 'Audi', 'Volkswagen', 'BMW', 'Mercedes', 'Ford',
  'Vauxhall', 'Peugeot', 'Renault', 'Hyundai', 'Kia', 'Land Rover',
];
const MAKE_ALIASES = { vw: 'Volkswagen', 'mercedes-benz': 'Mercedes', landrover: 'Land Rover' };

// ---------- tiny XML helpers (eBay's Trading API answers in XML) ----------
const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const re = (name, flags = '') => new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)</${name}>`, flags);
const inner = (xml, name) => (xml.match(re(name)) || [])[2] || '';
const text = (xml, name) => decode(inner(xml, name).trim());
const attr = (xml, name, a) => {
  const m = xml.match(re(name));
  const am = m && (m[1] || '').match(new RegExp(`${a}="([^"]*)"`));
  return am ? am[1] : '';
};
const blocks = (xml, name) => [...xml.matchAll(re(name, 'g'))].map((m) => m[2]);

export function findMake(title) {
  const t = ` ${title.toLowerCase()} `;
  for (const [alias, make] of Object.entries(MAKE_ALIASES)) {
    if (new RegExp(`[^a-z]${alias}[^a-z]`).test(t)) return make;
  }
  for (const make of MAKES) {
    if (new RegExp(`[^a-z]${make.toLowerCase()}[^a-z]`).test(t)) return make;
  }
  return 'Other';
}

// Ask eBay for a bigger photo than the small gallery thumbnail.
const bigPhoto = (url) => url.replace(/\/s-l\d+\./, '/s-l500.');

export function parsePage(xml) {
  const ack = text(xml, 'Ack');
  if (ack !== 'Success' && ack !== 'Warning') {
    const msg = text(xml, 'LongMessage') || text(xml, 'ShortMessage') || 'Unknown eBay error';
    const code = text(xml, 'ErrorCode');
    if (['931', '932', '16110', '21916984'].includes(code) || /token/i.test(msg)) {
      throw new Error(`eBay rejected the shop's token (${msg}). Check EBAY_REFRESH_TOKEN was pasted in full, or make a new one (setup guide Step 6).`);
    }
    throw new Error(`eBay error: ${msg}`);
  }
  const active = inner(xml, 'ActiveList');
  const totalPages = parseInt(text(inner(active, 'PaginationResult'), 'TotalNumberOfPages'), 10) || 1;
  const items = blocks(inner(active, 'ItemArray'), 'Item').map((it) => {
    const status = inner(it, 'SellingStatus');
    const priceXml = inner(status, 'CurrentPrice') ? status : it;
    const priceTag = inner(status, 'CurrentPrice') ? 'CurrentPrice' : 'BuyItNowPrice';
    const title = text(it, 'Title');
    const pic = text(inner(it, 'PictureDetails'), 'GalleryURL');
    return {
      id: text(it, 'ItemID'),
      title,
      price: parseFloat(text(priceXml, priceTag)) || null,
      currency: attr(priceXml, priceTag, 'currencyID') || 'GBP',
      url: text(inner(it, 'ListingDetails'), 'ViewItemURL') || `https://www.ebay.co.uk/itm/${text(it, 'ItemID')}`,
      image: pic ? bigPhoto(pic) : '',
      make: findMake(title),
      qty: parseInt(text(it, 'QuantityAvailable'), 10) || null,
      listed: text(inner(it, 'ListingDetails'), 'StartTime') || null,
    };
  }).filter((i) => i.id && i.title);
  return { items, totalPages };
}

// The shop's eBay token can be one of two kinds, depending on how it was made:
//  - an OAuth "refresh token" (starts with v^1.1) from the sign-in helper or eBay's OAuth button
//  - an "Auth'n'Auth" user token (starts with AgAAAA) from eBay's developer site
// Both last about 18 months. Either works.
function shopToken() {
  return need('EBAY_REFRESH_TOKEN').replace(/^["']|["']$/g, '').replace(/\s+/g, '');
}

async function getAuth() {
  const token = shopToken();
  if (!/^v\^1\.1/.test(token)) {
    console.log("Using the shop's Auth'n'Auth token.");
    return { legacy: token };
  }
  console.log("Using the shop's OAuth refresh token.");
  const t = await requestToken(need('EBAY_CLIENT_ID'), need('EBAY_CLIENT_SECRET'), {
    grant_type: 'refresh_token',
    refresh_token: token,
    scope: SCOPES,
  }).catch((e) => {
    if (e.code === 'invalid_grant') {
      throw new Error('eBay would not accept EBAY_REFRESH_TOKEN. Check it is the long-lasting token (not the 2-hour one), pasted in full, ' +
        'and made with the same Production keyset as EBAY_CLIENT_ID. If it still fails, repeat Steps 6 and 7 of the setup guide.');
    }
    if (e.code === 'invalid_scope') {
      throw new Error('The eBay sign-in did not grant permission to read listings. Repeat Step 6 using the sign-in helper\'s own link.');
    }
    throw new Error(`Could not sign in to eBay: ${e.message}. Check the three GitHub secrets.`);
  });
  return { iaf: t.access_token };
}

async function fetchPage(auth, page) {
  const creds = auth.legacy ? `\n  <RequesterCredentials><eBayAuthToken>${auth.legacy}</eBayAuthToken></RequesterCredentials>` : '';
  const body = `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">${creds}
  <ActiveList>
    <Include>true</Include>
    <Pagination><EntriesPerPage>${PER_PAGE}</EntriesPerPage><PageNumber>${page}</PageNumber></Pagination>
  </ActiveList>
  <DetailLevel>ReturnAll</DetailLevel>
</GetMyeBaySellingRequest>`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(TRADING_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml',
        'X-EBAY-API-CALL-NAME': 'GetMyeBaySelling',
        'X-EBAY-API-SITEID': SITE_ID,
        'X-EBAY-API-COMPATIBILITY-LEVEL': '1225',
        ...(auth.iaf ? { 'X-EBAY-API-IAF-TOKEN': auth.iaf } : {}),
        // App keys alongside an Auth'n'Auth token (harmless otherwise).
        ...(auth.legacy ? {
          'X-EBAY-API-APP-NAME': process.env.EBAY_CLIENT_ID || '',
          'X-EBAY-API-CERT-NAME': process.env.EBAY_CLIENT_SECRET || '',
          ...(process.env.EBAY_DEV_ID ? { 'X-EBAY-API-DEV-NAME': process.env.EBAY_DEV_ID } : {}),
        } : {}),
      },
      body,
    });
    const xml = await res.text();
    if (res.ok) return xml;
    if (attempt >= 3) throw new Error(`eBay returned HTTP ${res.status} on page ${page}: ${(text(xml, 'LongMessage') || xml).slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
}

async function readPrevious() {
  try { return JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { return null; }
}

async function main() {
  const fixture = process.env.SYNC_FIXTURE; // local testing only
  const auth = fixture ? null : await getAuth();

  const all = new Map();
  let totalPages = 1;
  for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page++) {
    const xml = fixture ? await fs.readFile(fixture, 'utf8') : await fetchPage(auth, page);
    const res = parsePage(xml);
    totalPages = res.totalPages;
    res.items.forEach((i) => all.set(i.id, i));
  }

  const items = [...all.values()].sort((a, b) => (b.listed || '').localeCompare(a.listed || ''));
  console.log(`Read ${items.length} live listings from eBay (${totalPages} page${totalPages === 1 ? '' : 's'}).`);

  const prev = await readPrevious();
  const prevCount = prev?.items?.length || 0;
  if (!process.env.FORCE && prevCount >= 20 && items.length < prevCount * 0.5) {
    throw new Error(`Safety stop: eBay returned ${items.length} listings but last time there were ${prevCount}. ` +
      'Nothing was changed on the website. If the shop really did end that many listings, run the sync with "force" ticked.');
  }

  const now = new Date().toISOString();

  // data/listings.json is kept in the repository: only rewrite it when the listings changed.
  const same = prev && JSON.stringify(prev.items) === JSON.stringify(items);
  const changed = same ? prev.changed : now;
  if (same) {
    console.log('No changes since last sync.');
  } else {
    await fs.mkdir(path.dirname(OUT), { recursive: true });
    await fs.writeFile(OUT, JSON.stringify({ changed, count: items.length, items }, null, 1));
    console.log(`Saved ${items.length} listings.`);
  }

  // site/listings.json is what the website reads; it also says when eBay was last checked.
  await fs.mkdir(path.dirname(SITE_OUT), { recursive: true });
  await fs.writeFile(SITE_OUT, JSON.stringify({ checked: now, changed, count: items.length, items }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(`\n✖ ${e.message}\n`);
    process.exit(1);
  });
}
