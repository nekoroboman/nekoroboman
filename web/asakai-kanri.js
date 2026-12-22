/* ============================================================
   朝会 ― 項目を直す画面（管理者だけ）
   式次第（①〜⑤）→ メイン項目 → サブ項目 の3段を、ここで足す・直す・並べ替える
   直したものは、開いている人の朝会の画面にその場で出る

   ★補足（サブ項目の下の一行）には、実際の出来事を書かない。
     「こういう例があります」の一般的な書き方にする
   ============================================================ */
(function () {
  'use strict';

  var cfg = window.HONBU_CONFIG || {};
  var sb = window.supabase.createClient(cfg.url, cfg.key, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'honbu-task-auth:' + cfg.url },
  });

  var root = document.getElementById('app');
  var T = null;          // 読み込んだ中身
  var showOff = false;   // しまったものも出すか

  /* ---------------- 小さな道具 ---------------- */

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k === 'value') n.value = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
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
    snackTimer = setTimeout(function () { n.remove(); }, 3500);
  }
  function call(fn, payload) {
    return sb.rpc('api_call', { p_fn: fn, p: payload || {} }).then(function (r) {
      if (r.error) throw new Error(r.error.message || 'エラーが起きました');
      return r.data;
    });
  }
  var timers = {};
  function later(key, ms, fn) { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); }

  /* ---------------- 読み込み ---------------- */

  function load() {
    return call('api_admin_asakai_tree', {}).then(function (t) { T = t; render(); });
  }

  function sections() {
    return (T.sections || []).filter(function (s) { return showOff || s.active; });
  }
  function groupsOf(secId) {
    return (T.groups || []).filter(function (g) {
      return g.section_id === secId && (showOff || g.active);
    });
  }
  function itemsOf(grpId) {
    return (T.items || []).filter(function (i) {
      return i.group_id === grpId && (showOff || i.active);
    });
  }
  function nextOrder(list) {
    var m = 0;
    list.forEach(function (x) { if (x.sort_order > m) m = x.sort_order; });
    return m + 1;
  }

  /* ---------------- 保存 ---------------- */

  function saveSection(s, extra) {
    var body = {
      id: s.id, name: s.name, minutes: s.minutes, speaker: s.speaker,
      note: s.note, kind: s.kind || 'normal', sort_order: s.sort_order,
    };
    Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
    return call('api_admin_asakai_section', body);
  }
  function saveGroup(g, extra) {
    var body = { id: g.id, section_id: g.section_id, name: g.name, note: g.note, sort_order: g.sort_order };
    Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
    return call('api_admin_asakai_group', body);
  }
  function saveItem(i, extra) {
    var body = {
      id: i.id, group_id: i.group_id, label: i.label, hint: i.hint,
      kind: i.kind, cols: i.cols || '', alert: i.alert, sort_order: i.sort_order,
    };
    Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
    return call('api_admin_asakai_item', body);
  }
  function after(p, msg) {
    return p.then(function () {
      if (msg) snack(msg);
      return load();
    }).catch(function (e) { snack('保存できませんでした: ' + errText(e)); });
  }
  // 打っている最中は画面を作り直さない（カーソルが飛ぶため）
  function quiet(p) {
    return p.catch(function (e) { snack('保存できませんでした: ' + errText(e)); });
  }

  /* ---------------- 並べ替え（となりと入れ替える） ---------------- */

  function move(list, x, dir, saver) {
    var idx = list.indexOf(x);
    var j = idx + dir;
    if (idx < 0 || j < 0 || j >= list.length) return;
    var y = list[j];
    var a = x.sort_order, b = y.sort_order;
    if (a === b) { a = idx; b = j; }
    x.sort_order = b; y.sort_order = a;
    after(Promise.all([saver(x), saver(y)]));
  }

  /* ---------------- 画面 ---------------- */

  function render() {
    clear(root);

    var head = el('div', { class: 'ak-k-sec' }, [
      el('div', { class: 'ak-k-row' }, [
        el('div', { class: 'grow' }, [
          el('div', { class: 'ak-k-head', text: '朝会の項目を直す' }),
          el('div', { class: 'ak-k-note', text: '上から 式次第 → メイン項目 → サブ項目。直したものは、開いている人の画面にその場で出ます。' }),
        ]),
        el('a', { class: 'btn outline sm', href: 'asakai.html', text: '朝会へ戻る' }),
      ]),
      el('div', { class: 'ak-k-note', text: '補足には、実際の出来事（店の名前・人の名前・起きたこと）を書かないでください。「例：〜」の形で、一般的にどんなことがあるかだけを書きます。実際の中身は、毎朝その場で一言に書きます。' }),
      el('div', { class: 'ak-k-row' }, [
        el('label', { class: 'ak-k-check' }, [
          (function () {
            var c = el('input', { type: 'checkbox' });
            c.checked = showOff;
            c.addEventListener('change', function () { showOff = c.checked; render(); });
            return c;
          })(),
          document.createTextNode('しまったものも出す'),
        ]),
      ]),
    ]);
    root.appendChild(el('div', { class: 'ak-kanri' }, [head]));
    var wrap = root.firstChild;

    sections().forEach(function (s) { wrap.appendChild(sectionNode(s)); });

    wrap.appendChild(el('div', { class: 'ak-k-row' }, [
      el('button', {
        class: 'btn primary', text: '＋ 式次第を足す',
        onclick: function () {
          after(call('api_admin_asakai_section', {
            name: '新しい式次第', minutes: 0, speaker: '', note: '', kind: 'normal',
            sort_order: nextOrder(T.sections || []),
          }), '式次第を足しました');
        },
      }),
    ]));
  }

  /* --- 式次第 --- */

  function sectionNode(s) {
    var list = sections();
    var nameIn = el('input', { type: 'text', class: 'w-label', value: s.name || '' });
    nameIn.addEventListener('input', function () {
      s.name = nameIn.value;
      later('s:' + s.id, 700, function () { quiet(saveSection(s)); });
    });
    var minIn = el('input', { type: 'number', class: 'w-min', min: '0', max: '180', value: String(s.minutes || 0) });
    minIn.addEventListener('change', function () {
      s.minutes = parseInt(minIn.value, 10) || 0;
      quiet(saveSection(s));
    });
    var spIn = el('input', { type: 'text', placeholder: '話す人（空でよい）', value: s.speaker || '' });
    spIn.addEventListener('input', function () {
      s.speaker = spIn.value;
      later('ss:' + s.id, 700, function () { quiet(saveSection(s)); });
    });
    var kindSel = el('select', {}, [
      el('option', { value: 'normal', text: 'ふつう' }),
      el('option', { value: 'feedback', text: 'フィードバック欄を出す' }),
    ]);
    kindSel.value = s.kind || 'normal';
    kindSel.addEventListener('change', function () {
      s.kind = kindSel.value;
      after(saveSection(s), '直しました');
    });

    var node = el('div', { class: 'ak-k-sec' + (s.active ? '' : ' off') }, [
      el('div', { class: 'ak-k-row' }, [
        nameIn, minIn, el('span', { class: 'ak-k-tag', text: '分' }), spIn, kindSel,
        el('div', { class: 'grow' }),
        el('div', { class: 'ak-k-ops' }, [
          el('button', { class: 'btn text sm', text: '↑', title: '上へ', onclick: function () { move(list, s, -1, saveSection); } }),
          el('button', { class: 'btn text sm', text: '↓', title: '下へ', onclick: function () { move(list, s, 1, saveSection); } }),
          s.active
            ? el('button', {
              class: 'btn text sm', text: 'しまう',
              onclick: function () {
                if (!window.confirm('「' + s.name + '」をしまいます。朝会の画面から消えますが、入力した中身は残ります。よろしいですか。')) return;
                after(saveSection(s, { op: 'delete' }), 'しまいました');
              },
            })
            : el('button', {
              class: 'btn outline sm', text: '戻す',
              onclick: function () { after(saveSection(s, { op: 'restore' }), '戻しました'); },
            }),
        ]),
      ]),
    ]);

    groupsOf(s.id).forEach(function (g) { node.appendChild(groupNode(g, s)); });

    node.appendChild(el('div', { class: 'ak-k-row' }, [
      el('button', {
        class: 'btn outline sm', text: '＋ メイン項目を足す',
        onclick: function () {
          after(call('api_admin_asakai_group', {
            section_id: s.id, name: '新しいメイン項目', note: '',
            sort_order: nextOrder((T.groups || []).filter(function (x) { return x.section_id === s.id; })),
          }), 'メイン項目を足しました');
        },
      }),
    ]));
    return node;
  }

  /* --- メイン項目 --- */

  function groupNode(g, s) {
    var list = groupsOf(s.id);
    var nameIn = el('input', { type: 'text', class: 'w-label', value: g.name || '' });
    nameIn.addEventListener('input', function () {
      g.name = nameIn.value;
      later('g:' + g.id, 700, function () { quiet(saveGroup(g)); });
    });
    var noteIn = el('input', { type: 'text', placeholder: 'ひとこと（なくてよい）', value: g.note || '' });
    noteIn.addEventListener('input', function () {
      g.note = noteIn.value;
      later('gn:' + g.id, 700, function () { quiet(saveGroup(g)); });
    });

    // ほかの式次第へ移す
    var secSel = el('select', {});
    (T.sections || []).forEach(function (x) {
      secSel.appendChild(el('option', { value: x.id, text: x.name + (x.active ? '' : '（しまった）') }));
    });
    secSel.value = g.section_id;
    secSel.addEventListener('change', function () {
      g.section_id = secSel.value;
      after(saveGroup(g), '移しました');
    });

    var node = el('div', { class: 'ak-k-grp' + (g.active ? '' : ' off') }, [
      el('div', { class: 'ak-k-row' }, [
        nameIn, noteIn,
        el('div', { class: 'grow' }),
        secSel,
        el('div', { class: 'ak-k-ops' }, [
          el('button', { class: 'btn text sm', text: '↑', title: '上へ', onclick: function () { move(list, g, -1, saveGroup); } }),
          el('button', { class: 'btn text sm', text: '↓', title: '下へ', onclick: function () { move(list, g, 1, saveGroup); } }),
          g.active
            ? el('button', {
              class: 'btn text sm', text: 'しまう',
              onclick: function () {
                if (!window.confirm('「' + g.name + '」をしまいます。下のサブ項目も朝会の画面から消えます。よろしいですか。')) return;
                after(saveGroup(g, { op: 'delete' }), 'しまいました');
              },
            })
            : el('button', {
              class: 'btn outline sm', text: '戻す',
              onclick: function () { after(saveGroup(g, { op: 'restore' }), '戻しました'); },
            }),
        ]),
      ]),
    ]);

    itemsOf(g.id).forEach(function (i) { node.appendChild(itemNode(i, g)); });

    node.appendChild(el('div', { class: 'ak-k-row' }, [
      el('button', {
        class: 'btn text sm', text: '＋ サブ項目を足す',
        onclick: function () {
          after(call('api_admin_asakai_item', {
            group_id: g.id, label: '新しいサブ項目', hint: '', kind: 'check', cols: '', alert: false,
            sort_order: nextOrder((T.items || []).filter(function (x) { return x.group_id === g.id; })),
          }), 'サブ項目を足しました');
        },
      }),
    ]));
    return node;
  }

  /* --- サブ項目 --- */

  function itemNode(i, g) {
    var list = itemsOf(g.id);

    var labelIn = el('input', { type: 'text', class: 'w-label', value: i.label || '' });
    labelIn.addEventListener('input', function () {
      i.label = labelIn.value;
      later('i:' + i.id, 700, function () { quiet(saveItem(i)); });
    });

    var hintIn = el('input', {
      type: 'text', class: 'w-label',
      placeholder: '補足（なくてよい）／例：〜 の形で、一般的な例だけを書く',
      value: i.hint || '',
    });
    hintIn.addEventListener('input', function () {
      i.hint = hintIn.value;
      later('ih:' + i.id, 700, function () { quiet(saveItem(i)); });
    });

    var colsIn = el('input', {
      type: 'text', class: 'w-label',
      placeholder: '表の列をカンマで区切る。= を書くとプルダウン／例：法人,加盟数,フェーズ=予定/1 契約内容の確認/2 契約日の確認,契約日',
      value: i.cols || '',
    });
    colsIn.addEventListener('input', function () {
      i.cols = colsIn.value;
      later('ic:' + i.id, 700, function () { quiet(saveItem(i)); });
    });
    function showCols() { colsIn.style.display = (i.kind === 'table') ? '' : 'none'; }

    var kindSel = el('select', {}, [
      el('option', { value: 'check', text: '未／OK／要対応／保留' }),
      el('option', { value: 'text', text: '数字や中身を書く' }),
      el('option', { value: 'table', text: '表（行を足せる）' }),
      el('option', { value: 'store', text: '店を選ぶ（加盟店・直営から）' }),
    ]);
    kindSel.value = i.kind || 'check';
    kindSel.addEventListener('change', function () {
      i.kind = kindSel.value;
      showCols();
      quiet(saveItem(i));
    });
    showCols();

    var alertBox = el('input', { type: 'checkbox' });
    alertBox.checked = !!i.alert;
    alertBox.addEventListener('change', function () {
      i.alert = alertBox.checked;
      quiet(saveItem(i));
    });

    // ほかのメイン項目へ移す
    var grpSel = el('select', {});
    (T.sections || []).forEach(function (s) {
      var gs = (T.groups || []).filter(function (x) { return x.section_id === s.id; });
      if (!gs.length) return;
      var og = el('optgroup', { label: s.name });
      gs.forEach(function (x) {
        og.appendChild(el('option', { value: x.id, text: x.name + (x.active ? '' : '（しまった）') }));
      });
      grpSel.appendChild(og);
    });
    grpSel.value = i.group_id;
    grpSel.addEventListener('change', function () {
      i.group_id = grpSel.value;
      after(saveItem(i), '移しました');
    });

    return el('div', { class: 'ak-k-item' + (i.active ? '' : ' off') }, [
      el('div', { class: 'ak-k-row' }, [
        labelIn,
        el('div', { class: 'grow' }),
        el('label', { class: 'ak-k-check' }, [alertBox, document.createTextNode('🔴 だいじ')]),
        kindSel,
        el('div', { class: 'ak-k-ops' }, [
          el('button', { class: 'btn text sm', text: '↑', title: '上へ', onclick: function () { move(list, i, -1, saveItem); } }),
          el('button', { class: 'btn text sm', text: '↓', title: '下へ', onclick: function () { move(list, i, 1, saveItem); } }),
          i.active
            ? el('button', {
              class: 'btn text sm', text: 'しまう',
              onclick: function () {
                var used = i.used ? '（これまでに ' + i.used + ' 件の入力があります。中身は残ります）' : '';
                if (!window.confirm('「' + i.label + '」をしまいます。' + used + 'よろしいですか。')) return;
                after(saveItem(i, { op: 'delete' }), 'しまいました');
              },
            })
            : el('button', {
              class: 'btn outline sm', text: '戻す',
              onclick: function () { after(saveItem(i, { op: 'restore' }), '戻しました'); },
            }),
        ]),
      ]),
      el('div', { class: 'ak-k-row' }, [hintIn, grpSel]),
      el('div', { class: 'ak-k-row' }, [colsIn]),
    ]);
  }

  /* ---------------- ログイン・起動 ---------------- */

  function boot(err) {
    clear(root);
    root.appendChild(el('div', { class: 'boot' }, [
      el('div', { class: err ? '' : 'boot-spin' }),
      el('div', { class: err ? 'boot-error' : '', text: err || '読み込み中…' }),
      err ? el('a', { class: 'btn text', href: 'asakai.html', text: '朝会へ戻る' }) : null,
    ]));
  }

  // この画面でもそのままログインできるようにする（朝会の画面に行かなくてよい）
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
          enter();
        });
      },
    }, [
      el('h1', { text: '朝会の項目を直す' }),
      el('div', { class: 'muted', text: '本部タスクと同じアカウントでログインします' }),
      email, pass, err, btn,
      el('a', { class: 'btn text', href: 'asakai.html', text: '朝会へ' }),
    ]);
    root.appendChild(el('div', { class: 'ak-login' }, [form]));
  }

  function enter() {
    boot();
    load().catch(function (e) {
      var m = errText(e);
      if (/もう一度ログイン/.test(m)) showLogin('前のログインから時間がたちました。もう一度ログインしてください。');
      else if (/管理者|admin|権限/i.test(m)) boot('この画面は管理者だけが使えます。');
      else boot('ひらけませんでした: ' + m);
    });
  }

  sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') showLogin(); });

  sb.auth.getSession().then(function (r) {
    if (r.data && r.data.session) enter();
    else showLogin();
  });
})();
