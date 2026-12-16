# GAMORA ONLINE — Full Security and Functionality Audit

**Audit date:** 2026-12-16  
**Scope:** Repository code and checked-in SQL under `/home/mwigamba/gamora-online`  
**Mode:** Read-only. No project files, database records, Supabase policies, or Storage objects were changed.

## Evidence and limitations

Findings are tagged **VERIFIED** when directly established from checked-in code or SQL. **SUSPECTED** means the unsafe path is present but impact depends on runtime behavior or database policy. **REQUIRES LIVE DATABASE VERIFICATION** means the repository cannot establish the deployed Supabase state.

The repository contains 32 active `app/api/**/route.ts` files and 24 SQL files when backup SQL is included. It does not contain a usable base schema migration for `sellers`, `vendors`, `products`, `orders`, `profiles`, `vendor_orders`, or the existing seller approval RPC. `supabase/migrations/20260823210809_remote_commit.sql` is empty. Several SQL files are standalone/root scripts or backups, not migration-history proof. No live database inspection tool was available; no `.env` values or credentials were read.

The user has previously confirmed that the live `admin_review_seller` RPC atomically updates seller/vendor statuses and writes audit logs. That definition is not checked in here; this audit recommends preserving it and does not claim to have re-verified it.

## 1. Executive summary

The Seller Center's main API authorization is materially better than the surrounding marketplace security: seller order and product APIs authenticate through Supabase and enforce the authenticated user's seller/vendor relationship and the `approved`/`active` status pair. Registration and profile status checks remain available.

The application is **not safe for production rollout** in its current state. Two critical code/database paths need immediate attention: the public checkout trusts client-supplied prices, totals, and order status; and the checked-in product-variant migrations disable RLS and grant anonymous writes. The live status of that migration must be verified. Other high-risk issues include a service-role Admin category API that accepts any signed-in user, publicly callable external-service endpoints, an unauthenticated image URL fetcher (SSRF), and unauthenticated Admin message email sending.

The live seller/vendor schema, duplicate data, RLS, Storage bucket policies, Auth confirmation settings, and Admin RPC definition cannot be proven from this repository. Do not run uniqueness migrations until read-only duplicate and constraint checks have been completed against the live database.

### Finding counts

| Severity | Count |
| --- | ---: |
| Critical | 2 |
| High | 8 |
| Medium | 8 |
| Low | 2 |

## 2. Overall assessment

- **Seller API ownership/status checks:** Verified for `GET`/`PATCH /api/seller/orders` and `GET`/`POST /api/seller/products`.
- **Seller/vendor registration uniqueness and live constraints:** Not established. The application has no canonical email/phone/store-name uniqueness implementation; deployed indexes are unknown.
- **Product variants:** Checked-in migrations explicitly make the table anonymously writable. Deployed status requires live verification.
- **Buyer checkout integrity:** Vulnerable in code. Server-side price, totals, discount, and initial status are taken from the request body rather than derived/validated against authoritative product/payment state.
- **Admin APIs:** Several handlers have explicit Admin identity checks; some Admin-named endpoints only check that a user is signed in, and others have no handler-level authorization. Page middleware does not secure API routes.
- **Service-role key:** References found in server API routes and a local script only; no browser-facing service-role reference was found. The service-role key is used by some endpoints whose authorization is inadequate.
- **Storage:** Seller upload uses the `product-images` bucket, but no checked-in Storage bucket/policy migration was found. Actual upload isolation, public read, file limits, and MIME enforcement require live inspection.
- **Finance:** Existing order payment/accounting infrastructure exists, including a Stakaba collection request. No seller payout integration, seller-specific commission ledger, or verified payout process was found.

## 3. Critical vulnerabilities

### C1 — Anonymous users can write product variants

**Classification:** VERIFIED in checked-in SQL; live deployment REQUIRES LIVE DATABASE VERIFICATION.  
**Severity:** Critical if these migrations are active.

`supabase/migrations/20260921115000_fix_product_variants_access.sql:2` disables RLS. `supabase/migrations/20260921120000_fix_product_variants_write_access.sql:1` grants `anon` insert/update/delete and sequence access. The table contains `product_id`, SKU, price, stock, images, and active state (`20260921110000_create_product_variants.sql:1`). This creates a direct cross-seller variant/inventory/pricing mutation path through PostgREST if deployed.

The table has useful product FK, nonnegative stock/price checks, unique SKU, and unique product/color/size/model combination indexes, but these do not provide ownership authorization.

### C2 — Public checkout trusts price, total, and initial order status

**Classification:** VERIFIED.  
**Severity:** Critical.

