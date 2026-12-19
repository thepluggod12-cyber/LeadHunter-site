# LeadHunter

LeadHunter is a lightweight prospecting workspace for small teams, built as a
responsive website and installable progressive web app (PWA) from one codebase.
Review a sample pipeline, find prospects with search and status filters, inspect
company context, and draft a personalized first-touch email with local templates.

## Supabase setup

The app requires a Supabase project; it does not fall back to browser-only
storage when configuration or the database is unavailable.

1. Create a Supabase project in your own account. In **Project Settings > API
   Keys**, copy the project URL and the **publishable** key (or legacy `anon`
   key). These values are included in the public frontend. **Never use a
   secret key or `service_role` key.**
2. In the Supabase SQL Editor, run the migrations in order:
   `supabase/migrations/20261130000000_workspaces.sql` once, followed by
   `supabase/migrations/20261130000001_preserve_territories.sql`, then
   `supabase/migrations/20261130000002_billing.sql`, then
   `supabase/migrations/20261130000003_lead_allowances.sql`, then
   `supabase/migrations/20261130000004_monthly_search_allowances.sql`, then
   `supabase/migrations/20261130000005_update_search_allowances.sql`, then
   `supabase/migrations/20261130000006_trial_search_allowances.sql`. If an
   earlier migration was already applied, apply only the later ones. They
   create the workspace table, row-level security policies, and authenticated
   version-checked save function, including protection against older clients
   silently removing territories. Do not disable RLS or grant write access to
   the workspace table directly. Migration `20261130000004` replaces the
   earlier search RPCs; deploy the matching `business-search` function alongside
   it. Searches fail closed until both are updated. Migration
   `20261130000005` adjusts plan limits without resetting usage. Migration
   `20261130000006` grants the selected plan's search allowance during a
   verified Stripe trial.
3. In **Authentication > URL Configuration**, set the Site URL to your
   deployed app URL and add your deployed URL and development URL
   (`http://leadhunter.localhost:3001/`, or `http://localhost:3001/`) to the
   redirect allow list. Under **Authentication > Providers > Email**, enable
   email/password sign-in and configure email confirmation and SMTP as needed.
   The Supabase default email sender has limited capacity and is not suitable
   for production email.
4. Copy `.env.example` to `.env.local` and set
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
   Restart the development server after changes. Static exports embed these
   public values at build time, so provide them when building a deployment.

Never put credentials, service keys, or the user's workspace data in the
deploy-only repository. The publishable/anon key is public by design; database
protection depends on the migration and Supabase Auth/RLS. Each signed-in
account has its own workspace, and saves are rejected if another tab or device
has changed it. If saving fails, keep the page open and retry or download a
backup before reloading. The database is the source of truth; an internet
connection is required to load and save workspace data. Unsaved changes are
also kept temporarily in that browser tab's session storage for recovery if
the tab reloads or the session expires; they are not a substitute for a
confirmed cloud save, and closing the tab can remove them.
If a recovered profile differs from the cloud profile, automatic recovery is
blocked: download the recovery backup and resolve the profile manually before
discarding the temporary copy.

After signing in on the same origin and browser used by the old app, choose
**Import browser data** to migrate existing prospects and drafts. Import only
data you own: anyone sharing the browser can see its local data. Existing cloud
prospects and the cloud profile are retained; conflicting prospect IDs are
preserved as separate entries. The old browser copy is never deleted. Browsers
separate data by hostname, port, and scheme, so data from the old localhost
site is not automatically visible on the public site or another device.

## Run locally

Use Node.js 24 or newer:

```bash
npm install
npm run dev
```

