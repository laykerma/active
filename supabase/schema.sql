create table if not exists public.vocabulary (
  id text primary key,
  word text not null,
  ipa text,
  meaning_vi text not null,
  part_of_speech text,
  level text check (level in ('A1','A2','B1','B2')),
  source text not null,
  payload jsonb not null default '{}'::jsonb
);

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.learning_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  word_id text not null references public.vocabulary(id) on delete cascade,
  skills jsonb not null,
  learned_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, word_id)
);

create table if not exists public.review_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  word_id text not null references public.vocabulary(id) on delete cascade,
  skill text not null check (skill in ('spelling','meaning','listening')),
  rating text not null check (rating in ('again','hard','good','easy')),
  correct boolean not null,
  response_ms integer not null,
  at timestamptz not null default now()
);

create table if not exists public.learning_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_goal integer not null default 20,
  theme text not null default 'light',
  accent text not null default 'uk',
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;
alter table public.learning_progress enable row level security;
alter table public.review_history enable row level security;
alter table public.learning_settings enable row level security;

create policy "own profile" on public.user_profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy "own progress" on public.learning_progress for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own history" on public.review_history for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own settings" on public.learning_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
