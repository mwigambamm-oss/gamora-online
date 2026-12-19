-- Allow Gamora Official conversations without a marketplace vendor.
ALTER TABLE public.chat_conversations
ALTER COLUMN vendor_id DROP NOT NULL;

-- Restrict authenticated inserts to approved marketplace sellers.
DROP POLICY IF EXISTS chat_conversations_buyer_create
ON public.chat_conversations;

CREATE POLICY chat_conversations_buyer_create
ON public.chat_conversations
FOR INSERT TO authenticated
WITH CHECK (
    buyer_id = auth.uid()
    AND seller_user_id <> auth.uid()
    AND vendor_id IS NOT NULL
    AND EXISTS (
        SELECT 1
        FROM public.vendors v
        JOIN public.sellers s ON s.user_id = v.user_id
        WHERE v.id = chat_conversations.vendor_id
          AND v.user_id = chat_conversations.seller_user_id
          AND v.status = 'active'
          AND s.status = 'approved'
    )
    AND EXISTS (
        SELECT 1
        FROM public.products p
        WHERE p.id = chat_conversations.product_id
          AND p.vendor_id = chat_conversations.vendor_id
          AND p.approval_status = 'approved'
    )
);
