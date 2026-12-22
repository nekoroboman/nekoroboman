-- 朝会 v5 その2：人ごとに分かれていた入力を、1つの枠ぶんにまとめた下書きを作る
-- 表の項目は全員の行をつなげ、それ以外は新しいものを土台に、ほかの人の書いた中身を後ろへつなげる
-- （この下書きは その3 の最後に落とす）
create table public._ak_tmp as
select distinct on (e.d, e.item_id) e.*
from public.asakai_entries e
order by e.d, e.item_id, e.updated_at desc;

-- 🔴 public に作った表は、既定で anon / authenticated から読める。
--    下書きでも朝会の中身が入るので、作ったその場で閉じる
alter table public._ak_tmp enable row level security;
revoke all on table public._ak_tmp from anon, authenticated;

update public._ak_tmp t
set memo = (
  select jsonb_build_object('rows', coalesce(jsonb_agg(
            jsonb_build_object('id', 'r' || substr(md5(e.member_id || t.item_id || x.ord::text), 1, 8), 'c', x.val)
            order by e.updated_at, x.ord), '[]'::jsonb))::text
  from public.asakai_entries e
  cross join lateral jsonb_array_elements(
    case when left(coalesce(e.memo, ''), 1) = '[' then e.memo::jsonb else '[]'::jsonb end
  ) with ordinality x(val, ord)
  where e.d = t.d and e.item_id = t.item_id
)
where exists (select 1 from public.asakai_items i where i.id = t.item_id and i.kind = 'table');

update public._ak_tmp t
set memo = case
    when left(coalesce(t.memo, ''), 1) = '{'
      then jsonb_set(t.memo::jsonb, '{note}',
           to_jsonb(coalesce(nullif(coalesce(t.memo::jsonb ->> 'note', ''), '') || ' ／ ', '') || x.extra))::text
    else coalesce(nullif(coalesce(t.memo, ''), '') || ' ／ ', '') || x.extra
  end
from (
  select e.d, e.item_id, string_agg(
      coalesce(m.name, '') || 'さん：' ||
      case when left(coalesce(e.memo, ''), 1) = '{' then coalesce(e.memo::jsonb ->> 'note', '')
           else coalesce(e.memo, '') end,
      ' ／ ' order by e.updated_at) extra
  from public.asakai_entries e
  left join public.members m on m.id = e.member_id
  where not exists (
    select 1 from public._ak_tmp t2
    where t2.d = e.d and t2.item_id = e.item_id and t2.member_id = e.member_id)
  group by e.d, e.item_id
) x
where x.d = t.d and x.item_id = t.item_id
  and not exists (select 1 from public.asakai_items i where i.id = t.item_id and i.kind = 'table');
