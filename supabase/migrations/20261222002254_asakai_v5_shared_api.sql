-- 朝会 v5：みんなで書く枠の読み書き
--   api_asakai_set … 枠まるごと（状態だけ・中身だけ でも直せる）
--   api_asakai_row … 表の1行だけ（2人が別の行を直しても消し合わない）
--   api_asakai_board … 枠（shared）と、これまでの人ごとの入力（entries）の両方を返す

create or replace function public.api_asakai_set(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_me text := public._asakai_member(); v_d date := public._asakai_date(p);
        v_item text := coalesce(p ->> 'item_id', '');
        v_cur record; v_s text; v_m text;
begin
  if not exists (select 1 from public.asakai_items where id = v_item) then
    raise exception 'そのサブ項目はありません';
  end if;

  select * into v_cur from public.asakai_shared where d = v_d and item_id = v_item;

  -- 送られてこなかったほうは、いまの中身をそのまま残す
  v_s := coalesce(p ->> 'state', v_cur.state, 'todo');
  if v_s not in ('todo', 'ok', 'ng', 'hold') then raise exception '状態の値が違います'; end if;
  v_m := coalesce(p ->> 'memo', v_cur.memo, '');
  if length(v_m) > 8000 then raise exception '中身が長すぎます（8000字まで）'; end if;

  insert into public.asakai_days (d, updated_by) values (v_d, v_me) on conflict (d) do nothing;

  insert into public.asakai_shared (d, item_id, member_id, state, memo, updated_by)
  values (v_d, v_item, v_me, v_s, v_m, v_me)
  on conflict (d, item_id) do update
    set state = excluded.state, memo = excluded.memo, member_id = excluded.member_id,
        updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'd', v_d, 'item_id', v_item);
end $function$;

create or replace function public.api_asakai_row(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_me text := public._asakai_member(); v_d date := public._asakai_date(p);
        v_item text := coalesce(p ->> 'item_id', '');
        v_row text := coalesce(p ->> 'row_id', '');
        v_del boolean := coalesce(p ->> 'op', '') = 'del';
        v_cells jsonb := coalesce(p -> 'cells', '[]'::jsonb);
        v_txt text; v_obj jsonb; v_rows jsonb; v_new jsonb; v_state text;
begin
  if v_row = '' then raise exception '行がありません'; end if;
  if not exists (select 1 from public.asakai_items where id = v_item and kind = 'table') then
    raise exception 'その項目は表ではありません';
  end if;
  insert into public.asakai_days (d, updated_by) values (v_d, v_me) on conflict (d) do nothing;

  select s.memo, s.state into v_txt, v_state
  from public.asakai_shared s where s.d = v_d and s.item_id = v_item;

  begin v_obj := coalesce(v_txt, '')::jsonb; exception when others then v_obj := null; end;
  if v_obj is null or jsonb_typeof(v_obj) <> 'object' then v_obj := jsonb_build_object('rows', '[]'::jsonb); end if;
  v_rows := coalesce(v_obj -> 'rows', '[]'::jsonb);
  if jsonb_typeof(v_rows) <> 'array' then v_rows := '[]'::jsonb; end if;

  select coalesce(jsonb_agg(x.val order by x.ord), '[]'::jsonb) into v_new
  from jsonb_array_elements(v_rows) with ordinality x(val, ord)
  where not (v_del and x.val ->> 'id' = v_row);

  if not v_del then
    if exists (select 1 from jsonb_array_elements(v_new) y where y ->> 'id' = v_row) then
      select coalesce(jsonb_agg(
               case when x.val ->> 'id' = v_row
                    then jsonb_build_object('id', v_row, 'c', v_cells)
                    else x.val end order by x.ord), '[]'::jsonb)
      into v_new from jsonb_array_elements(v_new) with ordinality x(val, ord);
    else
      v_new := v_new || jsonb_build_array(jsonb_build_object('id', v_row, 'c', v_cells));
    end if;
  end if;

  v_obj := jsonb_set(v_obj, '{rows}', v_new);
  if length(v_obj::text) > 8000 then raise exception '表が大きすぎます（8000字まで）。行を減らしてください'; end if;

  insert into public.asakai_shared (d, item_id, member_id, state, memo, updated_by)
  values (v_d, v_item, v_me, coalesce(v_state, 'todo'), v_obj::text, v_me)
  on conflict (d, item_id) do update
    set memo = excluded.memo, member_id = excluded.member_id,
        updated_at = now(), updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'memo', v_obj::text);
end $function$;

create or replace function public.api_asakai_board(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_prev date; v_carry date;
begin
  select max(d) into v_prev from public.asakai_days where d < v_d;
  select max(d) into v_carry from public.asakai_shared where d < v_d;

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

revoke all on function public.api_asakai_set(jsonb) from public, anon, authenticated;
revoke all on function public.api_asakai_row(jsonb) from public, anon, authenticated;
revoke all on function public.api_asakai_board(jsonb) from public, anon, authenticated;
