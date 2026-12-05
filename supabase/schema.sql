-- План роботи «Кунжут» — схема бази даних.
-- Виконати один раз: Supabase → SQL Editor → New query → вставити все → Run.

-- Працівники, яким дозволено відкривати дошку (ідентифікація через Telegram).
create table if not exists public.workers (
  telegram_id bigint primary key,
  name        text not null,
  username    text,
  joined_at   timestamptz not null default now()
);

-- Записи трьох списків: tasks = План роботи, buy = Закупка, stop = Стоп-лист.
create table if not exists public.items (
  id          bigint generated always as identity primary key,
  list        text not null check (list in ('tasks', 'buy', 'stop')),
  text        text not null check (length(text) between 1 and 500),
  done        boolean not null default false,
  created_by  text,
  done_by     text,
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);
create index if not exists items_list_idx on public.items (list);

-- План продажів: один запис на день, історія зберігається.
create table if not exists public.plans (
  day         date primary key,
  text        text not null check (length(text) between 1 and 2000),
  updated_by  text,
  updated_at  timestamptz not null default now()
);

-- Увімкнути RLS без жодних політик: напряму з браузера таблиці недоступні.
-- Усі дані йдуть лише через Edge Function «board», яка перевіряє Telegram.
alter table public.workers enable row level security;
alter table public.items   enable row level security;
alter table public.plans   enable row level security;
