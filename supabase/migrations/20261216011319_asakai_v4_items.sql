-- 朝会 v4：2026-12-16 の見直しを、式次第・メイン項目・サブ項目に反映する
--   ・消した項目は active=false（しまう）。入力があっても中身は残る
--   ・足した項目・変えた項目は label / hint / kind / cols を入れ直す
--   ・補足（hint）には実際の出来事を書かない。「例：〜」の一般的な書き方にする

-- ⑤ の名前
update public.asakai_sections
set name = '⑤ 管理者フィードバック', speaker = '管理者', updated_at = now()
where id = 's5';

-- ---------------- ① 指定申請 ----------------
-- 本部アプリの登録はいらない
update public.asakai_groups set active = false, updated_at = now() where id = 'g103';
update public.asakai_items  set active = false, updated_at = now() where id = 'i105';

update public.asakai_items set
  label = '新店が、それぞれどの段階か',
  hint  = '例：店を選ぶと、入っていれば提出の期限・提出した日・指定日が出る。出ていなければ下に手で書く',
  kind = 'store', cols = '', sort_order = 1, updated_at = now()
where id = 'i101';

insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i106', 'g101', 'アクションプランが全項目書けているか',
  '例：提出日の3日前に完成させる。その日から逆算して、何日前に誰へ声をかけるかまで書く',
  'table', 'いつ,誰に,何を', true, 2, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, cols = excluded.cols, alert = excluded.alert, sort_order = excluded.sort_order,
  active = true, updated_at = now();

update public.asakai_items set
  label = '今週中に役所の指定日があるか',
  hint  = '例：指定申請の担当が確認する。法人と店を選び、何月までにを日付で入れる。締め日を過ぎると1か月ずれる',
  kind = 'store', cols = '', alert = true, sort_order = 3, updated_at = now()
where id = 'i102';

update public.asakai_items set
  label = '提出書類の食い違いが残っていないか',
  hint  = '例：必要なフェーズだけ書く。人員配置と申請書が合っていない、名簿に辞退者が残っている、常勤換算が足りない',
  kind = 'text', alert = true, sort_order = 4, updated_at = now()
where id = 'i103';

update public.asakai_items set sort_order = 1, updated_at = now() where id = 'i104';

insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i107', 'g102', '直営店の変更届が今どうなっているか',
  '例：代行するぶんも直営のぶんも、ここに店を選んで手で書く。「◯◯の変更を出していて、今◯◯待ち」',
  'store', '', false, 2, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, cols = excluded.cols, alert = excluded.alert, sort_order = excluded.sort_order,
  active = true, updated_at = now();

insert into public.asakai_groups (id, section_id, name, note, sort_order, updated_by)
values ('g199', 's1', 'その他', '', 99, 'system')
on conflict (id) do update set section_id = excluded.section_id, name = excluded.name,
  sort_order = excluded.sort_order, active = true, updated_at = now();
insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i199', 'g199', 'その他 確認事項', '例：この項目に入らない気づき・相談', 'text', '', false, 1, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, active = true, updated_at = now();

-- ---------------- ② 請求・入金・加盟状況 ----------------
update public.asakai_items set active = false, updated_at = now() where id in ('i202', 'i203', 'i205', 'i214', 'i224', 'i225');

insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i206', 'g201', '加盟の状況（法人 × 何加盟 × 状態）',
  '例：状態は「予定」「確定」「そうじゃない」から選ぶ。確定しているものは契約日を入れる',
  'table', '法人,加盟数,状態,契約日', true, 1, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, cols = excluded.cols, alert = excluded.alert, sort_order = excluded.sort_order,
  active = true, updated_at = now();

insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i207', 'g201', '開業予定の店と、請求がいつから始まるか',
  '例：2027-01-01 以降の加盟は、ロイヤリティが初月から・加盟金500万（税別／ライセンスは550万）。それより前の加盟はロイヤリティ3か月目から・加盟金330万',
  'table', '法人,店,開業予定,請求開始', false, 2, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, cols = excluded.cols, alert = excluded.alert, sort_order = excluded.sort_order,
  active = true, updated_at = now();

