# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# CareerCore

A college placement-cell system: placement drives end to end (company → drive → eligibility → notifications → registration → rounds → results → offers), student readiness (profile, Placement Readiness Score, skill gap, aptitude test, resume), faculty analytics and admin. Three independent apps, no root `package.json`:

| Folder | Stack | Port |
|---|---|---|
| `client/` | React 19, Vite, Tailwind 4, react-router 7 | 5173 (proxies `/api`, `/uploads` → 4000) |
| `server/` | Node ESM, Express 4, Mongoose 8 | 4000 |
| `ml-service/` | Python 3.12, Flask, scikit-learn (optional) | 5000 |

`README.md` covers setup, every env variable and the demo accounts; `DEPLOYMENT.md` covers Vercel (client) + Render (`render.yaml`, API and ML). The `docs/*.md` files the README links to (PROJECT_STRUCTURE, placement-workflow, PROJECT_FEATURE_AUDIT, CLEANUP_PLAN) are not in the repo.

## Rules

- After server changes: `cd server && npm test`.
- After client changes: `cd client && npm test && npm run lint && npm run build`.
- Never start the server with `server/.env` (it is the live database and sends real email; see below).

## Commands

```bash
# server/
npm run dev                                   # nodemon API
npm test                                      # node:test, all files, serial, in-memory MongoDB
node --test test/recruitment.e2e.test.js      # one file
node --test --test-name-pattern="<regex>" test/scaling.test.js   # one test
node migrations/placementWorkflow.js [--apply]   # dry run without --apply; same for migrations/notificationDelivery.js

# client/
npm run dev
npm test                                      # vitest + jsdom, API calls mocked (README wrongly says there are no client tests)
npx vitest run src/__tests__/contact.test.jsx # one file
npm run lint                                  # eslint; the server has no linter
npm run build                                 # vite build + SSR prerender of public pages + sitemap/robots/llms.txt

# ml-service/
python notebooks/generate_dataset.py && python notebooks/train_model.py && python app.py
```

## Danger: `server/.env` is live

`server/.env` points at the real Atlas database with `NOTIFICATION_DELIVERY_MODE=live` and real SMTP. Never start the server or run seed/clean scripts with it for testing. The test suite is safe: every test file imports `test/env.js` first, which blanks `MONGO_URI`, SMTP and WhatsApp vars (blanked, not deleted, so `dotenv` cannot refill them), forces sandbox delivery and points `ML_SERVICE_URL` at a closed port. For manual/browser testing run the server from a directory without a `.env`, against a `mongodb-memory-server` instance, with `DISABLE_CRON=true DELIVERY_WORKER=off NOTIFICATION_DELIVERY_MODE=off`. Seed scripts refuse to write anywhere but `DEMO_SEED_DATABASE` (`seed/guard.js`); `seed:cohort` deletes every other non-admin account.

## Architecture

**Server layering:** `routes/*.routes.js` → `controllers/` (thin) → `services/` (business logic) → `models/`. `app.js` builds the Express app without connecting or listening, so tests import it directly (`test/helpers.js` starts it on an ephemeral port over an in-memory DB). `index.js` connects, listens, optionally forks `WEB_CONCURRENCY` cluster workers, and starts cron jobs, the delivery worker and the ML keep-alive. Throw errors with an `.status` (`httpError` in `services/auditService.js`) and the global handler in `app.js` maps them, plus Mongoose `ValidationError`/`CastError`/duplicate key, to 4xx JSON.

**The API process is stateless by design** (JWT sessions, everything in Mongo) so it can run as many instances. Keep it that way: scheduled jobs take a MongoDB lease (`jobs/jobLock.js`, `joblocks` collection) so each tick runs once; the notification queue is the `notificationdeliveries` collection with atomic row claiming (`jobs/deliveryWorker.js`); duplicates are prevented by unique indexes and conditional updates, not in-memory checks.

**Recruitment data model** (the core of the app; read model header comments before changing):
- `Drive` (placement-cell owned, official) is not `Job` (opening students apply to; recruiter accounts are retired).
- `DriveCandidate` = eligibility and what the student was told; `DriveParticipation` = the student registered. An eligible student who never registered must not get a participation.
- `RoundResult` exists only for students who entered a round. Round N+1's participants are derived solely from round N's persisted `passed` results when it is finalized (`services/roundService.js`).
- Every summary number (attempts, offers, success rate) is recomputed from `DriveParticipation` by `buildPlacementProfile()`; no totals are stored.
- All official results (officer grid, faculty submission, spreadsheet import) go through `applyStages()` in `services/resultPipelineService.js`, the single writer. `ResultSubmission` carries proposed results toward it.
- Eligibility criteria are entries in `CRITERIA` in `services/eligibilityService.js`; it uses only trusted `Student` fields, never self-typed resume percentages.
- Status enums, transitions and all PRS scoring weights live in `config/constants.js`.

**ML service and its fallback:** `services/mlClient.js` never throws. Render's free plan sleeps the ML service (~43 s cold start), so skill gap uses the ML service only while it is known awake and otherwise computes locally in `services/skillGap.js`. That file must stay formula-identical to `ml-service/models/skill_gap.py`; `test/ml.client.test.js` checks parity against `test/fixtures/skillGapParity.json`. Change both together. Career prediction needs the trained model and waits for it.

**Notifications:** in-app `Notification` docs plus email via the single SMTP transport in `services/notificationService.js`; drive announcements are queued per channel (email, WhatsApp) in `services/notificationDeliveryService.js`. `NOTIFICATION_DELIVERY_MODE` = `sandbox` (default outside production, sends nothing) / `live` / `off`. Webhooks are mounted before `express.json()` because they verify signatures on the raw body.

**Client:** `src/config/roles.js` (`ROLE_META`) drives the sidebar, role badges, landing page and sign-up for each role; workspaces are `/student`, `/faculty`, `/placement-officer`, `/admin` (`/placement_officer/*` is a legacy redirect). All HTTP goes through `src/api/axios.js` (adds the bearer token, tracks in-flight requests for the activity bar; pass `{ background: true }` for polling so it is not counted). Session storage is per tab (`src/auth/session.js`). Public pages are prerendered at build time via `src/entry-server.jsx` + `scripts/prerender.mjs`; their metadata lives in `src/seo/meta.js` (add new public pages there). `vite.config.js` fails the build if a `VITE_*` variable looks like a credential.
