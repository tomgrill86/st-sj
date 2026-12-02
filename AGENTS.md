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
- Existing npm test only targets E2EE tests; marketplace, Auth, RLS, Storage and payment integration tests must be added.
- The original workflow covered main pushes and PRs targeting main. See Current validation for migration-branch coverage.
- Base44 SDK and Vite plugin, client, AuthContext and entity definitions remain in source. No runtime independence has been demonstrated.

## Current validation (2026-12-02)

The reference snapshot for [issue #2](https://github.com/tomgrill86/st-sj/issues/2) is `1d50e1973d9dbd829aa2d96c703cc2ed383b434f` on `migration/remove-base44`.

- [Node.js CI run 46813637300](https://github.com/tomgrill86/st-sj/actions/runs/46813637300) passed type checking, lint, build, 57 tests and `npm audit --audit-level=low` on Node 22.
- [Supabase validation run 46813637261](https://github.com/tomgrill86/st-sj/actions/runs/46813637261) passed database, REST and Chromium tests against a local Supabase instance using synthetic accounts and listings.
- The Auth browser test covers email confirmation, password recovery and access to My listings. The marketplace tests cover category selection, listing creation, editing, publishing, unpublishing, deletion and private image storage. They verify anonymous and cross-account access restrictions. The marketplace browser test also checks that the exercised flow sends no requests to Base44.
- Work remains on MFA, favorites, reviews, messaging and removal of the legacy SDK. Any production rollout or data migration requires owner approval.
- See [README.md](README.md) for Node checks and [supabase/README.md](supabase/README.md) for local integration testing.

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
