-- Load test findings (tests/load/load-test.mjs): indexes for the dashboard's busiest reads, and
-- server-side counts so screens stay correct past PostgREST's 1,000-row response cap.

-- Latest events, events since a date, and retention purges all filter on tenant and time.
create index if not exists canonical_events_tenant_occurred on public.canonical_events (tenant_id, occurred_at desc);
-- Open findings by age (Security Debt) and resolved findings past retention.
create index if not exists findings_tenant_status_first_seen on public.findings (tenant_id, status, first_seen_at);

-- Events per canonical tier since a date. Runs as the caller, so row-level security applies.
create or replace function public.events_by_tier(p_tenant uuid, p_since timestamptz)
returns table (tier text, events bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select canonical_tier::text, count(*) from public.canonical_events
  where tenant_id = p_tenant and occurred_at >= p_since
  group by canonical_tier
$$;
revoke all on function public.events_by_tier(uuid, timestamptz) from public, anon;
grant execute on function public.events_by_tier(uuid, timestamptz) to authenticated;

-- Open findings by age band and past their remediation deadline (days per tier passed by the app,
-- which owns those working defaults). Runs as the caller.
create or replace function public.security_debt_counts(p_tenant uuid, p_critical int, p_high int, p_medium int, p_low int)
returns table (total bigint, age_30 bigint, age_90 bigint, age_180 bigint, age_over bigint, overdue bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  with f as (
    select canonical_tier::text as tier, greatest(0, floor(extract(epoch from now() - first_seen_at) / 86400))::int as age
    from public.findings where tenant_id = p_tenant and status = 'open'
  )
  select count(*),
         count(*) filter (where age <= 30),
         count(*) filter (where age > 30 and age <= 90),
         count(*) filter (where age > 90 and age <= 180),
         count(*) filter (where age > 180),
         count(*) filter (where age > case tier when 'Critical' then p_critical when 'High' then p_high
                                             when 'Medium' then p_medium else p_low end)
  from f
$$;
revoke all on function public.security_debt_counts(uuid, int, int, int, int) from public, anon;
grant execute on function public.security_debt_counts(uuid, int, int, int, int) to authenticated;
