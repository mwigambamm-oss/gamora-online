# GAMORA ONLINE — Security Remediation Report

**Date:** 2026-12-16
**Scope:** Security remediation based on `GAMORA_ONLINE_FULL_SECURITY_AUDIT.md`.
**Production status:** The user reports that the migration was applied successfully to the existing Supabase production project and that the post-migration preflight passed all required checks. No application deployment, push, or commit was performed during this readiness review.
**Admin approval:** The existing `admin_review_seller` RPC was not changed.

## Summary

Implemented the source-code remediations and prepared the additive SQL migration. The user reports that the migration is now applied in production and the post-migration preflight passed: 11/11 named security policies, 7/7 restrictive guards, 5/5 indexes, rate-limit protections, and Storage bucket restrictions. Guest checkout and public approved-product/category reads remain available. Admin APIs use the fixed Admin identity, seller uploads retain the Admin upload path, and Seller Center operations continue to rely on seller/vendor status checks.

Application deployment remains pending. This review verifies the source-to-RPC contract statically; it did not send requests to production endpoints or exercise buyer, seller, or Admin workflows against live data.

## Audit findings addressed

### Critical

- **C1 — Product variants:** Prepared RLS hardening that removes anonymous/authenticated DML, preserves reads only for active variants of approved products, and uses a restrictive read guard so older permissive policies cannot expose unapproved variants. Service-role Admin operations remain available.
- **C2 — Checkout integrity:** `/api/orders` now loads current approved product prices and size prices from Supabase, computes the existing bulk pricing tiers on the server, derives the subtotal and total, calculates distance/delivery fee from server coordinates, forces new orders to `Pending`, and ignores client-supplied totals, discount, status, and timestamp. Existing compare-and-update stock checks and rollback behavior remain. Guest checkout remains public.

### High

- **H1 — Admin category writes:** POST/PATCH now require the verified Admin email before using the service-role client. Public category GET remains public.
- **H2 — Social publishing:** Requires verified Admin identity and a rate limit; product data is loaded server-side and only approved products can be published.
- **H3 — Image-fetch SSRF/resource use:** Color detection requires Admin identity and rate limiting. Remote image URLs reject private/link-local/loopback destinations, credentials, unusual ports, and redirects; fetches enforce an image content type and a streaming byte cap. Local paths are confined to `public/`.
- **H4 — Stakaba collection:** The endpoint now requires an existing non-cancelled order, takes amount from its persisted total, requires the payment phone to match the order phone, normalizes Tanzanian phone formats, validates the provider network, and rate-limits attempts. Checkout reports a failed collection request after preserving the saved order.
- **H5 — Telegram webhook:** Requires constant-time validation of `TELEGRAM_WEBHOOK_SECRET` via Telegram’s secret-token header, enforces a request-size limit, and applies rate limiting.
- **H6 — Admin messages:** Message reads and email replies require verified Admin identity. Reply sending is rate-limited and request size/field lengths are bounded.
- **H7 — Admin password recovery:** Recovery-code comparison is constant-time and rate-limited. Successful recovery now updates the fixed Admin Supabase Auth account through the server-only Auth Admin API; it no longer writes a raw password into `admin_credentials`.
- **H8 — Admin-only data APIs:** Analytics, reports, product-cost reads/writes, and both Admin color-detection APIs now require verified Admin identity. The Admin login endpoint rejects non-Admin Supabase users, and `proxy.ts` now gates the Admin UI on the same identity. Existing checks on accounting, seller management, tax, audit, Admin products, and Admin dashboard routes were retained.

### Medium

