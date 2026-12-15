/* ============================================================
   朝会（あさかい）― 毎朝の進捗確認を入力する画面
   ・本部タスク（index.html）と同じログイン・同じデータベースを使う
   ・入力はその場で保存され、ほかの人の画面にもその場で出る（リアルタイム）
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
    closed: {},          // たたんだ項目
    editing: {},         // ほかの人が入力中: item_id -> [名前]
    here: [],            // いま開いている人
    conn: 'つなぎ中',
    busy: {},            // 保存中の印
    timer: null,         // { sec: 項目id, until: 時刻 }
  };
  var chan = null, tick = null;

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
      render();
    });
  }

  /* ---------------- 保存（打ち終わってから送る） ---------------- */

  var saveTimers = {};
  function saveSoon(key, ms, fn) {
    clearTimeout(saveTimers[key]);
    saveTimers[key] = setTimeout(fn, ms);
  }

  function setEntry(itemId, patch) {
    var cur = entryOf(itemId);
    var body = {
      d: S.d, item_id: itemId,
      state: patch.state !== undefined ? patch.state : cur.state,
      memo: patch.memo !== undefined ? patch.memo : cur.memo,
    };
    // 中身が変わっていないなら送らない（押し直し・画面から離れただけのとき）
    if (body.state === cur.state && body.memo === (cur.memo || '') && cur.updated_at) return Promise.resolve();
    if (body.state === 'todo' && body.memo === '' && !cur.updated_at) return Promise.resolve();
    // 画面を先に変える（待たせない）
    cur.state = body.state; cur.memo = body.memo;
    cur.updated_at = new Date().toISOString();
    cur.updated_by = (S.board.me && S.board.me.member_id) || '';
    putEntry(cur);
    S.busy[itemId] = true; paintFoot(itemId);
    return call('api_asakai_set', body).then(function () {
      delete S.busy[itemId]; paintFoot(itemId);
    }, function (e) {
      delete S.busy[itemId]; paintFoot(itemId);
      snack('保存できませんでした: ' + errText(e));
    });
  }

  function saveNote(secId, field, value) {
    var n = noteOf(secId);
    n[field] = value;
    putNote(n);
    return call('api_asakai_note', {
      d: S.d, section_id: secId, yday: n.yday || '', today: n.today || '', block: n.block || '',
    }).catch(function (e) { snack('保存できませんでした: ' + errText(e)); });
  }

  /* ---------------- データの出し入れ ---------------- */

  function entryOf(id) {
    var list = S.board.entries || (S.board.entries = []);
    for (var i = 0; i < list.length; i++) if (list[i].item_id === id) return list[i];
    var n = { item_id: id, state: 'todo', memo: '', updated_at: null, updated_by: '' };
    list.push(n); return n;
  }
  function putEntry(e) {
    var list = S.board.entries || (S.board.entries = []);
    for (var i = 0; i < list.length; i++) if (list[i].item_id === e.item_id) { list[i] = e; return; }
    list.push(e);
  }
  function noteOf(id) {
    var list = S.board.notes || (S.board.notes = []);
    for (var i = 0; i < list.length; i++) if (list[i].section_id === id) return list[i];
    var n = { section_id: id, yday: '', today: '', block: '' };
    list.push(n); return n;
  }
  function putNote(n) {
    var list = S.board.notes || (S.board.notes = []);
    for (var i = 0; i < list.length; i++) if (list[i].section_id === n.section_id) { list[i] = n; return; }
    list.push(n);
  }
  function memberName(id) {
    var ms = (S.board && S.board.members) || [];
    for (var i = 0; i < ms.length; i++) if (ms[i].id === id) return ms[i].name;
    return '';
  }
  function itemById(id) {
    var its = (S.board && S.board.items) || [];
    for (var i = 0; i < its.length; i++) if (its[i].id === id) return its[i];
    return null;
  }

  /* ---------------- リアルタイム（ほかの人の入力・いま開いている人） ---------------- */

  function connect() {
    if (chan) { sb.removeChannel(chan); chan = null; }
    var meId = (S.board && S.board.me && S.board.me.member_id) || ('guest-' + Math.random().toString(36).slice(2, 8));
    chan = sb.channel('asakai:' + S.d, { config: { presence: { key: meId } } });

    ['asakai_entries', 'asakai_section_notes', 'asakai_days'].forEach(function (t) {
      chan.on('postgres_changes', { event: '*', schema: 'public', table: t }, function (m) {
        var row = m.new || m.old || {};
        if (row.d && String(row.d).slice(0, 10) !== S.d) return;         // ほかの日は関係ない
        if (row.updated_by && row.updated_by === meId) return;            // 自分の保存は反映済み
        saveSoon('reload', 400, reloadWhenIdle);
      });
    });

    chan.on('presence', { event: 'sync' }, function () {
      var st = chan.presenceState() || {};
      var here = [], editing = {};
      Object.keys(st).forEach(function (k) {
        var m = (st[k] || [])[0] || {};
        here.push({ id: k, name: m.name || memberName(k) || '（だれか）' });
        // 「入力中」はほかの人のぶんだけ出す（自分のカーソルは見えているので要らない）
        if (m.editing && k !== meId) (editing[m.editing] = editing[m.editing] || []).push(m.name || memberName(k) || '');
      });
      S.here = here; S.editing = editing;
      paintWho(); paintEditing();
    });

    chan.subscribe(function (status) {
      if (status === 'SUBSCRIBED') {
        S.conn = 'つながっています';
        chan.track({ name: memberName(meId) || 'わたし', editing: '' });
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

  function trackEditing(itemId) {
    if (!chan) return;
    var meId = (S.board && S.board.me && S.board.me.member_id) || '';
    try { chan.track({ name: memberName(meId) || 'わたし', editing: itemId || '' }); } catch (e) { /* つながる前 */ }
  }

  /* ---------------- 画面 ---------------- */

  function render() {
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
        connPill,
        who,
      ]),
      el('div', { class: 'ak-bar' }, [bar]),
    ]);

    var wrap = el('div', { class: 'ak-wrap' });
    var body = el('div', { class: 'ak-body' }, [wrap]);

    // 前の日からの持ち越し
    var carry = (b.carry || []).filter(function (c) { return itemById(c.item_id); });
    if (carry.length) {
      wrap.appendChild(el('div', { class: 'ak-carry' }, [
        el('b', { text: '前回「要対応・保留」で残ったもの（' + carry.length + '件）' }),
        el('ul', {}, carry.map(function (c) {
          var it = itemById(c.item_id);
          return el('li', { text: (c.state === 'ng' ? '要対応: ' : '保留: ') + it.label + (c.memo ? ' — ' + c.memo : '') });
        })),
      ]));
    }

    (b.sections || []).forEach(function (s) {
      wrap.appendChild(sectionNode(s));
    });

    if (!(b.sections || []).length) {
      wrap.appendChild(el('div', { class: 'ak-carry', text: '式次第がまだ入っていません。管理者が項目を足してください。' }));
    }

    // 下の帯：タイマーと「終わる」
    var timerLabel = el('span', { class: 'ak-timer', text: '--:--' });
    var timerName = el('span', { class: 'muted', text: 'タイマーなし' });
    var foot = el('div', { class: 'ak-foot' }, [
      timerLabel, timerName,
      el('button', { class: 'btn text sm', text: '止める', onclick: function () { S.timer = null; paintTimer(); } }),
      el('div', { class: 'grow' }),
      el('a', { class: 'btn text sm', href: 'index.html', text: '本部タスク' }),
      b.day && b.day.status === 'done'
        ? el('button', { class: 'btn outline sm', text: 'もう一度開く', onclick: function () { setDay('open'); } })
        : el('button', { class: 'btn primary sm', text: '朝会を終わる', onclick: function () { setDay('done'); } }),
    ]);

    root.appendChild(el('div', { class: 'ak' }, [top, body, foot]));

    // 画面の部品を覚えておいて、あとは部分だけ塗り替える
    S.nodes = { bar: bar, who: who, conn: connPill, done: donePill, timerLabel: timerLabel, timerName: timerName };
    paintWho(); paintConn(); paintDone(); paintTimer(); paintEditing();
  }

  function sectionNode(s) {
    var isClosed = !!S.closed[s.id];
    var n = noteOf(s.id);
    var items = (S.board.items || []).filter(function (i) { return i.section_id === s.id; });
    var done = items.filter(function (i) { return entryOf(i.id).state !== 'todo'; }).length;

    var bodyNode = el('div', { class: 'ak-sec-body' }, [
      el('div', { class: 'ak-note' }, [
        noteField('昨日動いた', n.yday, s.id + ':yday', function (v) { saveNote(s.id, 'yday', v); }),
        noteField('今日やる', n.today, s.id + ':today', function (v) { saveNote(s.id, 'today', v); }),
        noteField('詰まっている', n.block, s.id + ':block', function (v) { saveNote(s.id, 'block', v); }),
      ]),
    ]);
    items.forEach(function (i) { bodyNode.appendChild(itemNode(i)); });

    var sec = el('div', { class: 'ak-sec' + (isClosed ? ' closed' : ''), 'data-sec': s.id }, [
      el('div', {
        class: 'ak-sec-head',
        onclick: function (ev) {
          if (ev.target.closest('button') && ev.target.closest('button').dataset.timer) return;
          S.closed[s.id] = !S.closed[s.id];
          sec.classList.toggle('closed', !!S.closed[s.id]);
          caret.textContent = S.closed[s.id] ? '▾ ひらく' : '▴ とじる';
        },
      }, [
        el('div', {}, [
          el('div', { class: 'ak-sec-name', text: s.name }),
          el('div', { class: 'ak-sec-meta', text: (s.minutes ? s.minutes + '分' : '') + (s.speaker ? '　' + s.speaker : '') + (s.note ? '　/　' + s.note : '') }),
        ]),
        el('span', { class: 'ak-pill' + (items.length && done === items.length ? ' ok' : ''), text: done + ' / ' + items.length }),
        s.minutes ? el('button', {
          class: 'btn outline sm', 'data-timer': '1', text: s.minutes + '分はかる',
          onclick: function (ev) {
            ev.stopPropagation();
            S.timer = { sec: s.id, name: s.name, until: Date.now() + s.minutes * 60000 };
            paintTimer();
          },
        }) : null,
        el('span', { class: 'ak-caret', text: isClosed ? '▾ ひらく' : '▴ とじる' }),
      ]),
      bodyNode,
    ]);
    var caret = sec.querySelector('.ak-caret');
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

  var STATES = [
    { k: 'todo', t: '未' },
    { k: 'ok', t: 'OK' },
    { k: 'ng', t: '要対応' },
    { k: 'hold', t: '保留' },
  ];

  function itemNode(i) {
    var e = entryOf(i.id);
    var states = el('div', { class: 'ak-states' }, STATES.map(function (st) {
      return el('button', {
        class: 'ak-st s-' + st.k, 'aria-pressed': e.state === st.k ? 'true' : 'false', text: st.t,
        onclick: function (ev) {
          var next = e.state === st.k && st.k !== 'todo' ? 'todo' : st.k;
          setEntry(i.id, { state: next });
          Array.prototype.forEach.call(ev.target.parentNode.children, function (b2, idx) {
            b2.setAttribute('aria-pressed', STATES[idx].k === next ? 'true' : 'false');
          });
        },
      });
    }));

    var memo = el(i.kind === 'text' ? 'textarea' : 'input', {
      class: 'ak-memo' + (i.kind === 'text' ? ' text-kind' : ''),
      placeholder: i.kind === 'text' ? '数字や中身をそのまま書く' : '一言（動いたこと・詰まり）',
    });
    memo.value = e.memo || '';
    memo.addEventListener('focus', function () { trackEditing(i.id); });
    memo.addEventListener('blur', function () { trackEditing(''); setEntry(i.id, { memo: memo.value }); });
    memo.addEventListener('input', function () {
      var v = memo.value;
      saveSoon('memo:' + i.id, 700, function () { setEntry(i.id, { memo: v }); });
    });

    var node = el('div', { class: 'ak-item' + (i.alert ? ' alert' : ''), 'data-item': i.id }, [
      el('div', { class: 'ak-item-head' }, [
        el('div', { class: 'grow' }, [
          el('div', { class: 'ak-item-label', text: i.label }),
          i.hint ? el('div', { class: 'ak-item-hint', text: i.hint }) : null,
        ]),
        states,
      ]),
      memo,
      el('div', { class: 'ak-item-foot' }),
    ]);
    paintFoot(i.id, node);
    return node;
  }

  /* ---------------- 部分の塗り替え ---------------- */

  function paintFoot(itemId, node) {
    node = node || root.querySelector('[data-item="' + itemId + '"]');
    if (!node) return;
    var f = node.querySelector('.ak-item-foot');
    if (!f) return;
    var e = entryOf(itemId);
    var who = memberName(e.updated_by);
    var txt = S.busy[itemId] ? '保存中…'
      : e.updated_at ? ((who ? who + 'さんが' : '') + hhmm(e.updated_at) + ' に入力') : '';
    var names = S.editing[itemId] || [];
    clear(f);
    if (names.length) f.appendChild(el('span', { class: 'ak-editing', text: names.join('・') + 'さんが入力中　' }));
    f.appendChild(document.createTextNode(txt));
  }

  function paintEditing() {
    var its = (S.board && S.board.items) || [];
    its.forEach(function (i) { paintFoot(i.id); });
  }

  function paintWho() {
    if (!S.nodes) return;
    var meId = (S.board && S.board.me && S.board.me.member_id) || '';
    clear(S.nodes.who);
    S.nodes.who.appendChild(el('span', { class: 'muted', text: 'いま ' + S.here.length + '人' }));
    S.here.slice(0, 8).forEach(function (p) {
      S.nodes.who.appendChild(el('span', {
        class: 'ak-av' + (p.id === meId ? ' me' : ''), title: p.name, text: (p.name || '?').slice(0, 1),
      }));
    });
  }

  function paintConn() {
    if (!S.nodes) return;
    S.nodes.conn.textContent = S.conn;
    S.nodes.conn.className = 'ak-pill' + (S.conn === 'つながっています' ? ' ok' : S.conn === '切れています' ? ' bad' : ' warn');
  }

  function paintDone() {
    if (!S.nodes || !S.board) return;
    var items = S.board.items || [];
    var done = items.filter(function (i) { return entryOf(i.id).state !== 'todo'; }).length;
    var ng = items.filter(function (i) { return entryOf(i.id).state === 'ng'; }).length;
    S.nodes.done.textContent = '入力 ' + done + ' / ' + items.length + (ng ? '　要対応 ' + ng : '');
    S.nodes.done.className = 'ak-pill' + (ng ? ' bad' : items.length && done === items.length ? ' ok' : '');
    S.nodes.bar.style.width = items.length ? Math.round((done / items.length) * 100) + '%' : '0';
  }

  function paintTimer() {
    if (!S.nodes) return;
    if (!S.timer) {
      S.nodes.timerLabel.textContent = '--:--';
      S.nodes.timerLabel.classList.remove('over');
      S.nodes.timerName.textContent = 'タイマーなし';
      return;
    }
    var left = Math.round((S.timer.until - Date.now()) / 1000);
    var over = left < 0; var a = Math.abs(left);
    S.nodes.timerLabel.textContent = (over ? '+' : '') + pad(Math.floor(a / 60)) + ':' + pad(a % 60);
    S.nodes.timerLabel.classList.toggle('over', over);
    S.nodes.timerName.textContent = S.timer.name;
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
      tick = setInterval(function () { if (S.timer) paintTimer(); }, 1000);
      // 入力の数は、押した・打ったあとに出し直す
      paintDone();
      document.addEventListener('click', function () { setTimeout(paintDone, 50); });
      document.addEventListener('input', function () { setTimeout(paintDone, 50); });
    }).catch(function (e) {
      var m = errText(e);
      if (/本部のメンバーだけ|使えません|招待/.test(m)) boot(m);
      else boot('ひらけませんでした: ' + m);
    });
  }

  sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') showLogin(); });

  sb.auth.getSession().then(function (r) {
    if (r.data && r.data.session) start();
    else showLogin();
  });
})();
