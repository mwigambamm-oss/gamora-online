-- Security remediation migration. Review against the deployed catalog before applying.
-- Preserves public reads of approved product variants and service-role administration.
-- The live catalog confirms valid unique indexes sellers_user_id_key and
-- vendors_user_id_key (also vendors_user_id_uidx) already enforce user_id uniqueness.
-- This migration preserves those indexes and does not create or drop user_id indexes.
begin;
alter table public.product_variants enable row level security;
revoke insert, update, delete, truncate, references, trigger
  on table public.product_variants from public, anon, authenticated;
revoke usage, select, update on sequence public.product_variants_id_seq from public, anon, authenticated;
grant select on table public.product_variants to anon, authenticated;

drop policy if exists product_variants_public_approved_read on public.product_variants;
create policy product_variants_public_approved_read
  on public.product_variants for select to anon, authenticated
  using (is_active and exists (
    select 1 from public.products p
    where p.id = product_variants.product_id
      and p.approval_status = 'approved'
  ));
drop policy if exists product_variants_approved_read_guard on public.product_variants;
create policy product_variants_approved_read_guard
  on public.product_variants as restrictive for select to anon, authenticated
  using (is_active and exists (
    select 1 from public.products p
    where p.id = product_variants.product_id
      and p.approval_status = 'approved'
  ));

-- Fixed-window counters are only callable by server-side service-role clients.
create table if not exists public.api_rate_limits (
  rate_key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);
create index if not exists api_rate_limits_updated_at_idx
  on public.api_rate_limits(updated_at);
alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from public, anon, authenticated;
grant all on public.api_rate_limits to service_role;

create or replace function public.consume_api_rate_limit(
  p_key text, p_limit integer, p_window_seconds integer
) returns table(allowed boolean, retry_after_seconds integer)
language plpgsql security definer set search_path = '' as $$
declare
  current_count integer;
  current_start timestamptz;
  v_now timestamptz := clock_timestamp();
begin
  if p_key is null or length(p_key) <> 64 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;
  if random() < 0.01 then
    delete from public.api_rate_limits where updated_at < v_now - interval '2 days';
  end if;
  insert into public.api_rate_limits as limits(rate_key, window_started_at, request_count, updated_at)
  values (p_key, v_now, 1, v_now)
  on conflict (rate_key) do update set
    window_started_at = case
      when limits.window_started_at <= v_now - make_interval(secs => p_window_seconds)
        then v_now else limits.window_started_at end,
    request_count = case
      when limits.window_started_at <= v_now - make_interval(secs => p_window_seconds)
        then 1 else limits.request_count + 1 end,
    updated_at = v_now
  returning request_count, window_started_at into current_count, current_start;
  return query select
    current_count <= p_limit,
    greatest(1, ceil(extract(epoch from (current_start + make_interval(secs => p_window_seconds) - v_now)))::integer);
end;
$$;
revoke all on function public.consume_api_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_rate_limit(text, integer, integer) to service_role;

-- Restrictive write guards also constrain any legacy permissive Storage policies.
-- Keep this bucket public for existing product-image URLs, while enforcing upload
-- size and MIME limits server-side. Do not change the bucket's public setting here.
do $$
begin
  update storage.buckets
  set file_size_limit = 52428800,
      allowed_mime_types = array[
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'video/mp4', 'video/webm', 'video/quicktime'
      ]::text[]
  where id = 'product-images';

  if not found then
    raise exception 'Required Storage bucket product-images is missing';
  end if;
end;
$$;

drop policy if exists approved_seller_product_image_insert on storage.objects;
create policy approved_seller_product_image_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'product-images' and (
      lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com'
      or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active'))
    )
  );
drop policy if exists approved_seller_product_image_update on storage.objects;
create policy approved_seller_product_image_update on storage.objects
  for update to authenticated using (
    bucket_id = 'product-images' and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active')))
  ) with check (
    bucket_id = 'product-images' and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active')))
  );
drop policy if exists approved_seller_product_image_delete on storage.objects;
create policy approved_seller_product_image_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'product-images' and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active')))
  );
drop policy if exists seller_product_image_insert_guard on storage.objects;
create policy seller_product_image_insert_guard on storage.objects as restrictive
  for insert to authenticated with check (
    bucket_id <> 'product-images' or (bucket_id = 'product-images'
    and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (
      select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id
      where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active'
    ))))
  );