Open [http://leadhunter.localhost:3001](http://leadhunter.localhost:3001)
while the development server is running. Port 3001 keeps LeadHunter separate
from other applications that may use port 3000.
The development server listens only on the local loopback interface; it does not
change system host mappings or affect leadhunter.com. If your browser or system
does not resolve `.localhost` subdomains, use
[http://localhost:3001](http://localhost:3001) instead. Browser data is separate
for each hostname.

Localhost addresses work only on the device running the server. A link using
`leadhunter.localhost` cannot be shared with another phone or computer; they
need a separately deployed site to access LeadHunter.

Add, edit, or remove
prospects; search the local list by name, company, role, industry, email, website,
or location; update statuses; and generate, edit, and copy outreach drafts.
Changes are saved to the signed-in account after the save indicator confirms it.

On first use, **Tell us about your business** asks for your personal name,
business name, description, country/market, local starting point and a travel
radius of 5, 10, 15, 20, 25, or 30 miles or kilometers. Business discovery is
local only. Choose 5, 10, 15, 20, 25, or 30 as the per-search result limit
(30 maximum). These settings
are saved to your account and can be updated from the workspace header. New
profiles start with blank business and location fields. **Clear form** clears
only the current form; the saved profile changes only when you save, and
prospects are never removed. Existing profiles without a personal name remain
accessible and prompt their owners to add one. Some browsers may offer their
own autofill.

**Find businesses** is currently unavailable: provider access and coverage across
the selected radius have not been verified. No search quota is used while it is
unavailable. The authenticated `business-search` function rejects nationwide
requests and returns an unavailable response for local searches. Existing
prospects remain accessible. Search must not be enabled until provider access,
coverage, quota enforcement and source attribution are verified.

Use **Sign out** to end the session on the current device. Other sessions are
not signed out. Save pending workspace changes before signing out.
Use **Account settings** to request an email change or update your password.
Email changes may require confirmation from both the old and new addresses,
depending on the Supabase Auth configuration. Password policies and any
reauthentication requirements are enforced by Supabase. If required, enter
your current password or use **Send verification code** and enter the code
received at your confirmed email or phone before changing your password.

**Territory Hunter** maps the current search results and saved prospects.
Search results saved as prospects retain their coordinates; to map older or
manually created prospects, select one and place its approximate location on
the map. Their addresses are not automatically sent to a geocoder. Draw a
named territory by selecting 3–100 points on the map; edit its name or drag
its vertices, and save it to your private account workspace. Territories
cannot cross the date line. Editing a prospect's location clears its pin.

The coverage count identifies mapped search results outside all territories.
It is a rough estimate based only on the latest, limited search results—not a
complete business census or a measure of demand. Search results are temporary;
territories and saved-prospect pins persist only after a successful cloud save.
OpenStreetMap tile servers receive the user's IP address and viewed map area,
and their availability and usage limits apply. The map requires an internet
connection and displays OpenStreetMap attribution.

Map data is © OpenStreetMap contributors and available under the ODbL.

To try the installable app experience, build and serve the production export locally:

```bash
npm run build
python3 -m http.server 3001 --bind 127.0.0.1 --directory out
```

Then open [http://leadhunter.localhost:3001](http://leadhunter.localhost:3001),
or use localhost as above. This serves the static production export locally so
the service worker can be tested.

Visit the site in a supported browser and use its **Install app** prompt or
browser menu. The install prompt is shown when the browser supports it; on iOS,
use Safari's **Add to Home Screen** action. PWA installation requires HTTPS
when deployed (localhost is supported for local testing). Offline app-shell
support is enabled in production after the first visit; loading and saving
account data still requires a network connection.

The existing public site is a separate, manually published static export. It
does not gain authentication or cloud storage until a configured build is
published. To prepare an updated export, set the two public Supabase variables
and build with `NEXT_PUBLIC_BASE_PATH=/LeadHunter-site`; copy only the generated
`out` files to the deploy-only repository. Publication is a separate manual
step, and the public site can be accessed by anyone even though the source
repository is private.

After signing in, use **Download browser data** before optionally importing
old data from the same browser and site origin.

## Tests

`npm run lint` checks the source. `npm run test:territory` checks geometry and
coverage calculations. `npm run test:rls` runs the actual migration
against an isolated embedded PostgreSQL database with simulated Supabase
identities and checks row isolation and stale-write handling.
`npm run test:billing` tests pricing, signatures, database permissions,
reconciliation and search reservations using an embedded database.
`npm run test:browser` builds with a fake
Supabase endpoint and exercises account and workspace flows in Chrome or
Chromium; set `CHROME_PATH` if it is not in a standard location. This mock does
not verify PostgreSQL policies. Run `supabase test db` against a local Supabase
stack to execute `supabase/tests/workspaces.sql`; a real configured Supabase
project is also needed to verify authentication, email confirmation, and RLS.

## MVP limitations

- The starter prospects are fictional. Real-business discovery is currently unavailable.
- Outreach drafts use local templates and are never sent by the app.
- Each account has one private workspace. Sharing workspaces between accounts is not supported.
- The service worker is intentionally disabled in development so it cannot interfere with Next.js hot reload.
- GitHub Pages serves a static site. Business search requires an independently verified provider and backend before it can be enabled.
- AI integration and email delivery are not implemented. Billing is test-mode only and requires the setup below.

## Subscription plans

The billing implementation accepts Stripe **test mode only**. These plans are
not live or available until the services below are configured and deployed.
Only lead-search allowances are implemented; other features remain planned.
Prices are in USD.

| Plan | Price | Monthly lead searches |
| --- | --- | --- |
| Free | $0/month | 25 |
| Starter | $19/month | 100 |
| Pro | $49/month | 250 |
| Pro+ | $75/month | 500 |
| Agency | $99/month | 750 |

Earlier proposed capabilities include limited AI tools for Free; contact
discovery and AI email generation for Starter; AI scoring, buying signals and
outreach campaigns for Pro; Pro+ adds priority lead discovery, advanced AI lead
analysis, bulk enrichment, automated daily discovery, exclusive filters, three
team seats and priority support; and Agency includes multiple workspaces, an
AI sales agent, CRM integrations and team management. These capabilities are
not implemented or included in test checkout.

Paid plans offer a seven-day free trial once per account, with a card required
at checkout. After the trial, Stripe charges the selected monthly price
automatically until cancellation. Accounts that already used a trial are
charged when they subscribe again. Free requires no card. Stripe generates
subscription invoices; customers can view them in the configured billing
portal. Tax obligations and international prices have not been determined.

Each completed lead search counts once, including repeated searches and
searches with no results. The 5–30 businesses per search setting is separate.
A failed provider request releases its reservation; a successful request can
count even if the browser cancels or loses the response. A temporary reservation can take
up to 90 seconds to expire after an unexpected function failure. Free periods
are anchored to account creation time (UTC), clamping month-end dates; paid
periods follow the active Stripe subscription period. During a trial, the paid
plan allowance applies for the trial period and resets when the first paid
period begins. Searches already used
within the current period count when changing plans. On upgrade, each
previously completed search and each unexpired pending search reservation
counts once, regardless of its prior result count, including zero; released
or expired reservations do not count. Historical amounts remain stored.
If existing usage meets or exceeds a newly lowered limit, further searches
are blocked until the allowance resets or the plan changes.
Expired or uncertain paid periods fail closed until Stripe reconciliation
succeeds.

The quota applies to this app's authenticated endpoint, not to independent
access to Photon or to old app builds. The existing public Pages site is an old
build and does not enforce these limits. Photon is a public demonstration
service; its rate limits, availability and usage policy apply to aggregate
cloud traffic. Arrange a suitable production search provider or hosted Photon
instance before expecting reliable multi-user service.

### Test-mode billing and search setup

1. Apply all migrations above to the same Supabase project. Install the Supabase
   CLI, authenticate and link it to that project. Deploy `business-search`,
   `stripe-checkout`, and `stripe-portal` with JWT verification enabled:
   `supabase functions deploy business-search`, and likewise for each billing
   function.
2. In Stripe **test mode**, create four active, recurring USD monthly prices:
   $19, $49, $75 and $99, with no price-level trial configured (the app
   determines trial eligibility). Configure the test customer portal to allow
   switching only among those four prices, cancellation, and invoice history.
   Do not enable quantities, unrelated products or features that this app
   does not support. Review Stripe's trial-reminder settings and applicable
   card-network trial disclosure requirements before release.
3. Configure the following **Supabase Edge Function secrets**, never the
   frontend or source repository: `STRIPE_SECRET_KEY` (test secret key),
   `STRIPE_STARTER_PRICE_ID`, `STRIPE_PRO_PRICE_ID`,
   `STRIPE_PRO_PLUS_PRICE_ID`, `STRIPE_AGENCY_PRICE_ID`,
   `STRIPE_WEBHOOK_SECRET`, and `BILLING_RETURN_URL` (the exact HTTPS app URL,
   with no query or fragment). Supabase supplies `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Do not expose the service
   role or Stripe secrets to browsers. Configure secrets using the Supabase
   dashboard or CLI without committing a secrets file.
4. Deploy `stripe-webhook` with `supabase functions deploy stripe-webhook
   --no-verify-jwt`; Stripe cannot supply a Supabase JWT. Configure a Stripe
   **test** webhook at
   `https://<project-ref>.supabase.co/functions/v1/stripe-webhook` and subscribe
   to `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `customer.subscription.paused`, `customer.subscription.resumed`,
   `invoice.paid`, `invoice.payment_failed`, and
   `invoice.payment_action_required`. Copy its signing secret to the Edge
   Function secret above. The handler verifies Stripe signatures and rejects
   live events; only it should be deployed without JWT verification.
5. Rebuild the static app with the public Supabase URL and publishable key.
   Verify signup, RLS, search, test checkout with a card, trial expiry and
   automatic test payment, invoice history, webhook delivery, portal changes,
   cancellation, no second trial and limits against your own test project
   before any publication.
   The deployed Pages site is unchanged until separately rebuilt and republished.

No live billing or App Store payment compliance is established by this test
integration. Review production security, provider capacity, Stripe
configuration and applicable Apple in-app purchase rules before release.

The public static frontend can run on GitHub Pages without this computer.
Supabase hosts authentication, account data and cloud functions after
configuration; secret-backed integrations run on that cloud backend, not this
computer. No billing configuration is active.

### Other selected providers (not yet implemented)

- **OpenAI** for AI tools: a future cloud function must hold the API key
  securely, authenticate callers, and enforce usage limits. The key must
  never be embedded in the static site.
- **Gmail** for prospect outreach: each user will connect their own Gmail
  account using Google OAuth, review each message, and explicitly approve each
  send. Campaigns must not send automatically. Supabase authentication email
  remains separate from users' Gmail outreach accounts.

Gmail integration will require a Google Cloud project with the Gmail API
enabled, an OAuth consent screen and OAuth client, and the deployed cloud
callback URL registered as an authorized redirect URI. Google may require
OAuth verification or production approval. Request only the permissions
needed for sending; store OAuth client secrets and per-user tokens securely on
the server, never in the frontend or repository. These setup steps cannot make
the integrations active until the corresponding cloud functions are built.

## Planned feature sequence

Territory Hunter is implemented; the remaining features are proposed in this
order:

1. Territory Hunter: interactive map of prospects, territories, and market gaps.
2. Event Hunter: trade shows, conventions, festivals, exhibitors, and sponsorship opportunities.
3. New Business Radar: newly registered or opening businesses.
4. Seasonal Opportunity Finder: industry demand around holidays and events.
5. Customer Clone: find similar businesses from uploaded customers.
6. Reverse Lead Search: identify likely buyers for a product or service.

The app uses Next.js, React, TypeScript, and Tailwind CSS.

For bugs or problems, visit [our Discord](https://discord.gg/MxaDZJ7b6q).
