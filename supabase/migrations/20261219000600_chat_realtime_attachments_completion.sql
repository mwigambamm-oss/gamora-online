BEGIN;

-- 1. Private chat attachment storage
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'chat-attachments',
  'chat-attachments',
  false,
  10485760,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Remove only previous chat attachment policies
DROP POLICY IF EXISTS chat_attachment_upload ON storage.objects;
DROP POLICY IF EXISTS chat_attachment_read ON storage.objects;
DROP POLICY IF EXISTS chat_attachment_delete ON storage.objects;

-- Upload: authenticated conversation participant, own folder only
CREATE POLICY chat_attachment_upload
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'chat-attachments'
  AND (storage.foldername(name))[2] = auth.uid()::text
  AND EXISTS (
    SELECT 1
    FROM public.chat_conversations c
    WHERE c.id::text = (storage.foldername(name))[1]
      AND auth.uid() IN (c.buyer_id, c.seller_user_id)
  )
);

-- Read: conversation participants only
CREATE POLICY chat_attachment_read
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'chat-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.chat_conversations c
    WHERE c.id::text = (storage.foldername(name))[1]
      AND auth.uid() IN (c.buyer_id, c.seller_user_id)
  )
);

-- Delete: uploader only
CREATE POLICY chat_attachment_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'chat-attachments'
  AND (storage.foldername(name))[2] = auth.uid()::text
  AND EXISTS (
    SELECT 1
    FROM public.chat_conversations c
    WHERE c.id::text = (storage.foldername(name))[1]
      AND auth.uid() IN (c.buyer_id, c.seller_user_id)
  )
);

-- 3. Enable Realtime for conversation updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'chat_conversations'
  ) THEN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.chat_conversations;
  END IF;
END
$$;

COMMIT;
