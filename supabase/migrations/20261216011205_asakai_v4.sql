-- 朝会 v4（2026-12-16）
--   ・サブ項目の入力の形を増やす： check / text に加えて table（行を足せる小さな表）と store（店を選ぶ）
--   ・table の列名を asakai_items.cols（カンマ区切り）に持たせる
--   ・store は、店の一覧と指定の予定日・指定日を読むだけで持ってくる（api_asakai_stores）
--   ・表を書くと字数が増えるので、1件のメモの上限を 2000 → 8000 にする

alter table public.asakai_items drop constraint if exists asakai_items_kind_check;
alter table public.asakai_items add constraint asakai_items_kind_check
  check (kind = any (array['check', 'text', 'table', 'store']));

alter table public.asakai_items add column if not exists cols text not null default '';
comment on column public.asakai_items.cols is '表（kind=table）の列の名前。カンマ区切り。store のときは出したい欄の名前';

-- ---------------------------------------------------------------- 画面が読むもの
create or replace function public.api_asakai_board(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.app_access := public._asakai_me(); v_d date := public._asakai_date(p);
        v_prev date; v_carry date;
begin
  select max(d) into v_prev from public.asakai_days where d < v_d;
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
        'kind', i.kind, 'cols', i.cols, 'owner_id', coalesce(i.owner_id, ''),
        'alert', i.alert, 'sort_order', i.sort_order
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
    'prev_notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'section_id', n.section_id, 'member_id', n.member_id, 'today', n.today, 'block', n.block
      ))
      from public.asakai_section_notes n
      where n.d = v_prev and (n.today <> '' or n.block <> '')
    ), '[]'::jsonb)
  );
end $function$;

-- メモの上限を広げる（表はJSONで入るので2000字だと足りない）
create or replace function public.api_asakai_set(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_me text := public._asakai_member(); v_d date := public._asakai_date(p);
        v_item text := coalesce(p ->> 'item_id', ''); v_state text; v_memo text;
begin
  if not exists (select 1 from public.asakai_items where id = v_item) then
    raise exception 'そのサブ項目はありません';
  end if;
  v_state := coalesce(nullif(p ->> 'state', ''), 'todo');
  if v_state not in ('todo', 'ok', 'ng', 'hold') then raise exception '状態の値が違います'; end if;
  v_memo := left(coalesce(p ->> 'memo', ''), 8000);

  insert into public.asakai_days (d, updated_by) values (v_d, v_me) on conflict (d) do nothing;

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
end $function$;

-- ---------------------------------------------------------------- 店の一覧（読むだけ）
-- 直営もFCも出す。指定の「提出の期限・予定」「提出した日」「指定日」は、入っていればそのまま持ってくる。
-- 入っていなければ画面で手入力する。ここでは一切書き込まない。
create or replace function public.api_asakai_stores(p jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
begin
  perform public._asakai_me();
  return jsonb_build_object(
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id,
        'name', st.name,
        'company', coalesce(o.name, ''),
        'direct', (st.business_type::text = 'direct'),
        'status', st.status::text,
        'desig', coalesce((
          select jsonb_agg(jsonb_build_object(
            'category', coalesce(d.category::text, ''),
            'service', coalesce(d.service_type, ''),
            'deadline', d.submit_deadline,
            'planned', d.submit_planned,
            'submitted', d.submitted_on,
            'designated', d.designated_on
          ) order by coalesce(d.designated_on, d.submitted_on, d.submit_planned, d.submit_deadline) desc nulls last)
          from public.office_designations d
          where d.store_id = st.id
            and (d.submit_deadline is not null or d.submit_planned is not null
                 or d.submitted_on is not null or d.designated_on is not null)
        ), '[]'::jsonb)
      ) order by (st.business_type::text = 'direct'), coalesce(o.name, ''), st.name)
      from public.stores st
      left join public.organizations o on o.id = st.organization_id
    ), '[]'::jsonb)
  );
end $function$;

-- ---------------------------------------------------------------- 項目を直す画面が読むもの
create or replace function public.api_admin_asakai_tree(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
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
        'cols', i.cols, 'owner_id', coalesce(i.owner_id, ''), 'alert', i.alert,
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
end $function$;

create or replace function public.api_admin_asakai_item(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.app_access := public._account(); v_id text := coalesce(p ->> 'id', '');
        v_kind text; v_owner text;
begin
  if coalesce(p ->> 'op', 'save') = 'delete' then
    update public.asakai_items set active = false, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if coalesce(p ->> 'op', 'save') = 'restore' then
    update public.asakai_items set active = true, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if not exists (select 1 from public.asakai_groups where id = coalesce(p ->> 'group_id', '')) then
    raise exception 'そのメイン項目はありません';
  end if;
  v_kind := coalesce(nullif(p ->> 'kind', ''), 'check');
  if v_kind not in ('check', 'text', 'table', 'store') then raise exception '入力の型が違います'; end if;
  v_owner := nullif(coalesce(p ->> 'owner_id', ''), '');
  if v_owner is not null and not exists (select 1 from public.members where id = v_owner) then v_owner := null; end if;
  if v_id = '' then v_id := public._new_id(); end if;
  insert into public.asakai_items (id, group_id, label, hint, kind, cols, owner_id, alert, sort_order, updated_by)
  values (v_id, p ->> 'group_id', left(coalesce(p ->> 'label', ''), 500), left(coalesce(p ->> 'hint', ''), 2000),
          v_kind, left(coalesce(p ->> 'cols', ''), 500), v_owner, coalesce((p ->> 'alert')::boolean, false),
          coalesce((p ->> 'sort_order')::double precision, 0), coalesce(a.member_id, ''))
  on conflict (id) do update set
    group_id = excluded.group_id, label = excluded.label, hint = excluded.hint, kind = excluded.kind,
    cols = excluded.cols, owner_id = excluded.owner_id, alert = excluded.alert,
    sort_order = excluded.sort_order, active = true,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;

revoke all on function public.api_asakai_board(jsonb) from public, anon, authenticated;
revoke all on function public.api_asakai_set(jsonb) from public, anon, authenticated;
revoke all on function public.api_asakai_stores(jsonb) from public, anon, authenticated;
revoke all on function public.api_admin_asakai_tree(jsonb) from public, anon, authenticated;
revoke all on function public.api_admin_asakai_item(jsonb) from public, anon, authenticated;
