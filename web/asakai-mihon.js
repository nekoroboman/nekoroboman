/* ============================================================
   朝会の「見本」の画面（asakai-mihon.html だけが読む）
   ・本物のデータベースにはつながらない。中身は全部 架空
   ・ほかの人が書いたときに、どう出るかを見てもらうためのもの
   ・本物の asakai.js をそのまま動かすので、見た目と動きは本番と同じ
   ============================================================ */
(function () {
  var ago = function (min) { return new Date(Date.now() - min * 60000).toISOString(); };
  function pad2(x) { return (x < 10 ? '0' : '') + x; }
  function ymd(shiftDays) {
    var t = new Date(Date.now() + (new Date().getTimezoneOffset() + 540) * 60000);
    t.setDate(t.getDate() + (shiftDays || 0));
    return t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate());
  }
  // 「前回」は3日前から数えて、土日を飛ばした平日（週明けの見え方になる）
  function prevWeekday() {
    for (var k = 3; k < 10; k++) {
      var d = new Date(Date.now() + (new Date().getTimezoneOffset() + 540) * 60000);
      d.setDate(d.getDate() - k);
      var w = d.getDay();
      if (w !== 0 && w !== 6) return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    return ymd(-3);
  }
  var TODAY = ymd(0), PREV = prevWeekday();

  var sections = [
    { id: 's1', name: '① 指定申請の進捗管理', minutes: 2, speaker: 'たろう・じろう', note: '', kind: 'normal', sort_order: 1, active: true },
    { id: 's2', name: '② 請求・入金・加盟状況の確認', minutes: 4, speaker: 'たろう', note: '加盟状況 → 請求 → 入金 の順', kind: 'normal', sort_order: 2, active: true },
    { id: 's3', name: '③ 採用・広告 運用状況の確認', minutes: 2, speaker: '', note: '', kind: 'normal', sort_order: 3, active: true },
    { id: 's5', name: '⑤ 管理者フィードバック', minutes: 5, speaker: '管理者', note: '', kind: 'feedback', sort_order: 5, active: true }
  ];
  var groups = [
    { id: 'g101', section_id: 's1', name: '新規指定', note: '', sort_order: 1, active: true },
    { id: 'g102', section_id: 's1', name: '変更届', note: '', sort_order: 2, active: true },
    { id: 'g199', section_id: 's1', name: 'その他', note: '', sort_order: 99, active: true },
    { id: 'g201', section_id: 's2', name: '加盟状況', note: '請求の計算の土台。ここが空だと金額がずれる', sort_order: 1, active: true },
    { id: 'g202', section_id: 's2', name: '請求', note: '', sort_order: 2, active: true },
    { id: 'g203', section_id: 's2', name: '入金', note: '', sort_order: 3, active: true },
    { id: 'g301', section_id: 's3', name: '配信と予算', note: '', sort_order: 1, active: true },
    { id: 'g399', section_id: 's3', name: 'その他', note: '', sort_order: 99, active: true },
    { id: 'g501', section_id: 's5', name: '判断を返す', note: '', sort_order: 1, active: true }
  ];
  var items = [
    { id: 'i101', group_id: 'g101', label: '新店が、それぞれどの段階か', hint: '例：店を選ぶと、入っていれば提出の期限・提出した日・指定日が出る。出ていなければ下に手で書く', kind: 'store', cols: '', alert: false, sort_order: 1, active: true, used: 4 },
    { id: 'i106', group_id: 'g101', label: 'アクションプランが全項目書けているか', hint: '例：提出日の3日前に完成させる。その日から逆算して、何日前に誰へ声をかけるかまで書く', kind: 'table', cols: 'いつ,誰に,何を', alert: true, sort_order: 2, active: true, used: 0 },
    { id: 'i102', group_id: 'g101', label: '今週中に役所の指定日があるか', hint: '例：指定申請の担当が確認する。法人と店を選び、何月までにを日付で入れる', kind: 'store', cols: '', alert: true, sort_order: 3, active: true, used: 2 },
    { id: 'i104', group_id: 'g102', label: '変更届の期限が「要設定」のまま残っていないか', hint: '例：サービス提供責任者の変更／運営規程の変更', kind: 'check', cols: '', alert: false, sort_order: 1, active: true, used: 0 },
    { id: 'i107', group_id: 'g102', label: '直営店の変更届が今どうなっているか', hint: '例：代行するぶんも直営のぶんも、ここに店を選んで手で書く', kind: 'store', cols: '', alert: false, sort_order: 2, active: true, used: 0 },
    { id: 'i199', group_id: 'g199', label: 'その他 確認事項', hint: '例：この項目に入らない気づき・相談', kind: 'text', cols: '', alert: false, sort_order: 1, active: true, used: 0 },
    { id: 'i206', group_id: 'g201', label: '加盟の状況（法人 × 何加盟 × フェーズ）', hint: '例：フェーズ1「この契約内容で大丈夫ですか」を確認してもらう → 2 契約日を確認 → 3 期限を決めて請求書を出す → 4 入金', kind: 'table', cols: '法人,加盟数,フェーズ=予定/フェーズ1 契約内容の確認/フェーズ2 契約日の確認/フェーズ3 請求書の発行（期限つき）/フェーズ4 入金/見送り,契約日', alert: true, sort_order: 1, active: true, used: 0 },
    { id: 'i201', group_id: 'g201', label: '契約種別が入っているか（通常／ライセンス）', hint: '空のままだと、店が見つからないときに「通常」で計算される', kind: 'check', cols: '', alert: true, sort_order: 3, active: true, used: 9 },
    { id: 'i213', group_id: 'g202', label: '未請求（依頼が来ていて、請求書がまだ作れていないもの）', hint: '例：10時のチャット確認が終わってから書いて、タスクを確定させる', kind: 'table', cols: '区分,相手,中身,金額', alert: true, sort_order: 3, active: true, used: 1 },
    { id: 'i221', group_id: 'g203', label: '未入金の一覧（区分ごと）', hint: '例：区分はロイヤリティ・備品／Web広告／加盟金／その他', kind: 'table', cols: '区分,相手,金額,期日', alert: true, sort_order: 1, active: true, used: 3 },
    { id: 'i222', group_id: 'g203', label: '未入金を確認したか', hint: '例：銀行によって入金が見えるタイミングが違うので、「ステータスが最新か」では見ない', kind: 'check', cols: '', alert: true, sort_order: 2, active: true, used: 0 },
    { id: 'i307', group_id: 'g301', label: '法人 × 広告名 の オン／オフ', hint: '例：いま運用している法人と、その法人が出している広告を全部出す', kind: 'table', cols: '法人,広告名,オン／オフ', alert: true, sort_order: 1, active: true, used: 0 },
    { id: 'i301', group_id: 'g301', label: '消化金額と残予算', hint: '媒体ごとに見る', kind: 'text', cols: '', alert: false, sort_order: 2, active: true, used: 5 },
    { id: 'i399', group_id: 'g399', label: 'その他 確認事項', hint: '例：この項目に入らない気づき・相談', kind: 'text', cols: '', alert: false, sort_order: 1, active: true, used: 0 },
    { id: 'i501', group_id: 'g501', label: '①〜④で出た「詰まり」に判断を返す', hint: 'ここで出た決定は、その場でタスク台帳に入れる', kind: 'check', cols: '', alert: false, sort_order: 1, active: true, used: 6 }
  ];
  // 見本の店（全部 架空）
  var mihonStores = [
    { id: 'st1', name: 'さくら店', company: 'あおぞら合同会社', direct: false, status: 'preparing',
      desig: [{ category: '介護', service: '訪問介護', deadline: ymd(9), planned: ymd(7), submitted: null, designated: null }] },
    { id: 'st2', name: 'こもれび店', company: 'みどり株式会社', direct: false, status: 'open',
      desig: [{ category: '障害', service: '居宅介護', deadline: null, planned: null, submitted: ymd(-20), designated: ymd(5) }] },
    { id: 'st3', name: 'ひなた店', company: 'ひかり合同会社', direct: false, status: 'preparing', desig: [] },
    { id: 'st4', name: 'もみじ店', company: '（直営）', direct: true, status: 'open', desig: [] }
  ];
  var members = [
    { id: 'm1', name: 'わたし', color: '' }, { id: 'm2', name: 'たろう', color: '' },
    { id: 'm3', name: 'じろう', color: '' }, { id: 'm4', name: 'さぶろう', color: '' }
  ];

  var store = {
    // ★同じサブ項目に、別の人が別のことを書いている（上書きされないことを見る）
    // ★みんなで書く枠（日×サブ項目で1つ。全員が同じものを直す）
    shared: [
      { item_id: 'i206', state: 'ok', member_id: 'm2', updated_at: ago(8), memo: JSON.stringify({ rows: [
        { id: 'rA1', c: ['あおぞら合同会社', '2', 'フェーズ2 契約日の確認', ''] },
        { id: 'rA2', c: ['みどり株式会社', '1', 'フェーズ3 請求書の発行（期限つき）', '2027-01-05'] }
      ] }) },
      { item_id: 'i213', state: 'ng', member_id: 'm3', updated_at: ago(6), memo: JSON.stringify({ rows: [
        { id: 'rB1', c: ['Web広告', 'あおぞら合同会社', '11月ぶん', '88,000'] },
        { id: 'rB2', c: ['加盟金', 'みどり株式会社', '2回目', '1,100,000'] }
      ] }) },
      { item_id: 'i307', state: 'ok', member_id: 'm2', updated_at: ago(8), memo: JSON.stringify({ rows: [
        { id: 'rC1', c: ['あおぞら合同会社', '求人媒体A', 'オン'] },
        { id: 'rC2', c: ['あおぞら合同会社', 'SNS広告', 'オフ'] },
        { id: 'rC3', c: ['みどり株式会社', '求人媒体A', 'オン'] }
      ] }) },
      { item_id: 'i201', state: 'ok', member_id: 'm2', updated_at: ago(30), memo: '' },
      { item_id: 'i101', state: 'hold', member_id: 'm3', updated_at: ago(20), memo: JSON.stringify({ rows: [
        { id: 'rS1', c: ['さくら店（あおぞら合同会社）', '2027-01', '人員配置の表がまだ'] },
        { id: 'rS2', c: ['こもれび店（みどり株式会社）', '', '障害は提出まで終わった'] },
        { id: 'rS3', c: ['ひなた店（ひかり合同会社）', '2027-02', '事前協議はこれから'] }
      ] }) }
    ],
    // 前回（見本では前の平日）に書かれていたこと。きょうのぶんと見くらべる
    prevShared: [
      { item_id: 'i101', state: 'ng', member_id: 'm2', updated_at: ago(1500), memo: JSON.stringify({ rows: [
        { id: 'rP1', c: ['さくら店（あおぞら合同会社）', '2027-01', '書類づくり中'] },
        { id: 'rP2', c: ['こもれび店（みどり株式会社）', '', '補正の返事待ち'] }
      ] }) },
      { item_id: 'i206', state: 'ok', member_id: 'm2', updated_at: ago(1500), memo: JSON.stringify({ rows: [
        { id: 'rQ1', c: ['あおぞら合同会社', '2', 'フェーズ1 契約内容の確認', ''] },
        { id: 'rQ2', c: ['みどり株式会社', '1', 'フェーズ3 請求書の発行（期限つき）', '2027-01-05'] }
      ] }) },
      { item_id: 'i301', state: 'todo', member_id: 'm3', updated_at: ago(1500), memo: '消化 12万／残 8万' }
    ],
    // 人ごとに分かれていたころの入力（2026-12-17まで）。読むだけで、枠へ取り込める
    entries: [
      { item_id: 'i101', member_id: 'm2', state: 'ok',
        memo: JSON.stringify({ store: 'st2', label: 'こもれび店（みどり株式会社）', when: '', note: '障害は提出まで終わった' }),
        updated_at: ago(45) }
    ],
    notes: [
      { section_id: 's1', member_id: 'm1', yday: '1件が提出まで進んだ', today: '残り1件の書類を見る', block: '', updated_at: ago(40) },
      { section_id: 's1', member_id: 'm2', yday: '金曜に出した補正が通った', today: '次の1件の事前協議', block: '役所の担当が不在', updated_at: ago(9) },
      { section_id: 's2', member_id: 'm3', yday: '金・土で請求書を8件作った', today: '残り4件と送付', block: '', updated_at: ago(5) }
    ],
    // 前回（金曜）に「今日やる」と書いたこと
    prevNotes: [
      { section_id: 's1', member_id: 'm2', today: '補正の返事を取りに行く', block: '' },
      { section_id: 's2', member_id: 'm3', today: '請求書を作り始める', block: '金額の確認が1件とまっている' }
    ],
    // ⑤ メンバーへのフィードバック（誰が誰に）
    feedback: [
      { section_id: 's5', from_id: 'm2', to_id: 'm1', body: '先週の持ち越しが減っていて助かりました', updated_at: ago(4) },
      { section_id: 's5', from_id: 'm1', to_id: 'm3', body: '請求の取りこぼしを自分で見つけたのが良い。次も同じ目で', updated_at: ago(3) },
      { section_id: 's5', from_id: 'm2', to_id: 'm3', body: '金曜の報告が具体的でした', updated_at: ago(2) }
    ],
    day: { d: TODAY, status: 'open', note: '', started_at: ago(6) }
  };

  var presenceCb = null;
  window.HONBU_CONFIG = { url: 'https://example.test', key: 'stub' };
  window.supabase = {
    createClient: function () {
      return {
        auth: {
          getSession: function () { return Promise.resolve({ data: { session: { user: { email: 'stub' } } } }); },
          onAuthStateChange: function () { },
          signInWithPassword: function () { return Promise.resolve({ error: null }); }
        },
        rpc: function (name, args) {
          var fn = args.p_fn, p = args.p || {};
          if (fn === 'api_asakai_board') {
            return Promise.resolve({ data: {
              d: p.d || TODAY, today: TODAY,
              prev_d: PREV, carry_d: PREV,
              me: { member_id: 'm1', is_admin: true },
              members: members, day: store.day,
              sections: sections, groups: groups, items: items,
              shared: JSON.parse(JSON.stringify(store.shared)),
              prev_shared: JSON.parse(JSON.stringify(store.prevShared)),
              entries: JSON.parse(JSON.stringify(store.entries)),
              notes: JSON.parse(JSON.stringify(store.notes)),
              prev_notes: JSON.parse(JSON.stringify(store.prevNotes)),
              feedback: JSON.parse(JSON.stringify(store.feedback)),
              carry: [
                { item_id: 'i102', member_id: 'm2', state: 'ng', memo: '締め日が今週の金曜', d: PREV },
                { item_id: 'i221', member_id: 'm3', state: 'hold', memo: JSON.stringify({ rows: [{ id: 'rZ1', c: ['Web広告', 'あおぞら合同会社', '88,000', '12/25'] }] }), d: PREV }
              ]
            } });
          }
          if (fn === 'api_asakai_stores') {
            return Promise.resolve({ data: { stores: JSON.parse(JSON.stringify(mihonStores)) } });
          }
          if (fn === 'api_asakai_set') {
            var hit = null;
            store.shared.forEach(function (e) { if (e.item_id === p.item_id) hit = e; });
            if (!hit) { hit = { item_id: p.item_id, state: 'todo', memo: '' }; store.shared.push(hit); }
            if (p.state !== undefined) hit.state = p.state;
            if (p.memo !== undefined) hit.memo = p.memo;
            hit.member_id = 'm1'; hit.updated_at = new Date().toISOString();
            console.log('[stub] set ' + p.item_id + ' ' + hit.state + ' ' + JSON.stringify(hit.memo));
            return Promise.resolve({ data: { ok: true } });
          }
          if (fn === 'api_asakai_row') {
            var box = null;
            store.shared.forEach(function (e) { if (e.item_id === p.item_id) box = e; });
            if (!box) { box = { item_id: p.item_id, state: 'todo', memo: '' }; store.shared.push(box); }
            var obj = { rows: [] };
            try { var j = JSON.parse(box.memo || '{}'); if (j && j.rows) obj = j; } catch (e2) { obj = { rows: [] }; }
            obj.rows = (obj.rows || []).filter(function (r) { return !(p.op === 'del' && r.id === p.row_id); });
            if (p.op !== 'del') {
              var found = false;
              obj.rows.forEach(function (r) { if (r.id === p.row_id) { r.c = p.cells; found = true; } });
              if (!found) obj.rows.push({ id: p.row_id, c: p.cells });
            }
            box.memo = JSON.stringify(obj);
            box.member_id = 'm1'; box.updated_at = new Date().toISOString();
            console.log('[stub] row ' + p.item_id + ' ' + p.row_id + ' ' + (p.op === 'del' ? '消す' : JSON.stringify(p.cells)));
            return Promise.resolve({ data: { ok: true, memo: box.memo } });
          }
          if (fn === 'api_asakai_note') { console.log('[stub] note ' + p.section_id); return Promise.resolve({ data: { ok: true } }); }
          if (fn === 'api_asakai_feedback') {
            store.feedback = store.feedback.filter(function (f) {
              return !(f.section_id === p.section_id && f.from_id === 'm1' && f.to_id === p.to_id);
            });
            if (p.body) {
              store.feedback.push({ section_id: p.section_id, from_id: 'm1', to_id: p.to_id, body: p.body, updated_at: new Date().toISOString() });
            }
            console.log('[stub] feedback → ' + p.to_id + ' ' + JSON.stringify(p.body));
            return Promise.resolve({ data: { ok: true, cleared: !p.body, to_id: p.to_id } });
          }
          if (fn === 'api_asakai_day') { store.day.status = p.status; store.day.ended_at = new Date().toISOString(); return Promise.resolve({ data: { ok: true } }); }
          if (fn === 'api_admin_asakai_tree') {
            return Promise.resolve({ data: {
              sections: JSON.parse(JSON.stringify(sections)),
              groups: JSON.parse(JSON.stringify(groups)),
              items: JSON.parse(JSON.stringify(items)),
              members: members.map(function (m) { return { id: m.id, name: m.name, asakai: true }; })
            } });
          }
          if (fn.indexOf('api_admin_asakai_') === 0) {
            console.log('[stub] ' + fn + ' ' + JSON.stringify(p));
            return Promise.resolve({ data: { ok: true, id: p.id || ('new-' + Math.random().toString(36).slice(2, 7)) } });
          }
          return Promise.resolve({ data: null });
        },
        channel: function () {
          return {
            on: function (kind, opts, cb) { if (kind === 'presence') presenceCb = cb; return this; },
            subscribe: function (cb) { setTimeout(function () { cb('SUBSCRIBED'); }, 60); return this; },
            track: function (st) {
              window.__track = st;
              setTimeout(function () { if (presenceCb) presenceCb(); }, 20);
              return Promise.resolve('ok');
            },
            presenceState: function () {
              return {
                m1: [{ name: 'わたし', editing: (window.__track || {}).editing || '' }],
                m2: [{ name: 'たろう', editing: 'i206#rA1#2' }],
                m3: [{ name: 'じろう', editing: 'i101#メモ' }]
              };
            }
          };
        },
        removeChannel: function () { }
      };
    }
  };
})();