`app/api/orders/route.ts:107` only validates that the supplied item price is finite and nonnegative. It checks product existence, approval, and available stock (`:128-169`) but never compares the supplied price with the database product price. It accepts client `status` as `initialStatus` (`:315`), accepts subtotal (`:317`), delivery fee and total (`:360-384`), writes those values (`:401-418`), and writes each supplied item price into the item records (`:464-485`). The route is unauthenticated by design for guest checkout (`:227-243`).

An attacker can submit a zero/low item price and total while still decrementing stock and creating an order. The client can also request statuses such as `Paid`, `Delivered`, or `Cancelled`; the server does not restrict the supplied order status. Checkout should keep guest access but calculate prices, discounts, totals, and initial status on the server from current approved products and trusted pricing rules.

## 4. High-priority findings

### H1 — Any authenticated user can mutate Admin product categories with service-role access

**Classification:** VERIFIED.  
**Severity:** High.

`app/api/admin-new/categories/route.ts:15-46` authenticates any Supabase user but does not verify the configured Admin identity. `:48-64` creates a service-role client. Both POST (`:92-114`) and PATCH (`:186-209`) then use that client to mutate categories and upload images. The page/API path name does not add authorization. Restrict mutations to the Admin identity/role before constructing or using the service-role client. Public category GET is intentional.

### H2 — Public route can publish arbitrary content through the Meta page token

**Classification:** VERIFIED.  
**Severity:** High.

`app/api/social/publish/route.ts:125-139` has no authentication or Admin check. It accepts caller-provided product name, price, description, and image, then publishes to Facebook/Instagram using server-held credentials (`:72-122`, `:151-168`). Add Admin authentication, load the product server-side, require approval, and rate-limit the operation.

### H3 — Unauthenticated product-color detection permits SSRF and resource exhaustion

**Classification:** VERIFIED.  
**Severity:** High.

`app/api/products/detect-colors/route.ts:118-145` accepts caller-supplied image URLs without authentication. `:14-21` permits any HTTP/HTTPS host and `:44-50` fetches it from the server; private/link-local destinations are not blocked. The route can process up to 20 images (`:159-167`). Its body-size check occurs after `arrayBuffer()` (`:83-94`), so a large/chunked response can consume memory before rejection.

The similarly named Admin color routes, `app/api/admin/products/detect-all-colors/route.ts:10` and `app/api/admin/products/[id]/detect-colors/route.ts:125`, also have no Admin guard. They can be triggered without the Admin page and use `lib/products.ts` for reads/writes. Actual write success depends on live product-table RLS.

### H4 — Public Stakaba endpoint accepts arbitrary amount and order reference

**Classification:** VERIFIED.  
**Severity:** High.

`app/api/payments/stakaba/route.ts:3-9` has no authentication, order lookup, or strict amount/phone/network validation. It forwards caller-supplied `amount`, `mobileNumber`, `network`, and `orderId` (`:29-45`) to the payment provider with the server API credential. This allows abuse of payment prompts/provider quota and does not bind a collection request to the actual order balance. The checkout caller also sends a client-derived amount (`app/checkout/page.tsx:821-841`).

The checkout logs an unsuccessful payment request but still marks the order placed (`app/checkout/page.tsx:844-859`). No Stakaba callback/webhook route or verified payment reconciliation path was found in the active API routes.

### H5 — Telegram webhook has no request authenticity check

**Classification:** VERIFIED.  
**Severity:** High.

`app/api/telegram/route.ts:14-29` accepts arbitrary JSON and invokes catalog/AI processing. It then sends a bot message to the caller-supplied chat ID using the server bot token (`:32-53`). No Telegram webhook secret/header validation or request rate limit is present. Require a configured Telegram webhook secret and validate the update shape before invoking AI or sending messages.

### H6 — Admin message reading and outbound email reply routes have no handler authorization

**Classification:** VERIFIED handler gap; data exposure via DB read REQUIRES LIVE DATABASE VERIFICATION.  
**Severity:** High.

`app/api/admin/messages/route.ts:4-20` has no Admin check and selects all `messages`. `app/api/admin/messages/reply/route.ts:19-53` has no Admin check and sends caller-provided email/reply using the server Resend credential. The latter is an unauthenticated email-sending endpoint. A page guard does not protect `/api/...` handlers. Add server-side Admin authorization to both; rate-limit public contact submission separately.

### H7 — Legacy Admin recovery writes a password directly to a table

**Classification:** VERIFIED code behavior; table exposure/configuration REQUIRES LIVE DATABASE VERIFICATION.  
**Severity:** High.

`app/api/admin/recover-password/route.ts:28-48` compares a single configured recovery code, then updates `admin_credentials.password` with the raw new password at `:102-110`. No password hashing is performed in this route, and no rate limiting or one-time recovery token is visible. Replace this legacy path with Supabase Auth recovery or a vetted one-time server-side process; confirm whether the route/table are still in use before retiring them.

### H8 — Financial/report and Admin helper routes rely on database policies instead of route authorization

