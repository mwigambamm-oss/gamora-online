-- Allow buyer conversations with Gamora Official Store.
ALTER TABLE public.chat_conversations
  DROP CONSTRAINT IF EXISTS chat_unique_product_conversation;

ALTER TABLE public.chat_conversations
  ALTER COLUMN vendor_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS chat_unique_vendor_product_conversation
  ON public.chat_conversations (buyer_id, vendor_id, product_id)
  WHERE vendor_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS chat_unique_official_product_conversation
  ON public.chat_conversations (buyer_id, product_id)
  WHERE vendor_id IS NULL;
