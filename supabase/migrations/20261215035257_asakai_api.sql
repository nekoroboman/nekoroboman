/* ============================================================
   朝会 ― 画面が呼ぶ入り口（ぜんぶ api_call 経由）
   api_admin_ で始まる名前は、api_call が先に「管理者か」を確かめてから呼ぶ
   ============================================================ */

-- その日の朝会を、まるごと1回で返す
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
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'section_id', i.section_id, 'label', i.label, 'hint', i.hint,
        'kind', i.kind, 'owner_id', coalesce(i.owner_id, ''), 'alert', i.alert, 'sort_order', i.sort_order
      ) order by i.section_id, i.sort_order)
      from public.asakai_items i where i.active
    ), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', e.item_id, 'state', e.state, 'memo', e.memo,
        'updated_at', e.updated_at, 'updated_by', e.updated_by
      ))
      from public.asakai_entries e where e.d = v_d
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'section_id', n.section_id, 'yday', n.yday, 'today', n.today, 'block', n.block,
        'updated_at', n.updated_at, 'updated_by', n.updated_by
      ))
      from public.asakai_section_notes n where n.d = v_d
    ), '[]'::jsonb),
    -- 前の日に「要対応」「保留」で残ったもの（持ち越し）
    'carry', coalesce((
      select jsonb_agg(jsonb_build_object('item_id', e.item_id, 'state', e.state, 'memo', e.memo, 'd', e.d))
      from public.asakai_entries e
      where e.d = (select max(d) from public.asakai_entries where d < v_d) and e.state in ('ng', 'hold')
    ), '[]'::jsonb)
  );
end $$;

-- 確認項目を1つ入力する
create or replace function public.api_asakai_set(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_item text := coalesce(p ->> 'item_id', ''); v_state text; v_memo text;
begin
  if not exists (select 1 from public.asakai_items where id = v_item) then
    raise exception 'その確認項目はありません';
  end if;
  v_state := coalesce(nullif(p ->> 'state', ''), 'todo');
  if v_state not in ('todo', 'ok', 'ng', 'hold') then raise exception '状態の値が違います'; end if;
  v_memo := left(coalesce(p ->> 'memo', ''), 2000);

  insert into public.asakai_days (d, updated_by) values (v_d, coalesce(a.member_id, ''))
    on conflict (d) do nothing;
  insert into public.asakai_entries (d, item_id, state, memo, updated_by)
    values (v_d, v_item, v_state, v_memo, coalesce(a.member_id, ''))
    on conflict (d, item_id) do update
      set state = excluded.state, memo = excluded.memo,
          updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'd', v_d, 'item_id', v_item);
end $$;

-- 項目の3つ（昨日動いた／今日やる／詰まり）を入力する
create or replace function public.api_asakai_note(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_sec text := coalesce(p ->> 'section_id', '');
begin
  if not exists (select 1 from public.asakai_sections where id = v_sec) then
    raise exception 'その項目はありません';
  end if;
  insert into public.asakai_days (d, updated_by) values (v_d, coalesce(a.member_id, ''))
    on conflict (d) do nothing;
  insert into public.asakai_section_notes (d, section_id, yday, today, block, updated_by)
    values (v_d, v_sec,
            left(coalesce(p ->> 'yday', ''), 2000),
            left(coalesce(p ->> 'today', ''), 2000),
            left(coalesce(p ->> 'block', ''), 2000),
            coalesce(a.member_id, ''))
    on conflict (d, section_id) do update
      set yday = excluded.yday, today = excluded.today, block = excluded.block,
          updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'd', v_d, 'section_id', v_sec);
end $$;

-- その日の朝会を始める／終わる
create or replace function public.api_asakai_day(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_status text := coalesce(nullif(p ->> 'status', ''), 'open');
begin
  if v_status not in ('open', 'done') then raise exception '状態の値が違います'; end if;
  insert into public.asakai_days (d, status, note, started_at, ended_at, updated_by)
  values (v_d, v_status, left(coalesce(p ->> 'note', ''), 4000),
          case when v_status = 'open' then now() end,
          case when v_status = 'done' then now() end,
          coalesce(a.member_id, ''))
  on conflict (d) do update set
    status = excluded.status,
    note = case when p ? 'note' then excluded.note else asakai_days.note end,
    started_at = coalesce(asakai_days.started_at, excluded.started_at),
    ended_at = case when excluded.status = 'done' then now() else null end,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'd', v_d, 'status', v_status);
end $$;

