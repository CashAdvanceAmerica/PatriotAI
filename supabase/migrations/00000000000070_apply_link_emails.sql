-- Follow-up "apply" emails sent automatically after a successful call
-- (services/applyLinkEmail.ts). One row per lead: the unique index is what
-- guarantees a lead never gets the apply email twice, even if two calls
-- to the same lead end at the same moment.

create table if not exists public.apply_link_emails (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  call_id uuid references public.calls (id) on delete set null,
  recipient_email citext not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists apply_link_emails_org_lead_key on public.apply_link_emails (organization_id, lead_id);
create index if not exists apply_link_emails_call_id_idx on public.apply_link_emails (call_id);

alter table public.apply_link_emails enable row level security;

grant all privileges on public.apply_link_emails to service_role;
