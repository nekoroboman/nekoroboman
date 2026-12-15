/* ============================================================
   朝会 ― 作りの見直し（2026-12-15）

   1) 3段にする：式次第（①〜⑤）→ メイン項目 → サブ項目
      いままでは「②請求」の下にサブ項目が平らに並んでいて、
      ラベルの頭に ［請求］［入金］ と書いて代わりにしていた。それを本物の段にする。

   2) 入力を人ごとに残す
      いままでは (日, サブ項目) で1行だったので、
      2人が同じサブ項目に別のことを書くと、あとの人の内容で上書きされていた。
      (日, サブ項目, 人) にして、誰が何を書いたかを全部残す。

   ※ 確認項目の中身（店名・人名）はこのファイルに書かない。中身はデータベースにだけ置く
   ============================================================ */

/* ---------------- メイン項目（式次第とサブ項目のあいだ） ---------------- */

create table if not exists public.asakai_groups (
  id         text primary key,
  section_id text not null references public.asakai_sections(id) on delete cascade,
  name       text not null,
  note       text not null default '',
  sort_order double precision not null default 0,
  active     boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
comment on table public.asakai_groups is '朝会: メイン項目（式次第の下・サブ項目の上）。例: 加盟状況／請求／入金';
create index if not exists asakai_groups_section_idx on public.asakai_groups (section_id, sort_order);

/* ---------------- サブ項目を、メイン項目にぶら下げる ---------------- */

alter table public.asakai_items add column if not exists group_id text;

-- いまある項目を、セクションごとの受け皿（メイン項目）へ移す。
-- 名前はセクション名のまま。あとから管理画面で分ければよい
do $$
declare s record;
begin
  for s in select id, name, sort_order from public.asakai_sections loop
    if exists (select 1 from public.asakai_items i where i.section_id = s.id and i.group_id is null) then
      insert into public.asakai_groups (id, section_id, name, sort_order)
      values ('g-' || s.id, s.id, s.name, s.sort_order)
      on conflict (id) do nothing;
      update public.asakai_items set group_id = 'g-' || s.id
      where section_id = s.id and group_id is null;
    end if;
  end loop;
end $$;

-- ぶら下がり先が決まったので、section_id は外す（2か所で持つとズレるため）
alter table public.asakai_items drop column if exists section_id;
drop index if exists public.asakai_items_section_idx;

alter table public.asakai_items alter column group_id set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'asakai_items_group_id_fkey'
  ) then
    alter table public.asakai_items
      add constraint asakai_items_group_id_fkey
      foreign key (group_id) references public.asakai_groups(id) on delete cascade;
  end if;
end $$;
create index if not exists asakai_items_group_idx on public.asakai_items (group_id, sort_order);

/* ---------------- 入力を人ごとにする ---------------- */

alter table public.asakai_entries add column if not exists member_id text;
update public.asakai_entries set member_id = nullif(updated_by, '') where member_id is null;
delete from public.asakai_entries where member_id is null;   -- 誰のか分からない行は残せない

alter table public.asakai_section_notes add column if not exists member_id text;
update public.asakai_section_notes set member_id = nullif(updated_by, '') where member_id is null;
delete from public.asakai_section_notes where member_id is null;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'asakai_entries_pkey') then
    alter table public.asakai_entries drop constraint asakai_entries_pkey;
  end if;
  if exists (select 1 from pg_constraint where conname = 'asakai_section_notes_pkey') then
    alter table public.asakai_section_notes drop constraint asakai_section_notes_pkey;
  end if;
end $$;

alter table public.asakai_entries       alter column member_id set not null;
alter table public.asakai_section_notes alter column member_id set not null;

alter table public.asakai_entries
  add constraint asakai_entries_pkey primary key (d, item_id, member_id);
alter table public.asakai_section_notes
  add constraint asakai_section_notes_pkey primary key (d, section_id, member_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'asakai_entries_member_id_fkey') then
    alter table public.asakai_entries
      add constraint asakai_entries_member_id_fkey
      foreign key (member_id) references public.members(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'asakai_section_notes_member_id_fkey') then
    alter table public.asakai_section_notes
      add constraint asakai_section_notes_member_id_fkey
      foreign key (member_id) references public.members(id) on delete cascade;
  end if;
end $$;

comment on table public.asakai_entries is '朝会: その日・そのサブ項目・その人の状態（未／OK／要対応／保留）と一言。人ごとに1行なので、ほかの人の入力を消さない';
comment on table public.asakai_section_notes is '朝会: その日・その式次第・その人の3つ（昨日動いた／今日やる／詰まっている）';

/* ---------------- 守りと権限（メイン項目のぶん） ---------------- */

alter table public.asakai_groups enable row level security;
drop policy if exists asakai_groups_read on public.asakai_groups;
create policy asakai_groups_read on public.asakai_groups for select using ((select public._asakai_ok()));
grant select on public.asakai_groups to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'asakai_groups'
  ) then
    alter publication supabase_realtime add table public.asakai_groups;
  end if;
end $$;
