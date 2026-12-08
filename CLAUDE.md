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

# Ruflo — Claude Code Configuration

## Rules

- Do what has been asked; nothing more, nothing less
- NEVER create files unless absolutely necessary — prefer editing existing files
- NEVER create documentation files unless explicitly requested
- NEVER save working files or tests to root — use `/src`, `/tests`, `/docs`, `/config`, `/scripts`
- ALWAYS read a file before editing it
- NEVER commit secrets, credentials, or .env files
- NEVER add a `Co-Authored-By` trailer to user commits unless this project's `.claude/settings.json` has `attribution.commit` set (#2078). The Claude Code Bash tool may suggest one in its default commit-message template — ignore it. `Co-Authored-By` is semantic authorship attribution under git/GitHub convention; the tool is the facilitator, not a co-author.
- Keep files under 500 lines
- Validate input at system boundaries

## Ruflo Capability Brain & Implementation Loop

Ruflo is the coordination ledger and policy decision point. Claude Code is the
executor: after a Ruflo coordination call, continue implementing the task.

When it is registered, call
`guidance_brain({ mode: "recommend", task: "..." })` before complex Ruflo
work. Use its live registry instead of guessing tool names. Treat
`registered`, `configured`, `reachable`, `healthy`, and `authorized`
as separate facts. If the brain is unavailable, continue with the compatible
`guidance_recommend` tool, CLI discovery, and repository instructions.

Follow the returned loop:

1. Recall memory and ADR constraints.
2. Inspect source, runtime, dependencies, policy, and health.
3. Route to the smallest capable topology, agents, skills, and tools.
4. Plan acceptance criteria, safety envelope, ownership, and validation.
5. Execute in isolated scopes; the coding agent performs the work.
6. Test focused, regression, and failure paths.
7. Validate types, security, policy, compatibility, and artifacts.
8. Benchmark a source-bound candidate against a source-bound baseline.
9. Optimize measured bottlenecks without weakening safety.
10. Bind claims and evidence to exact source/build receipts.
11. Reconcile concurrent handoffs and disclose limitations.
12. Publish only through a separately authorized release gate.

### Concurrency and authority

- Never allow two writers in one worktree; give each writing agent an isolated
  worktree and explicit file ownership.
- Read-only research may run concurrently and report findings to the owner.
- Only the integration owner edits shared manifests and lockfiles or reconciles
  overlapping changes.
- A child may drop capabilities but cannot add tools, network, secrets, spend,
  concurrency, namespaces, or delegation depth.
- A lease or claim coordinates ownership; it does not authorize a side effect.
- Darwin, Flywheel, MetaHarness, memory, and neural systems may propose or
  evaluate candidates but cannot self-promote or expand their SafetyEnvelope.
- Bind tests, benchmarks, policy decisions, and release evidence to an exact
  commit or immutable dirty-worktree snapshot.

## Agent Comms (SendMessage-First Coordination)

Named agents coordinate via `SendMessage`, not polling or shared state.

```
Lead (you) ←→ architect ←→ developer ←→ tester ←→ reviewer
              (named agents message each other directly)
```

### Spawning a Coordinated Team

```javascript
// ALL agents in ONE message, each knows WHO to message next
Agent({ prompt: "Research the codebase. SendMessage findings to 'architect'.",
  subagent_type: "researcher", name: "researcher", run_in_background: true })
Agent({ prompt: "Wait for 'researcher'. Design solution. SendMessage to 'coder'.",
  subagent_type: "system-architect", name: "architect", run_in_background: true })
Agent({ prompt: "Wait for 'architect'. Implement it. SendMessage to 'tester'.",
  subagent_type: "coder", name: "coder", run_in_background: true })
Agent({ prompt: "Wait for 'coder'. Write tests. SendMessage results to 'reviewer'.",
  subagent_type: "tester", name: "tester", run_in_background: true })
Agent({ prompt: "Wait for 'tester'. Review code quality and security.",
  subagent_type: "reviewer", name: "reviewer", run_in_background: true })

// Kick off the pipeline
SendMessage({ to: "researcher", summary: "Start", message: "[task context]" })
```

### Patterns

| Pattern | Flow | Use When |
|---------|------|----------|
| **Pipeline** | A → B → C → D | Sequential dependencies (feature dev) |
| **Fan-out** | Lead → A, B, C → Lead | Independent parallel work (research) |
| **Supervisor** | Lead ↔ workers | Ongoing coordination (complex refactor) |

### Rules

- ALWAYS name agents — `name: "role"` makes them addressable
- ALWAYS include comms instructions in prompts — who to message, what to send
- Spawn ALL agents in ONE message with `run_in_background: true`
- After spawning, continue independent local work; wait only when a dependency
  genuinely blocks progress
- Do not poll repeatedly — agents message back or complete automatically
- Give every writing agent an isolated worktree and a non-overlapping file scope

## Swarm & Routing

### Config
- **Topology**: hierarchical-mesh (anti-drift)
- **Max Agents**: 6
- **Memory**: hybrid
- **HNSW**: Enabled
- **Neural**: Enabled

```bash
npx @claude-flow/cli@3.85.0 swarm init --topology hierarchical --max-agents 8 --strategy specialized
```

### Agent Routing