**Classification:** VERIFIED missing handler checks; impact REQUIRES LIVE DATABASE VERIFICATION.  
**Severity:** High due to potentially sensitive data and privileged mutations.

The following routes use the publishable/browser client and have no handler-level Admin/auth check:

- `app/api/analytics/route.ts:4-55` reads orders, products, costs, expenses, and payments.
- `app/api/reports/route.ts:69-145` reads the same data and exports financial reports.
- `app/api/product-costs/route.ts:4-15,32-70` reads and upserts cost/supplier data.
- The Admin color routes listed in H3 call product helpers without authentication.
- `app/api/admin/messages/route.ts` is detailed in H6.

If RLS permits the queries, these routes expose sensitive data or permit writes; if RLS blocks them, the corresponding Admin UI operations may fail. Authenticate and authorize these routes explicitly, then use server-side scoped clients. Verify live policies before deciding whether current data was exposed.

## 5. Medium-priority findings

### M1 — Seller identity uniqueness and Admin-email exclusion are incomplete

**Classification:** VERIFIED code gap; deployed indexes/duplicates REQUIRES LIVE DATABASE VERIFICATION.

`app/seller/access/page.tsx:300-324` signs up using the login email but collects no separate business contact email. `app/api/seller/profile/route.ts:65-115` validates required fields and checks rows by user ID but performs no canonical uniqueness check for business contact email, phone, or store name. Tanzanian local/international phone variants are not normalized. The POST also lacks a server-side block for the Admin account before creating the seller/vendor pair. The user-supplied `account_type` metadata is not authorization. Supabase Auth is expected to enforce login-email identity, but confirmation settings and deployed uniqueness must be checked.

### M2 — Seller Storage ownership, access, and upload limits cannot be established

**Classification:** Seller upload path VERIFIED; actual bucket policy REQUIRES LIVE DATABASE VERIFICATION.

`app/seller/products/new/NewSellerProductClient.tsx:82-95` uploads directly to `product-images` using a user-ID folder, before the product API checks seller approval. It does not enforce file size in the client code. The API later checks approval, but a successful upload can be orphaned. No checked-in Storage bucket/policy migration was found. Verify who can upload, overwrite, read, and delete, whether the bucket is public, and configured file-size/MIME restrictions. Public image reads may be needed by the storefront; write access should be owner/approval constrained.

### M3 — Local schema/migration state does not describe the deployed core schema

**Classification:** VERIFIED repository gap; deployed state REQUIRES LIVE DATABASE VERIFICATION.

No local DDL defines sellers/vendors/products/orders/profiles/vendor_orders or `admin_review_seller`. The root `add_business_tables.sql`, `add_business_tables_v2.sql`, `add_business_tables_v3.sql`, and backup SQL are not tracked Supabase migrations. The v2/v3 scripts duplicate business DDL and rely heavily on `CREATE TABLE IF NOT EXISTS`, which will not add missing columns to an already-existing table. Do not treat them as proof of live schema.

Known checked-in definitions include:

- `product_variants.product_id` references products with `ON DELETE CASCADE`; SKU and product/color/size/model combinations are unique (`20260921110000_create_product_variants.sql:1-54`).
- `product_images` has no declared product FK and no RLS statement in `supabase/migrations/product_images.sql:1-20`.
- `order_items` in `add_business_tables_v3.sql:12-34` lacks an order FK and does not include all columns written by current checkout (e.g. `order_id`, `vendor_id`, `price`, `total`), suggesting local DDL/runtime schema drift.
- `audit_logs` is created in `add_business_tables_v3.sql:204-225` without RLS statements.
- `payments` references `orders(order_number)` in `add_business_tables.sql:9-17`; whether that referenced key is unique is unknown.
- `product_categories` enables RLS and defines a public-read policy (`20261011000100_create_product_categories.sql:1-20`). Product likes also enable RLS with own-user policies (`add_product_likes_social_proof.sql:37-66`). Tax tables enable RLS (`20261016000100_create_tax_management.sql:252-260`) and are accessed by service-role Admin APIs.

No checked-in SQL grant of `TRUNCATE`, `FORCE ROW LEVEL SECURITY`, trigger, or function definition was found. This is not proof those objects/privileges are absent in the live project. The Admin seller RPC is live-only per prior confirmation.

### M4 — Order, vendor-order, stock, and payment state can diverge

**Classification:** VERIFIED implementation behavior; live constraints REQUIRES LIVE DATABASE VERIFICATION.

Seller PATCH updates only `vendor_orders` (`app/api/seller/orders/route.ts:190-200`); the Admin/Telegram route updates only parent `orders` (`app/api/orders/status/route.ts:104-111`). No synchronization of the paired statuses is present there. Checkout constructs seller orders as `Pending` except when the client status equals `Cancelled` (`app/api/orders/route.ts:507-519`), even when the parent order accepted another client status. Checkout uses an in-memory order lock (`:7`, `:284-294`), which does not coordinate across server instances. There is compensating cleanup/stock rollback (`:556-579`), but this is not a single DB transaction; partial cleanup failure is logged.

