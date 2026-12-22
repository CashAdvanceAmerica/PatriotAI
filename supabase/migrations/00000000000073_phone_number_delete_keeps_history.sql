-- Removing a phone number failed once it had placed calls: calls,
-- campaigns and sms_campaigns pointed at it with ON DELETE RESTRICT.
-- Each call now keeps the number it used as text (our_number), so history
-- still shows it, and deleting a number clears those links instead.

alter table public.calls add column if not exists our_number text;

update public.calls c
set our_number = p.phone_number
from public.phone_numbers p
where c.phone_number_id = p.id and c.our_number is null;

create or replace function public.calls_set_our_number()
returns trigger
language plpgsql
as $$
begin
  if new.our_number is null and new.phone_number_id is not null then
    select phone_number into new.our_number from public.phone_numbers where id = new.phone_number_id;
  end if;
  return new;
end;
$$;

drop trigger if exists calls_set_our_number on public.calls;
create trigger calls_set_our_number
  before insert or update of phone_number_id on public.calls
  for each row execute function public.calls_set_our_number();

alter table public.calls alter column phone_number_id drop not null;
alter table public.calls drop constraint if exists calls_phone_number_id_fkey;
alter table public.calls
  add constraint calls_phone_number_id_fkey foreign key (phone_number_id) references public.phone_numbers (id) on delete set null;

alter table public.campaigns drop constraint if exists campaigns_phone_number_id_fkey;
alter table public.campaigns
  add constraint campaigns_phone_number_id_fkey foreign key (phone_number_id) references public.phone_numbers (id) on delete set null;

alter table public.sms_campaigns alter column phone_number_id drop not null;
alter table public.sms_campaigns drop constraint if exists sms_campaigns_phone_number_id_fkey;
alter table public.sms_campaigns
  add constraint sms_campaigns_phone_number_id_fkey foreign key (phone_number_id) references public.phone_numbers (id) on delete set null;
