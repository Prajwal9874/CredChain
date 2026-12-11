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

-- Application reviews. Access itself is granted on-chain; these columns record the decision and note.
alter table public.credchain_profiles add column if not exists status text not null default 'pending';
alter table public.credchain_profiles add column if not exists review_note text;
alter table public.credchain_profiles add column if not exists reviewed_at timestamptz;
alter table public.credchain_profiles add column if not exists reviewed_by text;
do $$ begin
 alter table public.credchain_profiles add constraint credchain_profiles_status_check check (status in ('pending','approved','rejected'));
exception when duplicate_object then null;
end $$;
grant update on public.credchain_profiles to service_role;

-- Sign-in state, kept here so restarts do not sign users out. Tokens are stored as SHA-256 hashes.
create table if not exists public.credchain_sessions (
 token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
 user_id uuid not null references auth.users(id) on delete cascade,
 wallet text not null check (wallet ~ '^0x[0-9a-f]{40}$'),
 email text not null,
 expires_at timestamptz not null
);
create table if not exists public.credchain_challenges (
 nonce uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 wallet text not null check (wallet ~ '^0x[0-9a-f]{40}$'),
 email text not null,
 message text not null,
 expires_at timestamptz not null
);
create index if not exists credchain_sessions_expiry on public.credchain_sessions (expires_at);
create index if not exists credchain_challenges_expiry on public.credchain_challenges (expires_at);
alter table public.credchain_sessions enable row level security;
alter table public.credchain_challenges enable row level security;
revoke all on public.credchain_sessions, public.credchain_challenges from public, anon, authenticated;
grant select, insert, delete on public.credchain_sessions, public.credchain_challenges to service_role;

-- Draft proofs, saved before the issuing transaction. Drafts never issued on-chain are removed after 7 days.
alter table public.credchain_proofs add column if not exists created_at timestamptz not null default now();
alter table public.credchain_proofs add column if not exists confirmed boolean not null default false;
create index if not exists credchain_proofs_unconfirmed on public.credchain_proofs (created_at) where not confirmed;
grant update, delete on public.credchain_proofs to service_role;

-- Uploaded certificate PDFs, tracked until attached on-chain so abandoned uploads can be removed.
create table if not exists public.credchain_documents (
 sha256 text not null check (sha256 ~ '^0x[0-9a-f]{64}$'),
 digest text not null check (digest ~ '^0x[0-9a-f]{64}$'),
 uploaded_at timestamptz not null default now(),
 attached boolean not null default false,
 primary key (sha256, digest)
);
alter table public.credchain_documents enable row level security;
revoke all on public.credchain_documents from public, anon, authenticated;
grant select, insert, update, delete on public.credchain_documents to service_role;
