-- 朝会 v5 その1：これまでの「人ごとの入力」をそのまま控えに残す（1件も消さない）
create table if not exists public.asakai_entries_person (like public.asakai_entries including all);
comment on table public.asakai_entries_person is '2026-12-18 より前の、人ごとに分かれていた入力の控え（読むだけ）';
insert into public.asakai_entries_person select * from public.asakai_entries on conflict do nothing;
alter table public.asakai_entries_person enable row level security;