update public.asakai_items set sort_order = 3, updated_at = now() where id = 'i201';
update public.asakai_items set sort_order = 4, updated_at = now() where id = 'i204';

update public.asakai_items set
  label = '未請求（依頼が来ていて、請求書がまだ作れていないもの）',
  hint  = '例：10時のチャット確認が終わってから書いて、タスクを確定させる',
  kind = 'table', cols = '区分,相手,中身,金額', alert = true, sort_order = 3, updated_at = now()
where id = 'i213';

update public.asakai_items set
  label = '未入金の一覧（区分ごと）',
  hint  = '例：区分はロイヤリティ・備品／Web広告／加盟金／その他',
  kind = 'table', cols = '区分,相手,金額,期日', alert = true, sort_order = 1, updated_at = now()
where id = 'i221';

update public.asakai_items set
  label = '未入金を確認したか',
  hint  = '例：銀行によって入金が見えるタイミングが違うので、「ステータスが最新か」では見ない',
  kind = 'check', alert = true, sort_order = 2, updated_at = now()
where id = 'i222';

update public.asakai_items set
  label = '確認した入金を反映させたか',
  hint  = '例：請求書側の入金日と、請求一覧表（入金側）の両方に入れる',
  kind = 'check', alert = false, sort_order = 3, updated_at = now()
where id = 'i223';

insert into public.asakai_groups (id, section_id, name, note, sort_order, updated_by)
values ('g299', 's2', 'その他', '', 99, 'system')
on conflict (id) do update set section_id = excluded.section_id, name = excluded.name,
  sort_order = excluded.sort_order, active = true, updated_at = now();
insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i299', 'g299', 'その他 確認事項', '例：請求書のミスがないか。この項目に入らない気づき・相談', 'text', '', false, 1, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, active = true, updated_at = now();

-- ---------------- ③ 採用・広告 ----------------
update public.asakai_items  set active = false, updated_at = now() where id in ('i304', 'i305', 'i306');
update public.asakai_groups set active = false, updated_at = now() where id = 'g303';

insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i307', 'g301', '法人 × 広告名 の オン／オフ',
  '例：いま運用している法人と、その法人が出している広告を全部出す。これで止まっているものも分かる',
  'table', '法人,広告名,オン／オフ', true, 1, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, cols = excluded.cols, alert = excluded.alert, sort_order = excluded.sort_order,
  active = true, updated_at = now();

update public.asakai_items set sort_order = 2, updated_at = now() where id = 'i301';

insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i308', 'g302', '応募のスプレッドシートが今日も平常通り動いているか',
  '例：動いていれば ◯、止まっていれば ✕ を押して、何が起きているかを書く',
  'check', '', true, 1, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, cols = excluded.cols, alert = excluded.alert, sort_order = excluded.sort_order,
  active = true, updated_at = now();

update public.asakai_items set sort_order = 2, updated_at = now() where id = 'i302';
update public.asakai_items set
  label = '応募者の共有もれ・返事待ちがないか',
  hint  = '例：返事が遅いと落ちるので、誰が・いつまでに返すかまで決める',
  sort_order = 3, updated_at = now()
where id = 'i303';

insert into public.asakai_groups (id, section_id, name, note, sort_order, updated_by)
values ('g399', 's3', 'その他', '', 99, 'system')
on conflict (id) do update set section_id = excluded.section_id, name = excluded.name,
  sort_order = excluded.sort_order, active = true, updated_at = now();
insert into public.asakai_items (id, group_id, label, hint, kind, cols, alert, sort_order, updated_by)
values ('i399', 'g399', 'その他 確認事項', '例：この項目に入らない気づき・相談', 'text', '', false, 1, 'system')
on conflict (id) do update set group_id = excluded.group_id, label = excluded.label, hint = excluded.hint,
  kind = excluded.kind, active = true, updated_at = now();

-- ---------------- ④ 個人タスク ----------------
update public.asakai_items set
  label = 'その他 確認事項',
  hint  = '例：この項目に入らない気づき・相談',
  kind = 'text', alert = false, sort_order = 3, updated_at = now()
where id = 'i403';
