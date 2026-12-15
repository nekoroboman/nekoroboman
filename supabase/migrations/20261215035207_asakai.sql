/* ============================================================
   朝会（あさかい）― 毎朝の進捗確認を入力する画面のデータ
   画面: web/asakai.html（本部タスクと同じログイン・同じデータベース）

   - 本部だけが使う。使える人は asakai_members に入れた人だけ（加盟店の入口も閉じる）
   - 確認項目の中身（店名など）はこのファイルに書かない。画面から足す／このあと別に入れる
   ============================================================ */

/* ---------------- 使える人（本部だけ） ---------------- */

create table if not exists public.asakai_members (
  member_id  text primary key references public.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by text not null default ''
);
comment on table public.asakai_members is '朝会: 朝会の画面を使える人。ここに入っていない人は、ログインできても朝会は開けない';

-- 朝会を開ける人か（ログインしている人のメールアドレスで見る）
create or replace function public._asakai_ok()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1
    from public.app_access a
    join public.asakai_members m on m.member_id = a.member_id
    where a.email = lower(coalesce(auth.jwt() ->> 'email', '')) and a.status = 'active'
  )
$$;

-- 朝会を開ける人。開けないときは、その場で止める
create or replace function public._asakai_me()
returns public.app_access language plpgsql stable security definer set search_path to 'public' as $$
declare a public.app_access;
begin
  a := public._account();
  if not public._asakai_ok() then
    raise exception '朝会の画面は本部のメンバーだけが使えます（使いたいときは管理者に連絡してください）';
  end if;
  return a;
end $$;

-- 日本の日付（サーバーは世界標準時なので、そのままだと朝9時前が前の日になる）
create or replace function public._asakai_today()
returns date language sql stable set search_path to 'public' as $$
  select (now() at time zone 'Asia/Tokyo')::date
$$;

create or replace function public._asakai_date(p jsonb)
returns date language sql stable set search_path to 'public' as $$
  select case
    when coalesce(p ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' then (p ->> 'd')::date
    else public._asakai_today()
  end
$$;

/* ---------------- 式次第（①〜⑤の大きな項目） ---------------- */

create table if not exists public.asakai_sections (
  id         text primary key,
  name       text not null,
  minutes    int  not null default 0,
  speaker    text not null default '',
  note       text not null default '',
  sort_order double precision not null default 0,
  active     boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
comment on table public.asakai_sections is '朝会: 式次第の大きな項目（①指定申請 ②請求 …）';

/* ---------------- 確認項目（毎朝そこを見る、の1行） ---------------- */

create table if not exists public.asakai_items (
  id         text primary key,
  section_id text not null references public.asakai_sections(id) on delete cascade,
  label      text not null,
  hint       text not null default '',
  kind       text not null default 'check' check (kind in ('check', 'text')),
  owner_id   text references public.members(id) on delete set null,
  alert      boolean not null default false,
  sort_order double precision not null default 0,
  active     boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
comment on table public.asakai_items is '朝会: 確認項目。alert が真のものは画面で赤く出す（間違えると請求や指定がずれるもの）';
create index if not exists asakai_items_section_idx on public.asakai_items (section_id, sort_order);

/* ---------------- その日の朝会 ---------------- */

create table if not exists public.asakai_days (
  d          date primary key,
  status     text not null default 'open' check (status in ('open', 'done')),
  note       text not null default '',
  started_at timestamptz,
  ended_at   timestamptz,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
comment on table public.asakai_days is '朝会: その日の朝会そのもの（開いている／終わった）';

/* ---------------- その日の入力（確認項目ごと） ---------------- */

create table if not exists public.asakai_entries (
  d          date not null,
  item_id    text not null references public.asakai_items(id) on delete cascade,
  state      text not null default 'todo' check (state in ('todo', 'ok', 'ng', 'hold')),
  memo       text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (d, item_id)
);
comment on table public.asakai_entries is '朝会: その日・その確認項目の状態（未／OK／要対応／保留）と一言';
create index if not exists asakai_entries_d_idx on public.asakai_entries (d);

/* ---------------- その日の項目ごとの3つ（昨日動いた／今日やる／詰まり） ---------------- */

create table if not exists public.asakai_section_notes (
  d          date not null,
  section_id text not null references public.asakai_sections(id) on delete cascade,
  yday       text not null default '',
  today      text not null default '',
  block      text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (d, section_id)
);
comment on table public.asakai_section_notes is '朝会: 1項目で聞く3つ（昨日動いた／今日やる／詰まっている）';
create index if not exists asakai_section_notes_d_idx on public.asakai_section_notes (d);

/* ---------------- 守り（読めるのは朝会のメンバーだけ・書くのは関数から） ---------------- */

alter table public.asakai_members       enable row level security;
alter table public.asakai_sections      enable row level security;
alter table public.asakai_items         enable row level security;
alter table public.asakai_days          enable row level security;
alter table public.asakai_entries       enable row level security;
alter table public.asakai_section_notes enable row level security;

drop policy if exists asakai_members_read       on public.asakai_members;
drop policy if exists asakai_sections_read      on public.asakai_sections;
drop policy if exists asakai_items_read         on public.asakai_items;
drop policy if exists asakai_days_read          on public.asakai_days;
drop policy if exists asakai_entries_read       on public.asakai_entries;
drop policy if exists asakai_section_notes_read on public.asakai_section_notes;

create policy asakai_members_read       on public.asakai_members       for select using ((select public._asakai_ok()));
create policy asakai_sections_read      on public.asakai_sections      for select using ((select public._asakai_ok()));
create policy asakai_items_read         on public.asakai_items         for select using ((select public._asakai_ok()));
create policy asakai_days_read          on public.asakai_days          for select using ((select public._asakai_ok()));
create policy asakai_entries_read       on public.asakai_entries       for select using ((select public._asakai_ok()));
create policy asakai_section_notes_read on public.asakai_section_notes for select using ((select public._asakai_ok()));

/* ---------------- 権限とリアルタイム通知 ---------------- */

grant select on
  public.asakai_members, public.asakai_sections, public.asakai_items,
  public.asakai_days, public.asakai_entries, public.asakai_section_notes
to authenticated;

/* ---------------- リアルタイム通知（ほかの人の入力がその場で出る） ---------------- */

alter publication supabase_realtime add table
  public.asakai_days, public.asakai_entries, public.asakai_section_notes,
  public.asakai_sections, public.asakai_items;
