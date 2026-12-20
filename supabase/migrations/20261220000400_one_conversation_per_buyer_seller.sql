
-- One conversation per buyer and seller, preserving all existing messages.
BEGIN;

LOCK TABLE public.chat_conversations IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.chat_messages IN SHARE ROW EXCLUSIVE MODE;

-- Stop if one buyer/seller pair unexpectedly refers to multiple vendors.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.chat_conversations
    GROUP BY buyer_id, seller_user_id
    HAVING COUNT(DISTINCT vendor_id) > 1
  ) THEN
    RAISE EXCEPTION
      'Chat consolidation stopped: buyer/seller pair has multiple vendor IDs.';
  END IF;
END $$;

-- Remove product-level unique indexes and constraint.
DROP INDEX IF EXISTS public.chat_unique_vendor_product_conversation;
DROP INDEX IF EXISTS public.chat_unique_official_product_conversation;

ALTER TABLE public.chat_conversations
  DROP CONSTRAINT IF EXISTS chat_unique_product_conversation;

-- Keep the oldest conversation ID and latest product context for each pair.
CREATE TEMP TABLE chat_conversation_merge_map ON COMMIT DROP AS
SELECT
  id AS old_id,
  FIRST_VALUE(id) OVER (
    PARTITION BY buyer_id, seller_user_id
    ORDER BY created_at ASC, id ASC
  ) AS keep_id,
  FIRST_VALUE(product_id) OVER (
    PARTITION BY buyer_id, seller_user_id
    ORDER BY last_message_at DESC, created_at DESC, id DESC
  ) AS latest_product_id,
  MAX(last_message_at) OVER (
    PARTITION BY buyer_id, seller_user_id
  ) AS latest_message_at
FROM public.chat_conversations;

-- Move every message to the permanent conversation ID.
UPDATE public.chat_messages AS m
SET conversation_id = merge_map.keep_id
FROM chat_conversation_merge_map AS merge_map
WHERE m.conversation_id = merge_map.old_id
  AND merge_map.old_id <> merge_map.keep_id;

-- Update the retained conversation with the latest product context.
UPDATE public.chat_conversations AS c
SET
  product_id = merge_map.latest_product_id,
  last_message_at = merge_map.latest_message_at
FROM chat_conversation_merge_map AS merge_map
WHERE c.id = merge_map.keep_id
  AND merge_map.old_id = merge_map.keep_id;

-- Delete duplicate conversation rows only after moving their messages.
DELETE FROM public.chat_conversations AS c
USING chat_conversation_merge_map AS merge_map
WHERE c.id = merge_map.old_id
  AND merge_map.old_id <> merge_map.keep_id;

-- Enforce one conversation for each buyer/seller pair.
CREATE UNIQUE INDEX chat_unique_buyer_seller_conversation
ON public.chat_conversations (buyer_id, seller_user_id);

COMMIT;
