-- 朝会 v5：サブ項目を「みんなで書く1つの枠」にする
--   ・新しい表 asakai_shared を足すだけ。これまでの人ごとの入力（asakai_entries）は1件も消さない
--   ・12/16・12/17 に書かれたものは、1つの枠の中身として入れておく（表は全員の行をつなげてある）
--   ・表は行ごとに id を持つので、2人が別の行を直しても消し合わない

create table if not exists public.asakai_shared (
  d date not null,
  item_id text not null references public.asakai_items(id) on delete cascade,
  state text not null default 'todo' check (state in ('todo', 'ok', 'ng', 'hold')),
  memo text not null default '',
  member_id text references public.members(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (d, item_id)
);
comment on table public.asakai_shared is 'サブ項目の「みんなで書く枠」。(日, サブ項目) で1件。member_id は最後に直した人';

alter table public.asakai_shared enable row level security;
create policy asakai_shared_read on public.asakai_shared for select using ((select public._asakai_ok()));
alter publication supabase_realtime add table public.asakai_shared;

insert into public.asakai_shared (d, item_id, state, memo, member_id, updated_at, updated_by)
select t.d, t.item_id, t.state, t.memo, t.member_id, t.updated_at, t.updated_by
from public._ak_tmp t
on conflict (d, item_id) do nothing;

-- 下書きはここで落とす（中身は asakai_shared に入れ済み。元の入力も asakai_entries と
-- asakai_entries_person に残っているので、消えて困るものは無い）
drop table if exists public._ak_tmp;
