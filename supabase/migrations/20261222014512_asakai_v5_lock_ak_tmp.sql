-- 移行に使った下書きの表が、公開スキーマに RLS なしで残っていた。
-- 朝会の中身が入っているので、まず入口を閉じる（本部以外から読めない状態にする）。
-- 🔴 公開スキーマ（public）に作った表は、既定で anon / authenticated から読める。
--    下書きでも必ず RLS を有効にして権限を外すか、使い終わったその場で落とすこと。
alter table public._ak_tmp enable row level security;
revoke all on table public._ak_tmp from anon, authenticated;
