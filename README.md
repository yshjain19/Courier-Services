# Madhur Courier local booking website

Premium, responsive Express/EJS website for Nitish Jain’s independent multi-courier counter. Guest enquiry and WhatsApp stay open; optional customer accounts use Google OAuth. No live campaign is enabled by default.

## Run locally

Requires Node.js 20+.

```powershell
Copy-Item .env.example .env
npm install
npm test
npm start
```

Open `http://localhost:3000`. Owner login is `/owner/login`. Development fallback is `owner` / `local-demo-only-change-me`; set a real `OWNER_PASSWORD` and `SESSION_SECRET` before any shared use.

`HOST=127.0.0.1` keeps the local preview on this laptop only. On Render, remove `HOST` (the app defaults to `0.0.0.0` as required by the platform).

## MVC file map

- `routes/publicRoutes.js` → receives `/enquiry`
- `controllers/publicController.js` → validates the form
- `models/store.js` → atomically persists the lead
- `views/owner.ejs` → authenticated owner inbox displays it
- `services/` → Google OAuth, WhatsApp Cloud API, analytics, auth and follow-up worker

Public EJS views are server-rendered and crawlable. `/madhur-courier` is the dedicated local search landing page. The business is explicitly described as an independent counter, not any courier company’s official site.

## Customer CSV

Headers: `name,phone,whatsapp_opt_in,opt_in_at,opt_in_source,opted_out`. Upload first opens a preview. A recipient is eligible only when opt-in is true, date and source exist, and opted-out is false.

## WhatsApp and follow-ups

Keep `LIVE_MESSAGING_ENABLED=false` and `FOLLOWUP_LIVE_ENABLED=false` during setup. Dry run creates auditable campaign/follow-up records without contacting Meta. For live use you need a Meta WhatsApp Business phone-number ID, access token, webhook verify token and approved template names. Owner campaigns additionally require selecting Live and typing `SEND`. Inbound `STOP`, `UNSUBSCRIBE`, or `OPT OUT` suppresses future sends. Customer-account follow-ups are a finite sequence and require explicit purpose consent; a visit or signup is never consent.

## Google sign-in

Create a Google OAuth Web client and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and an exact `GOOGLE_CALLBACK_URL`. Authorized callbacks:

- Local: `http://localhost:3000/auth/google/callback`
- Render: `https://YOUR-SERVICE.onrender.com/auth/google/callback`

Google requires an exact redirect URI match and HTTPS outside localhost. Never commit credentials. See [Google’s web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server).

## Render deployment

An unconfigured production instance starts as a public preview. It serves the site and direct contact links. It does not collect enquiries or analytics or expose owner, account, or messaging routes. To activate booking on Render, set `OWNER_PASSWORD`, `SESSION_SECRET`, and either a private `DATABASE_URL` for hosted PostgreSQL or `DATA_PATH` on an attached persistent disk. Use a TLS connection string for external PostgreSQL. The app creates its storage table on first connection. The app uses Render's public URL automatically when `SITE_URL` is unset.

1. Put this folder in your own Git repository and create a Render Blueprint from `render.yaml`.
2. The Blueprint uses `npm ci`, `npm start`, binds Render’s `PORT`, and checks `/health`.
3. Set `SITE_URL` to the public HTTPS origin with no trailing slash, `OWNER_PASSWORD`, and Google callback values. Add Meta values only when ready.
4. The included JSON datastore writes to `/var/data/store.json` on a 1 GB persistent disk. Render says the normal filesystem is ephemeral and persistent disks are available for paid services; a disk is single-instance and disables zero-downtime deploys. For larger traffic, migrate the model to managed Postgres. See [Render persistent disk docs](https://render.com/docs/disks).
5. Confirm `/health`, submit a synthetic enquiry, sign in to `/owner`, then remove that synthetic record if desired.

## Search indexing after deploy

Set `SITE_URL` first, then confirm `robots.txt`, `sitemap.xml`, canonical tags and the Madhur page use the public origin.

- Google: add/verify the property in Search Console; submit `https://YOUR-DOMAIN/sitemap.xml`; inspect the home and Madhur URLs and request indexing. Google says sitemap submission is only a hint and crawl/index/rank is not guaranteed. [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- Brave: keep the pages accessible to Googlebot, use crawlable server-rendered HTML, and have real visitors open the public site in Brave where appropriate. Brave documents an independent crawler and opt-in Web Discovery Project, but its official help currently provides no general webmaster sitemap-submission console. [Brave crawler guidance](https://search.brave.com/help/brave-search-crawler)

Goal: make the local counter understandable and discoverable. First position cannot be promised—ranking depends on competition, Google Business Profile quality, relevance, proximity, reviews, links and time.

## Known go-live blockers

No canonical public domain/Render URL, owner production password, Google OAuth credentials, Meta Cloud API credentials, approved templates, real opt-in customer CSV, or verified direct Google “write a review” URL was supplied. The Maps listing remains the safe fallback. Opening hours are omitted because they were not verified.

The optimized enhanced storefront derivative is `public/images/madhur-storefront-enhanced.jpg`. It was edited from the supplied photo using the built-in image tool with a lighting/perspective-only prompt and real signage preservation constraint, then JPEG-compressed for faster delivery.
