-- Public images use a new object name on replace, so a year-long cache header is safe.

update storage.objects
set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{cacheControl}', '"31536000"', true)
where bucket_id in ('menu-photos', 'product-photos', 'listing-marks')
  and coalesce(metadata->>'cacheControl', '') not in ('31536000', 'max-age=31536000');
