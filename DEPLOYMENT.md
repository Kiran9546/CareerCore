# Deploying CareerCore

The chosen setup: the website on **Vercel**, the API (and the optional ML service) on a separate Node.js host such as **Render**, and a **production MongoDB database** kept apart from development. Nothing here is deployed yet, and no domain, API address or operator details are assumed: every value you supply is written as `<like-this>`.

1. [Status: implemented, tested, pending](#1-status-implemented-tested-pending)
2. [How the pieces connect](#2-how-the-pieces-connect)
3. [Development and production settings](#3-development-and-production-settings)
4. [Database safety](#4-database-safety)
5. [Deploy step by step](#5-deploy-step-by-step)
6. [Adding the custom domain later](#6-adding-the-custom-domain-later)
7. [Checks after deployment](#7-checks-after-deployment)
8. [Operator details and Organization structured data](#8-operator-details-and-organization-structured-data)
9. [Appendix: Docker on your own server](#9-appendix-docker-on-your-own-server)

## 1. Status: implemented, tested, pending

**Implemented and tested locally** (on this machine, against throwaway in-memory databases and local stand-in servers, not on Vercel or Render):

| What | How it was tested |
|---|---|
| Domain-dependent output (canonical links, `og:url`, `og:image`, JSON-LD, `sitemap.xml`, the sitemap line in `robots.txt`, absolute `llms.txt` links) comes only from `VITE_SITE_URL`, and is left out while it is empty | Builds with and without it; `npm run check:seo` (151 checks) on a test address; the final build has no sitemap and no canonical links |
| `VITE_SITE_NOINDEX=true` keeps every page out of search results and skips the sitemap | Build plus `check:seo` in that mode (148 checks) |
| Organization structured data appears only when an operator is named in `client/src/config/site.js` | Built with a temporary test name, then reverted; the operator is empty again |
| The build refuses `VITE_*` variables that look like credentials, and the built files contain no database addresses, secrets or keys | Builds with `VITE_MONGO_URI`, `VITE_JWT_SECRET` and a URL with a password were refused; scan of `dist/` |
| Resume photos load from the API host when it is on a different address from the website | Build with a separate `VITE_API_URL`; unit check of the URL logic |
| The API refuses to start in production with a missing or example `JWT_SECRET`, a missing `MONGO_URI`, a non-https or missing `CLIENT_URL`, or `DEMO_SEED_DATABASE` set | Server tests, and a production-mode start of the real API |
| In production the API allows only the origins in `CLIENT_URL` (no localhost), handles the CORS preflight for the `Authorization` header, and logs the forwarded client IP | Production-mode start of the real API on a Render-style port |
| Demo seeding and clean-up refuse any database not declared as development, and always refuse when `NODE_ENV=production`; existing accounts are left untouched | Server tests running the real scripts |
| `npm run seed:missing` adds reference data without changing any existing record; `npm run admin:create` adds one administrator and never changes an existing account | Server tests running the real scripts |
| Existing behaviour is unchanged | 86 functional browser checks, a 442-check SEO audit, 45 server tests, lint |

**Written, but not yet run on the real platform:**

| What | Why it is not verified |
|---|---|
| `render.yaml` (API and ML service Blueprint) | Not deployed. It parses as valid YAML and uses the keys in Render's Blueprint reference, but Render has not validated it. |
| `client/vercel.json` on Vercel | Not deployed. Clean URLs, the workspace rewrite and `404.html` behave as configured on a local stand-in server, not as observed on Vercel. |
| `TRUST_PROXY` on Render | Render's documentation does not say how many proxies sit in front of a service. See 5.6 for how to confirm it. |
| `npm run check:seo -- --live` | Run only against a local HTTPS stand-in. |
| The Docker images, nginx config and Caddy example (appendix) | Docker was not available here. |

**Pending: needs you** (none of this has been done):

- Create the production database.
- Create the Render services, and enter the secrets in Render's dashboard.
- Create the Vercel project, and set its environment variables.
- Load the reference data and create the first administrator in production.
- Choose and connect a custom domain: DNS records, then `VITE_SITE_URL` and `CLIENT_URL`.
- Provide operator details, if they should be published.
- Google Search Console, the Rich Results Test, the Schema Markup Validator and social previews (these need a public URL).
- Testing on real phones and other browsers.

## 2. How the pieces connect

```
Browser ──> Vercel (website: client/)            static pages, built by `npm run build`
   │
   └──────> API host, e.g. Render (server/) ───> production MongoDB
                │
                └──> ML service (ml-service/)     optional; the API keeps working without it
```

- The website calls the API at `VITE_API_URL`; the API accepts browser requests only from the origins in `CLIENT_URL`.
- Sign-in uses a bearer token, not cookies, so the website and the API can be on different hosts.
- Uploaded resume photos are stored by the API under `UPLOAD_DIR` and loaded from the API's address.

## 3. Development and production settings

Every setting with its development and production value. **Production values are entered in the provider dashboards, never in a file in the repository.**

| Setting | Development (your machine) | Production | Where production is set |
|---|---|---|---|
| `NODE_ENV` | `development` | `production` | Render (set by `render.yaml`) |
| `MONGO_URI` | A **development** database | The **production** database | Render, prompted |
| `JWT_SECRET` | Any local value | A random value of 32 characters or more, used nowhere else | Render (generated by `render.yaml`) |
| `CLIENT_URL` | `http://localhost:5173` | The website's https address(es), comma-separated | Render, prompted |
| `ML_SERVICE_URL` | `http://localhost:5000` | The ML service's https address | Render, prompted |
| `DEMO_SEED_DATABASE` | `<hosts>/<dev database name>` (see section 4) | **Empty**. The API refuses to start if it is set. | Not set |
| `UPLOAD_DIR` | Empty (uses `server/uploads`) | A path on a persistent disk (paid Render plans) | Render |
| `SMTP_*`, `CONTACT_INBOX` | Optional | Optional | Render |
| `NOTIFICATION_DELIVERY_MODE` | `sandbox` (nothing is sent) | `live` | Render |
| `PUBLIC_APP_URL`, `EMAIL_FROM_*`, `WHATSAPP_*` | Optional | See section 10 | Render |
| `VITE_API_URL` | Empty (the dev server proxies `/api`) | `https://<api-host>/api` | Vercel, Production environment |
| `VITE_SITE_URL` | Empty | Empty until the final domain is chosen, then `https://<domain>` | Vercel, Production environment |
| `VITE_SITE_NOINDEX` | Empty | `true` while on a temporary address (recommended), removed once the domain is final | Vercel, Production environment |

Templates (all values blank):
- `server/.env.example` for development: copy it to `server/.env`.
- `server/.env.production.example` (reference only).
- `client/.env.example` and `client/.env.production.example`.

**Keeping credentials out of Git and out of the browser:**

- Every `.env` file except the blank `*.example` templates is git-ignored; that rule now covers any name, such as `.env.staging`. No `.env` file has ever been committed to this repository.
- Anything named `VITE_*` is public: it is compiled into the JavaScript browsers download. The build stops if a `VITE_` variable's name or value looks like a credential.
- The website needs no secrets at all. Every secret (database, JWT, SMTP) belongs to the API host.
- Changing `JWT_SECRET` signs everyone out.

## 4. Database safety

**Never run `npm run seed:cohort` or `npm run db:clean` against the production database.** Both are now blocked from doing so in code.

| Command | What it does | When it runs |
|---|---|---|
| `npm run seed:cohort` | Creates demo accounts that all share the password `12345678`, resets roster accounts, **deletes** every other non-admin account and its records | Only against the database declared in `DEMO_SEED_DATABASE`, and never with `NODE_ENV=production` |
| `npm run db:clean` | **Deletes** accounts and records left by tests and demos | Same as above |
| `npm run seed` | Inserts reference data (skills, career paths, aptitude questions, learning resources) and **overwrites** existing ones to match the JSON files | Same as above, because it would overwrite edits administrators made |
| `npm run seed:missing` | Adds reference records that do not exist yet; never changes or deletes anything | Any database; this is how production gets its first reference data |
| `npm run admin:create` | Adds one administrator if that email has no account; never changes an existing account | Any database |
| `npm run seed:cohort:dry`, `db:clean:dry` | Read-only previews; they also say whether a real run would be allowed | Any database |

**Declaring your development database:**

1. Run `npm run seed:cohort:dry` from `server/` with your development `.env`. It prints the database it reached and says whether a real run would be allowed.
2. If that database really is your development one, add the printed value to `server/.env`. It has the form `DEMO_SEED_DATABASE=<hosts>/<database name>`, for example `localhost:27017/careercore_dev`.

The value names a host and a database together, so a production database with the same name on a different cluster is still refused. Use a database for development that is separate from production, ideally a separate cluster.

## 5. Deploy step by step

### 5.1 Production database

1. Create a production MongoDB database (for example on MongoDB Atlas), separate from development. Ideally use a separate cluster or project.
2. Create a database user for the API with read and write access to that database only.
3. Allow network access from your API host. If your host has no fixed outbound addresses, allowing all addresses works but leaves the database protected only by its user name and password. Check the host's documentation before choosing.
4. Keep the connection string out of every file. You will paste it into Render in 5.3.

### 5.2 Vercel project (first, to learn the website's address)

1. In Vercel: **Add New → Project**, and import this repository.
2. Set **Root Directory** to `client`.
3. Use the Vite framework preset, and set the build settings explicitly:

   | Setting | Value |
   |---|---|
   | Build Command | `npm run build`. The pre-render and sitemap steps only run through this script, so do not rely on the preset's default. |
   | Output Directory | `dist` |

4. Environment variables, **Production** environment only:
   - `VITE_SITE_NOINDEX` = `true`, until the final domain exists. This is recommended, because Vercel adds `noindex` automatically only to preview deployments, not to the project's production address.
   - Leave `VITE_SITE_URL` empty.
   - Leave `VITE_API_URL` empty for now; it is set in 5.4.
5. Deploy. Note the production address Vercel gives the project, `https://<project>.vercel.app`.

Preview deployments get no `VITE_API_URL`, so they cannot reach the production API. That is deliberate. Point previews at a separate staging API if you add one later.

### 5.3 API and ML service on Render

1. In Render: **New → Blueprint**, and connect this repository. Render reads `render.yaml` and shows two services: `careercore-api` and `careercore-ml`. Review the preview before creating anything.
2. When Render asks for the values marked `sync: false`:

   | Variable | Value |
   |---|---|
   | `MONGO_URI` | The production connection string from 5.1 |
   | `CLIENT_URL` | `https://<project>.vercel.app` from 5.2 |
   | `ML_SERVICE_URL` | The ML service's address, if known. Otherwise set it after step 3. |

   `JWT_SECRET` is generated by Render.
3. When `careercore-ml` is live, copy its address (`https://<ml-service>.onrender.com`). Set `ML_SERVICE_URL` on `careercore-api` to that address and redeploy the API. Without the ML service, readiness scores and skill gaps still work; only career suggestions are unavailable.

   **ML service on the free plan.** Free services sleep after 15 minutes without requests, on 0.1 CPU and 512 MB. Waking `careercore-ml` took 43 seconds when measured (November 2026); once awake it answers in about 0.2 seconds. The API used to give up after 8 seconds, so every dashboard opened while it slept showed "Skill analysis is unavailable". Now:
   - **Readiness scores and skill gaps never wait for a sleeping service.** They use a fixed formula, not the trained model. The API uses the ML service while it is awake (waiting at most 2.5 seconds); otherwise it works out the identical result itself (`server/services/skillGap.js`) and wakes the service in the background. A test compares the API's calculation with results from the Python code. Faculty skill-gap analysis, which covers up to 200 students, always uses the API's calculation.
   - **Career suggestions** need the trained model, so they wait for the service, up to 50 seconds (`ML_TIMEOUT_MS`). Opening the dashboard starts the wake-up. To remove that wait completely, move `careercore-ml` to a paid instance, which does not sleep.
   - The career model (about 240 MB in memory) loads in the background after the ML service starts. `/health` shows `"modelLoaded": true` once it is ready, or `"modelFailed": true` if it could not be loaded (the service log says why). Keep `--workers 1` (two workers would not fit in 512 MB) and `--timeout 120` in the start command.
   - The API also sends one wake-up request when it starts. The API is a free service too: if it is asleep, the first page after a quiet spell still waits for the API itself to wake.
   - `ML_KEEPALIVE=on` pings the ML service every 10 minutes while the API is awake. Leave it unset on the free plan: a workspace gets 750 free instance hours a month, and when they run out Render suspends **all** its free web services until the next month. Two services awake all day use that up in about 16 days. Use it only with a paid ML service.
   - Python packages are pinned in `ml-service/requirements.txt`, so a redeploy installs the versions that were tested.
   - In the API's log, `[ml] service reachable at …` means the address works; `[ml] service NOT reachable at …` shows the address it tried and the error. `ML_SERVICE_URL` may be pasted with or without `https://`.
   - If you created the services in the dashboard instead of from `render.yaml`, set the ML service's **Start Command** by hand: `gunicorn --bind 0.0.0.0:$PORT --workers 1 --timeout 120 app:app`, Build Command `bash build.sh`, and keep it on the **Python** runtime (a Docker deploy cannot reach `server/seed/`, which the build uses to generate the training data).
4. Check that `https://<api-service>.onrender.com/api/ready` returns `{"status":"ready","database":"connected"}`.

**Plan:** `render.yaml` sets the free plan on purpose. Omitting `plan` would create a paid instance without you deciding to. According to Render's documentation, free web services:
- Spin down after 15 minutes without traffic and take about a minute to wake.
- Can be restarted at any time.
- Share 750 free instance hours per workspace per month.
- Cannot have a persistent disk.

For CareerCore that means:
- **Uploaded resume photos are lost on every restart or deploy.**
- Scheduled jobs (deadline reminders, closing registration at the deadline) do not run while the service is asleep.

For real use, move `careercore-api` to a paid instance type. Then uncomment the `disk` block in `render.yaml` and set `UPLOAD_DIR=/var/data/uploads`.

**Region:** `render.yaml` leaves the region at Render's default. Set `region` to the one nearest your database.

### 5.4 Connect the website to the API

1. In Vercel, set `VITE_API_URL` = `https://<api-service>.onrender.com/api` (Production environment).
2. Redeploy, because `VITE_*` values are applied at build time.

### 5.5 Production data: reference data and the first administrator

Run these once, from `server/` on your machine, with the production connection string set **in the shell for that command only**, never in `server/.env`. Your database must accept connections from your machine's address for this step.

Bash:

```
NODE_ENV=production MONGO_URI="<production connection string>" npm run seed:missing

NODE_ENV=production MONGO_URI="<production connection string>" \
  ADMIN_EMAIL="<your email>" ADMIN_NAME="<your name>" ADMIN_PASSWORD="<12+ characters>" \
  npm run admin:create
```

PowerShell:

```
$env:NODE_ENV="production"; $env:MONGO_URI="<production connection string>"
npm run seed:missing
$env:ADMIN_EMAIL="<your email>"; $env:ADMIN_NAME="<your name>"; $env:ADMIN_PASSWORD="<12+ characters>"
npm run admin:create
Remove-Item Env:MONGO_URI, Env:ADMIN_PASSWORD, Env:ADMIN_EMAIL, Env:ADMIN_NAME, Env:NODE_ENV
```

With `NODE_ENV=production` set, the destructive scripts refuse even if you run the wrong command. Both commands print the database they connected to; check it. Your shell history may keep the password, so change it after your first sign-in.

### 5.6 Confirm the deployment

1. Open `https://<project>.vercel.app`, sign in as the administrator, and open a few pages in each workspace.
2. If sign-in fails with a network or CORS error, check that `CLIENT_URL` on Render matches the website's address exactly (https, no trailing slash).
3. **Confirm `TRUST_PROXY`:** in Render's logs for `careercore-api`, find the lines for your own requests. The first field should be your public IP address. If it is an internal address instead, set `TRUST_PROXY=2`, redeploy, and check again. This matters because rate limiting uses that address.
4. Upload a resume photo and check it shows. On the free plan it disappears at the next restart.

## 6. Adding the custom domain later

When the domain is decided:

1. **Website domain.** In Vercel: **Project → Settings → Domains → Add**.
   - Create the DNS records **exactly as the dashboard shows them**. Vercel's documentation says an apex domain uses an `A` record, a subdomain uses a `CNAME`, and each project has its own CNAME value.
   - If you add both `www` and the bare domain, set one to **Redirect to** the other.
   - Vercel issues the TLS certificate once DNS resolves.
2. **Website settings.** In Vercel, set `VITE_SITE_URL` = `https://<domain>` and remove `VITE_SITE_NOINDEX`. Redeploy.
3. **API origin.** On Render, set `CLIENT_URL` = `https://<domain>`. Keep `https://<project>.vercel.app` in the comma-separated list too, if that address should keep working.
4. **API domain (optional).** For example `api.<domain>`:
   - In Render, add it under the API service's custom domains, and create a `CNAME` from that name to `<api-service>.onrender.com`. Render documents that TLS certificates are created automatically.
   - Then update `VITE_API_URL` on Vercel and redeploy.
5. Run the checks in section 7.

## 7. Checks after deployment

From `client/`, using the same address the build used (PowerShell: `$env:VITE_SITE_URL="https://<domain>"` first):

```
VITE_SITE_URL=https://<domain> npm run build
VITE_SITE_URL=https://<domain> npm run check:seo
VITE_SITE_URL=https://<domain> npm run check:seo -- --live
```

**`check:seo`** checks the built files:
- Every public page's title, description, robots, canonical, Open Graph and Twitter tags.
- The JSON-LD: all URLs on your domain, and the Organization entry present only when configured.
- `sitemap.xml`, `robots.txt` and `llms.txt`, and the share image size.
- That no absolute URL points at another host.

**`--live`** reads the deployed site and changes nothing. It checks:
- Each public page returns 200 and is pre-rendered.
- The files `robots.txt`, `sitemap.xml`, `llms.txt`, `og-image.png` and `favicon.ico` are served.
- An unknown path returns 404, and `/student` returns `noindex`.
- These all redirect: http to https, `.html` and trailing-slash forms, `/placement_officer`, and the other `www`/bare host.

It accepts 301 or 308 as permanent redirects; Vercel documents 308 for its clean-URL and trailing-slash redirects.

Then by hand:
1. Google Search Console: add the domain, then submit `https://<domain>/sitemap.xml`.
2. The Rich Results Test and the Schema Markup Validator on the home and privacy pages.
3. A social-preview check of the home page.
4. Lighthouse on the live home, privacy and contact pages.
5. Sign in with each role on a phone and a desktop browser.

## 8. Operator details and Organization structured data

Nothing about the operator is published. In `client/src/config/site.js`, `operator`, `contactEmail` and `postalAddress` are empty, so:
- There is no Organization node in the JSON-LD, and no operator line in the footer.
- The legal pages use neutral wording that points users to their placement cell.
- The postal address is never put in structured data.

If you later want them published, fill in only the fields you can confirm, update `legalUpdated` if the legal wording changes, and redeploy.

## 9. Appendix: Docker on your own server

Not the chosen setup; kept for reference and **not tested** (Docker was not available here). `docker-compose.prod.yml` runs everything on one machine, with the client's nginx serving the site and proxying `/api`.

1. **DNS.** Point an `A` record (and an `AAAA` record only if the server really has IPv6) at the server. Add a `www` `CNAME` to the bare domain if you use one.
2. **`.env` next to the compose file:**

   ```
   JWT_SECRET=<long random string>
   MONGO_URI=<production connection string>
   SITE_URL=https://<domain>
   SITE_HOST=<domain>
   CLIENT_URL=https://<domain>
   CLIENT_BIND=127.0.0.1:8080
   TRUST_PROXY=2
   ```

3. **TLS proxy.** Put one in front, for example Caddy on the host with this Caddyfile (untested):

   ```
   {$SITE_HOST} {
   	reverse_proxy 127.0.0.1:8080
   }
   www.{$SITE_HOST} {
   	redir https://{$SITE_HOST}{uri} permanent
   }
   ```

4. **Start** with `docker compose -f docker-compose.prod.yml up -d --build`.
5. **Production data.** Load reference data and the first administrator with `seed:missing` and `admin:create`, as in 5.5.

The images use `node:20`, which reached end of life in April 2026. Moving them to Node 24, the version tested here, is advisable before using this path.

## 10. Placement drive notifications (in-app, website, email, WhatsApp)

When an officer publishes a managed drive (or a recalculation makes more students eligible while it is open), the existing eligibility engine decides who is eligible and then:

1. **In-app / website**: one `notifications` record per eligible student, created inside the publish request. The header bell and the student notification centre (`/student/notifications`) both read it.
2. **Email and WhatsApp**: one row per student and channel in `notificationdeliveries`, a durable queue. The background worker (`server/jobs/deliveryWorker.js`) sends them, retries transient failures with exponential backoff (`DELIVERY_MAX_ATTEMPTS`, default 5) and records every outcome. The publish request never waits on SMTP or Meta.
3. Officers see channel-wise figures and per-student detail on the drive's **Notifications** tab, and can retry failed messages. Retry only re-queues rows whose status is `failed`; anything already sent is never resent.

**Current setup: in-app + email (Gmail SMTP) only.** WhatsApp stays switched off (`NOTIFY_WHATSAPP_ENABLED=false`, the default). While it is off, no WhatsApp row is ever queued, the sign-up form and the profile show no WhatsApp options, the verification-code endpoint answers 503 in every mode (sandbox included), and the officer's Notifications tab shows the email channel only. There is no SMS or browser push channel. Section 10.3 applies only if WhatsApp is turned on later.

**Gmail does not work from Render's free plan.** Since September 2025, [free Render web services cannot send outbound traffic on ports 25, 465 or 587](https://render.com/docs/free), so every email (drive announcements, email verification, password reset) fails there with `ENETUNREACH` or `ETIMEDOUT`, whatever the Gmail settings. Changing the port between 587 and 465 does not help. The same settings work on your own computer. To send from production, move `careercore-api` to a paid instance type; no code change is needed. Until then, in-app notifications still work, and drive emails are retried and then marked failed, so an officer can retry them from the drive's Notifications tab while its registration is open.

**Students' email setting.** Under **Contact & placement alerts** on their profile, students can turn placement drive emails off and on (`PUT /api/auth/contact/email { optIn }`). In-app notifications always continue. Turning emails back on sends, once, the open drives they missed while off. Every drive email links to this setting.

**Gmail's daily limit.** A personal Gmail account sends about 500 emails a day (Google Workspace about 2,000). When Gmail answers `550 5.4.5` (daily limit), the remaining emails are **not** marked failed. They stay queued, the email channel pauses for an hour at a time, the Notifications tab shows the reason, and sending resumes by itself. For cohorts larger than the limit, expect a large announcement to take more than a day, or move to a transactional provider (10.2).

**Duplicate policy:** a student receives **one** announcement per drive per channel, ever. Republishing, reopening registration, recalculating, concurrent clicks and worker restarts cannot send a second one (unique `idempotencyKey`, atomic claims). Reopening a closed drive only notifies students who have become eligible since. A message whose worker stopped mid-send is marked failed with code `INTERRUPTED` instead of being resent automatically, because the provider may already have accepted it.

### 10.1 Modes

| `NOTIFICATION_DELIVERY_MODE` | Behaviour |
| --- | --- |
| `sandbox` (default outside production) | Messages are rendered and recorded as **simulated**. Nothing leaves the server, and the officer dashboard says so. |
| `live` (default in production) | Real delivery. A channel without credentials fails with `CHANNEL_NOT_CONFIGURED` and is never reported as sent. |
| `off` | In-app notifications only; nothing is queued. |

### 10.1a Check your setup in one command

```
cd server
npm run notify:test -- --check                      # log in to Gmail only; sends nothing
npm run notify:test -- --student 4MT23IS039         # one sample email to that student's registered address
npm run notify:test -- --email you@gmail.com --whatsapp "+91 98765 43210"
npm run notify:test -- --whatsapp "+91 98765 43210" --hello-world   # before your template is approved
```

This sends one sample message to the address and number you give, using the same templates and providers as drive announcements. Nothing is written to the database and nobody else is contacted. Each failure is printed with the exact fix (Gmail App Password, expired token, recipient not allowed on a test number, template name or language mismatch, and so on).

**Drives published before going live.** Messages recorded as "simulated" in sandbox mode, and students skipped for missing consent or number who have since fixed it, are sent by **Send unsent** on the drive's Notifications tab once the server is live. Rows already sent are never sent again.

**Your own inbox and phone.** Seeded demo students use placeholder `@mite.ac.in` addresses. To receive a test announcement yourself, register a student account with your own Gmail, opt in to WhatsApp on its profile, and publish a drive it is eligible for.

### 10.2 Activate email

1. Choose a transactional SMTP service (for example Amazon SES, SendGrid, Mailgun, Brevo, or the college's own mail server). A personal Gmail account works for testing but is limited to a few hundred messages a day, which is not enough for a full cohort.
2. Verify the sending domain with the provider and publish its **SPF** and **DKIM** DNS records (and a DMARC record). Without them, Gmail and Outlook will junk the messages.
3. On the API host set `SMTP_HOST`, `SMTP_PORT` (587, or 465 with `SMTP_SECURE=true`), `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM_ADDRESS` (an address on the verified domain). Optionally set `EMAIL_FROM_NAME` and `EMAIL_REPLY_TO`.
4. Set `PUBLIC_APP_URL` to the website's https address. Registration links are `PUBLIC_APP_URL/student/drives/<driveId>`; a signed-out student is sent to sign-in and brought back to the drive.
5. Keep `NOTIFY_EMAIL_ENABLED=true` and `NOTIFICATION_DELIVERY_MODE=live`, then redeploy.
6. Test on a staging drive whose eligibility matches only a test student account, and check that the drive's Notifications tab shows the email as **Sent**.

For email, "Sent" means the SMTP server accepted the message. Bounces that arrive later are not tracked (see 10.5).

### 10.3 Activate WhatsApp (Meta WhatsApp Cloud API)

Only the official WhatsApp Business Platform is used: no WhatsApp Web automation, personal accounts or QR-code tools.

1. In Meta for Developers, create a **Business** app and add the **WhatsApp** product. Connect it to the college's **Meta Business Account** and complete **business verification**.
2. Add and verify the **phone number** that will send messages (it cannot also be in use on the WhatsApp app). Note its **Phone number ID** and the **WhatsApp Business Account ID**.
3. Create a **System User** in Business Settings, assign it the app and the WhatsApp account, and generate a **permanent access token** with `whatsapp_business_messaging` and `whatsapp_business_management`. Temporary tokens from the API setup page expire after 24 hours.
4. In WhatsApp Manager → **Message templates**, create this template and submit it for approval:
   - Name `placement_drive_alert`, category **Utility**, language English (`en`).
   - Body, with exactly seven parameters in this order:
     ```
     Hello {{1}}!

     A new placement opportunity is available on CareerCore.

     Company: {{2}}
     Role: {{3}}
     Package: {{4}}
     Location: {{5}}
     Registration Deadline: {{6}}

     You are eligible to apply!

     Register here:
     {{7}}

     Complete your registration before the deadline.
     ```
   - Footer: `- CareerCore Placement Team`
   - Button: **Visit website**, type **Dynamic**, URL `https://<your website>/student/drives/{{1}}` (the API passes the drive id as `{{1}}`). If you leave the button out, set `WHATSAPP_TEMPLATE_URL_BUTTON=false`.
   - Sample values for the review: `Asha`, `Acme Systems`, `Graduate Engineer`, `₹8.5 LPA`, `Mangaluru`, `30 November 2026, 5:00 pm IST`, `https://<your website>/student/drives/abc123`.
5. Create a second template for number verification and submit it: name `careercore_verification`, category **Authentication**, language English (`en`), with Meta's standard authentication body (`{{1}} is your verification code.`), the security disclaimer, a 10-minute expiry note, and a **Copy code** button. CareerCore sends the code as `{{1}}` and as the button's value.
6. In the app's **Webhooks** settings, subscribe the WhatsApp Business Account to the `messages` field with callback URL `https://<api-host>/api/webhooks/whatsapp` and a verify token you choose. Copy the **App secret** from App settings → Basic.
7. On the API host set `NOTIFY_WHATSAPP_ENABLED=true`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_TEMPLATE_NAME` (`placement_drive_alert`), `WHATSAPP_TEMPLATE_LANGUAGE` (`en`, matching the approved template), `WHATSAPP_OTP_TEMPLATE_NAME` (`careercore_verification`), `WHATSAPP_API_VERSION` (the current Graph API version), `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. In production the API refuses to start if WhatsApp is enabled and any required setting is missing; in any mode the start-up log lists what is missing.
8. Redeploy, sign up as a test student with a test number, enter the WhatsApp code, then publish a staging drive the student is eligible for. The Notifications tab should show **Sent**, then **Delivered** or **Read** as the webhooks arrive.

**How students are supported automatically.** No officer or administrator ever enters a student's email or number:
- **Sign-up** asks students for their mobile number (with country code) and, optionally, WhatsApp alerts. The email they register with is where drive emails go. The number is stored on their account in E.164 form, *unverified*.
- **Verification.** A link is emailed to the address (`/verify-email`, single use, 48 h). If they agreed to WhatsApp alerts, a 6-digit code is sent to the number on WhatsApp (10 min, one a minute, five an hour, five wrong guesses). Entering it proves the number is theirs; only then does WhatsApp receive drive alerts. Their consent, its time and the wording version are recorded. They can verify or change the number later under **Profile → Contact & placement alerts**; a changed number must be verified again.
- **Joining after a drive was published.** When a student creates their academic profile, or their academic details change, the eligibility engine checks them against every drive open for registration, and they are notified of each one they qualify for, once, on every channel. Verifying WhatsApp afterwards sends them the alerts of open drives they were already told about in the app.
- **Opting out:** **Stop WhatsApp alerts** on the profile, or reply **STOP**. Webhook callbacks are accepted only with a valid `X-Hub-Signature-256` signature.
- `NOTIFY_EMAIL_REQUIRE_VERIFIED=true` limits drive emails to verified addresses (off by default, so existing accounts keep receiving them).

**Expired token or wrong password.** If WhatsApp refuses the access token (expired or missing permission) or the mail server refuses the login, that channel pauses for 10 minutes, its messages stay queued without using up their retries, the other channel carries on, and the drive's Notifications tab shows the problem. After you fix the setting and restart, the held messages go out straight away.

**Throughput.** New WhatsApp numbers start with a messaging limit (business-initiated conversations per 24 hours) that Meta raises over time based on quality and volume. Rate-limit responses pause the channel and are retried automatically.

### 10.4 Database changes

All changes are additive: a new `notificationdeliveries` collection (unique `idempotencyKey`); contact fields on accounts (`users`: `phone`, `phoneVerifiedAt`, `emailVerifiedAt`, `whatsapp` consent, and hashed pending verifications that are never returned by the API); and drive details in the `metadata` of new drive notifications. Mongoose builds the indexes at start-up. The migration also copies any mobile number held on a student record to its account when the account has none — **unverified**, so that student enters a WhatsApp code once. To run it explicitly:

```
cd server
node migrations/notificationDelivery.js           # dry run, changes nothing
node migrations/notificationDelivery.js --apply
```

### 10.5 Scaling

- **Many students, many drives at once.** Each channel has its own worker loop and pool (`DELIVERY_EMAIL_CONCURRENCY`, `DELIVERY_WHATSAPP_CONCURRENCY`, default `DELIVERY_CONCURRENCY`=4 and the SMTP pool size), so a slow or failing provider never slows the other channel. Rows are claimed in small atomic batches, and each batch's student, account and eligibility data is read in four queries.
- **More capacity = more processes.** Every API process and cluster worker (`WEB_CONCURRENCY`) drains the same queue safely; claims are atomic, so adding processes adds throughput without duplicates.
- **Provider limits are the real ceiling.** Email uses a pooled SMTP connection (`SMTP_MAX_CONNECTIONS`, optional `SMTP_RATE_LIMIT_PER_SECOND`); WhatsApp rate-limit responses pause only the WhatsApp channel and are retried.
- **Deploys.** On SIGTERM the worker stops claiming, finishes in-flight sends and records them; the rest stays queued for the next start.
- **Measured** (`test/notifications.scale.test.js`, in-memory MongoDB on a laptop, mocked providers adding 20–80 ms per message): 10,000 students and 3 drives published simultaneously produced 10,659 in-app notifications and 17,765 email/WhatsApp messages, each delivered exactly once, at about 205 messages/s with one process's worth of capacity per worker. Publishing is linear in the number of students (about 5–7 s per 3,000 eligible students on that machine, most of it the eligibility calculation and in-app writes); a production database is typically faster. Run a bigger check with `SCALE_STUDENTS=20000 node --test test/notifications.scale.test.js`.

### 10.6 Limitations

- Email bounces and spam complaints are not fed back (that needs the email provider's event webhooks). "Sent" means accepted by the SMTP server.
- The Drive model has no "required skills" field, so the email shows the description, eligibility criteria, package and location, but no skills list.
- Render's free plan sleeps when idle, which also pauses the delivery worker. Queued messages are sent when it wakes.