### M5 — Seller product, fulfillment, and store management are partial

**Classification:** VERIFIED feature gap.

Current Seller APIs provide profile GET/registration POST, product GET/submission POST, and order GET/status PATCH. No seller profile editor, product edit/delete endpoint, stock adjustment endpoint, bulk import, variant CRUD, low-stock alert, rejection feedback, shipped/delivered seller transition, seller cancellation, or returns/refund workflow was found. Product colors/sizes are fields on product submission, not an implemented seller variant inventory workflow.

### M6 — Seller finance, BI, support, and history are not implemented

**Classification:** VERIFIED feature gap; live financial semantics REQUIRES LIVE DATABASE VERIFICATION.

The dashboard type contains `commission_rate`, `balance`, `total_sales`, and `total_commission` (`app/seller/SellerDashboardClient.tsx:18-21`), but the Seller Center has no seller finance API, ledger, transaction history, payout, or downloadable report. Admin/global payment and accounting modules exist; `payments` represent customer order payments. The Stakaba route is a collection route, not a seller payout implementation. There is no seller support-ticket/inquiry workflow, review response flow, seller notification system, or visible approval history.

### M7 — Auth confirmation, recovery, email changes, MFA, and session controls need completion/verification

**Classification:** Verified code gaps; live Auth setup REQUIRES LIVE DATABASE VERIFICATION.

Seller signup requests a confirmation redirect (`app/seller/access/page.tsx:307-324`) and seller reset requests a Supabase recovery link (`:345-352`); whether email confirmation is mandatory, URLs are allowlisted, and SMTP/recovery settings are secure cannot be determined here. Login-email changes and separate business-contact-email changes are absent. There is logout, but no seller session listing/revocation UI or MFA flow. `app/reset-password/page.tsx:19-39` enables the form for any current session as well as recovery events; test and distinguish recovery-link sessions from ordinary sessions without regressing Buyer recovery.

### M8 — Public endpoints have no visible application-level rate limiting

**Classification:** VERIFIED code gap; infrastructure rate limiting REQUIRES LIVE VERIFICATION.

No application rate limiter is visible on public checkout, payment initiation, contact, Telegram, social publishing, or color-detection handlers. Supabase/provider/edge rate limits may exist but were not verifiable. Add app/edge controls to expensive or credential-backed routes after securing authorization and validating inputs.

## 6. Low-priority findings

### L1 — Numerous backup and alternate source files complicate maintenance

**Classification:** VERIFIED repository state.

The repository contains many `.backup`, `.before-*`, `.bak`, and related files, plus duplicate root SQL scripts. Most do not match active route/module extensions and are not migration authority. Keep them out of production build/typecheck inputs or archive only through an explicitly authorized cleanup; this audit did not remove them.

### L2 — Test and project documentation coverage is limited

**Classification:** VERIFIED repository state.

The root package scripts expose `dev`, `build`, `start`, and `lint`; there is no root `test` script. README remains the default Next.js scaffold. Critical seller, RLS, checkout, payment, and cross-vendor tests are not represented by a visible automated suite.

## 7. Seller Center and end-to-end workflow

| Workflow step | Current state | Assessment |
| --- | --- | --- |
| Seller registration | Supabase Auth signup, then profile API creates seller/vendor records as pending; retries inspect existing records. | Works at basic level. No separate business email or normalized uniqueness; confirmation depends on live Auth config. |
| Admin seller approval | Seller Management calls `admin_review_seller`; user confirmed live function synchronizes seller/vendor and logs audit. | Preserve. Its SQL definition is not in repository. |
| Store activation | Seller APIs require `sellers.status='approved'` and `vendors.status='active'`. | Verified in product/order APIs. Profile status endpoint remains accessible. |
| Product submission | Seller POST creates pending product with vendor ID from authenticated user’s vendor. | Auth/status ownership checks are present. Storage upload precedes server approval check; variant path is unsafe at DB layer if migration deployed. |
| Product approval/publication | Admin product route handles approval; public product GET filters approved products. | Basic flow exists. Live products RLS and Admin API routes must be verified; public checkout must not trust submitted price. |
| Buyer checkout | Public order POST checks product approval and stock and creates order items/vendor orders. | Vulnerable: client controls item price, total, discount, and order status. |
| Seller fulfillment | Seller GET/PATCH is scoped to active vendor; currently Pending → Confirmed → Processing → Ready for Delivery. | Basic visibility works; parent/vendor status synchronization and later fulfillment/returns states are missing. |
| Payment and reconciliation | Checkout calls Stakaba collection endpoint; Admin has manual order-payment/accounting tools. | Payment request is not server-bound to order balance; checkout can report success despite collection failure. No verified webhook/payout integration found. |

