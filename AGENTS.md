# STÆSJ development and migration

STÆSJ is a Norwegian marketplace for creating, publishing and managing listings, with a planned 5% commission. Base44 is retired as a development platform. Preserve existing working code and mobile UX.

## Migration safety
- Work only on migration/remove-base44 until the owner approves a different branch or merge. Never push to main, merge, deploy, or change Base44.
- Do not run Base44 CLI commands, connect to its APIs, add integrations, or write to its data. Existing Base44 code and schemas are read-only migration references until replaced.
- Do not use real user data, secrets, payment credentials, paid resources or external production services in tests. Use synthetic fixtures and isolated test environments.
- Keep each change small, reversible and testable. Record commit SHA, CI results and blockers; never claim tests passed without evidence.
- Before any merge or production deployment, verify the Base44 repository connection is disconnected, inspect security checks, and obtain owner approval. Base44 syncs merges to main.

## Baseline (2026-11-28)
- main: 6d06004a910c254240f665c03a4dcc1d898fc29c.
- GitHub Actions run 41734891295 (2026-11-03): npm ci, typecheck, lint, build and npm test passed on Node 22; npm audit failed with 1 high and 8 moderate findings. Node 20 matrix job cancelled after its audit failed.
- At this baseline, `npm test` covered E2EE only.
- The original workflow covered main pushes and PRs targeting main. See Acceptance evidence for migration-branch coverage.
- Base44 SDK and Vite plugin, client, AuthContext and entity definitions remain in source. No runtime independence has been demonstrated.

## Acceptance evidence (2026-12-08)

The verified application snapshot for [issue #2](https://github.com/tomgrill86/st-sj/issues/2) is [`0d6efa8dc2ad42a86ca630a03bee935fd0e7ded7`](https://github.com/tomgrill86/st-sj/commit/0d6efa8dc2ad42a86ca630a03bee935fd0e7ded7) on `migration/remove-base44`. [Supabase validation](https://github.com/tomgrill86/st-sj/actions/runs/48045356654) ran against local Supabase and synthetic data.

| Criterion | Passing checks |
| --- | --- |
| Auth | Registration, email confirmation, password recovery, sign-in, sign-out and access to My listings. The browser test covers retrying a recovery email request and clearing the local session when a simulated server error interrupts sign-out. [Auth browser test](supabase/integration/auth-browser.test.mjs) |
| Listings and categories | Create, read, edit, publish, unpublish and delete a listing. Select a category and filter Browse. [Marketplace browser test](supabase/integration/marketplace-browser.test.mjs) |
| Storage and account isolation | Upload to the private bucket and verify image access before publication, after publication and after removal. [Marketplace browser test](supabase/integration/marketplace-browser.test.mjs) |
| Account changes across tabs | After an account switch in another tab, the original editor rejects saves and uploads, and My listings rejects deletion. Chromium checks that no write request is sent and that the owner can delete the listing after signing in again. Unit tests also cover rejection of status changes. [Marketplace browser test](supabase/integration/marketplace-browser.test.mjs) · [Marketplace client tests](src/lib/supabaseMarketplace.test.js) |
| Database policies and REST | All 22 database checks and the REST integration test passed for anonymous users, owners and other accounts. [Database tests](supabase/tests/marketplace_rls.test.sql) · [REST test](supabase/integration/marketplace-api.test.mjs) |
| Branch CI | Node 22 passed type checking, lint, build, 65 tests and audit with zero findings. [Node.js CI](https://github.com/tomgrill86/st-sj/actions/runs/48045356577) |

Both browser tests check for unexpected requests to legacy services. The owner accepted and closed issue #2. Preserve its coverage. [Issue #3](https://github.com/tomgrill86/st-sj/issues/3) governs the remaining migration. Payment and commission are outside its scope.

Use `public.profiles` for owner-only profile data and `public.seller_profiles` for fields a seller explicitly publishes. The public table contains the account ID, public display name and optional path to the selected avatar. Keep email, roles and private settings out of this table. Run `supabase test db` against the local stack to check the separation and owner permissions.

Use [README.md](README.md) for Node checks and [supabase/README.md](supabase/README.md) for local integration testing.

## Ordered migration plan
1. Establish branch-only, least-privilege CI without production credentials or Base44 network calls; review package lock and resolve audit findings with targeted changes. Do not use npm audit fix --force blindly.
2. Inventory SDK calls, integrations, authentication, messaging, image uploads and schemas. Use a provider-independent application adapter; fail closed when the replacement is not configured.
3. Propose PostgreSQL/Supabase Auth, Storage and RLS in an isolated test environment (owner approval before hosted provisioning or architectural commitment). Translate eight entity schemas; separate public profile and private data, derive ownership from authenticated IDs, protect role/moderation fields, and default to NOK with integer minor units for payments.
4. Migrate registration, email verification, login, logout, session handling, password reset and MFA. Test access control and account isolation with synthetic accounts.
5. Migrate listings, categories, favorites, reviews, images and messaging; preserve E2EE and its regression tests. Test anonymous and authenticated access, cross-user denial, uploads and mobile flows.
6. Evaluate Stripe Connect in test mode for marketplace settlement and server-side 5% commission; design idempotent signed webhooks, order state, refunds, disputes and reconciliation before live payments. Do not create a live integration without approval.
7. Remove Base44 SDK/plugin/client and runtime dependencies once replacement flows are proven; update README, CI and environment template. Check compiled/runtime network calls and test that the platform works without Base44.
8. Verify privacy/security, backup/restore, operational costs and deployment controls before any production launch. Data export/migration, provider accounts, billing, merge and deploy require owner approval.

Proposed stack (not yet approved or provisioned): existing React/Vite/Tailwind, PostgreSQL/Supabase in an EEA region, static hosting (e.g. Cloudflare Pages), GitHub Actions and Stripe Connect. Prefer open standards and portable SQL.
