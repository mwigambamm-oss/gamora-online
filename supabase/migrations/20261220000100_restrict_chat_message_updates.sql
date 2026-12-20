BEGIN;

-- Authenticated users may update read receipts only.
REVOKE UPDATE ON TABLE public.chat_messages FROM authenticated;

GRANT UPDATE (read_at)
ON TABLE public.chat_messages
TO authenticated;

COMMIT;
