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
    { id: 's5', name: '⑤ 黒川FB時間', minutes: 5, speaker: '', note: '', kind: 'feedback', sort_order: 5, active: true }
  ];
  var groups = [
    { id: 'g101', section_id: 's1', name: '新規指定', note: '', sort_order: 1, active: true },
    { id: 'g102', section_id: 's1', name: '変更届', note: '', sort_order: 2, active: true },
    { id: 'g201', section_id: 's2', name: '加盟状況', note: '請求の計算の土台。ここが空だと金額がずれる', sort_order: 1, active: true },
    { id: 'g202', section_id: 's2', name: '請求', note: '', sort_order: 2, active: true },
    { id: 'g203', section_id: 's2', name: '入金', note: '', sort_order: 3, active: true },
    { id: 'g301', section_id: 's3', name: '配信と予算', note: '', sort_order: 1, active: true },
    { id: 'g501', section_id: 's5', name: '判断を返す', note: '', sort_order: 1, active: true }
  ];
  var items = [
    { id: 'i101', group_id: 'g101', label: '新店が、それぞれどの段階か', hint: '例：書類づくり → 事前協議 → 提出 → 補正 → 指定', kind: 'check', alert: false, sort_order: 1, active: true, used: 4 },
    { id: 'i102', group_id: 'g101', label: '今週に役所の締め日があるか', hint: '締め日を過ぎると指定が1か月ずれる', kind: 'check', alert: true, sort_order: 2, active: true, used: 2 },
    { id: 'i104', group_id: 'g102', label: '変更届の期限が「要設定」のまま残っていないか', hint: '例：サービス提供責任者の変更／運営規程の変更', kind: 'check', alert: false, sort_order: 1, active: true, used: 0 },
    { id: 'i201', group_id: 'g201', label: '契約種別が入っているか（通常／ライセンス）', hint: '空のままだと、店が見つからないときに「通常」で計算される', kind: 'check', alert: true, sort_order: 1, active: true, used: 9 },
    { id: 'i213', group_id: 'g202', label: '未請求（ロイヤリティ以外の請求もれ）が無いか', hint: '例：スポットで対応した費用／立て替えたもの', kind: 'check', alert: false, sort_order: 3, active: true, used: 1 },
    { id: 'i214', group_id: 'g202', label: '取りこぼし（前月までの請求し忘れ）が無いか', hint: '例：請求書を作ったが送っていない／計上し忘れ／金額が違っていた', kind: 'check', alert: true, sort_order: 4, active: true, used: 0 },
    { id: 'i221', group_id: 'g203', label: '未入金があるか', hint: 'あれば ChatWork で案内する（誰に・いつまでに）', kind: 'check', alert: true, sort_order: 1, active: true, used: 3 },
    { id: 'i301', group_id: 'g301', label: '消化金額と残予算', hint: '媒体ごとに見る', kind: 'text', alert: false, sort_order: 1, active: true, used: 5 },
    { id: 'i501', group_id: 'g501', label: '①〜④で出た「詰まり」に判断を返す', hint: 'ここで出た決定は、その場でタスク台帳に入れる', kind: 'check', alert: false, sort_order: 1, active: true, used: 6 }
  ];
  var members = [
    { id: 'm1', name: 'わたし', color: '' }, { id: 'm2', name: 'たろう', color: '' },
    { id: 'm3', name: 'じろう', color: '' }, { id: 'm4', name: 'さぶろう', color: '' }
  ];

  var store = {
    // ★同じサブ項目に、別の人が別のことを書いている（上書きされないことを見る）
    entries: [
      { item_id: 'i214', member_id: 'm2', state: 'ng', memo: '先月ぶんの請求書を1件送っていない', updated_at: ago(12) },
      { item_id: 'i214', member_id: 'm3', state: 'hold', memo: '金額の確認待ち。午後に見る', updated_at: ago(6) },
      { item_id: 'i201', member_id: 'm2', state: 'ok', memo: '', updated_at: ago(30) },
      { item_id: 'i101', member_id: 'm1', state: 'ok', memo: '2件は提出まで終わった', updated_at: ago(45) }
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
              entries: JSON.parse(JSON.stringify(store.entries)),
              notes: JSON.parse(JSON.stringify(store.notes)),
              prev_notes: JSON.parse(JSON.stringify(store.prevNotes)),
              feedback: JSON.parse(JSON.stringify(store.feedback)),
              carry: [
                { item_id: 'i102', member_id: 'm2', state: 'ng', memo: '締め日が今週の金曜', d: PREV },
                { item_id: 'i221', member_id: 'm3', state: 'hold', memo: '1件だけ返事待ち', d: PREV }
              ]
            } });
          }
          if (fn === 'api_asakai_set') {
            var hit = null;
            store.entries.forEach(function (e) { if (e.item_id === p.item_id && e.member_id === 'm1') hit = e; });
            if (p.state === 'todo' && !p.memo) {
              store.entries = store.entries.filter(function (e) { return !(e.item_id === p.item_id && e.member_id === 'm1'); });
              console.log('[stub] set(消す) ' + p.item_id);
              return Promise.resolve({ data: { ok: true, cleared: true } });
            }
            if (!hit) { hit = { item_id: p.item_id, member_id: 'm1' }; store.entries.push(hit); }
            hit.state = p.state; hit.memo = p.memo; hit.updated_at = new Date().toISOString();
            console.log('[stub] set ' + p.item_id + ' ' + p.state + ' ' + JSON.stringify(p.memo));
            return Promise.resolve({ data: { ok: true } });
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
                m2: [{ name: 'たろう', editing: 'i201' }],
                m3: [{ name: 'じろう', editing: '' }]
              };
            }
          };
        },
        removeChannel: function () { }
      };
    }
  };
})();
