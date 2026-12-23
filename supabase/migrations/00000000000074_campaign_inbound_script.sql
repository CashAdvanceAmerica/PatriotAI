-- A campaign's own script for calls people make TO us (inbound), next to
-- the outbound script on its published version. Read per inbound call, so
-- it can change while the campaign runs. Null = the outbound script, told
-- to skip its opening (the previous behaviour).
alter table public.campaigns
  add column if not exists inbound_script_id uuid references public.scripts (id) on delete set null;