drop policy if exists seller_product_image_update_guard on storage.objects;
create policy seller_product_image_update_guard on storage.objects as restrictive
  for update to authenticated using (
    bucket_id <> 'product-images' or (bucket_id = 'product-images' and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active'))))
  ) with check (
    bucket_id <> 'product-images' or (bucket_id = 'product-images' and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active'))))
  );
drop policy if exists seller_product_image_delete_guard on storage.objects;
create policy seller_product_image_delete_guard on storage.objects as restrictive
  for delete to authenticated using (
    bucket_id <> 'product-images' or (bucket_id = 'product-images' and (lower(coalesce(auth.jwt() ->> 'email', '')) = 'officialgamoraonline@gmail.com' or ((storage.foldername(name))[1] = auth.uid()::text and exists (select 1 from public.sellers s join public.vendors v on v.user_id = s.user_id where s.user_id = auth.uid() and s.status = 'approved' and v.status = 'active'))))
  );
drop policy if exists anonymous_product_image_write_guard on storage.objects;
create policy anonymous_product_image_write_guard on storage.objects as restrictive
  for insert to anon with check (bucket_id <> 'product-images');
drop policy if exists anonymous_product_image_update_guard on storage.objects;
create policy anonymous_product_image_update_guard on storage.objects as restrictive
  for update to anon using (bucket_id <> 'product-images') with check (bucket_id <> 'product-images');
drop policy if exists anonymous_product_image_delete_guard on storage.objects;
create policy anonymous_product_image_delete_guard on storage.objects as restrictive
  for delete to anon using (bucket_id <> 'product-images');

-- Normalization and uniqueness are conditional on a clean live data preflight.
create or replace function public.normalize_tz_phone(input text)
returns text language sql immutable parallel safe as $$
  with raw as (select regexp_replace(coalesce(input, ''), '[^0-9]', '', 'g') as digits)
  select case
    when digits ~ '^0[0-9]{9}$' then '+255' || substring(digits from 2)
    when digits ~ '^255[0-9]{9}$' then '+' || digits
    else null
  end from raw;
$$;

-- Keep the duplicate checks as a preflight guard (including repeated NULL user IDs).
-- The deployed unique indexes already prevent duplicate non-NULL seller/vendor user IDs.
do $$
begin
  if exists (select 1 from public.sellers group by lower(regexp_replace(btrim(shop_name), '\s+', ' ', 'g')) having count(*) > 1) then raise exception 'Seller store-name duplicates must be reconciled before this migration'; end if;
  if exists (select 1 from public.sellers where public.normalize_tz_phone(phone) is not null group by public.normalize_tz_phone(phone) having count(*) > 1) then raise exception 'Seller phone duplicates must be reconciled before this migration'; end if;
  if exists (select 1 from public.sellers where nullif(btrim(email), '') is not null group by lower(btrim(email)) having count(*) > 1) then raise exception 'Seller email duplicates must be reconciled before this migration'; end if;
  if exists (select 1 from public.sellers group by user_id having count(*) > 1) then raise exception 'Duplicate seller user_id records must be reconciled before this migration'; end if;
  if exists (select 1 from public.vendors group by user_id having count(*) > 1) then raise exception 'Duplicate vendor user_id records must be reconciled before this migration'; end if;
end;
$$;

alter table public.sellers add column if not exists business_contact_email text;
do $$
begin
  if exists (select 1 from public.sellers where nullif(btrim(business_contact_email), '') is not null group by lower(btrim(business_contact_email)) having count(*) > 1) then raise exception 'Seller business-contact email duplicates must be reconciled before this migration'; end if;
end;
$$;
-- User-ID uniqueness is already enforced by the verified deployed indexes named
-- above. Keep all existing user_id indexes (including redundant non-unique ones).
create unique index if not exists sellers_email_normalized_security_uq on public.sellers(lower(btrim(email))) where nullif(btrim(email), '') is not null;
create unique index if not exists sellers_store_name_normalized_security_uq on public.sellers(lower(regexp_replace(btrim(shop_name), '\s+', ' ', 'g'))) where nullif(btrim(shop_name), '') is not null;
create unique index if not exists sellers_phone_tz_normalized_security_uq on public.sellers(public.normalize_tz_phone(phone)) where public.normalize_tz_phone(phone) is not null;
create unique index if not exists sellers_business_email_normalized_security_uq on public.sellers(lower(btrim(business_contact_email))) where nullif(btrim(business_contact_email), '') is not null;

-- The application invokes consume_api_rate_limit through Supabase RPC. Refresh
-- PostgREST's schema cache so the new function is callable after this migration.
notify pgrst, 'reload schema';

commit;