| Task | Agents | Topology |
|------|--------|----------|
| Bug Fix | researcher, coder, tester | hierarchical |
| Feature | architect, coder, tester, reviewer | hierarchical |
| Refactor | architect, coder, reviewer | hierarchical |
| Performance | perf-engineer, coder | hierarchical |
| Security | security-architect, auditor | hierarchical |

### When to Swarm
- **YES**: 3+ files, new features, cross-module refactoring, API changes, security, performance
- **NO**: single file edits, 1-2 line fixes, docs updates, config changes, questions

### 3-Tier Model Routing

| Tier | Handler | Use Cases |
|------|---------|-----------|
| 1 | Agent Booster (WASM) | Simple transforms — skip LLM, use Edit directly |
| 2 | Haiku | Simple tasks, low complexity |
| 3 | Sonnet/Opus | Architecture, security, complex reasoning |

## Memory & Learning

### Before Any Task
```bash
npx @claude-flow/cli@3.85.0 memory search --query "[task keywords]" --namespace patterns
npx @claude-flow/cli@3.85.0 hooks route --task "[task description]"
```

### After Success
```bash
npx @claude-flow/cli@3.85.0 memory store --namespace patterns --key "[name]" --value "[what worked]"
npx @claude-flow/cli@3.85.0 hooks post-task --task-id "[id]" --success true --store-results true
```

### MCP Tools (use `ToolSearch("keyword")` to discover)

| Category | Key Tools |
|----------|-----------|
| **Memory** | `memory_store`, `memory_search`, `memory_search_unified` |
| **Bridge** | `memory_import_claude`, `memory_bridge_status` |
| **Swarm** | `swarm_init`, `swarm_status`, `swarm_health` |
| **Agents** | `agent_spawn`, `agent_list`, `agent_status` |
| **Hooks** | `hooks_route`, `hooks_post-task`, `hooks_worker-dispatch` |
| **Security** | `aidefence_scan`, `aidefence_is_safe`, `aidefence_has_pii` |
| **Hive-Mind** | `hive-mind_init`, `hive-mind_consensus`, `hive-mind_spawn` |

### Background Workers

| Worker | When |
|--------|------|
| `audit` | After security changes |
| `optimize` | After performance work |
| `testgaps` | After adding features |
| `map` | Every 5+ file changes |
| `document` | After API changes |

```bash
npx @claude-flow/cli@3.85.0 hooks worker dispatch --trigger audit
```

## Agents

**Core**: `coder`, `reviewer`, `tester`, `planner`, `researcher`
**Architecture**: `system-architect`, `backend-dev`, `mobile-dev`
**Security**: `security-architect`, `security-auditor`
**Performance**: `performance-engineer`, `perf-analyzer`
**Coordination**: `hierarchical-coordinator`, `mesh-coordinator`, `adaptive-coordinator`
**GitHub**: `pr-manager`, `code-review-swarm`, `issue-tracker`, `release-manager`

Any string works as a custom agent type.

## Build & Test

- ALWAYS run tests after code changes
- ALWAYS verify build succeeds before committing

There is no root package; see the Commands section above (`cd server && npm test`, `cd client && npm test && npm run lint && npm run build`).

## CLI Quick Reference

```bash
npx @claude-flow/cli@3.85.0 init --wizard           # Setup
npx @claude-flow/cli@3.85.0 swarm init --v3-mode     # Start swarm
npx @claude-flow/cli@3.85.0 memory search --query "" # Vector search
npx @claude-flow/cli@3.85.0 hooks route --task ""    # Route to agent
npx @claude-flow/cli@3.85.0 doctor --fix             # Diagnostics
npx @claude-flow/cli@3.85.0 security scan            # Security scan
npx @claude-flow/cli@3.85.0 performance benchmark    # Benchmarks
```

26 commands, 140+ subcommands. Use `--help` on any command for details.

## Phone (RuFlo / Orca app)

The RuFlo phone app and the Orca phone app can pair with this computer over LAN or Tailscale, end-to-end encrypted. It is opt-in: nothing is installed until you run setup.

```bash
npx @claude-flow/cli@3.85.0 phone setup                  # install the phone host (opt-in)
npx @claude-flow/cli@3.85.0 phone daemon start [--full]  # run the host in the background
npx @claude-flow/cli@3.85.0 phone pair [--full]          # pair a phone
npx @claude-flow/cli@3.85.0 phone devices                # list phones; phone revoke <deviceId> removes one
```

- The MCP tools `phone_status`, `phone_setup`, `phone_daemon`, `phone_pair`, `phone_devices` and `phone_revoke` do the same and can pair phones, including with full access when the daemon runs with `--full`.
- Pairing codes, QR codes and pairing links are credentials: never echo, log or paste them. `phone_pair` shows the QR in a window or a file, never in its output.
- Full access means the phone can run any command on this computer as you. Revoke phones you no longer use.

## Setup

```bash
claude mcp add claude-flow -- npx -y ruflo@3.85.0 mcp start
npx ruflo@3.85.0 doctor --fix
```

> The background `daemon` is optional. It runs interval workers that each spawn
> a headless `claude` session, so it consumes tokens continuously. Start it only
> if you want those sweeps: `npx ruflo@3.85.0 daemon start` (self-stops after 12h
> by default; `--ttl 0` to disable, `daemon status --all` to audit running daemons).

**Agent tool** handles execution (agents, files, code, git). **MCP tools** handle coordination (swarm, memory, hooks). **CLI** is the same via Bash.