- **M1 — Seller identity:** Registration collects and normalizes a separate business contact email, stores it on the seller and vendor records at creation, normalizes Tanzanian phone numbers, and rejects the Admin login/contact email. The prepared migration adds a nullable contact-email field and normalized unique indexes for seller login email, contact email, phone, and business name. The latest live index catalog confirms `sellers_user_id_key` and `vendors_user_id_key` (and the additional `vendors_user_id_uidx`) already enforce `user_id` uniqueness; the migration now relies on those existing indexes and leaves the redundant non-unique `user_id` indexes untouched. It performs duplicate preflight checks and raises instead of deleting or changing existing records.
- **M2 — Seller Storage:** Prepared restrictive and permissive Storage policies scoped to `product-images`: approved/active sellers may write only under their own UUID folder; the Admin may continue its current direct uploads; anonymous writes to this bucket are denied. The migration configures server-side bucket enforcement to 50 MiB and the explicit image/video MIME allowlist while preserving the bucket's public setting. Seller and category uploads retain their 5 MiB application limit; Admin product images fit within the bucket cap, and Admin videos retain their 50 MiB limit. Other buckets remain subject to their existing policies.
- **M7 — Password recovery:** The shared reset page now requires a Supabase `PASSWORD_RECOVERY` event rather than treating any ordinary logged-in session as authorization to use the recovery form. Buyer and Seller reset links still share the Supabase recovery event flow.
- **M8 — Rate limiting:** Added a server-only, distributed fixed-window limiter backed by the prepared database RPC. Applied to guest checkout, Stakaba, Telegram, contact, social publishing, color detection, Admin message replies, Admin recovery, and product-like reads/writes. Rate limits fail closed if the migration or server configuration is unavailable.

## Files changed

- `app/api/admin-new/categories/route.ts`
- `components/admin-new/CategoriesModule.tsx`
- `components/admin-new/ProductsModule.tsx`
- `components/admin-new/product/ProductImageUploader.tsx`
- `app/api/admin-new/login/route.ts`
- `app/api/admin/messages/route.ts`
- `app/api/admin/messages/reply/route.ts`
- `app/api/admin/products/[id]/detect-colors/route.ts`
- `app/api/admin/products/detect-all-colors/route.ts`
- `app/api/admin/recover-password/route.ts`
- `app/api/analytics/route.ts`
- `app/api/contact/route.ts`
- `app/api/orders/route.ts`
- `app/api/orders/status/route.ts`
- `app/api/payments/stakaba/route.ts`
- `app/api/product-costs/route.ts`
- `app/api/products/[id]/like/route.ts`
- `app/api/products/detect-colors/route.ts`
- `app/api/reports/route.ts`
- `app/api/seller/profile/route.ts`
- `app/api/social/publish/route.ts`
- `app/api/telegram/route.ts`
- `app/checkout/page.tsx`
- `app/reset-password/page.tsx`
- `app/seller/access/page.tsx`
- `app/seller/products/new/NewSellerProductClient.tsx`
- `proxy.ts`
- `lib/security/marketplace-pricing.mjs`
- `lib/security/network.mjs`
- `lib/server/admin-auth.ts`
- `lib/server/rate-limit.ts`
- `lib/server/read-limited-body.ts`
- `lib/server/safe-image-url.ts`
- `next.config.ts` (in-process TypeScript API for build verification; checking remains enabled)
- `tsconfig.json` (archive and dev-generated type exclusions; production Next types remain included)
- `supabase/migrations/20261216000100_security_hardening.sql` (applied to production, per user report; not modified during this readiness review)
- `supabase/preflight/20261216_security_preflight.sql`
- `tests/security-pricing.test.mjs`
- `GAMORA_ONLINE_SECURITY_REMEDIATION_REPORT.md`

Some of these paths already had uncommitted user work before this task. Only the remediation changes listed in this report were applied; no pre-existing changes were reset.

## Validation

- `npx tsc --noEmit`: **passed** during this readiness review (exit 0).
- `node --test tests/security-pricing.test.mjs`: **passed**, 4 test cases covering bulk prices, delivery distance, Tanzania phone normalization, and private-address classification.
- `git diff --check`: **passed** during this readiness review.
- `npm run build -- --webpack`: **passed** during this readiness review. Webpack compiled, Next completed TypeScript validation, and all 58 static pages generated.
- `app/layout.tsx`: verified to have no `next/font/google` import.
- Rate-limit routes and shared RPC helper were inspected statically. The helper calls `consume_api_rate_limit` with `p_key`, `p_limit`, and `p_window_seconds`, matching the SQL function signature; it fails closed on missing configuration, RPC errors, or malformed results. The supplied production preflight reports rate-limit protections passing. No live endpoint request was sent, so application-to-production RPC execution and business workflows still need post-deployment smoke checks.
- The user reports the production post-migration preflight passed all migration checks. This report did not execute SQL or independently connect to Supabase.
- The repository has no configured test runner; the added focused checks use Node’s built-in test runner.