-- 直近の入り具合（何日分かまとめて見る）
create or replace function public.api_asakai_recent(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_n int := least(greatest(coalesce((p ->> 'days')::int, 14), 1), 60);
begin
  perform public._asakai_me();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'd', x.d, 'status', coalesce(x.status, 'open'),
      'ok', x.ok, 'ng', x.ng, 'hold', x.hold, 'total', x.total
    ) order by x.d desc)
    from (
      select e.d,
             (select status from public.asakai_days dd where dd.d = e.d) as status,
             count(*) filter (where e.state = 'ok')   as ok,
             count(*) filter (where e.state = 'ng')   as ng,
             count(*) filter (where e.state = 'hold') as hold,
             count(*)                                  as total
      from public.asakai_entries e
      where e.d > public._asakai_today() - v_n
      group by e.d
    ) x
  ), '[]'::jsonb);
end $$;

/* ---------------- 管理（式次第と確認項目を直す。管理者だけ） ---------------- */

create or replace function public.api_admin_asakai_section(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_id text := coalesce(p ->> 'id', '');
begin
  if coalesce(p ->> 'op', 'save') = 'delete' then
    update public.asakai_sections set active = false, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if v_id = '' then v_id := public._new_id(); end if;
  insert into public.asakai_sections (id, name, minutes, speaker, note, sort_order, updated_by)
  values (v_id, left(coalesce(p ->> 'name', ''), 200), coalesce((p ->> 'minutes')::int, 0),
          left(coalesce(p ->> 'speaker', ''), 200), left(coalesce(p ->> 'note', ''), 2000),
          coalesce((p ->> 'sort_order')::double precision, 0), coalesce(a.member_id, ''))
  on conflict (id) do update set
    name = excluded.name, minutes = excluded.minutes, speaker = excluded.speaker,
    note = excluded.note, sort_order = excluded.sort_order, active = true,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_admin_asakai_item(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_id text := coalesce(p ->> 'id', '');
        v_kind text; v_owner text;
begin
  if coalesce(p ->> 'op', 'save') = 'delete' then
    update public.asakai_items set active = false, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if not exists (select 1 from public.asakai_sections where id = coalesce(p ->> 'section_id', '')) then
    raise exception 'その項目はありません';
  end if;
  v_kind := coalesce(nullif(p ->> 'kind', ''), 'check');
  if v_kind not in ('check', 'text') then raise exception '入力の型が違います'; end if;
  v_owner := nullif(coalesce(p ->> 'owner_id', ''), '');
  if v_owner is not null and not exists (select 1 from public.members where id = v_owner) then v_owner := null; end if;
  if v_id = '' then v_id := public._new_id(); end if;
  insert into public.asakai_items (id, section_id, label, hint, kind, owner_id, alert, sort_order, updated_by)
  values (v_id, p ->> 'section_id', left(coalesce(p ->> 'label', ''), 500), left(coalesce(p ->> 'hint', ''), 2000),
          v_kind, v_owner, coalesce((p ->> 'alert')::boolean, false),
          coalesce((p ->> 'sort_order')::double precision, 0), coalesce(a.member_id, ''))
  on conflict (id) do update set
    section_id = excluded.section_id, label = excluded.label, hint = excluded.hint, kind = excluded.kind,
    owner_id = excluded.owner_id, alert = excluded.alert, sort_order = excluded.sort_order, active = true,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- 朝会を使える人を足す／外す
-- ここだけ _asakai_me() を使わない（一覧が空になると、管理者も足せなくなるため）。
-- 管理者かどうかの確かめは、呼び出し口の api_call が先にしている
create or replace function public.api_admin_asakai_member(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._account(); v_m text := coalesce(p ->> 'member_id', '');
begin
  if not exists (select 1 from public.members where id = v_m) then raise exception 'そのメンバーはいません'; end if;
  if coalesce(p ->> 'op', 'add') = 'remove' then
    delete from public.asakai_members where member_id = v_m;
  else
    insert into public.asakai_members (member_id, created_by) values (v_m, coalesce(a.member_id, ''))
      on conflict (member_id) do nothing;
  end if;
  return jsonb_build_object('ok', true, 'member_id', v_m);
end $$;

/* ---------------- 権限（名指しだけ。スキーマ全体では外さない） ---------------- */
revoke all on function
  public._asakai_ok(), public._asakai_me(), public._asakai_today(), public._asakai_date(jsonb),
  public.api_asakai_board(jsonb), public.api_asakai_set(jsonb), public.api_asakai_note(jsonb),
  public.api_asakai_day(jsonb), public.api_asakai_recent(jsonb),
  public.api_admin_asakai_section(jsonb), public.api_admin_asakai_item(jsonb), public.api_admin_asakai_member(jsonb)
from public, anon, authenticated;
