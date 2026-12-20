BEGIN;

GRANT SELECT, INSERT
ON TABLE public.chat_conversations
TO service_role;

COMMIT;
