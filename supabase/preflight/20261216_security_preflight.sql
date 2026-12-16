-- GAMORA ONLINE security hardening migration preflight (READ ONLY).
-- This script recognizes both the pre-migration baseline and a completed
-- migration. EXPECTED/PENDING MIGRATION means the migration is intended to
-- change that finding; it is not a blocker by itself.
-- Run this file by itself. It returns one consolidated result set and does not
-- apply the migration or change database schema, data, grants, RLS, or policies.
-- Optional-table data checks use query_to_xml() only to run guarded SELECT text;
-- the final query converts those scalar read results into rows.

WITH
expected_columns(schema_name, table_name, column_name, expected_types, migration_step) AS (
  VALUES
    ('public','product_variants','id','any','variant identity / sequence'),
    ('public','product_variants','product_id','any','approved-product variant policy'),
    ('public','product_variants','is_active','boolean','public variant-read policies'),
    ('public','products','id','any','variant-to-product policy relationship'),
    ('public','products','approval_status','text or character varying','approved-product read condition'),
    ('public','sellers','id','any','duplicate reporting'),
    ('public','sellers','user_id','any','seller ownership and unique index'),
    ('public','sellers','status','text or character varying','seller Storage authorization'),
    ('public','sellers','shop_name','text or character varying','normalized unique store name'),
    ('public','sellers','email','text or character varying','normalized unique seller email'),
    ('public','sellers','phone','text or character varying','Tanzania phone normalization'),
    ('public','sellers','business_contact_email','text or character varying','new normalized contact-email index'),
    ('public','vendors','id','any','duplicate reporting'),
    ('public','vendors','user_id','any','vendor ownership and unique index'),
    ('public','vendors','status','text or character varying','vendor Storage authorization'),
    ('public','vendors','business_name','text or character varying','seller/vendor consistency'),
    ('public','vendors','email','text or character varying','registration contact field'),
    ('public','api_rate_limits','rate_key','text','rate-limit primary key'),
    ('public','api_rate_limits','window_started_at','timestamp with time zone','rate-limit window'),
    ('public','api_rate_limits','request_count','integer','rate-limit counter'),
    ('public','api_rate_limits','updated_at','timestamp with time zone','stale-counter cleanup and index'),
    ('storage','objects','bucket_id','text','product-images policy scope'),
    ('storage','objects','name','text','Storage owner-folder policy'),
    ('storage','buckets','id','text','product-images bucket lookup'),
    ('storage','buckets','name','text','bucket display name'),
    ('storage','buckets','public','boolean','public product-image URL compatibility'),
    ('storage','buckets','file_size_limit','bigint','existing upload size setting'),
    ('storage','buckets','allowed_mime_types','ARRAY','existing upload MIME setting')
),
migration_state AS (
  -- The migration's RPC or named guard policies identify a migrated project.
  -- A pre-existing rate-limit table or same-named index alone does not.
  SELECT to_regprocedure('public.consume_api_rate_limit(text,integer,integer)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='product_variants' AND policyname IN ('product_variants_public_approved_read','product_variants_approved_read_guard'))
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname IN (
       'approved_seller_product_image_insert','approved_seller_product_image_update','approved_seller_product_image_delete',
       'seller_product_image_insert_guard','seller_product_image_update_guard','seller_product_image_delete_guard',
       'anonymous_product_image_write_guard','anonymous_product_image_update_guard','anonymous_product_image_delete_guard')) AS applied
),
column_facts AS (
  SELECT e.*, c.data_type, c.udt_name, c.is_nullable,
         CASE
           WHEN c.column_name IS NULL AND (
             (e.schema_name='public' AND e.table_name='api_rate_limits' AND to_regclass('public.api_rate_limits') IS NULL) OR
             (e.schema_name='public' AND e.table_name='sellers' AND e.column_name='business_contact_email')
           ) THEN true
           WHEN c.column_name IS NULL THEN false
           WHEN e.expected_types = 'any' THEN true
           WHEN e.expected_types = 'ARRAY' THEN c.data_type = 'ARRAY'
           WHEN e.expected_types = 'text or character varying' THEN c.data_type IN ('text','character varying','character')
           ELSE c.data_type = e.expected_types
         END AS type_ok
  FROM expected_columns e
  LEFT JOIN information_schema.columns c
    ON c.table_schema = e.schema_name
   AND c.table_name = e.table_name
   AND c.column_name = e.column_name
),
column_check AS (
  SELECT
    CASE
      WHEN bool_or(data_type IS NULL AND NOT (
        (schema_name='public' AND table_name='api_rate_limits' AND to_regclass('public.api_rate_limits') IS NULL) OR
        (schema_name='public' AND table_name='sellers' AND column_name='business_contact_email')
      )) THEN 'FAIL'
      WHEN bool_or(NOT type_ok) THEN 'FAIL'
      WHEN to_regclass('public.api_rate_limits') IS NULL OR NOT EXISTS (
        SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sellers' AND column_name='business_contact_email'
      ) THEN CASE WHEN (SELECT applied FROM migration_state) THEN 'FAIL' ELSE 'EXPECTED/PENDING MIGRATION' END
      ELSE 'PASS'
    END AS status,
    string_agg(format('%I.%I.%I=%s (expected %s)', schema_name, table_name, column_name,
                      coalesce(data_type, 'MISSING'), expected_types), '; ' ORDER BY schema_name,table_name,column_name) AS details
  FROM column_facts
),
variant_relation AS (
  SELECT c.oid, c.relrowsecurity, c.relkind
  FROM (SELECT to_regclass('public.product_variants') AS oid) r
  LEFT JOIN pg_class c ON c.oid = r.oid
),
variant_policy AS (
  SELECT count(*) AS policy_count,
         string_agg(format('%s [%s, %s, roles=%s, using=%s, check=%s]', policyname, cmd, permissive, roles::text,
                           coalesce(qual,'-'),coalesce(with_check,'-')), '; ' ORDER BY policyname) AS policies
  FROM pg_policies WHERE schemaname='public' AND tablename='product_variants'
),
variant_user_grants AS (
  SELECT count(*) FILTER (WHERE privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')) AS unsafe_grants,
         count(*) FILTER (WHERE privilege_type='SELECT' AND grantee IN ('anon','authenticated')) AS select_grants,
         string_agg(format('%s:%s', grantee, privilege_type), ', ' ORDER BY grantee,privilege_type) AS grants
  FROM information_schema.role_table_grants
  WHERE table_schema='public' AND table_name='product_variants'
    AND grantee IN ('PUBLIC','anon','authenticated')
),
variant_seq_grants AS (
  SELECT (to_regclass('public.product_variants_id_seq') IS NOT NULL) AS sequence_exists,
         count(*) FILTER (WHERE coalesce(r.rolname,'PUBLIC') IN ('PUBLIC','anon','authenticated')) AS seq_grants,
         string_agg(format('%s:%s', coalesce(r.rolname,'PUBLIC'), a.privilege_type), ', '
                    ORDER BY coalesce(r.rolname,'PUBLIC'),a.privilege_type) FILTER
           (WHERE coalesce(r.rolname,'PUBLIC') IN ('PUBLIC','anon','authenticated')) AS grants
  FROM pg_class c
  CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('S',c.relowner))) a
  LEFT JOIN pg_roles r ON r.oid=a.grantee
  WHERE c.oid=to_regclass('public.product_variants_id_seq')
),
storage_rel AS (
  SELECT c.oid, c.relrowsecurity
  FROM (SELECT to_regclass('storage.objects') AS oid) r
  LEFT JOIN pg_class c ON c.oid=r.oid
),
storage_policies AS (
  SELECT count(*) AS policy_count,
         string_agg(format('%s [%s, %s, roles=%s, using=%s, check=%s]', policyname, cmd, permissive, roles::text,
                           coalesce(qual,'-'),coalesce(with_check,'-')), '; ' ORDER BY policyname) AS policies
  FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
),
storage_grants AS (
  SELECT count(*) FILTER (WHERE grantee='authenticated' AND privilege_type IN ('INSERT','UPDATE','DELETE')) AS seller_write_grants,
         string_agg(format('%s:%s',grantee,privilege_type),', ' ORDER BY grantee,privilege_type) AS grants
  FROM information_schema.role_table_grants
  WHERE table_schema='storage' AND table_name='objects'
    AND grantee IN ('PUBLIC','anon','authenticated','service_role')
),
storage_bucket_shape AS (
  SELECT count(*) FILTER (WHERE column_name IN ('id','name','public','file_size_limit','allowed_mime_types')) AS found_columns,
         count(*) FILTER (WHERE (column_name IN ('id','name') AND data_type='text')
                       OR (column_name='public' AND data_type='boolean')
                       OR (column_name='file_size_limit' AND data_type='bigint')
                       OR (column_name='allowed_mime_types' AND data_type='ARRAY')) AS expected_types
  FROM information_schema.columns WHERE table_schema='storage' AND table_name='buckets'
),
storage_bucket_read AS (
  SELECT query_to_xml(
    CASE
      WHEN to_regclass('storage.buckets') IS NOT NULL
       AND (SELECT found_columns=5 AND expected_types=5 FROM storage_bucket_shape)
      THEN $$SELECT concat(
            CASE WHEN count(*)=0 THEN 'MISSING' WHEN bool_or(public) THEN 'PUBLIC' ELSE 'PRIVATE' END,
            '|size_ok=',coalesce(bool_and(file_size_limit=52428800)::text,'false'),
            '|size_limit=',coalesce(max(file_size_limit)::text,'NULL'),
            '|mime_ok=',coalesce(bool_and(
              allowed_mime_types @> ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']::text[]
              AND ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']::text[] @> allowed_mime_types
              AND cardinality(allowed_mime_types)=7
            )::text,'false'),
            '|mime_types=',coalesce((SELECT array_to_string(allowed_mime_types,',') FROM storage.buckets WHERE id='product-images'),'NULL')
          ) AS value
            FROM storage.buckets WHERE id='product-images'$$
      ELSE $$SELECT 'UNAVAILABLE' AS value$$
    END, false, false, '') AS doc
),
seller_shape AS (
  SELECT count(*) FILTER (WHERE column_name IN ('id','user_id','email','phone','shop_name')) AS found_columns,
         count(*) FILTER (WHERE column_name IN ('email','phone','shop_name') AND data_type IN ('text','character varying','character')) AS text_columns
  FROM information_schema.columns WHERE table_schema='public' AND table_name='sellers'
),
vendor_shape AS (
  SELECT count(*) FILTER (WHERE column_name IN ('id','user_id')) AS found_columns
  FROM information_schema.columns WHERE table_schema='public' AND table_name='vendors'
),
seller_user_duplicates AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.sellers') IS NOT NULL AND (SELECT found_columns=5 AND text_columns=3 FROM seller_shape)
      THEN $$SELECT count(*)::text AS value FROM (SELECT user_id FROM public.sellers GROUP BY user_id HAVING count(*)>1) d$$
      ELSE $$SELECT '-1' AS value$$ END, false, false, '') AS doc
),
seller_email_duplicates AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.sellers') IS NOT NULL AND (SELECT found_columns=5 AND text_columns=3 FROM seller_shape)
      THEN $$SELECT count(*)::text AS value FROM (SELECT lower(btrim(email)) FROM public.sellers WHERE nullif(btrim(email),'') IS NOT NULL GROUP BY lower(btrim(email)) HAVING count(*)>1) d$$
      ELSE $$SELECT '-1' AS value$$ END, false, false, '') AS doc
),
seller_phone_duplicates AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.sellers') IS NOT NULL AND (SELECT found_columns=5 AND text_columns=3 FROM seller_shape)
      THEN $$SELECT count(*)::text AS value FROM (
        SELECT normalized_phone FROM (
          SELECT CASE WHEN digits ~ '^0[0-9]{9}$' THEN '+255'||substring(digits from 2)
                      WHEN digits ~ '^255[0-9]{9}$' THEN '+'||digits ELSE NULL END AS normalized_phone
          FROM (SELECT regexp_replace(coalesce(phone,''),'[^0-9]','','g') AS digits FROM public.sellers) raw_phone
        ) normalized WHERE normalized_phone IS NOT NULL GROUP BY normalized_phone HAVING count(*)>1
      ) d$$
      ELSE $$SELECT '-1' AS value$$ END, false, false, '') AS doc
),
seller_shop_duplicates AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.sellers') IS NOT NULL AND (SELECT found_columns=5 AND text_columns=3 FROM seller_shape)
      THEN $$SELECT count(*)::text AS value FROM (
        SELECT lower(regexp_replace(btrim(shop_name),'\s+',' ','g'))
        FROM public.sellers WHERE nullif(btrim(shop_name),'') IS NOT NULL
        GROUP BY lower(regexp_replace(btrim(shop_name),'\s+',' ','g')) HAVING count(*)>1
      ) d$$
      ELSE $$SELECT '-1' AS value$$ END, false, false, '') AS doc
),
seller_business_email_shape AS (
  SELECT count(*) FILTER (WHERE column_name IN ('id','business_contact_email')) AS found_columns,
         count(*) FILTER (WHERE column_name='business_contact_email' AND data_type IN ('text','character varying','character')) AS text_columns
  FROM information_schema.columns WHERE table_schema='public' AND table_name='sellers'
),
seller_business_email_duplicates AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.sellers') IS NOT NULL AND (SELECT found_columns=2 AND text_columns=1 FROM seller_business_email_shape)
      THEN $$SELECT count(*)::text AS value FROM (
        SELECT lower(btrim(business_contact_email)) FROM public.sellers
        WHERE nullif(btrim(business_contact_email),'') IS NOT NULL
        GROUP BY lower(btrim(business_contact_email)) HAVING count(*)>1
      ) d$$
      ELSE CASE
        WHEN to_regclass('public.sellers') IS NULL THEN $$SELECT '-3' AS value$$
        WHEN (SELECT found_columns=2 FROM seller_business_email_shape) THEN $$SELECT '-2' AS value$$
        ELSE $$SELECT '-1' AS value$$
      END
    END, false, false, '') AS doc
),
vendor_user_duplicates AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.vendors') IS NOT NULL AND (SELECT found_columns=2 FROM vendor_shape)
      THEN $$SELECT count(*)::text AS value FROM (SELECT user_id FROM public.vendors GROUP BY user_id HAVING count(*)>1) d$$
      ELSE $$SELECT '-1' AS value$$ END, false, false, '') AS doc
),
relationship_shape AS (
  SELECT
    (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='sellers' AND column_name IN ('id','user_id','shop_name','status')) AS seller_columns,
    (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='vendors' AND column_name IN ('id','user_id','business_name','status')) AS vendor_columns,
    (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='sellers' AND column_name='shop_name' AND data_type IN ('text','character varying','character')) AS seller_name_type,
    (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='vendors' AND column_name='business_name' AND data_type IN ('text','character varying','character')) AS vendor_name_type
),
relationship_check AS (
  SELECT query_to_xml(
    CASE WHEN to_regclass('public.sellers') IS NOT NULL AND to_regclass('public.vendors') IS NOT NULL
              AND (SELECT seller_columns=4 AND vendor_columns=4 AND seller_name_type=1 AND vendor_name_type=1 FROM relationship_shape)
      THEN $$SELECT concat_ws(',',
        count(*) FILTER (WHERE s.id IS NULL),
        count(*) FILTER (WHERE v.id IS NULL),
        count(*) FILTER (WHERE s.id IS NOT NULL AND v.id IS NOT NULL AND lower(btrim(s.shop_name)) IS DISTINCT FROM lower(btrim(v.business_name))),
        count(*) FILTER (WHERE s.id IS NOT NULL AND v.id IS NOT NULL AND NOT (
          (lower(s.status::text)='pending' AND lower(v.status::text)='pending') OR
          (lower(s.status::text)='approved' AND lower(v.status::text)='active') OR
          (lower(s.status::text)='rejected' AND lower(v.status::text)='rejected') OR
          (lower(s.status::text)='suspended' AND lower(v.status::text)='suspended')))) AS value
        FROM public.sellers s FULL OUTER JOIN public.vendors v ON v.user_id=s.user_id$$
      ELSE $$SELECT 'UNAVAILABLE' AS value$$ END, false, false, '') AS doc
),
rate_limit_columns AS (
  SELECT count(*) FILTER (WHERE column_name IN ('rate_key','window_started_at','request_count','updated_at')) AS found_columns
  FROM information_schema.columns WHERE table_schema='public' AND table_name='api_rate_limits'
),
rate_limit_functions AS (
  SELECT to_regprocedure('public.consume_api_rate_limit(text,integer,integer)') AS consume_fn,
         to_regprocedure('public.normalize_tz_phone(text)') AS phone_fn
),
policy_functions AS (
  SELECT to_regprocedure('storage.foldername(text)') AS foldername_fn,
         to_regprocedure('auth.uid()') AS uid_fn,
         to_regprocedure('auth.jwt()') AS jwt_fn
),
index_conflicts AS (
  SELECT count(*) AS candidate_count,
         string_agg(i.indexname || ': ' || i.indexdef, '; ' ORDER BY i.indexname) AS names
  FROM pg_indexes i
  WHERE i.schemaname='public'
    AND i.indexname NOT IN (
      'sellers_user_id_idx','sellers_user_id_key','idx_vendors_user_id',
      'vendors_user_id_key','vendors_user_id_uidx'
    )
    AND (
    (i.indexname='api_rate_limits_updated_at_idx' AND NOT (
      i.indexdef ILIKE '%(updated_at)%' AND i.indexdef NOT ILIKE 'CREATE UNIQUE%'
    ))
    OR (i.indexname='sellers_email_normalized_security_uq' AND NOT (
      i.indexdef ILIKE 'CREATE UNIQUE%' AND i.indexdef ILIKE '%lower(btrim(email))%'
    ))
    OR (i.indexname='sellers_store_name_normalized_security_uq' AND NOT (
      i.indexdef ILIKE 'CREATE UNIQUE%' AND i.indexdef ILIKE '%lower(regexp_replace(btrim(shop_name)%'
    ))
    OR (i.indexname='sellers_phone_tz_normalized_security_uq' AND NOT (
      i.indexdef ILIKE 'CREATE UNIQUE%' AND i.indexdef ILIKE '%normalize_tz_phone(phone)%'
    ))
    OR (i.indexname='sellers_business_email_normalized_security_uq' AND NOT (
      i.indexdef ILIKE 'CREATE UNIQUE%' AND i.indexdef ILIKE '%lower(btrim(business_contact_email))%'
    ))
    OR (i.tablename='sellers' AND i.indexname NOT IN (
      'sellers_email_normalized_security_uq','sellers_store_name_normalized_security_uq',
      'sellers_phone_tz_normalized_security_uq','sellers_business_email_normalized_security_uq'
    ) AND (
      i.indexdef ILIKE '%email%' OR i.indexdef ILIKE '%phone%' OR
      i.indexdef ILIKE '%shop_name%' OR i.indexdef ILIKE '%business_contact_email%'
    ))
    OR (i.tablename='api_rate_limits' AND i.indexname<>'api_rate_limits_updated_at_idx' AND i.indexdef ILIKE '%updated_at%')
  )
),
security_policy_check AS (
  SELECT count(*)=11 AS all_present,
         count(*) FILTER (WHERE permissive='RESTRICTIVE')=7 AS restrictive_guards_present,
         string_agg(format('%I.%I:%s[%s]',schemaname,tablename,policyname,permissive), '; ' ORDER BY schemaname,tablename,policyname) AS found_policies
  FROM pg_policies
  WHERE (schemaname='public' AND tablename='product_variants' AND policyname IN ('product_variants_public_approved_read','product_variants_approved_read_guard'))
     OR (schemaname='storage' AND tablename='objects' AND policyname IN (
       'approved_seller_product_image_insert','approved_seller_product_image_update','approved_seller_product_image_delete',
       'seller_product_image_insert_guard','seller_product_image_update_guard','seller_product_image_delete_guard',
       'anonymous_product_image_write_guard','anonymous_product_image_update_guard','anonymous_product_image_delete_guard'))
),
rate_limit_security AS (
  SELECT coalesce((SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.api_rate_limits')),false) AS rls_enabled,
         NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants
                     WHERE table_schema='public' AND table_name='api_rate_limits' AND grantee IN ('PUBLIC','anon','authenticated')) AS no_client_table_grants,
         CASE WHEN to_regclass('public.api_rate_limits') IS NOT NULL
              THEN has_table_privilege('service_role','public.api_rate_limits','SELECT')
               AND has_table_privilege('service_role','public.api_rate_limits','INSERT')
               AND has_table_privilege('service_role','public.api_rate_limits','UPDATE')
               AND has_table_privilege('service_role','public.api_rate_limits','DELETE') ELSE false END AS service_role_access,
         CASE WHEN to_regprocedure('public.consume_api_rate_limit(text,integer,integer)') IS NOT NULL
              THEN has_function_privilege('anon','public.consume_api_rate_limit(text,integer,integer)','EXECUTE') ELSE false END AS anon_execute,
         CASE WHEN to_regprocedure('public.consume_api_rate_limit(text,integer,integer)') IS NOT NULL
              THEN has_function_privilege('authenticated','public.consume_api_rate_limit(text,integer,integer)','EXECUTE') ELSE false END AS authenticated_execute,
         CASE WHEN to_regprocedure('public.consume_api_rate_limit(text,integer,integer)') IS NOT NULL
              THEN has_function_privilege('service_role','public.consume_api_rate_limit(text,integer,integer)','EXECUTE') ELSE false END AS service_execute
         ,coalesce((SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure('public.consume_api_rate_limit(text,integer,integer)')),false) AS security_definer
         ,coalesce((SELECT proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid=to_regprocedure('public.consume_api_rate_limit(text,integer,integer)')),false) AS empty_search_path
),
security_indexes AS (
  SELECT count(*)=5 AND count(*) FILTER (WHERE
           (indexname='api_rate_limits_updated_at_idx' AND indexdef ILIKE '%(updated_at)%' AND indexdef NOT ILIKE 'CREATE UNIQUE%') OR
           (indexname='sellers_email_normalized_security_uq' AND indexdef ILIKE 'CREATE UNIQUE%' AND indexdef ILIKE '%lower(btrim(email))%') OR
           (indexname='sellers_store_name_normalized_security_uq' AND indexdef ILIKE 'CREATE UNIQUE%' AND indexdef ILIKE '%lower(regexp_replace(btrim(shop_name)%') OR
           (indexname='sellers_phone_tz_normalized_security_uq' AND indexdef ILIKE 'CREATE UNIQUE%' AND indexdef ILIKE '%normalize_tz_phone(phone)%') OR
           (indexname='sellers_business_email_normalized_security_uq' AND indexdef ILIKE 'CREATE UNIQUE%' AND indexdef ILIKE '%lower(btrim(business_contact_email))%')
         )=5 AS all_present,
         string_agg(indexname || ': ' || indexdef, '; ' ORDER BY indexname) AS definitions
  FROM pg_indexes
  WHERE schemaname='public' AND indexname IN (
    'api_rate_limits_updated_at_idx','sellers_email_normalized_security_uq',
    'sellers_store_name_normalized_security_uq','sellers_phone_tz_normalized_security_uq',
    'sellers_business_email_normalized_security_uq')
),
checks(check_name,status,details,recommended_action) AS (
  SELECT 'Required columns and data types', status, details,
         'Resolve missing columns and verify reported types against the migration before applying it.'
  FROM column_check

  UNION ALL
  SELECT 'Migration security policies',
         CASE WHEN all_present AND restrictive_guards_present THEN 'PASS'
              WHEN (SELECT applied FROM migration_state) THEN 'FAIL'
              ELSE 'EXPECTED/PENDING MIGRATION' END,
         format('migration policies found=%s/11; restrictive guards=%s/7; policies=%s',
                (SELECT count(*) FROM pg_policies WHERE
                  (schemaname='public' AND tablename='product_variants' AND policyname IN ('product_variants_public_approved_read','product_variants_approved_read_guard')) OR
                  (schemaname='storage' AND tablename='objects' AND policyname IN (
                    'approved_seller_product_image_insert','approved_seller_product_image_update','approved_seller_product_image_delete',
                    'seller_product_image_insert_guard','seller_product_image_update_guard','seller_product_image_delete_guard',
                    'anonymous_product_image_write_guard','anonymous_product_image_update_guard','anonymous_product_image_delete_guard'))),
                (SELECT count(*) FROM pg_policies WHERE permissive='RESTRICTIVE' AND (
                  (schemaname='public' AND tablename='product_variants' AND policyname='product_variants_approved_read_guard') OR
                  (schemaname='storage' AND tablename='objects' AND policyname IN (
                    'seller_product_image_insert_guard','seller_product_image_update_guard','seller_product_image_delete_guard',
                    'anonymous_product_image_write_guard','anonymous_product_image_update_guard','anonymous_product_image_delete_guard')))),
                coalesce(found_policies,'none')),
         'Before migration, inspect all existing permissive and restrictive policies. After migration, require all 11 named policies and all 7 restrictive guards.'
  FROM security_policy_check

  UNION ALL
  SELECT 'product_variants RLS',
         CASE WHEN oid IS NULL THEN 'FAIL' WHEN relrowsecurity THEN 'PASS'
              WHEN (SELECT applied FROM migration_state) THEN 'FAIL' ELSE 'EXPECTED/PENDING MIGRATION' END,
         CASE WHEN oid IS NULL THEN 'public.product_variants is missing'
              WHEN relrowsecurity THEN 'RLS is enabled'
              ELSE 'RLS is currently disabled; migration enables it' END,
         'Confirm the relation exists; migration enables RLS. Check resulting policies before rollout.'
  FROM variant_relation

  UNION ALL
  SELECT 'product_variants policies',
         CASE WHEN oid IS NULL THEN 'FAIL' WHEN policy_count=0 THEN 'WARNING' ELSE 'WARNING' END,
         CASE WHEN oid IS NULL THEN 'Relation missing'
              WHEN policy_count=0 THEN 'No existing policies found'
              ELSE format('%s existing policies: %s',policy_count,coalesce(policies,'')) END,
         'Review all existing policies because permissive policies combine with OR; verify public approved-product reads after migration.'
  FROM variant_relation CROSS JOIN variant_policy

  UNION ALL
  SELECT 'product_variants table grants',
         CASE WHEN (SELECT oid FROM variant_relation) IS NULL THEN 'FAIL'
              WHEN unsafe_grants=0 AND select_grants=2 THEN 'PASS'
              WHEN (SELECT applied FROM migration_state) THEN 'FAIL'
              ELSE 'EXPECTED/PENDING MIGRATION' END,
         format('client SELECT grants=%s/2; client DML/elevated grants=%s; grants=%s',select_grants,unsafe_grants,coalesce(grants,'none')),
         'Migration revokes client write privileges; confirm no required workflow depends on direct variant writes.'
  FROM variant_user_grants

  UNION ALL
  SELECT 'product_variants sequence grants',
         CASE WHEN (SELECT oid FROM variant_relation) IS NULL OR NOT sequence_exists THEN 'FAIL'
              WHEN seq_grants=0 THEN 'PASS'
              WHEN (SELECT applied FROM migration_state) THEN 'FAIL'
              ELSE 'EXPECTED/PENDING MIGRATION' END,
         CASE WHEN NOT sequence_exists THEN 'Expected public.product_variants_id_seq sequence is missing'
              WHEN seq_grants=0 THEN 'No sequence grants found for PUBLIC/anon/authenticated'
              ELSE format('Existing sequence grants: %s',grants) END,
         'Confirm the sequence name and ensure client writes are not required; migration revokes sequence privileges.'
  FROM variant_seq_grants

  UNION ALL
  SELECT 'product-images bucket settings',
         CASE WHEN split_part((xpath('/table/row/value/text()',doc))[1]::text,'|',1)='PUBLIC'
                   AND position('|size_ok=true|' in (xpath('/table/row/value/text()',doc))[1]::text)>0
                   AND position('|mime_ok=true|' in (xpath('/table/row/value/text()',doc))[1]::text)>0 THEN 'PASS'
              WHEN split_part((xpath('/table/row/value/text()',doc))[1]::text,'|',1)='PUBLIC'
                   AND NOT (SELECT applied FROM migration_state) THEN 'EXPECTED/PENDING MIGRATION'
              WHEN split_part((xpath('/table/row/value/text()',doc))[1]::text,'|',1) IN ('PUBLIC','PRIVATE') THEN 'FAIL'
              ELSE 'FAIL' END,
         CASE split_part((xpath('/table/row/value/text()',doc))[1]::text,'|',1)
           WHEN 'PUBLIC' THEN 'Bucket is public; ' || substr((xpath('/table/row/value/text()',doc))[1]::text, position('|' in (xpath('/table/row/value/text()',doc))[1]::text)+1)
           WHEN 'PRIVATE' THEN 'Bucket is private, so public image URLs may not work; ' || substr((xpath('/table/row/value/text()',doc))[1]::text, position('|' in (xpath('/table/row/value/text()',doc))[1]::text)+1)
           WHEN 'MISSING' THEN 'product-images bucket is missing'
           ELSE 'Storage bucket relation or required settings columns are unavailable' END,
         'Require public=true, file_size_limit=52428800, and exactly the migration MIME allowlist; preserve public while correcting settings.'
  FROM storage_bucket_read

  UNION ALL
  SELECT 'Storage product-images policies',
         CASE WHEN (SELECT oid FROM storage_rel) IS NULL THEN 'FAIL'
              WHEN policy_count=0 THEN 'WARNING' ELSE 'WARNING' END,
         CASE WHEN (SELECT oid FROM storage_rel) IS NULL THEN 'storage.objects is missing'
              WHEN policy_count=0 THEN 'No policies mentioning product-images were found'
              ELSE format('%s matching policies: %s',policy_count,coalesce(policies,'')) END,
         'Review current policies for permissive access and seller/Admin compatibility before applying new restrictive guards.'
  FROM storage_policies

  UNION ALL
  SELECT 'Storage objects grants',
         CASE WHEN (SELECT oid FROM storage_rel) IS NULL THEN 'FAIL'
              WHEN seller_write_grants=3 THEN 'PASS' ELSE 'WARNING' END,
         format('authenticated write privileges found=%s/3; grants=%s',seller_write_grants,coalesce(grants,'none')),
         'Verify authenticated Storage has the INSERT, UPDATE, and DELETE grants required by seller/Admin uploads; RLS still controls row access.'
  FROM storage_grants

  UNION ALL
  SELECT 'Storage objects RLS',
         CASE WHEN oid IS NULL THEN 'FAIL' WHEN relrowsecurity THEN 'PASS' ELSE 'FAIL' END,
         CASE WHEN oid IS NULL THEN 'storage.objects relation missing'
              WHEN relrowsecurity THEN 'RLS is enabled'
              ELSE 'RLS is disabled; Storage policies cannot enforce the migration rules' END,
         'Confirm Supabase Storage is installed and RLS remains enabled on storage.objects.'
  FROM storage_rel

  UNION ALL
  SELECT 'Seller duplicate user IDs',
         CASE WHEN value='-1' THEN 'FAIL' WHEN value='0' THEN 'PASS' ELSE 'FAIL' END,
         CASE WHEN value='-1' THEN 'Seller table or required columns are unavailable'
              ELSE format('%s duplicate user_id groups (must be 0)',value) END,
         'Reconcile duplicate seller rows without deleting or relinking records; the migration unique index will reject duplicates.'
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM seller_user_duplicates) x

  UNION ALL
  SELECT 'Seller duplicate normalized login emails',
         CASE WHEN value='-1' THEN 'FAIL' WHEN value='0' THEN 'PASS' ELSE 'FAIL' END,
         CASE WHEN value='-1' THEN 'Seller table or required columns are unavailable'
              ELSE format('%s duplicate normalized email groups (must be 0)',value) END,
         'Reconcile case/whitespace-equivalent email records before creating the unique normalized email index.'
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM seller_email_duplicates) x

  UNION ALL
  SELECT 'Seller duplicate normalized Tanzania phone numbers',
         CASE WHEN value='-1' THEN 'FAIL' WHEN value='0' THEN 'PASS' ELSE 'FAIL' END,
         CASE WHEN value='-1' THEN 'Seller table or required columns are unavailable'
              ELSE format('%s duplicate normalized phone groups (must be 0)',value) END,
         'Reconcile equivalent local and +255 phone formats before creating the phone unique index.'
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM seller_phone_duplicates) x

  UNION ALL
  SELECT 'Seller duplicate normalized shop names',
         CASE WHEN value='-1' THEN 'FAIL' WHEN value='0' THEN 'PASS' ELSE 'FAIL' END,
         CASE WHEN value='-1' THEN 'Seller table or required columns are unavailable'
              ELSE format('%s duplicate normalized shop-name groups (must be 0)',value) END,
         'Reconcile case/whitespace-equivalent store names before creating the unique normalized shop-name index.'
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM seller_shop_duplicates) x

  UNION ALL
  SELECT 'Seller duplicate business contact emails',
         CASE WHEN value='-1' AND NOT (SELECT applied FROM migration_state) THEN 'EXPECTED/PENDING MIGRATION'
              WHEN value='-1' THEN 'FAIL'
              WHEN value='0' THEN 'PASS'
              WHEN value='-3' THEN 'FAIL'
              WHEN value='-2' THEN 'FAIL' ELSE 'FAIL' END,
         CASE WHEN value='-1' THEN 'Column is absent; migration adds it as nullable, so existing rows have no contact-email collisions yet'
              WHEN value='-3' THEN 'public.sellers is missing'
              WHEN value='-2' THEN 'Column exists with an unsupported type; duplicate check was skipped'
              ELSE format('%s duplicate normalized contact-email groups (must be 0)',value) END,
         CASE WHEN value='-1' THEN 'The nullable column and its unique index are created by the migration; this absence is expected before migration.'
              ELSE 'If the column already exists, reconcile normalized duplicates before creating its unique index.' END
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM seller_business_email_duplicates) x

  UNION ALL
  SELECT 'Vendor duplicate user IDs',
         CASE WHEN value='-1' THEN 'FAIL' WHEN value='0' THEN 'PASS' ELSE 'FAIL' END,
         CASE WHEN value='-1' THEN 'Vendor table or required columns are unavailable'
              ELSE format('%s duplicate vendor user_id groups (must be 0)',value) END,
         'Reconcile duplicate vendor rows before creating the unique vendor user_id index.'
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM vendor_user_duplicates) x

  UNION ALL
  SELECT 'Seller/vendor relationships and statuses',
         CASE WHEN value='UNAVAILABLE' THEN 'FAIL'
              WHEN value='0,0,0,0' THEN 'PASS' ELSE 'WARNING' END,
         CASE WHEN value='UNAVAILABLE' THEN 'Seller/vendor tables or required columns are unavailable'
              ELSE format('Counts: vendor without seller, seller without vendor, business-name mismatch, status-pair mismatch or unknown status = %s',value) END,
         'Manually reconcile unmatched links, business names, and status pairs while preserving user_id relationships and the Admin approval RPC.'
  FROM (SELECT (xpath('/table/row/value/text()',doc))[1]::text AS value FROM relationship_check) x

  UNION ALL
  SELECT 'Rate-limit table and function',
         CASE WHEN to_regclass('public.api_rate_limits') IS NULL AND consume_fn IS NULL AND NOT (SELECT applied FROM migration_state) THEN 'EXPECTED/PENDING MIGRATION'
              WHEN to_regclass('public.api_rate_limits') IS NOT NULL AND (SELECT found_columns=4 FROM rate_limit_columns) AND consume_fn IS NOT NULL THEN 'PASS'
              WHEN to_regclass('public.api_rate_limits') IS NOT NULL AND (SELECT found_columns=4 FROM rate_limit_columns) AND consume_fn IS NULL AND NOT (SELECT applied FROM migration_state) THEN 'EXPECTED/PENDING MIGRATION'
              WHEN (SELECT applied FROM migration_state) THEN 'FAIL'
              ELSE 'FAIL' END,
         format('table=%s; required_columns=%s/4; consume_function=%s; phone_helper=%s',
                coalesce(to_regclass('public.api_rate_limits')::text,'MISSING'),
                (SELECT found_columns FROM rate_limit_columns),
                coalesce(consume_fn::text,'MISSING'), coalesce(phone_fn::text,'MISSING')),
         CASE WHEN consume_fn IS NULL AND NOT (SELECT applied FROM migration_state)
              THEN 'The missing RPC is expected before migration; any present table must still have all four required columns and types.'
              ELSE 'A partial or incomplete rate-limit table/function is incompatible; CREATE TABLE IF NOT EXISTS will not repair missing or mistyped columns.' END
  FROM rate_limit_functions

  UNION ALL
  SELECT 'Rate-limit table/function protections',
         CASE WHEN (SELECT applied FROM migration_state)
                    AND rls_enabled AND no_client_table_grants AND service_role_access
                    AND NOT anon_execute AND NOT authenticated_execute AND service_execute
                    AND security_definer AND empty_search_path THEN 'PASS'
              WHEN NOT (SELECT applied FROM migration_state) THEN 'EXPECTED/PENDING MIGRATION'
              ELSE 'FAIL' END,
         format('RLS=%s; no PUBLIC/anon/authenticated table grants=%s; service_role table access=%s; anon execute=%s; authenticated execute=%s; service_role execute=%s; SECURITY DEFINER=%s; empty search_path=%s',
                rls_enabled,no_client_table_grants,service_role_access,anon_execute,authenticated_execute,service_execute,security_definer,empty_search_path),
         'After migration, require RLS, no client table grants, and RPC execution only for service_role.'
  FROM rate_limit_security

  UNION ALL
  SELECT 'Migration indexes',
         CASE WHEN all_present THEN 'PASS'
              WHEN (SELECT applied FROM migration_state) THEN 'FAIL'
              ELSE 'EXPECTED/PENDING MIGRATION' END,
         format('required migration indexes found=%s/5; definitions=%s',
                (SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname IN (
                  'api_rate_limits_updated_at_idx','sellers_email_normalized_security_uq',
                  'sellers_store_name_normalized_security_uq','sellers_phone_tz_normalized_security_uq',
                  'sellers_business_email_normalized_security_uq')),
                coalesce(definitions,'none')),
         'After migration, verify all five named indexes have the expected unique/normalization definitions; resolve any pre-existing name collision before applying.'
  FROM security_indexes

  UNION ALL
  SELECT 'Migration policy helper functions',
         CASE WHEN foldername_fn IS NOT NULL AND uid_fn IS NOT NULL AND jwt_fn IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
         format('storage.foldername(text)=%s; auth.uid()=%s; auth.jwt()=%s',
                coalesce(foldername_fn::text,'MISSING'),coalesce(uid_fn::text,'MISSING'),coalesce(jwt_fn::text,'MISSING')),
         'Confirm Supabase Storage and Auth helper functions are available before applying policies that call them.'
  FROM policy_functions

  UNION ALL
  SELECT 'Conflicting migration index names',
         CASE WHEN candidate_count=0 THEN 'PASS' ELSE 'WARNING' END,
         CASE WHEN candidate_count=0 THEN 'No existing indexes match the migration targets'
              ELSE format('%s existing index candidates to compare: %s',candidate_count,names) END,
         'Compare existing definitions with the migration; IF NOT EXISTS can silently retain a same-named but incorrect index.'
  FROM index_conflicts
)
SELECT check_name, status, details, recommended_action
FROM checks
ORDER BY CASE status WHEN 'FAIL' THEN 1 WHEN 'WARNING' THEN 2 WHEN 'EXPECTED/PENDING MIGRATION' THEN 3 ELSE 4 END, check_name;
