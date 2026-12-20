BEGIN;

-- Check conversation ownership against both conversation and product.
-- SECURITY DEFINER allows the ownership check to inspect related records
-- without being blocked by their individual RLS policies.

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
        -- Buyer can access their own conversation.
        c.buyer_id = auth.uid()

        OR

        -- Seller can access only their own active vendor conversations.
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
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_chat_conversation(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.can_access_chat_conversation(uuid)
TO authenticated, service_role;


-- Conversation visibility.
DROP POLICY IF EXISTS chat_conversations_participant_read
ON public.chat_conversations;

CREATE POLICY chat_conversations_participant_read
ON public.chat_conversations
FOR SELECT
TO authenticated
USING (
  public.can_access_chat_conversation(id)
);


-- Message visibility.
DROP POLICY IF EXISTS chat_messages_participant_read
ON public.chat_messages;

CREATE POLICY chat_messages_participant_read
ON public.chat_messages
FOR SELECT
TO authenticated
USING (
  public.can_access_chat_conversation(conversation_id)
);


-- Only actual participants can send messages as themselves.
DROP POLICY IF EXISTS chat_messages_participant_send
ON public.chat_messages;

CREATE POLICY chat_messages_participant_send
ON public.chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND public.can_access_chat_conversation(conversation_id)
);


-- Read receipts: recipients may update only messages sent by others.
DROP POLICY IF EXISTS chat_messages_recipient_mark_read
ON public.chat_messages;

CREATE POLICY chat_messages_recipient_mark_read
ON public.chat_messages
FOR UPDATE
TO authenticated
USING (
  sender_id <> auth.uid()
  AND public.can_access_chat_conversation(conversation_id)
)
WITH CHECK (
  sender_id <> auth.uid()
  AND public.can_access_chat_conversation(conversation_id)
);


-- Restrict authenticated users to updating read_at only.
REVOKE UPDATE ON TABLE public.chat_messages FROM authenticated;

GRANT UPDATE (read_at)
ON TABLE public.chat_messages
TO authenticated;

COMMIT;
