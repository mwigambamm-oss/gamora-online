BEGIN;

CREATE OR REPLACE FUNCTION public.can_access_chat_conversation(
  p_conversation_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_conversations c
    INNER JOIN public.products p
      ON p.id = c.product_id
    WHERE c.id = p_conversation_id
      AND p.vendor_id IS NOT DISTINCT FROM c.vendor_id
      AND (
        -- Buyer: only their own valid conversation
        c.buyer_id = auth.uid()

        OR

        -- Seller: only their own active and approved store
        (
          c.seller_user_id = auth.uid()
          AND c.vendor_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.vendors v
            INNER JOIN public.sellers s
              ON s.user_id = v.user_id
            WHERE v.id = c.vendor_id
              AND v.user_id = auth.uid()
              AND v.status = 'active'
              AND s.status = 'approved'
          )
        )

        OR

        -- Official Gamora Admin: Gamora-owned products only
        (
          c.seller_user_id =
            '9479aabc-9283-4397-a70b-8cfe1595faee'::uuid
          AND auth.uid() =
            '9479aabc-9283-4397-a70b-8cfe1595faee'::uuid
          AND c.vendor_id IS NULL
          AND p.vendor_id IS NULL
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_chat_conversation(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.can_access_chat_conversation(uuid)
TO authenticated, service_role;

COMMIT;
