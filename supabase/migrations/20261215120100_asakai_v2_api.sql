/* ============================================================
   朝会 ― 画面が呼ぶ入り口（3段＋人ごとの入力に合わせて作り直し）
   呼び口は今までどおり api_call だけ。api_admin_ は api_call が先に管理者か確かめる
   ============================================================ */

-- 入力する人（メンバーとして登録されていないと、人ごとの行が作れない）
create or replace function public._asakai_member()
returns text language plpgsql stable security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me();
begin
  if coalesce(a.member_id, '') = '' then
    raise exception 'あなたのアカウントがメンバーに結び付いていません（管理者に連絡してください）';
  end if;
  return a.member_id;
end $$;

/* ---------------- その日の朝会を、まるごと1回で返す ---------------- */

create or replace function public.api_asakai_board(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
begin
  return jsonb_build_object(
    'd', v_d,
    'today', public._asakai_today(),
    'me', jsonb_build_object('member_id', coalesce(a.member_id, ''), 'is_admin', public._is_admin(a)),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'color', m.color) order by m.sort_order)
      from public.members m
      join public.asakai_members am on am.member_id = m.id
      where m.active
    ), '[]'::jsonb),
    'day', coalesce((
      select to_jsonb(x) from (
        select d, status, note, started_at, ended_at, updated_at, updated_by from public.asakai_days where d = v_d
      ) x
    ), jsonb_build_object('d', v_d, 'status', 'open', 'note', '')),
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'minutes', s.minutes, 'speaker', s.speaker,
        'note', s.note, 'sort_order', s.sort_order
      ) order by s.sort_order)
      from public.asakai_sections s where s.active
    ), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'section_id', g.section_id, 'name', g.name, 'note', g.note, 'sort_order', g.sort_order
      ) order by g.section_id, g.sort_order)
      from public.asakai_groups g
      join public.asakai_sections s on s.id = g.section_id
      where g.active and s.active
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'group_id', i.group_id, 'label', i.label, 'hint', i.hint,
        'kind', i.kind, 'owner_id', coalesce(i.owner_id, ''), 'alert', i.alert, 'sort_order', i.sort_order
      ) order by i.group_id, i.sort_order)
      from public.asakai_items i
      join public.asakai_groups g on g.id = i.group_id
      join public.asakai_sections s on s.id = g.section_id
      where i.active and g.active and s.active
    ), '[]'::jsonb),
    -- 入力は人ごとに全部返す（誰が何を書いたかを画面に並べる）
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', e.item_id, 'member_id', e.member_id, 'state', e.state, 'memo', e.memo,
        'updated_at', e.updated_at
      ) order by e.item_id, e.updated_at)
      from public.asakai_entries e where e.d = v_d
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'section_id', n.section_id, 'member_id', n.member_id,
        'yday', n.yday, 'today', n.today, 'block', n.block, 'updated_at', n.updated_at
      ) order by n.section_id, n.updated_at)
      from public.asakai_section_notes n where n.d = v_d
    ), '[]'::jsonb),
    -- 前の日に「要対応」「保留」で残ったもち越し
    'carry', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', e.item_id, 'member_id', e.member_id, 'state', e.state, 'memo', e.memo, 'd', e.d
      ))
      from public.asakai_entries e
      where e.d = (select max(d) from public.asakai_entries where d < v_d)
        and e.state in ('ng', 'hold')
    ), '[]'::jsonb)
  );
end $$;

/* ---------------- サブ項目を1つ入力する（自分のぶんだけ） ---------------- */

