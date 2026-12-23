-- 前の日に加盟店ごとに入れた中身を、次の日の枠へ写す（足すだけ。前の日はそのまま残る）
--   ・「店を選ぶ」の項目で、1つの欄に改行で何店ぶんも書いてあったものは、1店1行に分ける
--   ・すでに中身があるものは触らない（on conflict do nothing）
-- 2026-12-22 → 2026-12-23 で実際に流したもの。日付を変えれば次からも使える。
insert into public.asakai_shared (d, item_id, state, memo, member_id, updated_at, updated_by)
select
  '2026-12-23'::date,
  s.item_id,
  s.state,
  case
    when i.kind = 'store'
     and left(coalesce(s.memo, ''), 1) = '{'
     and (s.memo::jsonb ? 'note')
    then coalesce((
      select jsonb_build_object('rows', jsonb_agg(
               jsonb_build_object(
                 'id', 'r' || substr(md5(s.item_id || x.ord::text), 1, 8),
                 'c', jsonb_build_array('', '', btrim(x.ln))
               ) order by x.ord))::text
      from unnest(string_to_array(coalesce(s.memo::jsonb ->> 'note', ''), E'\n')) with ordinality x(ln, ord)
      where btrim(x.ln) <> ''
    ), s.memo)
    else s.memo
  end,
  s.member_id,
  now(),
  s.updated_by
from public.asakai_shared s
join public.asakai_items i on i.id = s.item_id
where s.d = '2026-12-22'
  and (s.state <> 'todo' or s.memo <> '')
on conflict (d, item_id) do nothing;