## 8. Buyer and Admin regression risks

- Preserve Buyer Account/Auth files and the shared Supabase browser client. Seller email/recovery work must regression-test `/account`, `/login`, `/register`, `/profile`, and shared `/reset-password` behavior.
- Keep public product/category reads and guest checkout available. Tighten checkout calculations server-side without requiring buyer authentication.
- Preserve Admin seller approval RPC and its audit semantics. Do not replace it with direct client updates.
- Several Admin APIs currently lack Admin identity checks. Fixing them should deny unauthorized users while preserving the verified Admin flows; do not rely on page middleware to authorize APIs.
- Product-variant RLS should allow public reads only for published product variants and Admin service-role operations, while seller writes are scoped to their own approved seller/active vendor relationship.
- Existing records, IDs, approval statuses, orders, products, and financial history must remain unchanged during remediation.

## 9. Storage assessment

**Verified code:** Seller uploads to `product-images` under a path beginning with the authenticated user's UUID; product URLs are made public through `getPublicUrl`. Admin category/profile/product modules also use this shared bucket.

**Not verified:** Whether the bucket exists, is public/private, what RLS policies apply, whether policies validate the first folder against `auth.uid()`, whether updates/deletes are owner-only, and whether file size/MIME restrictions are configured. No checked-in Storage policy SQL was found.

**Required live checks:** Inspect `storage.buckets`, `pg_policies` for `storage.objects`, grants, and bucket file-size/MIME settings. Verify anonymous read compatibility, but require approved seller ownership for upload/update/delete. Confirm the Admin service-role upload path remains functional. Test attempts to overwrite/delete another seller's objects, upload as pending/rejected/suspended users, and upload non-image/oversized files.

## 10. Safe SQL checks and migration strategy

Run these as **read-only preflight queries** against the live database before preparing unique indexes. Reconcile collisions manually with audit/owner approval; never delete duplicate records automatically.

```sql
-- Seller email duplicates (the current API stores the login email here).
select lower(btrim(email)) as normalized_email, array_agg(id) as seller_ids
from public.sellers
where nullif(btrim(email), '') is not null
group by lower(btrim(email))
having count(*) > 1;

-- Store-name duplicates: case-insensitive, trimmed, collapsed whitespace.
select lower(regexp_replace(btrim(shop_name), '\s+', ' ', 'g')) as normalized_name,
       array_agg(id) as seller_ids
from public.sellers
where nullif(btrim(shop_name), '') is not null
group by lower(regexp_replace(btrim(shop_name), '\s+', ' ', 'g'))
having count(*) > 1;

-- Tanzania phone equivalence, including 0627368036 and +255627368036.
with raw as (
  select id, regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') as digits
  from public.sellers
), normalized as (
  select id,
         case
           when digits ~ '^0[0-9]{9}$' then '+255' || substring(digits from 2)
           when digits ~ '^255[0-9]{9}$' then '+' || digits
           else null
         end as phone_e164
  from raw
)
select phone_e164, array_agg(id) as seller_ids
from normalized
where phone_e164 is not null
group by phone_e164
having count(*) > 1;

-- Duplicate seller/vendor links and unmatched records.
select user_id, count(*) from public.sellers
group by user_id having count(*) > 1;
select user_id, count(*) from public.vendors
group by user_id having count(*) > 1;
select s.id, s.user_id, s.shop_name, s.status,
       v.id as vendor_id, v.business_name, v.status as vendor_status
from public.sellers s
full join public.vendors v on v.user_id = s.user_id
where s.id is null or v.id is null
   or lower(btrim(s.shop_name)) <> lower(btrim(v.business_name))
   or (s.status = 'approved' and v.status <> 'active')
   or (s.status <> 'approved' and v.status = 'active');
```

Also query `pg_indexes`, `pg_policies`, `information_schema.role_table_grants`, `pg_class.relforcerowsecurity`, and `storage.buckets`/`pg_policies` for the tables and bucket listed in this report. Check for `TRUNCATE` privileges explicitly. Check `auth.users` duplicate normalized emails only with an authorized database role. Verify the live Auth email-confirmation, recovery redirect, rate-limit, and MFA settings in Supabase Auth configuration.

After clean preflight and an approved reconciliation plan, use new additive Supabase migrations. Do not modify historical applied migrations. Example phone canonicalizer and conditional index draft (not executed):

