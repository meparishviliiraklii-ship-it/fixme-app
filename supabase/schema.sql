-- Fix Me — Supabase-ის სქემა.
-- გაუშვი ერთხელ: Supabase → SQL Editor → New query → ჩასვი ეს ფაილი → Run.
-- უსაფრთხოა ხელახლა გაშვებაც (არსებულ მონაცემებს არ შლის).

-- ===== შეკვეთები =====
create table if not exists orders (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now()
);
alter table orders add column if not exists order_code text;
alter table orders add column if not exists is_vip boolean not null default false;
alter table orders add column if not exists phone text;
alter table orders add column if not exists device text;
alter table orders add column if not exists case_title text;
alter table orders add column if not exists price_label text;
alter table orders add column if not exists anydesk text;
alter table orders add column if not exists note text;
alter table orders add column if not exists tech_note text;
alter table orders add column if not exists price integer not null default 0;
alter table orders add column if not exists status text not null default 'queued';
alter table orders add column if not exists paid boolean not null default false;
-- შეკვეთის კოდი უნიკალური უნდა იყოს. თუ ეს ხაზი შეცდომას დაწერს, ბაზაში უკვე
-- არის ორი ერთნაირი კოდი (ძველი FX-1234 ფორმატის გამო) — ჯერ ერთ-ერთი შეცვალე/წაშალე.
create unique index if not exists orders_order_code_key on orders (order_code);
create index if not exists orders_status_created_idx on orders (status, created_at);

-- ===== AI-ს მოთხოვნების ლოგი =====
create table if not exists queries (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now()
);
alter table queries add column if not exists query_text text;
alter table queries add column if not exists brand text;
alter table queries add column if not exists model text;
alter table queries add column if not exists os text;
alter table queries add column if not exists lang text;
alter table queries add column if not exists ai_ok boolean;
alter table queries add column if not exists title text;
alter table queries add column if not exists price_label text;
alter table queries add column if not exists error text;
create index if not exists queries_created_idx on queries (created_at);

-- ===== საერთო პარამეტრები (შესვენება, რეკვიზიტები, ცოდნის ბაზა) =====
create table if not exists settings (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);

-- ===== შეფასებები =====
create table if not exists reviews (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  author text,
  device text,
  stars integer not null default 5 check (stars between 1 and 5),
  text text,
  order_code text,
  approved boolean not null default false
);
create index if not exists reviews_approved_idx on reviews (approved, created_at);
create unique index if not exists reviews_order_code_key on reviews (order_code) where order_code is not null;

-- ===== შავი სია (ტელეფონის ბოლო 9 ციფრი) =====
create table if not exists blacklist (
  phone text primary key,
  created_at timestamptz not null default now()
);

-- ===== უსაფრთხოება =====
-- RLS ჩართულია და პოლიტიკა არ არის: ცხრილებთან წვდომა აქვს მხოლოდ სერვერს
-- (SUPABASE_SERVICE_KEY). საჯარო anon გასაღებით ვერაფერს წაიკითხავს/ჩაწერს.
alter table orders enable row level security;
alter table queries enable row level security;
alter table settings enable row level security;
alter table reviews enable row level security;
alter table blacklist enable row level security;

-- ===== უფასო რჩევის უკუკავშირი („მოგვარდა თუ არა") =====
create table if not exists advice_feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  helped boolean not null,
  title text,
  query_text text,
  brand text,
  model text,
  source text
);
create index if not exists advice_feedback_created_idx on advice_feedback (created_at);
alter table advice_feedback enable row level security;

-- ===== წვდომა სერვერისთვის =====
-- Supabase-ის ახალ პროექტებში SQL-ით შექმნილ ცხრილებს API წვდომა ავტომატურად
-- არ ეძლევა (სერვერი იღებს "db 403"-ს). ვაძლევთ მხოლოდ service_role-ს, არა anon-ს.
grant select, insert, update, delete
  on table orders, queries, settings, reviews, blacklist, advice_feedback
  to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ===== საჯარო წვდომის დახურვა =====
-- საიტი ბაზას პირდაპირ არ მიმართავს, მხოლოდ სერვერი (service_role). ამიტომ
-- საჯარო anon/authenticated როლებს ცხრილებზე წვდომა არ სჭირდებათ.
revoke all on table orders, queries, settings, reviews, blacklist, advice_feedback
  from anon, authenticated;

-- რომელმა Gemini მოდელმა უპასუხა (ხარისხის პრობლემების გასარკვევად)
alter table queries add column if not exists ai_model text;
