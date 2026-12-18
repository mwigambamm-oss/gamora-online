-- Free Plan is valid for three calendar months from activation.
-- Update existing Free subscriptions without changing paid subscriptions.

UPDATE public.seller_subscriptions AS sub
SET ends_at = sub.starts_at + interval '3 months'
FROM public.seller_plans AS plan
WHERE sub.plan_id = plan.id
  AND plan.slug = 'free'
  AND sub.amount = 0
  AND sub.starts_at IS NOT NULL;

-- Mark Free subscriptions that have already passed their 3-month period.
UPDATE public.seller_subscriptions AS sub
SET status = 'expired'
FROM public.seller_plans AS plan
WHERE sub.plan_id = plan.id
  AND plan.slug = 'free'
  AND sub.amount = 0
  AND sub.ends_at <= now()
  AND sub.status = 'active';