```sql
create or replace function public.normalize_tz_phone(input text)
returns text language sql immutable parallel safe as $$
  with raw as (
    select regexp_replace(coalesce(input, ''), '[^0-9]', '', 'g') as digits
  )
  select case
    when digits ~ '^0[0-9]{9}$' then '+255' || substring(digits from 2)
    when digits ~ '^255[0-9]{9}$' then '+' || digits
    else null
  end
  from raw;
$$;

-- Add nullable: do not silently copy login email into business contact email.
alter table public.sellers
  add column if not exists business_contact_email text;

-- Run only after duplicates have been reconciled and catalog state checked.
create unique index sellers_business_contact_email_norm_uq
  on public.sellers (lower(btrim(business_contact_email)))
  where nullif(btrim(business_contact_email), '') is not null;
create unique index sellers_store_name_norm_uq
  on public.sellers (lower(regexp_replace(btrim(shop_name), '\s+', ' ', 'g')))
  where nullif(btrim(shop_name), '') is not null;
create unique index sellers_phone_tz_norm_uq
  on public.sellers (public.normalize_tz_phone(phone))
  where public.normalize_tz_phone(phone) is not null;
```

Before adding `sellers(user_id)`/`vendors(user_id)` unique indexes, check for existing constraints/indexes and resolve duplicates while retaining all rows and relationships. Supabase Auth remains the authority for login email uniqueness; keep seller email normalized in application inputs and avoid trying to rewrite `auth.users` directly.

The product-variant hardening migration should enable RLS, revoke anonymous DML/TRUNCATE and anonymous sequence access, retain only the required public-read policy for published products, and add authenticated writes guarded by `EXISTS` joins from `product_variants.product_id` to `products.vendor_id`, `vendors.user_id=auth.uid()`, and `sellers.user_id=auth.uid()` with approved/active status checks. Inspect and replace any live permissive policies rather than merely appending a restrictive policy (permissive policies combine with OR). Preserve service-role Admin operation. Test this migration in a Supabase staging project before production.

## 11. Remediation plan and files

### Phase 0 — Live baseline and containment plan

**Files/areas:** no code changes; inspect Supabase live schema/Auth/Storage and existing migration history.  
**Actions:** run the read-only checks above, inventory duplicates and policies, confirm the deployed variants migration, verify the Admin RPC, and export a protected baseline/backup. Do not mutate or clean data during this phase.

### Phase 1 — Stop high-impact public/unauthorized operations

**Files:** `app/api/orders/route.ts`, `app/api/payments/stakaba/route.ts`, `app/api/admin-new/categories/route.ts`, `app/api/admin/messages/route.ts`, `app/api/admin/messages/reply/route.ts`, `app/api/social/publish/route.ts`, `app/api/telegram/route.ts`, `app/api/products/detect-colors/route.ts`, `app/api/admin/products/detect-all-colors/route.ts`, `app/api/admin/products/[id]/detect-colors/route.ts`, plus a new product-variant RLS migration.

**Actions:** derive checkout prices/status server-side; bind payment to a persisted order and exact balance; add Admin auth to privileged APIs; verify Telegram webhook authenticity; defend image fetching against private IPs/redirects and enforce streaming byte limits; rate-limit public and paid routes. Preserve guest checkout and public product reads.

### Phase 2 — Seller identity, verification, recovery, and ownership constraints

**Files:** `app/seller/access/page.tsx`, `app/api/seller/profile/route.ts`, `app/reset-password/page.tsx`, `app/seller/layout.tsx`; add `app/api/seller/account/route.ts`, `app/api/seller/security/route.ts`, `app/seller/settings/page.tsx`, `components/seller/SellerSecuritySettings.tsx`, and new additive identity migration(s).

**Actions:** add business contact email, canonical phone/email/store normalization, server-side Admin-email rejection, Supabase verified login email changes, recovery/session verification, optional MFA after live capability checks, and database uniqueness after resolving duplicates. Never reset seller/vendor status on retries.

### Phase 3 — Storage and data access policies

**Files:** new migration(s), `app/seller/products/new/NewSellerProductClient.tsx`, any new seller logo/cover uploader, and relevant server upload route.

**Actions:** scope object operations to owner and seller status; set safe file types/sizes; keep public read for storefront product images as required. Add policies to existing schema only after catalog review.

### Phase 4 — Store profile and Seller Center foundation

**Files:** `app/seller/SellerDashboardClient.tsx`, `app/api/seller/profile/route.ts`, `app/seller/settings/page.tsx`; add `components/seller/StoreProfileForm.tsx` and, if server-mediated upload is selected, `app/api/seller/store-media/route.ts`.

**Actions:** profile editor, business contact email, description/logo/cover/location, verification status, and approved/pending history. Keep profile/status checks available for pending users.

### Phase 5 — Product lifecycle and inventory

