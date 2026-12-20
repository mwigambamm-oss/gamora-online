-- Private storage for buyer/seller chat attachments.
INSERT INTO storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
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

DROP POLICY IF EXISTS chat_attachment_upload ON storage.objects;
CREATE POLICY chat_attachment_upload
ON storage.objects FOR INSERT TO authenticated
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

DROP POLICY IF EXISTS chat_attachment_read ON storage.objects;
CREATE POLICY chat_attachment_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'chat-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.chat_conversations c
    WHERE c.id::text = (storage.foldername(name))[1]
      AND auth.uid() IN (c.buyer_id, c.seller_user_id)
  )
);

DROP POLICY IF EXISTS chat_attachment_delete ON storage.objects;
CREATE POLICY chat_attachment_delete
ON storage.objects FOR DELETE TO authenticated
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
