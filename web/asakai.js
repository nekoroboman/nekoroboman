/* ============================================================
   朝会（あさかい）― 毎朝の進捗確認を入力する画面
   ・本部タスク（index.html）と同じログイン・同じデータベースを使う
   ・3段：式次第（①〜⑤）→ メイン項目 → サブ項目
   ・入力は人ごとに保存する。だから、ほかの人が同じサブ項目に別のことを書いても
     あとの人の内容で上書きされない。「誰がこう書いた」が全部そのまま残る
   ・確認項目の中身はデータベースにある。このファイルには書かない
   ============================================================ */
(function () {
  'use strict';

  var cfg = window.HONBU_CONFIG || {};
  var sb = window.supabase.createClient(cfg.url, cfg.key, {
    // 本部タスクと同じ鍵なので、あちらでログインしていればそのまま入れる
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'honbu-task-auth:' + cfg.url },
  });

  var root = document.getElementById('app');

  /* ---------------- 小さな道具 ---------------- */

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function pad(x) { return (x < 10 ? '0' : '') + x; }
  function todayJst() {
    var t = new Date(Date.now() + (new Date().getTimezoneOffset() + 540) * 60000);
    return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
  }
  function shiftDay(d, n) {
    var p = d.split('-'); var t = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    t.setUTCDate(t.getUTCDate() + n);
    return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
  }
  function weekday(d) {
    var p = d.split('-');
    return ['日', '月', '火', '水', '木', '金', '土'][new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()];
  }
  function hhmm(iso) {
    if (!iso) return '';
    var t = new Date(iso);
    if (isNaN(t)) return '';
    var j = new Date(t.getTime() + (t.getTimezoneOffset() + 540) * 60000);
    return pad(j.getHours()) + ':' + pad(j.getMinutes());
  }
  function mmdd(d) {
    var p = String(d || '').split('-');
    return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : '';
  }
  function dayLabel(d) { return d ? mmdd(d) + '（' + weekday(d) + '）' : ''; }
  // 平日の朝にやるので、月曜の「前回」は金曜になる。日はデータから決める
  function prevLabel() {
    var pv = S.board && S.board.prev_d;
    if (!pv) return '前回から動いた';
    if (pv === shiftDay(S.d, -1)) return '昨日動いた';
    return '前回 ' + dayLabel(pv) + ' から動いた';
  }
  function errText(e) {
    return String((e && e.message) || e || 'エラーが起きました').replace(/^Error:\s*/, '');
  }
  var snackTimer = null;
  function snack(msg) {
    var old = document.querySelector('.ak-snack');
    if (old) old.remove();
    var n = el('div', { class: 'ak-snack', text: msg });
    document.body.appendChild(n);
    clearTimeout(snackTimer);
    snackTimer = setTimeout(function () { n.remove(); }, 4000);
  }
  function call(fn, payload) {
    return sb.rpc('api_call', { p_fn: fn, p: payload || {} }).then(function (r) {
      if (r.error) throw new Error(r.error.message || 'エラーが起きました');
      return r.data;
    });
  }

  /* ---------------- 状態 ---------------- */

  var S = {
    d: todayJst(),
    board: null,
    closed: {},          // たたんだ式次第
    editing: {},         // ほかの人が入力中: 欄のキー -> [名前]
    here: [],            // いま開いている人
    conn: 'つなぎ中',
    busy: {},            // 保存中の印
    timer: null,         // { secId, name, minutes, endAt, paused, leftMs, beeped }
    editingItem: {},     // ほかの人が入力中: サブ項目id -> [名前]
    stores: [],          // 店の一覧（kind=store のサブ項目があるときだけ読む）
  };
  var chan = null, tick = null;

  function meId() { return (S.board && S.board.me && S.board.me.member_id) || ''; }

  /* ---------------- ログイン ---------------- */

  function showLogin(msg) {
    clear(root);
    var email = el('input', { type: 'email', placeholder: 'メールアドレス', autocomplete: 'username', required: 'required' });
    var pass = el('input', { type: 'password', placeholder: 'パスワード', autocomplete: 'current-password', required: 'required' });
    var err = el('div', { class: 'ak-err', text: msg || '' });
    var btn = el('button', { class: 'btn primary', type: 'submit', text: 'ログイン' });
    var form = el('form', {
      onsubmit: function (ev) {
        ev.preventDefault();
        btn.disabled = true; err.textContent = '';
        sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value }).then(function (r) {
          btn.disabled = false;
          if (r.error) { err.textContent = /invalid/i.test(r.error.message) ? 'メールアドレスかパスワードが違います' : r.error.message; return; }
          start();
        });
      },
    }, [
      el('h1', { text: '朝会' }),
      el('div', { class: 'muted', text: '本部タスクと同じアカウントでログインします' }),
      email, pass, err, btn,
      el('a', { class: 'btn text', href: 'index.html', text: '本部タスクへ' }),
    ]);
    root.appendChild(el('div', { class: 'ak-login' }, [form]));
  }

  /* ---------------- 読み込み ---------------- */

  function load() {
    return call('api_asakai_board', { d: S.d }).then(function (b) {
      S.board = b;
      return needStores() ? loadStores() : null;
    }).then(function () {
      render();
    });
  }

  // 「店を選ぶ」サブ項目があるときだけ、店の一覧を読む
  function needStores() {
    var it = (S.board && S.board.items) || [];
    for (var k = 0; k < it.length; k++) if (it[k].kind === 'store') return true;
    return false;
  }
  function loadStores() {
    if (S.stores.length) return Promise.resolve();
    return call('api_asakai_stores', {}).then(function (r) {
      S.stores = (r && r.stores) || [];
    }).catch(function () {
      S.stores = [];   // 読めなくても、手入力で先に進める
    });
  }

  /* ---------------- 保存（打ち終わってから送る・自分のぶんだけ） ---------------- */

  var saveTimers = {};
  function saveSoon(key, ms, fn) {
    clearTimeout(saveTimers[key]);
    saveTimers[key] = setTimeout(fn, ms);
  }

  function setEntry(itemId, patch) {
    var cur = theBox(itemId);
    var body = { d: S.d, item_id: itemId };
    if (patch.state !== undefined) body.state = patch.state;
    if (patch.memo !== undefined) body.memo = patch.memo;
    var nextS = patch.state !== undefined ? patch.state : cur.state;
    var nextM = patch.memo !== undefined ? patch.memo : (cur.memo || '');
    // 中身が変わっていないなら送らない（押し直し・画面から離れただけのとき）
    if (nextS === cur.state && nextM === (cur.memo || '') && cur.updated_at) return Promise.resolve();
    if (nextS === 'todo' && nextM === '' && !cur.updated_at) return Promise.resolve();

    // 画面を先に変える（待たせない）
    cur.state = nextS; cur.memo = nextM;
    cur.member_id = meId(); cur.updated_at = new Date().toISOString();
    putBox(cur);
    S.busy[itemId] = true; paintFoot(itemId);
    return call('api_asakai_set', body).then(function () {
      delete S.busy[itemId]; paintFoot(itemId); paintCounts();
    }, function (e) {
      delete S.busy[itemId]; paintFoot(itemId);
      snack('保存できませんでした: ' + errText(e));
    });
  }

  // 表は行ごとに送る。ほかの人が別の行を直していても消し合わない
  function setRow(itemId, rowId, cells, del) {
    var body = { d: S.d, item_id: itemId, row_id: rowId };
    if (del) body.op = 'del'; else body.cells = cells;
    S.busy[itemId] = true; paintFoot(itemId);
    return call('api_asakai_row', body).then(function (r) {
      delete S.busy[itemId];
      var b = theBox(itemId);
      b.memo = (r && r.memo) || '';
      b.member_id = meId(); b.updated_at = new Date().toISOString();
      putBox(b);
      paintFoot(itemId); paintCounts();
    }, function (e) {
      delete S.busy[itemId]; paintFoot(itemId);
      snack('保存できませんでした: ' + errText(e));
    });
  }

  function saveNote(secId, field, value) {
    var n = myNote(secId);
    n[field] = value;
    putNote(n);
    return call('api_asakai_note', {
      d: S.d, section_id: secId, yday: n.yday || '', today: n.today || '', block: n.block || '',
    }).catch(function (e) { snack('保存できませんでした: ' + errText(e)); });
  }

  /* ---------------- データの出し入れ（人ごと） ---------------- */

  function allShared() { return S.board.shared || (S.board.shared = []); }
  function allEntries() { return S.board.entries || (S.board.entries = []); }
  function allNotes() { return S.board.notes || (S.board.notes = []); }

  // みんなで書く枠（その日 × サブ項目 で1つ。直せるのは全員）
  function theBox(itemId) {
    var list = allShared();
    for (var i = 0; i < list.length; i++) if (list[i].item_id === itemId) return list[i];
    var n = { item_id: itemId, member_id: '', state: 'todo', memo: '', updated_at: null };
    list.push(n); return n;
  }
  function putBox(b) {
    var list = allShared();
    for (var i = 0; i < list.length; i++) if (list[i].item_id === b.item_id) { list[i] = b; return; }
    list.push(b);
  }
  // 人ごとに分かれていたころの入力（2026-12-17まで）。読むだけで、枠へ取り込める
  function oldEntriesOf(itemId) {
    return allEntries().filter(function (e) {
      return e.item_id === itemId && (e.state !== 'todo' || (e.memo || '') !== '');
    });
  }

  function notesOf(secId) {
    return allNotes().filter(function (n) { return n.section_id === secId; });
  }
  function otherNotes(secId) {
    var me = meId();
    return notesOf(secId).filter(function (n) {
      return n.member_id !== me && ((n.yday || '') + (n.today || '') + (n.block || '')) !== '';
    });
  }
  function myNote(secId) {
    var me = meId(), list = allNotes();
    for (var i = 0; i < list.length; i++) if (list[i].section_id === secId && list[i].member_id === me) return list[i];
    var n = { section_id: secId, member_id: me, yday: '', today: '', block: '' };
    list.push(n); return n;
  }
  function putNote(n) {
    var list = allNotes();
    for (var i = 0; i < list.length; i++) {
      if (list[i].section_id === n.section_id && list[i].member_id === n.member_id) { list[i] = n; return; }
    }
    list.push(n);
  }
  function dropNote(secId, memberId) {
    var list = allNotes();
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].section_id === secId && list[i].member_id === memberId) list.splice(i, 1);
    }
  }

  /* --- メンバーへのフィードバック（⑤のような「かたち = feedback」の式次第） --- */

  function allFb() { return S.board.feedback || (S.board.feedback = []); }
  function myFb(secId, toId) {
    var me = meId(), list = allFb();
    for (var i = 0; i < list.length; i++) {
      if (list[i].section_id === secId && list[i].from_id === me && list[i].to_id === toId) return list[i];
    }
    var n = { section_id: secId, from_id: me, to_id: toId, body: '', updated_at: null };
    list.push(n); return n;
  }
  function fbTo(secId, toId) {           // その人あてに、ほかの人が書いたもの
    var me = meId();
    return allFb().filter(function (f) {
      return f.section_id === secId && f.to_id === toId && f.from_id !== me && (f.body || '') !== '';
    });
  }
  function fbForMe(secId) {              // 自分あてに届いたもの
    var me = meId();
    return allFb().filter(function (f) {
      return f.section_id === secId && f.to_id === me && (f.body || '') !== '';
    });
  }
  function putFb(f) {
    var list = allFb();
    for (var i = 0; i < list.length; i++) {
      if (list[i].section_id === f.section_id && list[i].from_id === f.from_id && list[i].to_id === f.to_id) {
        list[i] = f; return;
      }
    }
    list.push(f);
  }
  function dropFb(secId, fromId, toId) {
    var list = allFb();
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].section_id === secId && list[i].from_id === fromId && list[i].to_id === toId) list.splice(i, 1);
    }
  }
  function saveFb(secId, toId, body) {
    var f = myFb(secId, toId);
    if ((f.body || '') === body) return Promise.resolve();
    f.body = body; f.updated_at = new Date().toISOString();
    putFb(f);
    return call('api_asakai_feedback', { d: S.d, section_id: secId, to_id: toId, body: body })
      .then(function (r) { if (r && r.cleared) dropFb(secId, meId(), toId); })
      .catch(function (e) { snack('保存できませんでした: ' + errText(e)); });
  }

  // 前回の「今日やる・詰まり」（週明けは金曜に言っていたこと）
  function prevNotesOf(secId) {
    return ((S.board && S.board.prev_notes) || []).filter(function (n) { return n.section_id === secId; });
  }

  function memberName(id) {
    var ms = (S.board && S.board.members) || [];
    for (var i = 0; i < ms.length; i++) if (ms[i].id === id) return ms[i].name;
    return '';
  }
  function nameOrSomeone(id) { return memberName(id) || '（だれか）'; }
  function whoSan(id) { var n = memberName(id); return n ? n + 'さん' : '（だれか）'; }
  function itemById(id) {
    var its = (S.board && S.board.items) || [];
    for (var i = 0; i < its.length; i++) if (its[i].id === id) return its[i];
    return null;
  }
  function groupsOf(secId) {
    return ((S.board && S.board.groups) || []).filter(function (g) { return g.section_id === secId; });
  }
  function itemsOf(groupId) {
    return ((S.board && S.board.items) || []).filter(function (i) { return i.group_id === groupId; });
  }
  function itemsOfSection(secId) {
    var out = [];
    groupsOf(secId).forEach(function (g) { out = out.concat(itemsOf(g.id)); });
    return out;
  }

  // そのサブ項目の「いちばん重い状態」（全員ぶんをまとめた見た目）
  var WEIGHT = { todo: 0, ok: 1, hold: 2, ng: 3 };
  function aggState(itemId) { return theBox(itemId).state || 'todo'; }

  // 入力されているか（表は行が1つでもあれば入力あり）
  function isFilled(i) {
    var b = theBox(i.id);
    return b.state !== 'todo' || memoPlain(i, b.memo) !== '';
  }

  /* ---------------- リアルタイム ---------------- */

  function connect() {
    if (chan) { sb.removeChannel(chan); chan = null; }
    var me = meId() || ('guest-' + Math.random().toString(36).slice(2, 8));
    chan = sb.channel('asakai:' + S.d, { config: { presence: { key: me } } });

    // みんなで書く枠は、ほかの人が直したらその場で入れ替える。
    // 自分が打っている最中の欄は作り直さないので、カーソルが飛ばない（paintItem の中で見ている）
    chan.on('postgres_changes', { event: '*', schema: 'public', table: 'asakai_shared' }, function (m) {
      var row = m['new'] && m['new'].item_id ? m['new'] : null;
      var old = m.old || {};
      var key = row || old;
      if (key.d && String(key.d).slice(0, 10) !== S.d) return;     // ほかの日は関係ない
      if (row && (row.updated_by || '') === me) return;             // 自分のぶんは反映済み
      if (row) putBox({
        item_id: row.item_id, member_id: row.member_id, state: row.state,
        memo: row.memo, updated_at: row.updated_at,
      });
      paintItem(key.item_id || '');
      paintCounts();
    });

    chan.on('postgres_changes', { event: '*', schema: 'public', table: 'asakai_section_notes' }, function (m) {
      var row = m['new'] && m['new'].section_id ? m['new'] : null;
      var old = m.old || {};
      var key = row || old;
      if (key.d && String(key.d).slice(0, 10) !== S.d) return;
      if ((key.member_id || '') === me) return;
      if (m.eventType === 'DELETE' || !row) dropNote(old.section_id, old.member_id);
      else putNote({
        section_id: row.section_id, member_id: row.member_id,
        yday: row.yday, today: row.today, block: row.block, updated_at: row.updated_at,
      });
      paintOtherNotes(key.section_id || '');
    });

    chan.on('postgres_changes', { event: '*', schema: 'public', table: 'asakai_feedback' }, function (m) {
      var row = m['new'] && m['new'].section_id ? m['new'] : null;
      var old = m.old || {};
      var key = row || old;
      if (key.d && String(key.d).slice(0, 10) !== S.d) return;
      if ((key.from_id || '') === me) return;
      if (m.eventType === 'DELETE' || !row) dropFb(old.section_id, old.from_id, old.to_id);
      else putFb({
        section_id: row.section_id, from_id: row.from_id, to_id: row.to_id,
        body: row.body, updated_at: row.updated_at,
      });
      if ((key.to_id || '') === me) paintFbMine(key.section_id);
      else paintFbTo(key.section_id, key.to_id);
    });

    // 式次第・項目そのものが変わったとき、その日の開始終了が変わったときは読み直す
    ['asakai_days', 'asakai_sections', 'asakai_groups', 'asakai_items'].forEach(function (t) {
      chan.on('postgres_changes', { event: '*', schema: 'public', table: t }, function (m) {
        var row = m['new'] || m.old || {};
        if (row.d && String(row.d).slice(0, 10) !== S.d) return;
        if (row.updated_by && row.updated_by === me) return;
        saveSoon('reload', 600, reloadWhenIdle);
      });
    });

    chan.on('presence', { event: 'sync' }, function () {
      var st = chan.presenceState() || {};
      var here = [], editing = {}, byItem = {};
      Object.keys(st).forEach(function (k) {
        var m = (st[k] || [])[0] || {};
        here.push({ id: k, name: m.name || memberName(k) || '（だれか）' });
        // 「入力中」はほかの人のぶんだけ出す（自分のカーソルは見えているので要らない）
        if (m.editing && k !== me) {
          var nm = m.name || memberName(k) || '';
          (editing[m.editing] = editing[m.editing] || []).push(nm);
          var it = String(m.editing).split('#')[0];
          if (byItem[it]) { if (byItem[it].indexOf(nm) < 0) byItem[it].push(nm); } else byItem[it] = [nm];
        }
      });
      S.here = here; S.editing = editing; S.editingItem = byItem;
      paintWho(); paintEditing();
    });

    chan.subscribe(function (status) {
      if (status === 'SUBSCRIBED') {
        S.conn = 'つながっています';
        chan.track({ name: memberName(me) || 'わたし', editing: '' });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        S.conn = 'つなぎ直しています';
      } else if (status === 'CLOSED') {
        S.conn = '切れています';
      }
      paintConn();
    });
  }

  // 自分が打っている最中は作り直さない（カーソルが飛ぶため）。手が止まってから入れ替える
  function reloadWhenIdle() {
    var a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) {
      saveSoon('reload', 1500, reloadWhenIdle);
      return;
    }
    load().catch(function () {});
  }

  // key は サブ項目id、または 「サブ項目id#行id#列」「サブ項目id#欄の名前」
  function trackEditing(key) {
    if (!chan) return;
    try { chan.track({ name: memberName(meId()) || 'わたし', editing: key || '' }); } catch (e) { /* つながる前 */ }
  }

  /* ---------------- 画面 ---------------- */

  function render() {
    if (S.stores.length) storeDatalist();
    var b = S.board;
    clear(root);

    var bar = el('i');
    var who = el('div', { class: 'ak-who' });
    var connPill = el('span', { class: 'ak-pill', text: S.conn });
    var donePill = el('span', { class: 'ak-pill' });
    var dateInput = el('input', {
      type: 'date', value: S.d,
      onchange: function (ev) { go(ev.target.value || todayJst()); },
    });

    var top = el('div', { class: 'ak-top' }, [
      el('div', { class: 'ak-top-row' }, [
        el('div', { class: 'ak-title' }, [
          document.createTextNode('朝会'),
          el('small', { text: '毎朝の進捗確認' }),
        ]),
        el('div', { class: 'ak-date' }, [
          el('button', { class: 'ak-nav', title: '前の日', text: '‹', onclick: function () { go(shiftDay(S.d, -1)); } }),
          dateInput,
          el('button', { class: 'ak-nav', title: '次の日', text: '›', onclick: function () { go(shiftDay(S.d, 1)); } }),
        ]),
        el('span', { class: 'ak-pill', text: '（' + weekday(S.d) + '）' }),
        S.d !== todayJst() ? el('button', { class: 'btn text sm', text: '今日へ', onclick: function () { go(todayJst()); } }) : null,
        donePill,
        b.day && b.day.status === 'done' ? el('span', { class: 'ak-pill ok', text: '終わりました ' + hhmm(b.day.ended_at) }) : null,
        el('a', { class: 'btn text sm', href: 'asakai-mihon.html', title: '架空の中身で、ほかの人が書いたときの出かたを見る', text: '見本' }),
        b.me && b.me.is_admin
          ? el('a', { class: 'btn outline sm', href: 'asakai-kanri.html', text: '項目を直す' }) : null,
        connPill,
        who,
      ]),
      el('div', { class: 'ak-bar' }, [bar]),
    ]);

    var wrap = el('div', { class: 'ak-wrap' });
    var body = el('div', { class: 'ak-body' }, [wrap]);

    // 前の日からの持ち越し（誰が残したかも出す）
    var carry = (b.carry || []).filter(function (c) { return itemById(c.item_id); });
    if (carry.length) {
      wrap.appendChild(el('div', { class: 'ak-carry' }, [
        el('b', {
          text: '前回' + (b.carry_d ? ' ' + dayLabel(b.carry_d) + ' に' : '')
            + '「要対応・保留」で残ったもの（' + carry.length + '件）',
        }),
        el('ul', {}, carry.map(function (c) {
          var it = itemById(c.item_id);
          var t = memoPlain(it, c.memo);
          return el('li', {
            text: (c.state === 'ng' ? '要対応: ' : '保留: ') + it.label
              + '　— ' + whoSan(c.member_id)
              + (t ? '「' + t + '」' : ''),
          });
        })),
      ]));
    }

    (b.sections || []).forEach(function (s) { wrap.appendChild(sectionNode(s)); });

    if (!(b.sections || []).length) {
      wrap.appendChild(el('div', { class: 'ak-carry', text: '式次第がまだ入っていません。「項目を直す」から足してください。' }));
    }

    // 下の帯：タイマーと「終わる」
    var timerLabel = el('span', { class: 'ak-timer', text: '--:--' });
    var timerName = el('span', { class: 'muted', text: 'タイマーなし' });
    var pauseBtn = el('button', {
      class: 'btn text sm', text: '一時停止',
      onclick: function () { if (S.timer && S.timer.paused) resumeTimer(); else pauseTimer(); },
    });
    var stopBtn = el('button', { class: 'btn text sm', text: '止める', onclick: stopTimer });
    var timerCtl = el('span', { class: 'ak-timer-ctl' }, [pauseBtn, stopBtn]);
    var nextBtn = el('button', { class: 'btn outline sm', text: '次の項目へ', onclick: nextTimer });
    var elapsed = el('span', { class: 'ak-elapsed muted' });
    var foot = el('div', { class: 'ak-foot' }, [
      timerLabel, timerName, timerCtl, nextBtn,
      el('div', { class: 'grow' }),
      elapsed,
      (b.day && b.day.started_at) || (b.day && b.day.status === 'done') ? null
        : el('button', { class: 'btn outline sm', text: '朝会を始める', onclick: function () { setDay('open'); } }),
      el('a', { class: 'btn text sm', href: 'index.html', text: '本部タスク' }),
      b.day && b.day.status === 'done'
        ? el('button', { class: 'btn outline sm', text: 'もう一度開く', onclick: function () { setDay('open'); } })
        : el('button', { class: 'btn primary sm', text: '朝会を終わる', onclick: function () { setDay('done'); } }),
    ]);

    root.appendChild(el('div', { class: 'ak' }, [top, body, foot]));

    // 画面の部品を覚えておいて、あとは部分だけ塗り替える
    S.nodes = {
      bar: bar, who: who, conn: connPill, done: donePill,
      timerLabel: timerLabel, timerName: timerName, timerCtl: timerCtl,
      pause: pauseBtn, next: nextBtn, elapsed: elapsed,
    };
    paintWho(); paintConn(); paintCounts(); paintTimer(); paintElapsed(); paintSecTimers(); paintEditing();
  }

  /* --- 式次第（①〜⑤） --- */

  function sectionNode(s) {
    var isClosed = !!S.closed[s.id];
    var n = myNote(s.id);

    // 上からメイン項目 → （⑤のようなところは）フィードバック → いちばん下に報告
    var bodyNode = el('div', { class: 'ak-sec-body' });
    groupsOf(s.id).forEach(function (g) { bodyNode.appendChild(groupNode(g)); });
    if (s.kind === 'feedback') bodyNode.appendChild(feedbackNode(s));
    bodyNode.appendChild(el('div', { class: 'ak-report' }, [
      el('div', { class: 'ak-report-head', text: '報告' }),
      prevNotesNode(s.id),
      el('div', { class: 'ak-note' }, [
        noteField(prevLabel(), n.yday, s.id + ':yday', function (v) { saveNote(s.id, 'yday', v); }),
        noteField('今日やる', n.today, s.id + ':today', function (v) { saveNote(s.id, 'today', v); }),
        noteField('詰まっている', n.block, s.id + ':block', function (v) { saveNote(s.id, 'block', v); }),
      ]),
      el('div', { class: 'ak-others-note', 'data-notes': s.id }),
    ]));

    var sec = el('div', { class: 'ak-sec' + (isClosed ? ' closed' : ''), 'data-sec': s.id }, [
      el('div', {
        class: 'ak-sec-head',
        onclick: function (ev) {
          var btn = ev.target.closest('button');
          if (btn && btn.dataset.timer) return;
          S.closed[s.id] = !S.closed[s.id];
          sec.classList.toggle('closed', !!S.closed[s.id]);
          caret.textContent = S.closed[s.id] ? '▾ ひらく' : '▴ とじる';
        },
      }, [
        el('div', {}, [
          el('div', { class: 'ak-sec-name', text: s.name }),
          el('div', { class: 'ak-sec-meta', text: (s.minutes ? s.minutes + '分' : '') + (s.speaker ? '　' + s.speaker : '') + (s.note ? '　/　' + s.note : '') }),
        ]),
        el('span', { class: 'ak-pill', 'data-seccount': s.id }),
        s.minutes ? el('button', {
          class: 'btn outline sm', 'data-timer': '1',
          text: (S.timer && S.timer.secId === s.id) ? '止める' : (s.minutes + '分はかる'),
          onclick: function (ev) {
            ev.stopPropagation();
            if (S.timer && S.timer.secId === s.id) stopTimer(); else startTimer(s);
          },
        }) : null,
        el('span', { class: 'ak-caret', text: isClosed ? '▾ ひらく' : '▴ とじる' }),
      ]),
      bodyNode,
    ]);
    var caret = sec.querySelector('.ak-caret');
    paintOtherNotes(s.id, sec);
    return sec;
  }

  function noteField(label, value, key, onSave) {
    var ta = el('textarea', { rows: '2' });
    ta.value = value || '';
    ta.addEventListener('input', function () {
      var v = ta.value;
      saveSoon('note:' + key, 700, function () { onSave(v); });
    });
    ta.addEventListener('blur', function () { onSave(ta.value); });
    return el('label', {}, [document.createTextNode(label), ta]);
  }

  // 前回「今日やる」と書いたこと。週明けは金曜ぶんがここに出る
  function prevNotesNode(secId) {
    var list = prevNotesOf(secId);
    if (!list.length) return null;
    var box = el('div', { class: 'ak-prev' }, [
      el('div', { class: 'ak-prev-head', text: '前回 ' + dayLabel(S.board.prev_d) + ' に書いたこと' }),
    ]);
    list.forEach(function (n) {
      var parts = [];
      if (n.today) parts.push('やる: ' + n.today);
      if (n.block) parts.push('詰まり: ' + n.block);
      box.appendChild(otherNode(whoSan(n.member_id), '',
        [el('span', { class: 'ak-other-memo', text: parts.join('　／　') })]));
    });
    return box;
  }

  /* --- メンバーへのフィードバックの欄 --- */

  function feedbackNode(s) {
    var me = meId();
    var box = el('div', { class: 'ak-fb' }, [
      el('div', { class: 'ak-fb-head', text: 'メンバーへのフィードバック' }),
      el('div', { class: 'ak-fb-mine', 'data-fbme': s.id }),
    ]);
    (S.board.members || []).forEach(function (m) {
      if (m.id === me) return;                       // 自分あては書かない
      var cur = myFb(s.id, m.id);
      var ta = el('textarea', { rows: '2', class: 'ak-memo text-kind', placeholder: '例：前回のここが良かった／ここは次こうする' });
      ta.value = cur.body || '';
      ta.addEventListener('focus', function () { trackEditing('fb:' + s.id + ':' + m.id); });
      ta.addEventListener('blur', function () { trackEditing(''); saveFb(s.id, m.id, ta.value); });
      ta.addEventListener('input', function () {
        var v = ta.value;
        saveSoon('fb:' + s.id + ':' + m.id, 700, function () { saveFb(s.id, m.id, v); });
      });
      box.appendChild(el('div', { class: 'ak-fb-row' }, [
        el('div', { class: 'ak-fb-who', text: m.name + 'さんへ' }),
        el('div', { class: 'grow' }, [
          ta,
          el('div', { class: 'ak-others', 'data-fbto': s.id + ':' + m.id }),
        ]),
      ]));
    });
    paintFbMine(s.id, box);
    (S.board.members || []).forEach(function (m) { if (m.id !== me) paintFbTo(s.id, m.id, box); });
    return box;
  }

  function paintFbMine(secId, scope) {
    var box = (scope || root).querySelector('[data-fbme="' + secId + '"]');
    if (!box) return;
    clear(box);
    var list = fbForMe(secId);
    if (!list.length) return;
    box.appendChild(el('div', { class: 'ak-fb-mine-head', text: 'あなたへ' }));
    list.forEach(function (f) {
      box.appendChild(otherNode(whoSan(f.from_id) + ' → ' + (f.to_id === meId() ? 'あなたへ' : (memberName(f.to_id) ? memberName(f.to_id) + 'さんへ' : '（だれか）へ')),
        hhmm(f.updated_at), [el('span', { class: 'ak-other-memo', text: f.body })]));
    });
  }

  function paintFbTo(secId, toId, scope) {
    var box = (scope || root).querySelector('[data-fbto="' + secId + ':' + toId + '"]');
    if (!box) return;
    clear(box);
    fbTo(secId, toId).forEach(function (f) {
      box.appendChild(otherNode(whoSan(f.from_id) + ' → ' + (f.to_id === meId() ? 'あなたへ' : (memberName(f.to_id) ? memberName(f.to_id) + 'さんへ' : '（だれか）へ')),
        hhmm(f.updated_at), [el('span', { class: 'ak-other-memo', text: f.body })]));
    });
  }

  /* --- メイン項目 --- */

  function groupNode(g) {
    var node = el('div', { class: 'ak-grp', 'data-grp': g.id }, [
      el('div', { class: 'ak-grp-head' }, [
        el('div', { class: 'ak-grp-name', text: g.name }),
        g.note ? el('div', { class: 'ak-grp-note', text: g.note }) : null,
        el('span', { class: 'ak-pill sm', 'data-grpcount': g.id }),
      ]),
    ]);
    itemsOf(g.id).forEach(function (i) { node.appendChild(itemNode(i)); });
    if (!itemsOf(g.id).length) {
      node.appendChild(el('div', { class: 'ak-empty', text: 'サブ項目がありません' }));
    }
    return node;
  }

  /* --- サブ項目 --- */

  var STATES = [
    { k: 'todo', t: '未' },
    { k: 'ok', t: 'OK' },
    { k: 'ng', t: '要対応' },
    { k: 'hold', t: '保留' },
  ];
  function stateText(k) {
    for (var i = 0; i < STATES.length; i++) if (STATES[i].k === k) return STATES[i].t;
    return '';
  }

  function itemById(id) {
    var it = (S.board && S.board.items) || [];
    for (var k = 0; k < it.length; k++) if (it[k].id === id) return it[k];
    return null;
  }

  /* --- 行を足せる表（行ごとに id を持つので、2人が別の行を直しても消えない） --- */

  // 列は「名前」か「名前=選び1/選び2/…」。= を書くとその列はプルダウンになる
  function colsOf(i) {
    var raw = String((i && i.cols) || '').split(',');
    var out = [];
    raw.forEach(function (c) {
      c = c.replace(/^\s+|\s+$/g, '');
      if (!c) return;
      var k = c.indexOf('=');
      if (k < 0) { out.push({ name: c, opts: null }); return; }
      var opts = [];
      c.slice(k + 1).split('/').forEach(function (o) {
        o = o.replace(/^\s+|\s+$/g, '');
        if (o) opts.push(o);
      });
      out.push({ name: c.slice(0, k).replace(/\s+$/, ''), opts: opts.length ? opts : null });
    });
    return out.length ? out : [{ name: '中身', opts: null }];
  }

  // 「店を選ぶ」も行を足せる表。1行が1店なので、何店でも入れられる
  function storeCols() {
    return [
      { name: '店', opts: null, store: true },
      { name: 'いつまでに', opts: null, month: true },
      { name: '今の状況', opts: null },
    ];
  }
  function colsFor(i) { return i.kind === 'store' ? storeCols() : colsOf(i); }

  function newRowId() { return 'r' + Math.random().toString(36).slice(2, 10); }
  function fillCells(a, n) {
    var o = [];
    for (var k = 0; k < n; k++) o.push(a && a[k] !== null && a[k] !== undefined ? String(a[k]) : '');
    return o;
  }
  function parseRows(memo, n) {
    var out = [], j = null;
    try { j = JSON.parse(memo || ''); } catch (e) { j = null; }

    if (j && Object.prototype.toString.call(j) === '[object Array]') {          // いちばん古い形
      j.forEach(function (r) { out.push({ id: newRowId(), c: fillCells(r, n) }); });
      return out;
    }
    if (j && Object.prototype.toString.call(j.rows) === '[object Array]') {      // いまの形
      j.rows.forEach(function (r) {
        if (Object.prototype.toString.call(r) === '[object Array]') out.push({ id: newRowId(), c: fillCells(r, n) });
        else if (r && r.c) out.push({ id: r.id || newRowId(), c: fillCells(r.c, n) });
      });
      return out;
    }
    // 1店だけだったころの「店を選ぶ」の形。1つの欄に何店ぶんも書いてあったら、行に分ける
    if (j && typeof j === 'object' && (j.label !== undefined || j.note !== undefined || j.when !== undefined)) {
      var note = String(j.note || '');
      var lines = note.split('\n');
      if (lines.length > 1) {
        lines.forEach(function (ln) {
          if (ln.replace(/^\s+|\s+$/g, '') === '') return;
          out.push({ id: newRowId(), c: fillCells(['', '', ln], n) });
        });
        if (out.length) {
          if (j.label || j.when) out[0].c = fillCells([j.label || '', j.when || '', out[0].c[2]], n);
          return out;
        }
      }
      return [{ id: newRowId(), c: fillCells([j.label || '', j.when || '', note], n) }];
    }
    if (memo) return [{ id: newRowId(), c: fillCells([memo], n) }];               // 文で書いてあったもの
    return out;
  }

  // 中身を、どの型でも読める1行の文にする
  function memoPlain(it, memo) {
    if (!memo) return '';
    if (it && (it.kind === 'table' || it.kind === 'store')) {
      var n = colsFor(it).length;
      var out = [];
      parseRows(memo, n).forEach(function (r) {
        var t = r.c.filter(function (x) { return x !== ''; }).join(' / ');
        if (t) out.push(t);
      });
      return out.join('　｜　');
    }
    return memo;
  }

  // 読むだけの表（前回書いたこと・持ち越しで使う）
  function roView(it, memo) {
    if (!memo) return null;
    if (it && (it.kind === 'table' || it.kind === 'store')) {
      var cols = colsFor(it);
      var rows = parseRows(memo, cols.length);
      if (!rows.length) return null;
      var kids = [el('div', { class: 'ak-tbl-row head' }, cols.map(function (c) {
        return el('div', { class: 'ak-tbl-cell', text: c.name });
      }))];
      rows.forEach(function (r) {
        kids.push(el('div', { class: 'ak-tbl-row' }, r.c.map(function (c) {
          return el('div', { class: 'ak-tbl-cell', text: c });
        })));
      });
      return el('div', { class: 'ak-tbl ro' }, kids);
    }
    return el('span', { class: 'ak-other-memo', text: memo });
  }

  function rowsNode(i, box, cols, withSync) {
    var rows = parseRows(box.memo, cols.length);
    var body = el('div', { class: 'ak-tbl-body' });

    function rowNode(r) {
      var line = el('div', { class: 'ak-tbl-row', 'data-row': r.id });
      var sync = withSync ? el('div', { class: 'ak-sync' }) : null;
      var wrap = el('div', { class: 'ak-rowwrap' }, [line, sync]);

      function save(del) {
        var vals = [];
        Array.prototype.forEach.call(line.querySelectorAll('[data-cell]'), function (n) { vals.push(n.value); });
        if (!del && vals.join('\u0000') === (r.c || []).join('\u0000')) return;
        r.c = vals;
        setRow(i.id, r.id, vals, !!del);
      }

      cols.forEach(function (c, k) {
        var key = i.id + '#' + r.id + '#' + k;
        var n;
        if (c.opts) {
          var opts = c.opts.slice();
          if (r.c[k] && opts.indexOf(r.c[k]) < 0) opts.unshift(r.c[k]);   // 前に入っていた値も消さない
          n = el('select', { class: 'ak-tbl-cell', 'data-cell': k, 'data-edit': key },
            [el('option', { value: '', text: '― ' + c.name + ' ―' })].concat(opts.map(function (o) {
              return el('option', { value: o, text: o });
            })));
          n.value = r.c[k] || '';
          n.addEventListener('change', function () { save(false); });
        } else if (c.month) {
          n = el('input', { type: 'month', class: 'ak-tbl-cell ak-when', 'data-cell': k, 'data-edit': key, title: c.name });
          n.value = r.c[k] || '';
          n.addEventListener('change', function () { save(false); });
        } else if (c.store) {
          n = el('input', {
            class: 'ak-tbl-cell ak-store-pick', list: 'ak-stores', 'data-cell': k, 'data-edit': key,
            placeholder: '店の名前を打つと出てきます', value: r.c[k] || '',
          });
          n.addEventListener('input', function () {
            if (sync) sync.textContent = syncText(n.value);
            saveSoon('row:' + r.id, 700, function () { save(false); });
          });
          n.addEventListener('change', function () { if (sync) sync.textContent = syncText(n.value); save(false); });
        } else {
          n = el('input', {
            class: 'ak-tbl-cell', 'data-cell': k, 'data-edit': key,
            placeholder: c.name, value: r.c[k] || '',
          });
          n.addEventListener('input', function () { saveSoon('row:' + r.id, 700, function () { save(false); }); });
        }
        n.addEventListener('focus', function () { trackEditing(key); });
        n.addEventListener('blur', function () { trackEditing(''); save(false); });
        line.appendChild(n);
      });

      line.appendChild(el('button', {
        class: 'ak-tbl-del', text: '×', title: 'この行を消す',
        onclick: function () {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
          setRow(i.id, r.id, [], true);
        },
      }));

      if (sync) sync.textContent = syncText(r.c[0] || '');
      return wrap;
    }

    rows.forEach(function (r) { body.appendChild(rowNode(r)); });

    return el('div', { class: 'ak-tbl' }, [
      el('div', { class: 'ak-tbl-row head' }, cols.map(function (c) {
        return el('div', { class: 'ak-tbl-cell', text: c.name });
      }).concat([el('div', { class: 'ak-tbl-del' })])),
      body,
      el('button', {
        class: 'btn text sm ak-tbl-add', text: withSync ? '＋ 店を足す' : '＋ 行を足す',
        onclick: function () {
          var r = { id: newRowId(), c: cols.map(function () { return ''; }) };
          var w = rowNode(r);
          body.appendChild(w);
          var f = w.querySelector('[data-cell]');
          if (f) f.focus();
        },
      }),
    ]);
  }

  /* --- 店の一覧（加盟店・直営。入っている日付は読むだけで出す） --- */

  function storeLabelOf(st) {
    return st.name + (st.company ? '（' + st.company + '）' : '') + (st.direct ? ' ［直営］' : '');
  }
  function storeByLabel(txt) {
    txt = String(txt || '').replace(/^\s+|\s+$/g, '');
    if (!txt) return null;
    for (var k = 0; k < S.stores.length; k++) if (storeLabelOf(S.stores[k]) === txt) return S.stores[k];
    for (var j = 0; j < S.stores.length; j++) if (S.stores[j].name === txt) return S.stores[j];
    return null;
  }
  function mdOf(iso) {
    if (!iso) return '';
    var p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? (Number(p[1]) + '/' + Number(p[2])) : String(iso);
  }
  function syncText(txt) {
    if (!txt) return '';
    var st = storeByLabel(txt);
    if (!st) return '同期：この名前の店は一覧にありません。日付は右の欄と「今の状況」に手で書いてください';
    var ds = st.desig || [];
    if (!ds.length) return '同期：この店の指定の予定は入っていません。手で書いてください';
    var out = [];
    ds.slice(0, 3).forEach(function (d) {
      var p = [];
      if (d.deadline) p.push('提出期限 ' + mdOf(d.deadline));
      if (d.planned) p.push('提出予定 ' + mdOf(d.planned));
      if (d.submitted) p.push('提出 ' + mdOf(d.submitted));
      if (d.designated) p.push('指定 ' + mdOf(d.designated));
      out.push((d.category || d.service || '指定') + '：' + (p.length ? p.join('・') : '日付なし'));
    });
    return '同期：' + out.join('　／　');
  }

  function storeDatalist() {
    var dl = document.getElementById('ak-stores');
    if (dl && dl.parentNode) dl.parentNode.removeChild(dl);
    dl = el('datalist', { id: 'ak-stores' }, S.stores.map(function (st) {
      return el('option', { value: storeLabelOf(st) });
    }));
    document.body.appendChild(dl);
  }

  function plainNode(i, box) {
    var memo = el(i.kind === 'text' ? 'textarea' : 'input', {
      class: 'ak-memo' + (i.kind === 'text' ? ' text-kind' : ''),
      'data-edit': i.id,
      placeholder: i.kind === 'text' ? '数字や中身をそのまま書く' : '一言（動いたこと・詰まり）',
    });
    memo.value = box.memo || '';
    memo.addEventListener('focus', function () { trackEditing(i.id); });
    memo.addEventListener('blur', function () { trackEditing(''); setEntry(i.id, { memo: memo.value }); });
    memo.addEventListener('input', function () {
      var v = memo.value;
      saveSoon('memo:' + i.id, 700, function () { setEntry(i.id, { memo: v }); });
    });
    return memo;
  }

  function inputNode(i) {
    var box = theBox(i.id);
    return (i.kind === 'table' || i.kind === 'store')
      ? rowsNode(i, box, colsFor(i), i.kind === 'store')
      : plainNode(i, box);
  }

  /* --- 「誰が」と「何を書いたか」を線で分けて出す（報告とフィードバックで使う） --- */

  function otherNode(who, time, kids) {
    return el('div', { class: 'ak-other' }, [
      el('div', { class: 'ak-other-who' }, [
        el('span', { class: 'ak-other-name', text: who }),
        time ? el('span', { class: 'ak-other-time', text: time }) : null,
      ]),
      el('div', { class: 'ak-other-body' }, kids),
    ]);
  }

  /* --- サブ項目 --- */

  // 前回（中身のあった直近の日）に、この項目へ書かれていたこと
  function prevOf(itemId) {
    var list = (S.board && S.board.prev_shared) || [];
    for (var k = 0; k < list.length; k++) if (list[k].item_id === itemId) return list[k];
    return null;
  }

  function itemNode(i) {
    var states = el('div', { class: 'ak-states' }, STATES.map(function (st) {
      return el('button', {
        class: 'ak-st s-' + st.k, 'aria-pressed': theBox(i.id).state === st.k ? 'true' : 'false', text: st.t,
        onclick: function (ev) {
          var next = theBox(i.id).state === st.k && st.k !== 'todo' ? 'todo' : st.k;
          setEntry(i.id, { state: next });
          Array.prototype.forEach.call(ev.target.parentNode.children, function (b2, idx) {
            b2.setAttribute('aria-pressed', STATES[idx].k === next ? 'true' : 'false');
          });
        },
      });
    }));

    var node = el('div', { class: 'ak-item' + (i.alert ? ' alert' : ''), 'data-item': i.id }, [
      el('div', { class: 'ak-item-head' }, [
        el('div', { class: 'grow' }, [
          el('div', { class: 'ak-item-label', text: i.label }),
          i.hint ? el('div', { class: 'ak-item-hint', text: i.hint }) : null,
        ]),
        states,
      ]),
      el('div', { class: 'ak-prevbox', 'data-prev': i.id }),
      el('div', { class: 'ak-mine' }, [
        el('div', { class: 'ak-mine-who', text: 'みんなで書く欄' }),
        el('div', { class: 'ak-mine-body' }),
      ]),
      el('div', { class: 'ak-others', 'data-others': i.id }),
      el('div', { class: 'ak-item-foot' }),
    ]);
    paintItem(i.id, node);
    return node;
  }

  /* ---------------- 部分の塗り替え ---------------- */

  // 前回書いたこと（読むだけ）。きょうの中身と見くらべて、進んだところを報告する
  function paintPrev(itemId, node) {
    node = node || root.querySelector('[data-item="' + itemId + '"]');
    if (!node) return;
    var box = node.querySelector('.ak-prevbox');
    if (!box) return;
    clear(box);
    var p = prevOf(itemId);
    if (!p) return;
    var it = itemById(itemId);
    var same = (theBox(itemId).memo || '') === (p.memo || '');
    box.appendChild(el('div', { class: 'ak-prevbox-head' }, [
      el('span', { text: '前回' + (S.board.carry_d ? ' ' + dayLabel(S.board.carry_d) : '') + ' に書いたこと' }),
      p.state !== 'todo' ? el('span', { class: 'ak-other-st s-' + p.state, text: stateText(p.state) }) : null,
      same ? el('span', { class: 'ak-prevbox-same', text: 'まだ同じ中身です' }) : null,
    ]));
    var v = roView(it, p.memo);
    if (v) box.appendChild(el('div', { class: 'ak-prevbox-body' }, [v]));
  }

  // 人ごとに分かれていたころの入力（2026-12-17まで）。読むだけ・枠へ取り込める
  function paintOld(itemId, node) {
    node = node || root.querySelector('[data-item="' + itemId + '"]');
    if (!node) return;
    var box = node.querySelector('.ak-others');
    if (!box) return;
    var it = itemById(itemId);
    var old = oldEntriesOf(itemId);
    clear(box);
    if (!old.length) return;
    box.appendChild(el('div', { class: 'ak-old-head', text: '人ごとに分かれていたころの入力（読むだけ）' }));
    old.forEach(function (o) {
      var t = memoPlain(it, o.memo);
      box.appendChild(otherNode(whoSan(o.member_id), hhmm(o.updated_at), [
        el('span', { class: 'ak-other-st s-' + o.state, text: stateText(o.state) }),
        t ? el('span', { class: 'ak-other-memo', text: t }) : null,
        t ? el('button', {
          class: 'btn text sm', text: '枠に取り込む',
          onclick: function () {
            if (it && (it.kind === 'table' || it.kind === 'store')) {
              parseRows(o.memo, colsFor(it).length).forEach(function (r) {
                setRow(itemId, newRowId(), r.c, false);
              });
            } else {
              var m = theBox(itemId).memo || '';
              setEntry(itemId, { memo: (m ? m + ' ／ ' : '') + t });
            }
            snack('枠に取り込みました');
            setTimeout(function () { paintItem(itemId); }, 400);
          },
        }) : null,
      ]));
    });
  }

  function paintFoot(itemId, node) {
    node = node || root.querySelector('[data-item="' + itemId + '"]');
    if (!node) return;
    var f = node.querySelector('.ak-item-foot');
    if (!f) return;
    var b = theBox(itemId);
    clear(f);
    var names = (S.editingItem && S.editingItem[itemId]) || [];
    if (names.length) f.appendChild(el('span', { class: 'ak-editing', text: names.join('・') + 'さんが入力中　' }));
    var txt = S.busy[itemId] ? '保存中…'
      : b.updated_at ? ('最後に直した人 ' + (memberName(b.member_id) || '（だれか）') + 'さん ' + hhmm(b.updated_at))
        : '';
    f.appendChild(document.createTextNode(txt));
  }

  // どの欄・どのマスを誰が触っているかを、その場所に出す
  function paintCellEditing(node) {
    node = node || root;
    Array.prototype.forEach.call(node.querySelectorAll('[data-edit]'), function (n) {
      var names = (S.editing && S.editing[n.getAttribute('data-edit')]) || [];
      if (names.length) {
        n.classList.add('cell-editing');
        n.setAttribute('title', names.join('・') + 'さんが入力中');
      } else {
        n.classList.remove('cell-editing');
        n.removeAttribute('title');
      }
    });
  }

  function paintItem(itemId, node) {
    if (!itemId) return;
    node = node || root.querySelector('[data-item="' + itemId + '"]');
    if (!node) return;
    var it = itemById(itemId);
    // 自分が打っている最中は作り直さない（カーソルが飛ぶため）
    if (it && !node.contains(document.activeElement)) {
      var holder = node.querySelector('.ak-mine-body');
      if (holder) { clear(holder); holder.appendChild(inputNode(it)); }
      var states = node.querySelector('.ak-states');
      if (states) {
        var st = theBox(itemId).state;
        Array.prototype.forEach.call(states.children, function (b2, idx) {
          b2.setAttribute('aria-pressed', STATES[idx].k === st ? 'true' : 'false');
        });
      }
    }
    paintPrev(itemId, node);
    paintOld(itemId, node);
    paintFoot(itemId, node);
    // 枠の状態を、行の色に出す
    var agg = aggState(itemId);
    node.classList.toggle('agg-ng', agg === 'ng');
    node.classList.toggle('agg-hold', agg === 'hold');
    paintCellEditing(node);
  }

  // ほかの人の「昨日動いた／今日やる／詰まっている」
  function paintOtherNotes(secId, scope) {
    if (!secId) return;
    var box = (scope || root).querySelector('[data-notes="' + secId + '"]');
    if (!box) return;
    clear(box);
    otherNotes(secId).forEach(function (n) {
      var parts = [];
      if (n.yday) parts.push('前回から: ' + n.yday);
      if (n.today) parts.push('今日: ' + n.today);
      if (n.block) parts.push('詰まり: ' + n.block);
      box.appendChild(otherNode(whoSan(n.member_id), hhmm(n.updated_at),
        [el('span', { class: 'ak-other-memo', text: parts.join('　／　') })]));
    });
  }

  function paintEditing() {
    ((S.board && S.board.items) || []).forEach(function (i) { paintFoot(i.id); });
    paintCellEditing();
  }

  function paintWho() {
    if (!S.nodes) return;
    var me = meId();
    clear(S.nodes.who);
    S.nodes.who.appendChild(el('span', { class: 'muted', text: 'いま ' + S.here.length + '人' }));
    S.here.slice(0, 8).forEach(function (p) {
      S.nodes.who.appendChild(el('span', {
        class: 'ak-av' + (p.id === me ? ' me' : ''), title: p.name, text: (p.name || '?').slice(0, 1),
      }));
    });
  }

  function paintConn() {
    if (!S.nodes) return;
    S.nodes.conn.textContent = S.conn;
    S.nodes.conn.className = 'ak-pill' + (S.conn === 'つながっています' ? ' ok' : S.conn === '切れています' ? ' bad' : ' warn');
  }

  // 上の帯・式次第・メイン項目の数を、まとめて出し直す
  function paintCounts() {
    if (!S.nodes || !S.board) return;
    var items = S.board.items || [];
    var mine = items.filter(isFilled).length;
    var ng = items.filter(function (i) { return aggState(i.id) === 'ng'; }).length;
    S.nodes.done.textContent = '入力 ' + mine + ' / ' + items.length + (ng ? '　要対応 ' + ng : '');
    S.nodes.done.className = 'ak-pill' + (ng ? ' bad' : items.length && mine === items.length ? ' ok' : '');
    S.nodes.bar.style.width = items.length ? Math.round((mine / items.length) * 100) + '%' : '0';

    (S.board.sections || []).forEach(function (s) {
      var n = root.querySelector('[data-seccount="' + s.id + '"]');
      if (!n) return;
      var its = itemsOfSection(s.id);
      var done = its.filter(isFilled).length;
      n.textContent = done + ' / ' + its.length;
      n.className = 'ak-pill' + (its.length && done === its.length ? ' ok' : '');
    });
    (S.board.groups || []).forEach(function (g) {
      var n = root.querySelector('[data-grpcount="' + g.id + '"]');
      if (!n) return;
      var its = itemsOf(g.id);
      var done = its.filter(isFilled).length;
      var bad = its.filter(function (i) { return aggState(i.id) === 'ng'; }).length;
      n.textContent = done + ' / ' + its.length + (bad ? '　要対応 ' + bad : '');
      n.className = 'ak-pill sm' + (bad ? ' bad' : its.length && done === its.length ? ' ok' : '');
    });
  }

  /* --- タイマー --- */

  function timedSections() {
    return ((S.board && S.board.sections) || []).filter(function (s) { return s.minutes > 0; });
  }
  function totalMinutes() {
    var n = 0;
    timedSections().forEach(function (s) { n += s.minutes; });
    return n;
  }
  function startTimer(s) {
    S.timer = {
      secId: s.id, name: s.name, minutes: s.minutes,
      endAt: Date.now() + s.minutes * 60000, paused: false, leftMs: 0, beeped: false,
    };
    paintTimer(); paintSecTimers();
  }
  function pauseTimer() {
    if (!S.timer || S.timer.paused) return;
    S.timer.leftMs = S.timer.endAt - Date.now();
    S.timer.paused = true;
    paintTimer();
  }
  function resumeTimer() {
    if (!S.timer || !S.timer.paused) return;
    S.timer.endAt = Date.now() + S.timer.leftMs;
    S.timer.paused = false;
    paintTimer();
  }
  function stopTimer() {
    S.timer = null;
    paintTimer(); paintSecTimers();
  }
  // 次の式次第へ。いまのを止めて、次のを始めてそこまで動かす
  function nextTimer() {
    var list = timedSections();
    if (!list.length) { snack('分数の入っている項目がありません'); return; }
    var i = -1;
    if (S.timer) {
      for (var k = 0; k < list.length; k++) if (list[k].id === S.timer.secId) i = k;
    }
    var nx = list[(i + 1) % list.length];
    startTimer(nx);
    S.closed[nx.id] = false;
    var node = root.querySelector('[data-sec="' + nx.id + '"]');
    if (node) {
      node.classList.remove('closed');
      var c = node.querySelector('.ak-caret');
      if (c) c.textContent = '▴ とじる';
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  // 時間がきたら一度だけ鳴らす（ファイルを置かずにブラウザで音を作る）
  function beep() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      [0, 260].forEach(function (delay) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.value = 0.12;
        o.connect(g); g.connect(ctx.destination);
        var t0 = ctx.currentTime + delay / 1000;
        o.start(t0); o.stop(t0 + 0.18);
      });
      setTimeout(function () { try { ctx.close(); } catch (e) { /* 閉じられないことがある */ } }, 1200);
    } catch (e) { /* 音が出せない端末では黙って続ける */ }
  }

  function paintTimer() {
    if (!S.nodes) return;
    var n = S.nodes;
    if (!S.timer) {
      n.timerLabel.textContent = '--:--';
      n.timerLabel.className = 'ak-timer';
      n.timerName.textContent = 'タイマーなし';
      n.timerCtl.style.display = 'none';
      n.next.textContent = '最初の項目をはかる';
      return;
    }
    n.timerCtl.style.display = '';
    n.next.textContent = '次の項目へ';
    var leftMs = S.timer.paused ? S.timer.leftMs : (S.timer.endAt - Date.now());
    var left = Math.round(leftMs / 1000);
    var over = left < 0, a = Math.abs(left);
    n.timerLabel.textContent = (over ? '+' : '') + pad(Math.floor(a / 60)) + ':' + pad(a % 60);
    n.timerLabel.className = 'ak-timer' + (over ? ' over' : '') + (S.timer.paused ? ' paused' : '');
    n.timerName.textContent = S.timer.name + (S.timer.paused ? '（止めています）' : '');
    n.pause.textContent = S.timer.paused ? '再開' : '一時停止';
    if (over && !S.timer.beeped && !S.timer.paused) {
      S.timer.beeped = true;
      beep();
      snack(S.timer.name + ' の ' + S.timer.minutes + '分がたちました');
    }
  }

  // 式次第の見出しのボタンと、いまはかっている項目の色
  function paintSecTimers() {
    ((S.board && S.board.sections) || []).forEach(function (s) {
      var node = root.querySelector('[data-sec="' + s.id + '"]');
      if (!node) return;
      node.classList.toggle('timing', !!(S.timer && S.timer.secId === s.id));
      var btn = node.querySelector('[data-timer]');
      if (btn) btn.textContent = (S.timer && S.timer.secId === s.id) ? '止める' : (s.minutes + '分はかる');
    });
  }

  // 朝会を始めてからの経過
  function paintElapsed() {
    if (!S.nodes || !S.board) return;
    var day = S.board.day || {};
    var total = totalMinutes();
    if (!day.started_at) {
      S.nodes.elapsed.textContent = total ? '全体 ' + total + '分' : '';
      return;
    }
    var sec = Math.max(0, Math.round((Date.now() - new Date(day.started_at).getTime()) / 1000));
    S.nodes.elapsed.textContent = '開始から ' + pad(Math.floor(sec / 60)) + ':' + pad(sec % 60)
      + (total ? '　/　全体 ' + total + '分' : '');
  }

  /* ---------------- 動き ---------------- */

  function go(d) {
    if (d === S.d) return;
    S.d = d;
    load().then(connect).catch(function (e) { snack(errText(e)); });
  }

  function setDay(status) {
    call('api_asakai_day', { d: S.d, status: status }).then(function () {
      snack(status === 'done' ? '朝会を終わりにしました' : 'もう一度開きました');
      return load();
    }).catch(function (e) { snack(errText(e)); });
  }

  function boot(err) {
    clear(root);
    root.appendChild(el('div', { class: 'boot' }, [
      el('div', { class: err ? '' : 'boot-spin' }),
      el('div', { class: err ? 'boot-error' : '', text: err || '読み込み中…' }),
      err ? el('a', { class: 'btn text', href: 'index.html', text: '本部タスクへ' }) : null,
    ]));
  }

  function start() {
    boot();
    load().then(function () {
      connect();
      clearInterval(tick);
      tick = setInterval(function () { paintTimer(); paintElapsed(); }, 1000);
      // 入力の数は、押した・打ったあとに出し直す
      paintCounts();
      document.addEventListener('click', function () { setTimeout(paintCounts, 50); });
      document.addEventListener('input', function () { setTimeout(paintCounts, 50); });
    }).catch(function (e) {
      var m = errText(e);
      if (/本部のメンバーだけ|使えません|招待|結び付いて/.test(m)) boot(m);
      else boot('ひらけませんでした: ' + m);
    });
  }

  sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') showLogin(); });

  sb.auth.getSession().then(function (r) {
    if (r.data && r.data.session) start();
    else showLogin();
  });
})();