**Files:** `app/api/seller/products/route.ts`, `app/seller/products/new/NewSellerProductClient.tsx`, `components/admin-new/ProductsModule.tsx`, `app/api/admin-new/products/route.ts`; add `app/seller/products/[id]/edit/page.tsx`, `app/seller/products/[id]/edit/EditSellerProductClient.tsx`, `app/api/seller/products/import/route.ts`, `components/seller/BulkProductImport.tsx`, and new additive product/variant migration(s).

**Actions:** safe variant CRUD, SKU/attribute constraints, editing, stock adjustment/audit, bulk import, low-stock notifications, rejection feedback, and seller/product scoping. Preserve existing products and approval state.

### Phase 6 — Fulfillment, returns, and order synchronization

**Files:** `app/api/seller/orders/route.ts`, `components/seller/SellerOrdersPanel.tsx`, `app/api/orders/status/route.ts`; add `app/api/seller/returns/route.ts`, `components/seller/SellerReturnsPanel.tsx`, and additive order/refund schema only after policy definition.

**Actions:** specify state machine, synchronize parent and vendor order states transactionally, add shipped/delivered/cancelled/return workflows, and preserve vendor-level access checks.

### Phase 7 — Seller finance, reporting, and reconciliation

**Files:** add `app/api/seller/finance/route.ts` and `components/seller/SellerFinance.tsx`; review `app/api/accounting/payments/route.ts`, `app/api/admin/dashboard/route.ts`, `lib/accounting/calculations.ts`, and Admin accounting/report modules. Add seller ledger/payout-request tables only after business rules are approved.

**Actions:** define commission policy and seller ledger using verified order-item/payment/refund data. Keep buyer customer payments distinct from seller payouts. Do not create a payout integration until a real provider and operational approval process are chosen.

### Phase 8 — Business intelligence and customer relations

**Files:** add `app/api/seller/analytics/route.ts`, `components/seller/SellerAnalytics.tsx`, `app/api/seller/support/route.ts`, `components/seller/SellerSupport.tsx`, `app/api/seller/reviews/route.ts`, `components/seller/SellerReviews.tsx`, and `app/api/seller/notifications/route.ts`. Reuse `app/api/reports/route.ts` only after Admin authorization and tenant scoping are corrected; update `components/providers/LanguageProvider.tsx` and shared language resources.

**Actions:** daily/weekly/monthly sales, best sellers and completion metrics from reliable persisted events; add conversion instrumentation only if requirements and consent/data retention are defined. Add seller tickets, inquiry access, review replies, and announcements.

### Phase 9 — UX, regression, and code quality

**Files:** Seller Center components, `components/providers/LanguageProvider.tsx`, shared form primitives, test files, and root scripts/docs.

**Actions:** mobile/accessibility review, complete English/Swahili coverage, loading/error/empty states, automated tests, lint cleanup, and production build validation.

## 12. Testing and acceptance criteria

1. **Database:** duplicate preflight returns no unresolved collisions before unique indexes; verify catalog definitions, owner/RLS policies, grants, absence of unintended `TRUNCATE`, Storage policies, and service-role bypass behavior in staging.
2. **Authorization matrix:** test anonymous, buyer, pending, rejected, suspended, approved, and Admin identities against every seller API, product variants, Storage, reports, and Admin endpoints. A seller cannot read or mutate another seller's products, variants, orders, or files.
3. **Checkout:** tamper with item price, total, discount, status, product ID, quantity, and order number. Server must recalculate totals, accept only approved/current products and valid quantities, set initial state itself, and maintain inventory/order consistency under concurrent requests.
4. **Seller identity:** test case/whitespace email variants; business contact email; store-name variants; `0627368036`, `+255627368036`, and `255627368036`; concurrent duplicate registration; existing approved seller retries; and Admin account rejection.
5. **Auth:** confirmation required, expired/reused links, password recovery, verified login-email change, logout, session revocation, optional MFA, and Buyer Account regression.
6. **Storage:** test permitted public reads and denied anonymous writes, wrong-user uploads/overwrites/deletes, unapproved seller uploads, MIME spoofing, oversized files, and Admin upload regression.
7. **Fulfillment/finance:** test allowed/denied status transitions, parent/vendor synchronization, returns/refunds authorization, payment callback/idempotency, commission reconciliation, and seller isolation. Do not trigger real payouts in tests.
8. **Abuse controls:** test rate limits and webhook signature rejection; test SSRF targets (loopback, private, link-local, redirects, DNS rebinding) in a controlled harness without contacting production internal services.
9. **Regression:** verify buyer signup/login, public browsing, cart, guest checkout, order status, Admin product approval, seller approval RPC/audit logging, and all existing records/statuses remain intact.

### Checks run during this read-only audit

