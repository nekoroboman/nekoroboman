/* ============================================================
   管理（式次第・メイン項目・サブ項目を直す。管理者だけ）
   ============================================================ */

-- 管理画面がまるごと読む（しまったものも返す）
create or replace function public.api_admin_asakai_tree(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  perform public._account();
  return jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'minutes', s.minutes, 'speaker', s.speaker,
        'note', s.note, 'sort_order', s.sort_order, 'active', s.active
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

create or replace function public.api_admin_asakai_section(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._account(); v_id text := coalesce(p ->> 'id', '');
begin
  if coalesce(p ->> 'op', 'save') = 'delete' then
    update public.asakai_sections set active = false, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if coalesce(p ->> 'op', 'save') = 'restore' then
    update public.asakai_sections set active = true, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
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

create or replace function public.api_admin_asakai_group(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.app_access := public._account(); v_id text := coalesce(p ->> 'id', '');
begin
  if coalesce(p ->> 'op', 'save') = 'delete' then
    update public.asakai_groups set active = false, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if coalesce(p ->> 'op', 'save') = 'restore' then
    update public.asakai_groups set active = true, updated_at = now(), updated_by = coalesce(a.member_id, '') where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  if not exists (select 1 from public.asakai_sections where id = coalesce(p ->> 'section_id', '')) then
    raise exception 'その式次第はありません';
  end if;
  if v_id = '' then v_id := public._new_id(); end if;
  insert into public.asakai_groups (id, section_id, name, note, sort_order, updated_by)
  values (v_id, p ->> 'section_id', left(coalesce(p ->> 'name', ''), 300),
          left(coalesce(p ->> 'note', ''), 2000),
          coalesce((p ->> 'sort_order')::double precision, 0), coalesce(a.member_id, ''))
  on conflict (id) do update set
    section_id = excluded.section_id, name = excluded.name, note = excluded.note,
    sort_order = excluded.sort_order, active = true,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_admin_asakai_item(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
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
  if v_kind not in ('check', 'text') then raise exception '入力の型が違います'; end if;
  v_owner := nullif(coalesce(p ->> 'owner_id', ''), '');
  if v_owner is not null and not exists (select 1 from public.members where id = v_owner) then v_owner := null; end if;
  if v_id = '' then v_id := public._new_id(); end if;
  insert into public.asakai_items (id, group_id, label, hint, kind, owner_id, alert, sort_order, updated_by)
  values (v_id, p ->> 'group_id', left(coalesce(p ->> 'label', ''), 500), left(coalesce(p ->> 'hint', ''), 2000),
          v_kind, v_owner, coalesce((p ->> 'alert')::boolean, false),
          coalesce((p ->> 'sort_order')::double precision, 0), coalesce(a.member_id, ''))
  on conflict (id) do update set
    group_id = excluded.group_id, label = excluded.label, hint = excluded.hint, kind = excluded.kind,
    owner_id = excluded.owner_id, alert = excluded.alert, sort_order = excluded.sort_order, active = true,
    updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- 朝会を使える人を足す／外す（一覧が空でも管理者が足せるよう _asakai_me は通さない）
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
  public.api_admin_asakai_tree(jsonb), public.api_admin_asakai_section(jsonb),
  public.api_admin_asakai_group(jsonb), public.api_admin_asakai_item(jsonb),
  public.api_admin_asakai_member(jsonb)
from public, anon, authenticated;