create or replace function public.api_asakai_set(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_me text := public._asakai_member(); v_d date := public._asakai_date(p);
        v_item text := coalesce(p ->> 'item_id', ''); v_state text; v_memo text;
begin
  if not exists (select 1 from public.asakai_items where id = v_item) then
    raise exception 'そのサブ項目はありません';
  end if;
  v_state := coalesce(nullif(p ->> 'state', ''), 'todo');
  if v_state not in ('todo', 'ok', 'ng', 'hold') then raise exception '状態の値が違います'; end if;
  v_memo := left(coalesce(p ->> 'memo', ''), 2000);

  insert into public.asakai_days (d, updated_by) values (v_d, v_me) on conflict (d) do nothing;

  -- 「未」で一言も無いなら、行そのものを残さない（入力していないのと同じ）
  if v_state = 'todo' and v_memo = '' then
    delete from public.asakai_entries where d = v_d and item_id = v_item and member_id = v_me;
    return jsonb_build_object('ok', true, 'd', v_d, 'item_id', v_item, 'cleared', true);
  end if;

  insert into public.asakai_entries (d, item_id, member_id, state, memo, updated_by)
  values (v_d, v_item, v_me, v_state, v_memo, v_me)
  on conflict (d, item_id, member_id) do update
    set state = excluded.state, memo = excluded.memo,
        updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'd', v_d, 'item_id', v_item);
end $$;

/* ---------------- 式次第の3つ（昨日動いた／今日やる／詰まり・自分のぶんだけ） ---------------- */

create or replace function public.api_asakai_note(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_me text := public._asakai_member(); v_d date := public._asakai_date(p);
        v_sec text := coalesce(p ->> 'section_id', '');
        v_y text; v_t text; v_b text;
begin
  if not exists (select 1 from public.asakai_sections where id = v_sec) then
    raise exception 'その式次第はありません';
  end if;
  v_y := left(coalesce(p ->> 'yday', ''), 2000);
  v_t := left(coalesce(p ->> 'today', ''), 2000);
  v_b := left(coalesce(p ->> 'block', ''), 2000);

  insert into public.asakai_days (d, updated_by) values (v_d, v_me) on conflict (d) do nothing;

  if v_y = '' and v_t = '' and v_b = '' then
    delete from public.asakai_section_notes where d = v_d and section_id = v_sec and member_id = v_me;
    return jsonb_build_object('ok', true, 'd', v_d, 'section_id', v_sec, 'cleared', true);
  end if;

  insert into public.asakai_section_notes (d, section_id, member_id, yday, today, block, updated_by)
  values (v_d, v_sec, v_me, v_y, v_t, v_b, v_me)
  on conflict (d, section_id, member_id) do update
    set yday = excluded.yday, today = excluded.today, block = excluded.block,
        updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'd', v_d, 'section_id', v_sec);
end $$;

/* ---------------- 直近の入り具合（サブ項目の数で数える） ---------------- */

create or replace function public.api_asakai_recent(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_n int := least(greatest(coalesce((p ->> 'days')::int, 14), 1), 60);
begin
  perform public._asakai_me();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'd', x.d, 'status', coalesce(x.status, 'open'),
      'ok', x.ok, 'ng', x.ng, 'hold', x.hold, 'total', x.total, 'people', x.people
    ) order by x.d desc)
    from (
      select e.d,
             (select status from public.asakai_days dd where dd.d = e.d) as status,
             count(distinct e.item_id) filter (where e.state = 'ok')   as ok,
             count(distinct e.item_id) filter (where e.state = 'ng')   as ng,
             count(distinct e.item_id) filter (where e.state = 'hold') as hold,
             count(distinct e.item_id)                                  as total,
             count(distinct e.member_id)                                as people
      from public.asakai_entries e
      where e.d > public._asakai_today() - v_n
      group by e.d
    ) x
  ), '[]'::jsonb);
end $$;

/* ---------------- 権限（名指しだけ。スキーマ全体では外さない） ---------------- */
revoke all on function
  public._asakai_member(),
  public.api_asakai_board(jsonb), public.api_asakai_set(jsonb), public.api_asakai_note(jsonb),
  public.api_asakai_recent(jsonb)
from public, anon, authenticated;
