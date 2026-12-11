create table if not exists public.credchain_profiles (
 wallet text primary key, user_id uuid not null unique references auth.users(id),
 email text not null, name text not null, kind text not null check(kind in ('Student','Issuer')),
 organization text not null, evidence text not null, submitted_at timestamptz default now()
);
create table if not exists public.credchain_proofs (
 digest text primary key, student text not null, issuer text not null, proof jsonb not null
);
alter table public.credchain_profiles enable row level security;
alter table public.credchain_proofs enable row level security;
revoke all on public.credchain_profiles, public.credchain_proofs from public, anon, authenticated;
grant select,insert on public.credchain_profiles, public.credchain_proofs to service_role;

-- Wallet bindings exist independently of enrollment and issuer applications.
create table if not exists public.credchain_wallet_links (
 user_id uuid primary key references auth.users(id),
 wallet text not null unique check (wallet ~ '^0x[0-9a-f]{40}$'),
 verified_email text not null unique,
 linked_at timestamptz not null default now(),
 last_verified_at timestamptz not null default now()
);
alter table public.credchain_wallet_links enable row level security;
revoke all on public.credchain_wallet_links from public, anon, authenticated;
grant select, insert, update on public.credchain_wallet_links to service_role;
insert into public.credchain_wallet_links (user_id,wallet,verified_email)
 select user_id,wallet,lower(email) from public.credchain_profiles
 on conflict do nothing;

create or replace function public.credchain_link_wallet(account uuid, address text, email text)
returns boolean language plpgsql set search_path = '' as $$
begin
 if exists (select 1 from public.credchain_profiles p
    where (p.user_id = account and p.wallet <> address)
       or (p.wallet = address and p.user_id <> account)) then
   return false;
 end if;
 insert into public.credchain_wallet_links as links (user_id,wallet,verified_email)
 values (account,address,lower(email))
 on conflict (user_id) do update set verified_email=excluded.verified_email,last_verified_at=now()
 where links.wallet=excluded.wallet;
 return found;
exception when unique_violation then
 return false;
end;
$$;
revoke all on function public.credchain_link_wallet(uuid,text,text) from public, anon, authenticated;
grant execute on function public.credchain_link_wallet(uuid,text,text) to service_role;

-- Certificate PDFs, named by SHA-256 hash. The bucket is private; the server reads it with the service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('credchain-documents', 'credchain-documents', false, 2097152, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
