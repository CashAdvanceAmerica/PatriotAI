-- Email can be sent through Resend's HTTPS API as well as plain SMTP.
-- Railway blocks outbound SMTP on its Free/Trial/Hobby plans, so SMTP
-- sends time out there; Resend goes over HTTPS (port 443) and works.
-- For provider = 'resend', encrypted_password holds { password: <API key> }
-- and host/port/username hold fixed placeholder values.
alter table public.smtp_settings
  add column if not exists provider text not null default 'smtp';

alter table public.smtp_settings drop constraint if exists smtp_settings_provider_check;
alter table public.smtp_settings
  add constraint smtp_settings_provider_check check (provider in ('smtp', 'resend'));
