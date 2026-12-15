-- merSIA National Repository: Phase 1 schema, security rules and storage policies.
-- Run in the Supabase SQL editor, top to bottom, on a NEW project.
-- Status: written but not yet run against a real project. Test every rule (see docs/PHASE1_HANDOVER.md).

create extension if not exists pgcrypto;

-- ============ tables ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null default '',
  role text not null default 'contributor' check (role in ('contributor','admin')),
  created_at timestamptz not null default now()
);

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  sort_order int not null default 0
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  title text not null,
  authors text[] not null default '{}',
  year text not null default '',
  period text not null default '',     -- span covered, e.g. 2024/25 or 2025-2030
  org text not null default '',
  type text not null default 'Report',
  collection_id uuid references public.collections(id) on delete set null,
  doi text not null default '',
  url text not null default '',
  abstract text not null default '',
  keywords text[] not null default '{}',
  file_path text not null,              -- path inside the private 'documents' bucket: <user id>/<document id>.pdf
  file_name text not null default '',
  size_bytes bigint not null default 0,
  pages int not null default 0,
  sha256 text not null default '',
  duplicate_of uuid,
  submitted_by uuid references public.profiles(id) on delete set null,
  submitter_name text not null default '',
  submitter_org text not null default '',
  submitter_email text not null default '',
  note text not null default '',
  rights_confirmed boolean not null default false,
  submitted_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid,
  rejected_reason text not null default '',
  downloads int not null default 0,
  indexed boolean not null default false,   -- Phase 2: text extracted for search and Ask
  passages int not null default 0
);
create index documents_status_idx on public.documents(status);
create index documents_collection_idx on public.documents(collection_id);
create index documents_sha_idx on public.documents(sha256);

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  link text not null default '',
  why text not null default '',
  collection_id uuid references public.collections(id) on delete set null,
  suggested_by uuid references public.profiles(id) on delete set null,
  by_name text not null default '',
  votes int not null default 1,
  status text not null default 'open' check (status in ('open','sourcing','fulfilled','declined')),
  note text not null default '',
  linked_document uuid references public.documents(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.suggestion_votes (
  suggestion_id uuid references public.suggestions(id) on delete cascade,
  voter uuid references public.profiles(id) on delete cascade,
  primary key (suggestion_id, voter)
);

create table public.activity_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  actor uuid,
  actor_name text not null default '',
  action text not null,
  document_id uuid,
  title text not null default '',
  detail text not null default ''
);

-- ============ helpers ============
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- new auth user -> profile (name comes from the sign-in form)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'name',''), coalesce(new.email,''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- every document change is logged automatically
create or replace function public.log_document_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; act text; d public.documents;
begin
  select name into who from public.profiles where id = auth.uid();
  if tg_op = 'INSERT' then d := new; act := case when new.status = 'approved' then 'uploaded_and_published' else 'submitted' end;
  elsif tg_op = 'DELETE' then d := old; act := 'deleted';
  else d := new;
    if old.status <> new.status then act := case new.status when 'approved' then 'approved' when 'rejected' then 'rejected' else 'unpublished' end;
    else act := 'edited'; end if;
  end if;
  insert into public.activity_log (actor, actor_name, action, document_id, title, detail)
  values (auth.uid(), coalesce(who,''), act, d.id, d.title, case when act = 'rejected' then d.rejected_reason else '' end);
  return coalesce(new, old);
end $$;
create trigger documents_log after insert or update or delete on public.documents
  for each row execute function public.log_document_change();

-- download counter and voting go through functions so users never write those columns directly
create or replace function public.increment_downloads(doc uuid) returns void
language sql security definer set search_path = public as $$
  update public.documents set downloads = downloads + 1 where id = doc and status = 'approved';
$$;

create or replace function public.vote_suggestion(sid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'sign in to vote'; end if;
  insert into public.suggestion_votes (suggestion_id, voter) values (sid, auth.uid()) on conflict do nothing;
  if found then update public.suggestions set votes = votes + 1 where id = sid; end if;
  select votes into n from public.suggestions where id = sid;
  return n;
end $$;

-- ============ row level security ============
alter table public.profiles enable row level security;
alter table public.collections enable row level security;
alter table public.documents enable row level security;
alter table public.suggestions enable row level security;
alter table public.suggestion_votes enable row level security;
alter table public.activity_log enable row level security;

-- profiles: read your own, admins read all. Roles are changed only in the SQL editor (never from the app).
create policy profiles_select on public.profiles for select using (id = auth.uid() or public.is_admin());

-- collections: everyone reads, admins manage
create policy collections_select on public.collections for select using (true);
create policy collections_admin_write on public.collections for all using (public.is_admin()) with check (public.is_admin());

-- documents: public sees APPROVED only. Owners see their own. Admins see all.
create policy documents_select on public.documents for select
  using (status = 'approved' or submitted_by = auth.uid() or public.is_admin());
-- contributors may only insert PENDING rows for themselves. Only admins may insert approved rows.
create policy documents_insert on public.documents for insert to authenticated
  with check (submitted_by = auth.uid() and (status = 'pending' or public.is_admin()));
create policy documents_admin_update on public.documents for update using (public.is_admin()) with check (public.is_admin());
create policy documents_delete on public.documents for delete
  using (public.is_admin() or (submitted_by = auth.uid() and status = 'pending'));

-- suggestions: everyone reads (declined ones only for admins), signed-in users create, admins manage
create policy suggestions_select on public.suggestions for select using (status <> 'declined' or public.is_admin());
create policy suggestions_insert on public.suggestions for insert to authenticated with check (suggested_by = auth.uid());
create policy suggestions_admin_update on public.suggestions for update using (public.is_admin()) with check (public.is_admin());
create policy suggestions_admin_delete on public.suggestions for delete using (public.is_admin());

-- votes are written by vote_suggestion() only
create policy votes_select_own on public.suggestion_votes for select using (voter = auth.uid());

-- activity log: admins read. Rows are written by the trigger only.
create policy activity_admin_select on public.activity_log for select using (public.is_admin());

-- ============ storage (private bucket for the PDFs) ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 26214400, array['application/pdf'])
on conflict (id) do nothing;

-- upload only into your own folder
create policy documents_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
-- read: admins, the owner, or anyone if the document is approved
create policy documents_read on storage.objects for select
  using (bucket_id = 'documents' and (
    public.is_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.documents d where d.file_path = storage.objects.name and d.status = 'approved')
  ));
-- delete: admins, or the owner (a withdrawn submission)
create policy documents_delete_files on storage.objects for delete
  using (bucket_id = 'documents' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

-- ============ starter data ============
insert into public.collections (name, description, sort_order) values
  ('Sector Skills Plans', 'Annual SSPs and updates for the MER sector.', 1),
  ('Annual Reports and Plans', 'Annual reports and Annual Performance Plans.', 2),
  ('Research Reports', 'Commissioned and academic research on the sector.', 3),
  ('Labour-Market Data', 'Datasets, snapshots and statistical releases.', 4),
  ('Wits REAL', 'Research from the Wits REAL centre.', 5),
  ('Policy and Legislation', 'Policy notes, frameworks and regulation.', 6);

-- ============ make the first admin (run AFTER that person has signed in once) ============
-- update public.profiles set role = 'admin' where email = 'neville@example.com';
