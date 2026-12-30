ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS route_distance_meters integer,
  ADD COLUMN IF NOT EXISTS route_duration_seconds integer,
  ADD COLUMN IF NOT EXISTS route_provider text,
  ADD COLUMN IF NOT EXISTS delivery_pricing_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS delivery_quote_created_at timestamptz;

COMMENT ON COLUMN public.orders.route_distance_meters
  IS 'Road route distance returned by the delivery routing provider, in meters.';

COMMENT ON COLUMN public.orders.route_duration_seconds
  IS 'Estimated route duration returned by the delivery routing provider, in seconds.';

COMMENT ON COLUMN public.orders.route_provider
  IS 'Routing provider used to calculate the delivery quote.';

COMMENT ON COLUMN public.orders.delivery_pricing_version
  IS 'Version of the delivery pricing formula used for this order.';
