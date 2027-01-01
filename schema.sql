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

-- Forhandlerlogin. Oprettes automatisk ved første besøg (src/auth.js).
create table if not exists site_customers ( -- kundelisten, kun for admin (src/kunder.js)
  id bigserial primary key,
  name text not null,
  vat text,
  phone text,
  address text,
  note text,
  sees_prices boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists site_users (
  id bigserial primary key,
  email text not null unique,
  role text not null default 'forhandler',
  password_hash text,
  failed_logins int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  company text,
  name text,
  phone text,
  approved_at timestamptz, -- tom, indtil admin har godkendt
  newsletter text,
  language text not null default 'da',
  last_login_at timestamptz,
  customer_id bigint references site_customers(id) on delete cascade
);
create table if not exists site_sessions (
  token_hash text primary key,
  user_id bigint not null references site_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null -- rykkes 15 minutter frem ved aktivitet
);
create table if not exists site_password_links (
  token_hash text primary key,
  user_id bigint not null references site_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
-- Antal AI-billeder pr. dag (src/forlaeng.js)
create table if not exists site_ai_usage (day date primary key, used int not null);
