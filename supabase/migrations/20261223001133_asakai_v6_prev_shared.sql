-- 朝会 v6：前回書いた中身を、その日の画面にも出せるようにする
--   ・prev_shared … 前回（中身のある直近の日）のサブ項目の中身をまるごと返す
--   ・carry_d … 「中身のある」直近の日で決める（空の行しかない日を前回にしない）

create or replace function public.api_asakai_board(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_prev date; v_carry date;
begin
  select max(d) into v_prev from public.asakai_days where d < v_d;
  select max(d) into v_carry from public.asakai_shared
   where d < v_d and (state <> 'todo' or memo <> '');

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
        'kind', i.kind, 'cols', i.cols, 'owner_id', coalesce(i.owner_id, ''),
        'alert', i.alert, 'sort_order', i.sort_order
      ) order by i.group_id, i.sort_order)
      from public.asakai_items i
      join public.asakai_groups g on g.id = i.group_id
      join public.asakai_sections s on s.id = g.section_id
      where i.active and g.active and s.active
    ), '[]'::jsonb),
    'shared', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', s.item_id, 'state', s.state, 'memo', s.memo,
        'member_id', coalesce(s.member_id, ''), 'updated_at', s.updated_at
      ) order by s.item_id)
      from public.asakai_shared s where s.d = v_d
    ), '[]'::jsonb),
    'prev_shared', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', s.item_id, 'state', s.state, 'memo', s.memo,
        'member_id', coalesce(s.member_id, ''), 'updated_at', s.updated_at
      ) order by s.item_id)
      from public.asakai_shared s
      where s.d = v_carry and (s.state <> 'todo' or s.memo <> '')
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
        'item_id', s.item_id, 'member_id', coalesce(s.member_id, ''), 'state', s.state, 'memo', s.memo, 'd', s.d
      ))
      from public.asakai_shared s
      where s.d = v_carry and s.state in ('ng', 'hold')
    ), '[]'::jsonb),
    'prev_notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'section_id', n.section_id, 'member_id', n.member_id, 'today', n.today, 'block', n.block
      ))
      from public.asakai_section_notes n
      where n.d = v_prev and (n.today <> '' or n.block <> '')
    ), '[]'::jsonb)
  );
end $function$;

revoke all on function public.api_asakai_board(jsonb) from public, anon, authenticated;
