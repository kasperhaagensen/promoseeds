-- Tabellen oprettes automatisk ved første tilmelding.
-- Kør den manuelt i PlanetScale, hvis du vil oprette den på forhånd.
create table if not exists newsletter_subscribers (
  id bigserial primary key,
  email text not null unique,
  language text not null default 'da',
  created_at timestamptz not null default now(),
  ubivox_synced_at timestamptz,
  ubivox_error text,
  unsubscribed_at timestamptz
);
