CREATE OR REPLACE FUNCTION public.increment_product_global_likes(
  p_product_id bigint
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_likes integer;
BEGIN
  UPDATE public.products
  SET likes = GREATEST(COALESCE(likes, 200), 200) + 1
  WHERE id = p_product_id
  RETURNING likes INTO v_likes;

  IF v_likes IS NULL THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  RETURN v_likes;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_product_global_likes(bigint)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.increment_product_global_likes(bigint)
TO service_role;