- `npx tsc --noEmit --incremental false`: **passed**.
- `npm run lint -- --no-cache`: **failed**, 478 errors and 202 warnings across the repository. The output includes existing backup/alternate code and mobile files; representative findings include explicit `any`, React hook rule violations, and the proxy `prefer-const` issue. Full ESLint output was too large for the terminal capture; no auto-fix was run.
- Build: **not run**, because Next build writes `.next` build artifacts and this audit prohibits project-file changes.
- Automated test suite: root `package.json` has no `test` script. Existing manual/utility test scripts were not executed because some may contact services or mutate/test live data.

## 13. Operations that must not be performed

- Do not run `DROP`, `TRUNCATE`, broad `DELETE`, destructive table recreation, or automated duplicate deletion against production.
- Do not modify or replace the live `admin_review_seller` RPC or change existing seller/vendor approval statuses.
- Do not delete, recreate, or relink sellers, vendors, products, orders, order items, payments, refunds, or audit records to make constraints pass.
- Do not run root `add_business_tables*.sql` files as though they were current production migrations; first compare exact deployed schema and migration history.
- Do not add unique indexes until duplicate queries, existing constraints, normalized collisions, and a manual reconciliation plan are reviewed.
- Do not disable RLS, grant anonymous writes, expose a service-role credential, or use service-role clients without explicit server authorization.
- Do not alter Buyer Auth, Admin authentication, the verified approval RPC, or payment/payout provider configuration as part of Seller Center work without regression approval.
- Do not represent Stakaba collection as a seller payout integration or initiate real payment/payout transactions in tests.

## 14. Recommended implementation decision

**Production implementation should not begin with feature work.** Start with Phase 0 read-only live verification, then Phase 1 security containment in an isolated branch/staging environment. The first code fixes should address C2 checkout integrity and H1/H3/H4/H5 public privileged/SSRF paths; the first database fix should be a reviewed follow-up migration for C1 product-variant RLS. Identity indexes and Storage policies remain blocked until the live schema and duplicate state are inspected.

## Appendix A — Active API route inventory reviewed

The active route inventory excludes backup files such as `.backup` and `.before-*`.

- `app/api/accounting/expenses/route.ts`
- `app/api/accounting/payments/route.ts`
- `app/api/admin-new/audit-logs/route.ts`
- `app/api/admin-new/categories/route.ts`
- `app/api/admin-new/login/route.ts`
- `app/api/admin-new/products/route.ts`
- `app/api/admin-new/profile-photo/route.ts`
- `app/api/admin-new/seller-management/route.ts`
- `app/api/admin-new/tax-management/route.ts`
- `app/api/admin/dashboard/route.ts`
- `app/api/admin/messages/reply/route.ts`
- `app/api/admin/messages/route.ts`
- `app/api/admin/products/[id]/detect-colors/route.ts`
- `app/api/admin/products/detect-all-colors/route.ts`
- `app/api/admin/recover-password/route.ts`
- `app/api/analytics/route.ts`
- `app/api/contact/route.ts`
- `app/api/currency/route.ts`
- `app/api/location/route.ts`
- `app/api/orders/route.ts`
- `app/api/orders/status/route.ts`
- `app/api/payments/stakaba/route.ts`
- `app/api/product-costs/route.ts`
- `app/api/products/[id]/like/route.ts`
- `app/api/products/detect-colors/route.ts`
- `app/api/products/route.ts`
- `app/api/reports/route.ts`
- `app/api/seller/orders/route.ts`
- `app/api/seller/products/route.ts`
- `app/api/seller/profile/route.ts`
- `app/api/social/publish/route.ts`
- `app/api/telegram/route.ts`

## Appendix B — Database-related SQL inventory

The SQL review covered all 24 SQL files found, including duplicate/backup scripts. Root-level and `backups/` business scripts include `add_business_tables.sql`, `add_business_tables_v2.sql`, `add_business_tables_v2.backup.sql`, `add_business_tables_v3.sql`, and `backups/20260828-233659/add_business_tables.sql`; treat these as legacy/manual/backup artifacts, not proof of applied production migrations. The checked-in migration set under `supabase/migrations/` is `20260823210809_remote_commit.sql` (empty), `20260824020432_add_discount_total_to_orders.sql`, `20260920100000_add_guest_product_likes.sql`, `20260920210000_add_product_image_color_map.sql`, `20260921110000_create_product_variants.sql`, `20260921115000_fix_product_variants_access.sql`, `20260921120000_fix_product_variants_write_access.sql`, `20260921130000_add_product_size_prices.sql`, `20260921150000_add_product_size_quantities.sql`, `20260921230000_add_telegram_order_messages.sql`, `20260921231000_add_telegram_message_text.sql`, `20261011000100_create_product_categories.sql`, `20261015000100_add_product_videos.sql`, `20261016000100_create_tax_management.sql`, `add_product_bilingual_fields.sql`, `add_product_bilingual_specs.sql`, `add_product_features.sql`, `add_product_likes_social_proof.sql`, and `product_images.sql`. No SQL was executed.

