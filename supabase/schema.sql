-- =============================================================================
-- Anuj Gurav Photography & Videography — Supabase PostgreSQL Schema
-- =============================================================================
-- Run this script once in the Supabase SQL Editor.
-- All reads/writes happen strictly via Netlify Functions using the server-side
-- SUPABASE_SERVICE_ROLE_KEY. Row Level Security (RLS) blocks all public/anon
-- direct access to enquiries and admin mutations on gallery_items.

create extension if not exists pgcrypto;

-- 1. Booking Enquiries (Option B)
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  email text not null check (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  phone text not null check (char_length(regexp_replace(phone, '\D', '', 'g')) between 7 and 15),
  service text not null check (char_length(trim(service)) between 2 and 120),
  event_date date not null,
  location text not null check (char_length(trim(location)) between 2 and 180),
  message text not null check (char_length(trim(message)) between 10 and 2500),
  status text not null default 'new' check (status in ('new', 'contacted', 'confirmed', 'completed', 'rejected')),
  admin_notes text not null default '',
  client_ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_enquiries_created_at on public.enquiries (created_at desc);
create index if not exists idx_enquiries_status on public.enquiries (status);
create index if not exists idx_enquiries_event_date on public.enquiries (event_date);
create index if not exists idx_enquiries_ip_created on public.enquiries (client_ip_hash, created_at desc);

-- 2. Persistent Gallery Catalog (optional override/extension over data/gallery.json)
create table if not exists public.gallery_items (
  id text primary key,
  category text not null check (category in ('motion', 'nature', 'product', 'urban', 'instagram')),
  filename text not null,
  ik_path text not null,
  ik_file_id text,
  local_path text default '',
  url text default '',
  caption text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_gallery_category on public.gallery_items (category, sort_order asc, created_at desc);

-- Auto-update updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_enquiries_updated_at on public.enquiries;
create trigger trg_enquiries_updated_at
  before update on public.enquiries
  for each row execute function public.set_updated_at();

drop trigger if exists trg_gallery_items_updated_at on public.gallery_items;
create trigger trg_gallery_items_updated_at
  before update on public.gallery_items
  for each row execute function public.set_updated_at();

-- Strict Row Level Security (Deny all anon/authenticated direct access;
-- service_role key used server-side in Netlify Functions bypasses RLS safely.)
alter table public.enquiries enable row level security;
alter table public.gallery_items enable row level security;

revoke all on table public.enquiries from anon, authenticated;
revoke all on table public.gallery_items from anon, authenticated;

-- No permissive policies added for anon/authenticated on enquiries:
-- Enquiries are 100% private and only accessible via authenticated admin API.
-- Gallery items can optionally remain private to service_role (API serves read-only).