### Build failure investigation

The prior `Could not parse output from TypeScript's --showConfig` was not caused by backup files. Next.js 16.3.2 defaults to its TypeScript CLI subprocess and JSON-parses that process's stdout. In this restricted environment, a Node-spawned child exits successfully but its captured stdout is empty; direct shell `npx tsc --showConfig` emits valid JSON. `next.config.ts` now selects the documented TypeScript compiler API (`experimental.useTypeScriptCli: false`), so the build still type-checks without that subprocess. `tsconfig.json` excludes archived directories and `.next/dev`; production `.next/types` remain included. This configuration produced the passing Webpack build above.

## Migration review and application compatibility

The new SQL was reviewed against the application queries and every checked-in migration. The local history creates `product_variants`, its identity sequence, `products.approval_status`, and product-size fields. Application code uses `sellers.user_id/status/shop_name/email/phone`, `vendors.user_id/status/business_name/email`, and the Storage bucket `product-images`. No checked-in base migration defines the core sellers/vendors/products tables or the live Storage bucket and policies; their deployed definitions cannot be proven from this checkout. The latest live index catalog supplied for this review confirms valid unique indexes `sellers_user_id_key` on `public.sellers(user_id)` and `vendors_user_id_key` plus `vendors_user_id_uidx` on `public.vendors(user_id)`. The catalog also reports redundant non-unique `user_id` indexes on both tables; the migration preserves all of them and does not add or drop user-ID indexes.

- **PostgreSQL/RLS:** The migration uses standard PostgreSQL DDL, `CREATE OR REPLACE FUNCTION`, `INSERT ... ON CONFLICT`, and permissive/restrictive RLS policies. The rate-limit RPC has an empty `search_path`, qualifies application objects, and is executable only by `service_role`. RLS and grants prevent direct client reads of rate-limit rows. The service-role grant on product variants is not revoked; existing service-role privileges are left intact.
- **Policy interaction:** Product-variant restrictive SELECT rules constrain older permissive policies to active variants of approved products. Storage restrictive write guards constrain legacy permissive policies while permitting approved/active sellers under their own UUID folder and the verified Admin identity. Existing policies with different names are intentionally retained. Existing *restrictive* policies can combine with these guards and may still block a legitimate seller/Admin; verify seller/Admin insert, update and delete in production smoke checks after application deployment.
- **Uploads and browsing:** Current seller uploads use `{auth.uid()}/...`; active Admin product uploads use root/video paths and the Admin email branch; category/profile uploads use server-side service-role clients. The supplied preflight confirms `product-images` is public, so public object reads remain available; the migration leaves that flag unchanged. Existing product listing reads remain unchanged; variant reads remain available to anon/authenticated only for active variants on approved products. No active application code currently queries `product_variants` directly. Seller/Admin upload, update, and delete behavior still requires staging verification.
- **Uniqueness/idempotency:** Normalized seller indexes have explicit collision checks and fail rather than deleting or rewriting rows. Seller/vendor `user_id` uniqueness relies on the verified existing unique indexes; redundant non-unique indexes are preserved. The migration creates no additional user-ID indexes. Named policies are dropped/recreated; other indexes/tables/functions are guarded for reruns. The migration does not touch `admin_review_seller`, seller statuses, or existing marketplace records. Its assumptions still require live catalog and duplicate preflight before application.
- **Storage limits:** Client-side limits improve feedback but are bypassable. The migration now enforces `file_size_limit=52428800` and the seven-item MIME allowlist at the shared bucket. This 50 MiB server-side cap is required by Admin video uploads; direct seller uploads can therefore reach the bucket cap even though the seller UI limits each image to 5 MiB. A per-seller 5 MiB server-side cap would require separate image/video buckets or server-mediated upload validation. Confirm the project-wide Supabase limit is at least 50 MiB. Storage MIME restrictions validate the declared content type; they do not inspect file signatures.

## Migration contents

`supabase/migrations/20261216000100_security_hardening.sql` was applied to production, per user report. It provides:

