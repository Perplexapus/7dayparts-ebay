// One-time helper: the shop signs in to eBay and approves the website
// reading its listings. Prints the refresh token to store in GitHub.
//
// Run (see the setup guide, Step 6):
//   EBAY_CLIENT_ID=... EBAY_CLIENT_SECRET=... EBAY_RUNAME=... node scripts/get-refresh-token.mjs

import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { SCOPES, AUTH_URL, need, requestToken } from './ebay-common.mjs';

const clientId = need('EBAY_CLIENT_ID');
const clientSecret = need('EBAY_CLIENT_SECRET');
const ruName = need('EBAY_RUNAME');

// Quick checks for the most common mix-ups.
const problems = [];
if (/SBX/i.test(clientId)) problems.push('VALUE 1 is a Sandbox App ID (it contains "SBX"). Use the Production one (contains "PRD").');
if (/SBX/i.test(clientSecret)) problems.push('VALUE 2 is a Sandbox Cert ID (it contains "SBX"). Use the Production one (contains "PRD").');
if (/^https?:|\s|ebay\.com/i.test(ruName)) problems.push('VALUE 3 should be the RuName (e.g. Sohail_Mohammed-SohailMo-7daypa-abcdefg), not a web address or the display title.');
if (problems.length) {
  console.error('\n✖ Please fix this first:\n  - ' + problems.join('\n  - ') + '\n');
  process.exit(1);
}

// Built by hand so spaces become %20, which eBay expects.
const enc = encodeURIComponent;
const link = `${AUTH_URL}?client_id=${enc(clientId)}&response_type=code&redirect_uri=${enc(ruName)}` +
  `&scope=${enc(SCOPES)}&prompt=login`;

console.log('\n1) Open this link in your browser:\n');
console.log(link);
console.log('\n2) Sign in with the SHOP\'s eBay account (7dayparts7dayparts) and click Agree.');
console.log('3) Copy the full address of the page eBay shows next, and paste it below.');
console.log('   (If eBay shows "Input request parameters are invalid", VALUE 1 or VALUE 3 is wrong.)\n');

const rl = readline.createInterface({ input, output });
const pasted = (await rl.question('Paste the address here and press Enter: ')).trim();
rl.close();

let code = '';
try {
  code = new URL(pasted).searchParams.get('code') || '';
} catch {
  code = pasted; // they pasted just the code
}
if (!code) {
  console.error('\n✖ That address has no "code" in it. Make sure you clicked Agree, then copy the address again.\n');
  process.exit(1);
}

try {
  const t = await requestToken(clientId, clientSecret, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: ruName,
  });
  if (!t.refresh_token) throw new Error('eBay did not return a refresh token.');
  const days = Math.round((t.refresh_token_expires_in || 0) / 86400);
  console.log('\n✔ Success. This is your refresh token (VALUE 4). Keep it private:\n');
  console.log(t.refresh_token);
  console.log(`\nIt lasts about ${days} days. Put it in GitHub as EBAY_REFRESH_TOKEN (Step 7).\n`);
} catch (e) {
  console.error(`\n✖ eBay said: ${e.message}`);
  if (e.code === 'invalid_grant') {
    console.error('  The code has probably expired (they last 5 minutes) or was already used. Run this again.');
  }
  if (e.code === 'invalid_client') {
    console.error('  Check VALUE 1 and VALUE 2 are the PRODUCTION App ID and Cert ID.');
  }
  console.error('');
  process.exit(1);
}
