-- Talk time was never written by any code path (it was only ever read),
-- so CDR, analytics and exports showed 0 for every call. Compute it in the
-- database whenever a call has both answered_at and ended_at, so every way
-- a call can end (Vapi end-of-call report, end-data repair, reconciliation,
-- inbound) gets it. duration_seconds is left as the provider reports it
-- (the disposition logic reads a missing duration as "never connected").
create or replace function public.calls_set_talk_duration()
returns trigger
language plpgsql
as $$
begin
  if new.answered_at is not null and new.ended_at is not null and new.ended_at >= new.answered_at then
    -- Never longer than the provider's own call duration (clocks differ
    -- by a few seconds).
    new.talk_duration_seconds := least(
      round(extract(epoch from (new.ended_at - new.answered_at)))::integer,
      coalesce(new.duration_seconds, 2147483647)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists calls_set_talk_duration on public.calls;
create trigger calls_set_talk_duration
  before insert or update of answered_at, ended_at, duration_seconds on public.calls
  for each row execute function public.calls_set_talk_duration();

-- Backfill calls that already ended.
update public.calls
set talk_duration_seconds = least(round(extract(epoch from (ended_at - answered_at)))::integer, coalesce(duration_seconds, 2147483647))
where answered_at is not null and ended_at is not null and ended_at >= answered_at;

