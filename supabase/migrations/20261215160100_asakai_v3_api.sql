/* ============================================================
   朝会 ― board にフィードバックと「前回の朝会の日」を足す
   平日の朝にやるので、月曜の「前回」は金曜になる。日はデータから決める（曜日で決め打ちしない）
   ============================================================ */

create or replace function public.api_asakai_board(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_prev date; v_carry date;
begin
  -- 前回の朝会の日（土日をまたぐと、金曜になる）
  select max(d) into v_prev from public.asakai_days where d < v_d;
  -- 持ち越しを拾う日（入力が残っている直近の日）
  select max(d) into v_carry from public.asakai_entries where d < v_d;

  return jsonb_build_object(
    'd', v_d,
    'today', public._asakai_today(),
    'prev_d', v_prev,
    'carry_d', v_carry,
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
        'note', s.note, 'kind', s.kind, 'sort_order', s.sort_order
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
    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object(
        'section_id', f.section_id, 'from_id', f.from_id, 'to_id', f.to_id,
        'body', f.body, 'updated_at', f.updated_at
      ) order by f.to_id, f.updated_at)
      from public.asakai_feedback f where f.d = v_d
    ), '[]'::jsonb),
    'carry', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', e.item_id, 'member_id', e.member_id, 'state', e.state, 'memo', e.memo, 'd', e.d
      ))
      from public.asakai_entries e
      where e.d = v_carry and e.state in ('ng', 'hold')
    ), '[]'::jsonb),
    -- 前回の「今日やる」。週明けに「金曜に言っていたこと」をそのまま出す
    'prev_notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'section_id', n.section_id, 'member_id', n.member_id, 'today', n.today, 'block', n.block
      ))
      from public.asakai_section_notes n
      where n.d = v_prev and (n.today <> '' or n.block <> '')
    ), '[]'::jsonb)
  );
end $$;

/* ---------------- 式次第の「かたち」を直せるようにする ---------------- */

create or replace function public.api_admin_asakai_section(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._account(); v_id text := coalesce(p ->> 'id', ''); v_kind text;
begin
  if coalesce(p ->> 'op', 'save') = 'delete' then
    update public.asakai_sections set active = false, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if coalesce(p ->> 'op', 'save') = 'restore' then
    update public.asakai_sections set active = true, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  v_kind := coalesce(nullif(p ->> 'kind', ''), 'normal');
  if v_kind not in ('normal', 'feedback') then raise exception '式次第のかたちが違います'; end if;
  if v_id = '' then v_id := public._new_id(); end if;
  insert into public.asakai_sections (id, name, minutes, speaker, note, kind, sort_order, updated_by)
  values (v_id, left(coalesce(p ->> 'name', ''), 200), coalesce((p ->> 'minutes')::int, 0),
          left(coalesce(p ->> 'speaker', ''), 200), left(coalesce(p ->> 'note', ''), 2000),
          v_kind, coalesce((p ->> 'sort_order')::double precision, 0), coalesce(a.member_id, ''))
  on conflict (id) do update set
    name = excluded.name, minutes = excluded.minutes, speaker = excluded.speaker,
    note = excluded.note, kind = excluded.kind, sort_order = excluded.sort_order, active = true,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_admin_asakai_tree(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  perform public._account();
  return jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'minutes', s.minutes, 'speaker', s.speaker,
        'note', s.note, 'kind', s.kind, 'sort_order', s.sort_order, 'active', s.active
      ) order by s.sort_order)
      from public.asakai_sections s
    ), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'section_id', g.section_id, 'name', g.name, 'note', g.note,
        'sort_order', g.sort_order, 'active', g.active
      ) order by g.sort_order)
      from public.asakai_groups g
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'group_id', i.group_id, 'label', i.label, 'hint', i.hint, 'kind', i.kind,
        'owner_id', coalesce(i.owner_id, ''), 'alert', i.alert,
        'sort_order', i.sort_order, 'active', i.active,
        'used', (select count(*) from public.asakai_entries e where e.item_id = i.id)
      ) order by i.sort_order)
      from public.asakai_items i
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name,
        'asakai', exists (select 1 from public.asakai_members am where am.member_id = m.id)
      ) order by m.sort_order)
      from public.members m where m.active
    ), '[]'::jsonb)
  );
end $$;

revoke all on function
  public.api_asakai_board(jsonb), public.api_admin_asakai_section(jsonb), public.api_admin_asakai_tree(jsonb)
from public, anon, authenticated;
