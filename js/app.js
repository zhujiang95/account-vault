/* ===== 账号管家 account-vault · 页面交互 =====
 * 双标签：账号（记录列表）/ 我的（同步状态、安全提示、备份）。
 * 列表：角色筛选片（我/老婆/儿子/父母/通用，「全部」按成员分组）+
 * fav 置顶 + 搜索（名称/账号/网址模糊）；卡片账号密码同行压缩、密码默认 ●●●●●● 打码，
 * 眼睛按钮单行明文（revealId 单值，切换新行自动打码旧行）。
 * 复制走 navigator.clipboard，失败回退隐藏 textarea + execCommand('copy')。
 */
(function () {
  'use strict';

  var VERSION = window.AV.version;
  var S = window.AV.store;

  var state = { tab: 'vault', q: '', role: null, revealId: null }; // role: 角色筛选（null=全部）
  // 成员由用户在筛选片「＋ 新增成员」自行创建（S.roleList()）；'' = 通用（旧数据/未归类）

  function roleOf(r) {
    var v = String(r.role || '').trim();
    return S.roleList().indexOf(v) >= 0 ? v : '';
  }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  /* ---------- 搜索高亮 ---------- */
  function hl(text, q) {
    if (!q) return esc(text);
    var lt = String(text).toLowerCase(), lq = q.toLowerCase(), out = '', i = 0, idx;
    while ((idx = lt.indexOf(lq, i)) >= 0) {
      out += esc(text.slice(i, idx)) + '<mark>' + esc(text.slice(idx, idx + q.length)) + '</mark>';
      i = idx + q.length;
    }
    return out + esc(text.slice(i));
  }

  /* ---------- 弹层 / 确认框 ---------- */
  function openSheet(html) {
    // 换新 sheetBody 节点：丢弃上一次弹层遗留的监听器
    var old = $('sheetBody');
    var fresh = old.cloneNode(false);
    fresh.innerHTML = html;
    old.parentNode.replaceChild(fresh, old);
    $('sheetMask').classList.add('show');
  }
  function closeSheet() {
    $('sheetMask').classList.remove('show');
    $('sheetBody').innerHTML = '';
  }
  var confirmCb = null;
  function confirmDo(title, msg, danger, cb) {
    $('modalTitle').textContent = title;
    $('modalMsg').textContent = msg;
    var ok = $('modalOk');
    ok.classList.toggle('danger', !!danger);
    confirmCb = cb;
    $('modalMask').classList.add('show');
  }
  function closeModal() {
    $('modalMask').classList.remove('show');
    confirmCb = null;
  }

  /* ---------- 复制（clipboard 优先，execCommand 兜底） ---------- */
  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    toast(ok ? okMsg : '复制失败，请长按手动复制');
  }
  function copyText(text, okMsg) {
    if (!text) { toast('内容为空'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { toast(okMsg); },
        function () { fallbackCopy(text, okMsg); }
      );
      return;
    }
    fallbackCopy(text, okMsg);
  }
  // 复制全部：名称/账号/密码/网址/备注，每项一行，空项跳过
  function allText(r) {
    var lines = [];
    if (r.title) lines.push('名称：' + r.title);
    if (r.role) lines.push('成员：' + r.role);
    if (r.account) lines.push('账号：' + r.account);
    if (r.password) lines.push('密码：' + r.password);
    if (r.url) lines.push('网址：' + r.url);
    if (r.note) lines.push('备注：' + r.note);
    return lines.join('\n');
  }

  /* ---------- 渲染：账号页 ---------- */
  function matchQ(r, q) {
    return (r.title + '\n' + r.account + '\n' + r.url).toLowerCase().indexOf(q) >= 0;
  }

  function cardHtml(r, q) {
    var vis = state.revealId === r.id;
    var html = '<div class="acc-card" data-aid="' + esc(r.id) + '">';
    html += '<div class="ac-title-row">' +
      '<button class="fav-btn' + (r.fav ? '' : ' off') + '" data-act="fav" title="收藏置顶">⭐</button>' +
      '<span class="ac-title">' + hl(r.title, q) + '</span></div>';
    // 账号+密码同行压缩：账号占余宽（超长省略），密码不超半排，显示明文时允许换行
    html += '<div class="ac-duo">' +
      '<span class="ac-cell acc"><i class="ac-label">账号</i>' +
      '<span class="ac-val' + (r.account ? '' : ' dim') + '">' +
      (r.account ? hl(r.account, q) : '未填写') + '</span></span>' +
      '<span class="ac-cell pw' + (vis ? ' open' : '') + '"><i class="ac-label">密码</i>' +
      '<span class="ac-val' + (!r.password ? ' dim' : (vis ? '' : ' mask')) + '">' +
      (!r.password ? '未填写' : (vis ? hl(r.password, q) : '●●●●●●')) + '</span></span></div>';
    if (r.url) html += '<div class="ac-url">🔗 ' + esc(r.url) + '</div>';
    if (r.note) html += '<div class="ac-note">' + hl(r.note, q) + '</div>';
    if (r.account || r.password) {
      html += '<div class="act-row">';
      if (r.password) html += '<button class="act-btn' + (vis ? ' on' : '') + '" data-act="eye">' +
        (vis ? '🙈 隐藏' : '👁 显示') + '</button>';
      if (r.account) html += '<button class="act-btn" data-act="copyAcc">📋 复制账号</button>';
      if (r.password) html += '<button class="act-btn" data-act="copyPw">🔑 复制密码</button>';
      html += '<button class="act-btn" data-act="copyAll">📑 复制全部</button>';
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  /* ---------- 成员筛选片（用户自建；「全部」= null，「＋」新建成员） ---------- */
  var ADD_CHIP = '<button class="role-chip role-add" data-role="__add">＋ 新增成员</button>';

  function renderRoleBar() {
    var bar = $('roleBar');
    var roles = S.roleList();
    if (!S.records.length && !roles.length) { // 空数据：只给一个新建成员入口
      bar.style.display = '';
      bar.innerHTML = ADD_CHIP;
      return;
    }
    var chips = [{ v: null, n: '全部' }];
    roles.forEach(function (x) { chips.push({ v: x, n: x }); }); // 自建 0 计数也显示（避免「加了找不到」）
    chips.push({ v: '', n: '通用' });
    var html = '';
    chips.forEach(function (c) {
      var cnt = c.v === null ? S.records.length
        : S.records.filter(function (r) { return roleOf(r) === c.v; }).length;
      if (c.v === '' && !cnt) return; // 无旧数据/未归类记录时不显示「通用」
      html += '<button class="role-chip' + (state.role === c.v ? ' on' : '') +
        '" data-role="' + esc(c.v === null ? '__all' : c.v) + '">' + esc(c.n) + '<i>' + cnt + '</i></button>';
    });
    html += ADD_CHIP;
    bar.style.display = '';
    bar.innerHTML = html;
  }

  /* ---------- 新建成员弹层 ---------- */
  function openRoleSheet() {
    openSheet(
      '<div class="f-title">新增成员</div>' +
      '<div class="f-sub">比如：我、老婆、儿子、爸爸（10 字以内）</div>' +
      '<div class="f-field"><input id="rName" class="f-input" maxlength="10" placeholder="成员名称"></div>' +
      '<button id="rSave" class="btn primary block f-submit">保存</button>'
    );
    $('rSave').addEventListener('click', function () {
      var name = $('rName').value.trim();
      if (!name) { toast('请输入成员名称'); return; }
      if (name === '通用') { toast('「通用」为默认分组，无需新建'); return; }
      if (S.roleList().indexOf(name) >= 0) { toast('该成员已存在'); return; }
      S.roleAdd(name);
      closeSheet();
      state.role = name; // 保存后自动切到新成员筛选
      render();
      toast('已新增成员「' + name + '」');
    });
    setTimeout(function () { var el = $('rName'); if (el) el.focus(); }, 60);
  }

  function renderVault() {
    var wrap = $('listWrap');
    $('dataVer').textContent = S.meta.ver || '';
    renderRoleBar();
    if (!S.records.length) {
      wrap.innerHTML = '<div class="empty-tip"><div class="empty-art">🔐</div>' +
        '还没有账号记录<br>点右下角「＋ 新增」开始</div>';
      return;
    }
    var q = state.q.trim().toLowerCase();
    var arr = S.records.filter(function (r) {
      if (q && !matchQ(r, q)) return false;
      if (state.role !== null && roleOf(r) !== state.role) return false;
      return true;
    });
    if (!arr.length) {
      wrap.innerHTML = '<div class="empty-tip"><div class="empty-art">🔍</div>没有匹配「' +
        esc(state.q.trim()) + '」的账号记录</div>';
      return;
    }
    arr.sort(function (a, b) {
      if (a.fav !== b.fav) return a.fav ? -1 : 1; // fav 置顶
      return b.ts - a.ts;
    });
    var html = '';
    if (state.role === null) {
      // 「全部」视图：按成员分组（自建成员 → 通用兜底）
      S.roleList().concat(['']).forEach(function (role) {
        var sub = arr.filter(function (r) { return roleOf(r) === role; });
        if (!sub.length) return;
        html += '<div class="group-h"><span>' + esc(role || '通用') + '</span><i>' + sub.length + '</i></div>';
        sub.forEach(function (r) { html += cardHtml(r, q); });
      });
    } else {
      arr.forEach(function (r) { html += cardHtml(r, q); });
    }
    wrap.innerHTML = html;
  }

  /* ---------- 渲染：我的页 ---------- */
  function renderMe() {
    var server = window.XJ ? window.XJ.getServer() : '';
    var syncOn = window.XJSync && window.XJSync.state.on;
    $('meServer').textContent = server || '（本机模式）';
    $('meSyncState').textContent = syncOn ? '已连接，自动同步中' : '本地模式（未连接数据中心）';
    $('meVer').textContent = VERSION;
    $('dataVer').textContent = S.meta.ver || '';
  }

  function render() {
    document.querySelectorAll('.tabbar button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === state.tab);
    });
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('active', v.id === 'view-' + state.tab);
    });
    $('fab').style.display = state.tab === 'vault' ? '' : 'none';
    if (state.tab === 'vault') renderVault();
    else renderMe();
  }

  /* ---------- 密码生成（12 位：大小写+数字+符号，每类至少 1 个） ---------- */
  function genPw() {
    var UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var LOW = 'abcdefghijklmnopqrstuvwxyz';
    var DG = '0123456789';
    var SY = '!@#$%^&*?-_=+';
    var ALL = UP + LOW + DG + SY;
    var out = [UP, LOW, DG, SY].map(function (g) {
      return g.charAt(Math.floor(Math.random() * g.length));
    });
    while (out.length < 12) out.push(ALL.charAt(Math.floor(Math.random() * ALL.length)));
    for (var i = out.length - 1; i > 0; i--) { // 洗牌
      var k = Math.floor(Math.random() * (i + 1));
      var t = out[i]; out[i] = out[k]; out[k] = t;
    }
    return out.join('');
  }

  /* ---------- 新增 / 编辑表单 ---------- */
  function sheetForm(id) {
    var r = id ? S.rec(id) : null;
    openSheet(
      '<div class="f-title">' + (r ? '编辑账号' : '新增账号') + '</div>' +
      '<div class="f-sub">' + (r ? esc(r.title) : '记录家里的网站、宽带、设备等账号') + '</div>' +
      '<div class="f-field"><label>所属成员</label><select id="fRole" class="f-input">' +
      (function () {
        var cur = r ? (r.role || '') : '';
        return [['', '通用']].concat(S.roleList().map(function (x) { return [x, x]; })).map(function (o) {
          return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('');
      })() +
      '</select></div>' +
      '<div class="f-field"><label>名称（必填）</label><input id="fTitle" class="f-input" maxlength="30" placeholder="例如：宽带账号、路由器后台" value="' + (r ? esc(r.title) : '') + '"></div>' +
      '<div class="f-field"><label>账号 / 手机号 / 邮箱</label><input id="fAccount" class="f-input" maxlength="60" autocomplete="off" value="' + (r ? esc(r.account) : '') + '"></div>' +
      '<div class="f-field"><div class="f-label-row"><label>密码</label><button type="button" id="fGen" class="gen-btn">🎲 生成密码</button></div>' +
      '<div class="pw-wrap"><input id="fPw" class="f-input" maxlength="60" type="password" autocomplete="new-password" value="' + (r ? esc(r.password) : '') + '">' +
      '<button type="button" class="pw-eye" id="fPwEye" title="显示/隐藏">👁</button></div></div>' +
      '<div class="f-field"><label>网址（可选）</label><input id="fUrl" class="f-input" maxlength="120" inputmode="url" placeholder="https://" value="' + (r ? esc(r.url) : '') + '"></div>' +
      '<div class="f-field"><label>备注（可选）</label><textarea id="fNote" class="f-textarea" maxlength="200" placeholder="办理渠道、续费日期、客服电话…">' + (r ? esc(r.note) : '') + '</textarea></div>' +
      (r ? '<div class="f-acts2"><button id="fDel" class="btn danger">删除</button></div>' : '') +
      '<button id="fSave" class="btn primary block f-submit">保存</button>'
    );

    var pwShown = false;
    $('fPwEye').addEventListener('click', function () {
      pwShown = !pwShown;
      $('fPw').setAttribute('type', pwShown ? 'text' : 'password');
      this.textContent = pwShown ? '🙈' : '👁';
    });
    $('fGen').addEventListener('click', function () {
      pwShown = true;
      $('fPw').setAttribute('type', 'text');
      $('fPwEye').textContent = '🙈';
      $('fPw').value = genPw();
      toast('已生成 12 位密码');
    });

    $('fSave').addEventListener('click', function () {
      var title = $('fTitle').value.trim();
      if (!title) { toast('请输入名称'); return; }
      var f = {
        title: title,
        role: $('fRole').value,
        account: $('fAccount').value.trim(),
        password: $('fPw').value,
        url: $('fUrl').value.trim(),
        note: $('fNote').value.trim()
      };
      if (r) { S.recUpdate(r.id, f); toast('已保存'); }
      else { S.recAdd(f); toast('已添加'); }
      closeSheet();
    });
    $('fTitle').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('fAccount').focus(); });

    if (r) {
      $('fDel').addEventListener('click', function () {
        closeModal();
        confirmDo('删除账号', '将删除「' + r.title + '」并同步到其他设备，确定？', true, function () {
          if (state.revealId === r.id) state.revealId = null;
          S.recRemove(r.id);
          closeSheet();
          toast('已删除');
        });
      });
    }
    $('fTitle').focus();
  }

  /* ---------- 备份 ---------- */
  function exportBackup() {
    var name = 'account-vault_' + S.todayStr().replace(/-/g, '') + '_v' + VERSION + '.json';
    var json = JSON.stringify(S.exportJSON(), null, 2);
    if (window.AndroidBridge && window.AndroidBridge.saveBackup) {
      try {
        window.AndroidBridge.saveBackup(json, name);
        toast('已保存到 bak 目录：' + name);
        return;
      } catch (e) { /* 回退浏览器下载 */ }
    }
    var blob = new Blob([json], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
    toast('已下载备份文件');
  }

  function bindImport() {
    $('importInput').addEventListener('change', function () {
      var file = this.files[0];
      this.value = '';
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var obj = null;
        try { obj = JSON.parse(reader.result); } catch (e) { /* 忽略 */ }
        if (!obj || (!Array.isArray(obj.records) && !Array.isArray(obj.items))) {
          toast('备份文件格式不对');
          return;
        }
        confirmDo('导入备份', '将按 id 并集合并到现有数据（不覆盖已有内容），确定？', false, function () {
          S.importJSON(obj);
          toast('导入完成');
        });
      };
      reader.readAsText(file, 'utf-8');
    });
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    document.querySelectorAll('.tabbar button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.tab = b.dataset.tab;
        render();
      });
    });

    $('fab').addEventListener('click', function () { sheetForm(null); });

    $('btnHome').addEventListener('click', function () {
      if (window.XJ) location.href = '../../index.html';
    });

    // 搜索（名称/账号/网址）
    $('qMain').addEventListener('input', function () {
      state.q = this.value;
      $('qClear').style.display = this.value ? '' : 'none';
      renderVault();
    });
    $('qClear').addEventListener('click', function () {
      $('qMain').value = '';
      state.q = '';
      this.style.display = 'none';
      renderVault();
    });

    // 成员筛选片：「全部」（__all → null）/ 自建成员 / 通用（''）；「＋」新建成员
    $('roleBar').addEventListener('click', function (e) {
      if (e.target.closest('.role-add')) { openRoleSheet(); return; }
      var chip = e.target.closest('.role-chip');
      if (!chip) return;
      var v = chip.dataset.role;
      state.role = (v === '__all') ? null : v;
      renderVault();
    });

    // 列表事件委托：操作按钮；点卡片其他区域 = 编辑
    $('listWrap').addEventListener('click', function (e) {
      var card = e.target.closest('.acc-card');
      if (!card) return;
      var r = S.rec(card.dataset.aid);
      if (!r) return;
      var act = e.target.closest('[data-act]');
      if (act) {
        var a = act.dataset.act;
        if (a === 'fav') { S.recUpdate(r.id, { fav: !r.fav }); return; }
        if (a === 'eye') {
          // 单行明文：切换新行时自动打码旧行（revealId 为单值）
          state.revealId = (state.revealId === r.id) ? null : r.id;
          render();
          return;
        }
        if (a === 'copyAcc') { copyText(r.account, '已复制'); return; }
        if (a === 'copyPw') { copyText(r.password, '已复制'); return; }
        if (a === 'copyAll') { copyText(allText(r), '已复制全部信息'); return; }
        return;
      }
      sheetForm(r.id);
    });

    // 我的页
    $('opHome').addEventListener('click', function () {
      if (window.XJ) location.href = '../../index.html';
    });
    $('opExport').addEventListener('click', exportBackup);
    $('opImport').addEventListener('click', function () { $('importInput').click(); });
    $('opClear').addEventListener('click', function () {
      confirmDo('清空数据', '将删除全部账号记录并同步到其他设备，确定？', true, function () {
        state.revealId = null;
        S.clearAll();
        toast('已清空');
      });
    });

    bindImport();

    // 弹层关闭
    $('sheetMask').addEventListener('click', function (e) {
      if (e.target === this) closeSheet();
    });
    $('modalCancel').addEventListener('click', closeModal);
    $('modalOk').addEventListener('click', function () {
      var cb = confirmCb;
      closeModal();
      if (cb) cb();
    });
  }

  function init() {
    bind();
    render();
    S.onChange = render;
    if (window.XJSync) {
      window.XJSync.onChange = render;
      window.XJSync.init();
    }
    window.addEventListener('focus', render);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) render();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