1. Product variant RLS, approved-product reads, and removal of anonymous/authenticated write grants.
2. `api_rate_limits` plus `consume_api_rate_limit(...)`, executable only by `service_role`, followed by a PostgREST schema-cache reload notification so the application RPC is discoverable after migration.
3. Seller-owned approved/active and Admin Storage write policies, plus anonymous write denial for `product-images`; the existing public flag is preserved while the bucket receives a 50 MiB cap and image/video MIME allowlist.
4. A Tanzanian phone normalizer, duplicate checks, nullable seller business contact email, and normalized uniqueness indexes for login email, store name, phone, and business contact email. Existing seller/vendor `user_id` unique indexes are preserved and reused; no replacement user-ID indexes are created.

The migration assumes the deployed `products`, `sellers`, `vendors`, `product_variants`, and Supabase Storage relations/columns match the application’s checked-in usage. Validate that against the live catalog and inspect current policies first. The preflight intentionally aborts on duplicate normalized identities; it does not modify or reconcile existing seller/vendor rows.

## Remaining risks and unresolved findings

- **Database rollout:** Reported complete. The user reports the production post-migration preflight passed 11/11 policies, 7/7 restrictive guards, 5/5 indexes, rate-limit protections, and Storage bucket checks. This review did not query the database independently.
- **Production workflow verification:** Still required after application deployment. Exercise approved and ineligible seller uploads, Admin root/video uploads, insert/update/delete behavior, public product browsing, checkout, and representative rate-limited API routes. No production API requests were made during this review.
- **Storage limits:** The shared 50 MiB bucket ceiling is necessary for Admin video; direct seller uploads can therefore reach 50 MiB despite the 5 MiB seller client limit.
- **Telegram setup required:** Configure `TELEGRAM_WEBHOOK_SECRET` server-side and configure Telegram’s webhook with the matching secret token before this webhook endpoint can process updates; otherwise it deliberately returns 503.
- **Payment reconciliation remains incomplete:** No Stakaba callback/webhook, persisted payment-intent idempotency, or verified payment-status reconciliation was found. This change binds collection attempts to an order’s amount and phone, but cannot prove payment completion or prevent all repeated prompts across different IPs.
- **Checkout/order atomicity remains incomplete:** Order, item, vendor-order, payment, and stock operations are still multiple database operations with compensating cleanup and an in-process order lock. Concurrent server instances and partial database failures still require a transactional database operation. Delivery now uses server-side straight-line distance; this can differ from the client’s road-route estimate and should be reviewed as a pricing/business-rule change.
- **Status synchronization remains incomplete:** Admin updates the parent order while Seller Center updates a vendor order. A shared transactional state machine is not implemented because the canonical live schema/RPC definition is unavailable. The existing Admin seller approval RPC was preserved.
- **SSRF residual:** Remote color-image fetches reject private resolved IPs and redirects, but DNS is resolved once for validation and again by the HTTP client; DNS rebinding cannot be completely ruled out without pinning the connection to a validated address or using a strict trusted-host allowlist.
- **Seller account features remain partial:** Business contact email is captured at registration but a separate business-email edit flow, verified login-email changes, MFA/session management, and full approval history remain unimplemented or require live Auth configuration. Seller profile/product/order feature gaps described in M5/M6 remain outside the security fixes.
- **Admin recovery operational dependency:** Recovery now changes the Supabase Auth account matching the fixed Admin email. Confirm the recovery-code provisioning and account mapping in a controlled environment before relying on this emergency process.
- **Audit’s remaining feature/maintenance findings:** M3 (missing canonical core schema history), M4 (order synchronization/transactionality), M5 and M6 (Seller Center feature gaps), and portions of M7 remain unresolved. The pre-existing low-severity backup-file/lint/documentation issues were not changed.

## Application deployment readiness

`npx tsc --noEmit`, `npm run build -- --webpack`, and `git diff --check` passed during this review. The project has a linked Vercel configuration. From the repository root, the deployment command is:

```bash
npx vercel --prod
```

Confirm production environment variables are configured in Vercel, including `SUPABASE_SERVICE_ROLE_KEY` and `TELEGRAM_WEBHOOK_SECRET` if the Telegram webhook is expected to operate. After deployment, smoke-test the workflows listed above. The existing `admin_review_seller` RPC was not changed.
