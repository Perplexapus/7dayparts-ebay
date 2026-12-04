# 7 Day Parts: eBay → website sync

Keeps the Catalogue section of www.7dayparts.co.uk in step with the shop's live eBay listings.

Every hour, GitHub runs `scripts/sync-ebay.mjs`, which:

1. Reads the shop's live listings from eBay.
2. Saves them, and publishes `site/catalogue.html` and `site/listings.json` to GitHub Pages.

The Wix site shows `catalogue.html` in an embed box.

| File | What it does |
|---|---|
| `scripts/get-refresh-token.mjs` | One-time sign-in with the shop's eBay account (setup guide, Step 6). |
| `scripts/sync-ebay.mjs` | The hourly sync. |
| `scripts/ebay-common.mjs` | Shared eBay settings. |
| `.github/workflows/sync-ebay.yml` | Runs the sync every hour and publishes the catalogue. |
| `site/catalogue.html` | The catalogue shown on the Wix site: search, make filters, sorting and pages. |
| `data/listings.json` | The latest list of listings, created by the sync. |

**Keys:** the eBay keys are never stored in these files. They live in GitHub under Settings → Secrets and variables → Actions:

- `EBAY_CLIENT_ID`
- `EBAY_CLIENT_SECRET`
- `EBAY_REFRESH_TOKEN`

**Safety stop:** if eBay suddenly returns less than half as many listings as last time, the sync stops and the site keeps the last good list. After a genuine big clear-out, run the workflow by hand with **force** ticked.

**Catalogue options:** these go on the end of the embed address.

- `?rows=4` shows 4 rows of cards per page. The default is 3.
- `?make=Toyota` starts with only Toyota parts shown.
- `?q=headlight` starts with a search already filled in.
- `?bg=ffffff` changes the background colour.

**Full setup instructions:** see "ebay-wix-setup-guide" in the Claude project.
