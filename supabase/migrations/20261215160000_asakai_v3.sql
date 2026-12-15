/* ============================================================
   朝会 ― 週明けの業務報告と、メンバーへのフィードバック（2026-12-15）

   1) 平日の朝にやるので、月曜は「昨日」ではなく「前回（金曜）から」になる。
      前回の朝会の日を board が返し、画面の見出しをそれに合わせる。

   2) 式次第に「かたち」を持たせる。
      'feedback' の式次第には、メンバーごとに書くフィードバックの欄が出る。
      どの式次第をそうするかは、項目を直す画面から選ぶ（番号で決め打ちしない）。

   ※ 中身（店名・人名）はこのファイルに書かない
   ============================================================ */

/* ---------------- 式次第のかたち ---------------- */

alter table public.asakai_sections add column if not exists kind text not null default 'normal';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'asakai_sections_kind_check') then
    alter table public.asakai_sections
      add constraint asakai_sections_kind_check check (kind in ('normal', 'feedback'));
  end if;
end $$;
comment on column public.asakai_sections.kind is '朝会: normal=ふつう／feedback=メンバーごとに書く欄が出る';

/* ---------------- メンバーへのフィードバック ---------------- */

create table if not exists public.asakai_feedback (
  d          date not null,
  section_id text not null references public.asakai_sections(id) on delete cascade,
  from_id    text not null references public.members(id) on delete cascade,
  to_id      text not null references public.members(id) on delete cascade,
  body       text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (d, section_id, from_id, to_id)
);
comment on table public.asakai_feedback is '朝会: その日・その式次第で、誰が誰に返したフィードバック。書いた人ごとに1行なので消し合わない';
create index if not exists asakai_feedback_d_idx on public.asakai_feedback (d, section_id);

alter table public.asakai_feedback enable row level security;
drop policy if exists asakai_feedback_read on public.asakai_feedback;
create policy asakai_feedback_read on public.asakai_feedback for select using ((select public._asakai_ok()));
grant select on public.asakai_feedback to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'asakai_feedback'
  ) then
    alter publication supabase_realtime add table public.asakai_feedback;
  end if;
end $$;

/* ---------------- フィードバックを書く（自分のぶんだけ） ---------------- */

create or replace function public.api_asakai_feedback(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_me text := public._asakai_member(); v_d date := public._asakai_date(p);
        v_sec text := coalesce(p ->> 'section_id', ''); v_to text := coalesce(p ->> 'to_id', '');
        v_body text;
begin
  if not exists (select 1 from public.asakai_sections where id = v_sec) then
    raise exception 'その式次第はありません';
  end if;
  if not exists (select 1 from public.members where id = v_to) then
    raise exception 'その相手はいません';
  end if;
  v_body := left(coalesce(p ->> 'body', ''), 4000);

  insert into public.asakai_days (d, updated_by) values (v_d, v_me) on conflict (d) do nothing;

  if v_body = '' then
    delete from public.asakai_feedback
      where d = v_d and section_id = v_sec and from_id = v_me and to_id = v_to;
    return jsonb_build_object('ok', true, 'cleared', true, 'to_id', v_to);
  end if;

  insert into public.asakai_feedback (d, section_id, from_id, to_id, body, updated_by)
  values (v_d, v_sec, v_me, v_to, v_body, v_me)
  on conflict (d, section_id, from_id, to_id) do update
    set body = excluded.body, updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'to_id', v_to);
end $$;

revoke all on function public.api_asakai_feedback(jsonb) from public, anon, authenticated;
