/* ===== 账号管家 account-vault · 数据存储层 =====
 * localStorage 即时写兜底；宿主模式（window.XJ 存在，../../js/sync.js 提供 XJSync）
 * 单一分区协议同步：account.vault。独立运行（直接打开模块页）为纯 localStorage。
 * 数据模型：record = { id, title≤30, role≤10, account≤60, password≤60, url≤120, note≤200, fav, ts }
 * 多端合并：按 id 并集（本地优先，XJSync.unionById）；
 * 并发删除可能被旧端"复活"（无墓碑，家庭多端场景可接受）。
 * 备份导出：AndroidBridge.saveBackup(json, fileName)
 */
window.AV = window.AV || {};
window.AV.version = '1.3.1';

(function () {
  'use strict';

  var SEC = 'account.vault';
  var KEY = 'av_vault_v1';
  var KEY_META = 'av_meta_v1';
  var KEY_ROLES = 'av_roles_v1'; // 自建成员列表（本机维护；跨端经记录 role 字段自动补片）

  function emptyMeta() { return { ver: '', ts: 0, dirty: false }; }

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw != null) return JSON.parse(raw);
    } catch (e) { /* 忽略损坏数据 */ }
    return fallback;
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); }
    catch (e) { if (store.onQuota) store.onQuota(); }
  }
  function genVer() {
    var n = new Date();
    function p(x) { x = String(x); return x.length < 2 ? '0' + x : x; }
    return 'v' + n.getFullYear() + p(n.getMonth() + 1) + p(n.getDate()) +
      p(n.getHours()) + p(n.getMinutes()) + p(n.getSeconds()) +
      Math.random().toString(36).slice(2, 6);
  }
  function newId() {
    return 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  }
  function pad2(x) { x = String(x); return x.length < 2 ? '0' + x : x; }
  function todayStr() {
    var n = new Date();
    return n.getFullYear() + '-' + pad2(n.getMonth() + 1) + '-' + pad2(n.getDate());
  }

  /* ---------- 规范化 ---------- */
  function normRecord(r) {
    r = r || {};
    return {
      id: String(r.id || ''),
      title: String(r.title || '').trim().slice(0, 30),
      role: String(r.role || '').trim().slice(0, 10),
      account: String(r.account || '').trim().slice(0, 60),
      password: String(r.password || '').slice(0, 60),
      url: String(r.url || '').trim().slice(0, 120),
      note: String(r.note || '').trim().slice(0, 200),
      fav: !!r.fav,
      ts: +r.ts || 0
    };
  }
  // 兼容形状：数组 / { records:[...] } / 旧版 { items:[...] }
  function normData(d) {
    if (Array.isArray(d)) return d;
    if (d && typeof d === 'object') {
      if (Array.isArray(d.records)) return d.records;
      if (Array.isArray(d.items)) return d.items;
    }
    return [];
  }

  /* ---------- 主体 ---------- */
  var store = {
    records: [],
    roles: [], // 自建成员（如 我/老婆/儿子/爸爸…，用户自行新增，不预置）
    meta: emptyMeta(),
    onChange: null,
    onQuota: null,
    todayStr: todayStr,
    genVer: genVer,
    newId: newId
  };
  window.AV.store = store;

  // 成员列表 = 自建 ∪ 记录里实际出现过的（跨端同步后另一端自动补片），通用兜底由 UI 处理
  store.roleList = function () {
    var out = store.roles.slice();
    store.records.forEach(function (r) {
      var v = String(r.role || '').trim();
      if (v && v !== '通用' && out.indexOf(v) < 0) out.push(v);
    });
    return out;
  };
  store.roleAdd = function (name) {
    name = String(name || '').trim().slice(0, 10);
    if (!name || name === '通用') return false;
    if (store.roles.indexOf(name) >= 0) return false;
    store.roles.push(name);
    saveJSON(KEY_ROLES, store.roles);
    return true;
  };

  function persist() {
    saveJSON(KEY, store.records);
    saveJSON(KEY_META, store.meta);
  }

  // 远端数据落地（seq 分区协议 write）
  store.adoptVault = function (data, ts, ver) {
    store.records = normData(data).map(normRecord).filter(function (r) { return r.id && r.title; });
    store.meta = { ver: ver || genVer(), ts: ts || 0, dirty: false };
    persist();
    if (store.onChange) store.onChange();
  };

  store.load = function () {
    var raw = loadJSON(KEY, []);
    store.records = normData(raw).map(normRecord).filter(function (r) { return r.id && r.title; });
    var m = loadJSON(KEY_META, null);
    store.meta = (m && typeof m.ts === 'number') ? m : emptyMeta();
    if (store.meta.dirty === undefined) store.meta.dirty = false;
    var rl = loadJSON(KEY_ROLES, []);
    store.roles = Array.isArray(rl)
      ? rl.map(function (x) { return String(x).trim().slice(0, 10); })
        .filter(function (x, i, a) { return x && x !== '通用' && a.indexOf(x) === i; })
      : [];
    // 存量数据补版本号：只生成本地版本号；有存量时标脏等待上传
    if (!store.meta.ver) {
      store.meta = { ver: genVer(), ts: Date.now(), dirty: store.records.length > 0 };
      saveJSON(KEY_META, store.meta);
    }
  };

  // 数据版本刷新 + 标脏（所有写操作都经此持久化并触发防抖推送）
  function bump() {
    store.meta = { ver: genVer(), ts: Date.now(), dirty: true };
    persist();
    if (window.XJSync) window.XJSync.markDirty(SEC);
    if (store.onChange) store.onChange(); // 本地写操作即时刷新 UI
  }

  /* ---------- 冲突合并 ---------- */
  // 按 id 并集，本地优先（同 id 不被远端覆盖），远端新增条目追加末尾
  function mergeVault(remote) {
    var R = normData(remote).map(normRecord).filter(function (r) { return r.id && r.title; });
    if (window.XJSync) return window.XJSync.unionById(store.records, R);
    var seen = {}, out = store.records.slice();
    store.records.forEach(function (r) { seen[r.id] = 1; });
    R.forEach(function (r) { if (!seen[r.id]) { out.push(r); seen[r.id] = 1; } });
    return out;
  }

  /* ---------- 记录 CRUD ---------- */
  store.rec = function (id) {
    for (var i = 0; i < store.records.length; i++) if (store.records[i].id === id) return store.records[i];
    return null;
  };
  store.recAdd = function (f) {
    var r = normRecord({
      id: newId(),
      title: f.title, role: f.role, account: f.account, password: f.password,
      url: f.url, note: f.note,
      fav: false, ts: Date.now()
    });
    if (!r.title) return null;
    store.records.push(r);
    bump();
    return r.id;
  };
  store.recUpdate = function (id, patch) {
    var r = store.rec(id);
    if (!r) return;
    patch = patch || {};
    if (patch.title !== undefined) r.title = normRecord({ title: patch.title }).title;
    if (patch.role !== undefined) r.role = normRecord({ role: patch.role }).role;
    if (patch.account !== undefined) r.account = normRecord({ account: patch.account }).account;
    if (patch.password !== undefined) r.password = normRecord({ password: patch.password }).password;
    if (patch.url !== undefined) r.url = normRecord({ url: patch.url }).url;
    if (patch.note !== undefined) r.note = normRecord({ note: patch.note }).note;
    if (patch.fav !== undefined) r.fav = !!patch.fav;
    bump();
  };
  store.recRemove = function (id) {
    store.records = store.records.filter(function (r) { return r.id !== id; });
    bump();
  };

  /* ---------- 备份 ---------- */
  store.exportJSON = function () {
    return {
      app: 'mini-family',
      module: 'account-vault',
      version: window.AV.version,
      exportedAt: new Date().toISOString(),
      records: store.records
    };
  };
  // 导入按 id 并集合并（本地优先），不覆盖现有数据；兼容旧版备份 { items:[...] }
  store.importJSON = function (obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (!normData(obj).length) return false;
    store.records = mergeVault(obj);
    bump();
    return true;
  };
  store.clearAll = function () {
    store.records = [];
    bump();
  };

  /* ---------- 同步接入 ---------- */
  if (window.XJSync) {
    window.XJSync.register(SEC, {
      read: function () { return { ver: store.meta.ver, ts: store.meta.ts, data: store.records }; },
      write: function (data, ts, ver) { store.adoptVault(data, ts, ver); },
      isDirty: function () { return store.meta.dirty === true; },
      setDirty: function (v) {
        store.meta.dirty = !!v;
        saveJSON(KEY_META, store.meta);
      },
      isEmpty: function (d) { return !Array.isArray(d) || d.length === 0; },
      merge: function (remote) { return mergeVault(remote); }
    });
  }

  store.load();
})();
