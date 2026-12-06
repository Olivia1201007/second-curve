/*
 * SECOND CURVE · 地区逻辑接入层
 * 负责：历史数据迁移、岗位区县过滤、订阅地区同步、薪资样本隔离、
 *      职业档案/求职记录地区字段写入时的自动标准化。
 */
(function (global) {
  'use strict';

  var R = global.SCRegion;
  var UI = global.SCRegionUI;
  if (!R || !UI) throw new Error('地区引擎/selector 未加载');

  var PROFILE_KEY = 'secondcurve_profile_v1';
  var PROGRESS_KEY = 'secondcurve_progress_v1';
  var SAVED_KEY = 'secondcurve_saved_jobs_v1';
  var SUB_KEY = 'secondcurve_subscription_v1';
  var CACHE_KEYS = ['secondcurve_job_cache_v1', 'secondcurve_recommend_cache_v1', 'secondcurve_salary_cache_v1'];

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function toast(message) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._scTimer);
    el._scTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------- 历史地区数据兼容迁移 ---------- */
  function migrateRecord(rec, textKeys) {
    if (!rec || typeof rec !== 'object') return rec;
    if (rec.province_code && R.get(rec.province_code)) return rec;
    var text = '';
    for (var i = 0; i < textKeys.length; i++) {
      if (rec[textKeys[i]]) { text = rec[textKeys[i]]; break; }
    }
    if (!text) return rec;
    var standard = R.toStandardRegion(text);
    if (!standard) {
      rec.region_unconfirmed = true;
      rec.region_raw = text;
      return rec;
    }
    ['province_code', 'province_name', 'city_code', 'city_name', 'district_code', 'district_name', 'full_region_path'].forEach(function (k) {
      rec[k] = standard[k];
    });
    rec.region_unconfirmed = standard.region_confirmed === false;
    rec.region_raw = standard.region_raw || text;
    return rec;
  }

  function migrateStoredData() {
    var profile = read(PROFILE_KEY, null);
    if (profile) {
      R.migrateStored(profile);
      write(PROFILE_KEY, profile);
    }
    [PROGRESS_KEY, SAVED_KEY].forEach(function (key) {
      var list = read(key, []);
      if (!Array.isArray(list)) return;
      var changed = false;
      list.forEach(function (rec) {
        var before = rec.region_unconfirmed;
        migrateRecord(rec, ['location', 'city', 'full_region_path']);
        if (before !== rec.region_unconfirmed) changed = true;
      });
      if (changed) write(key, list);
    });
    var sub = read(SUB_KEY, null);
    if (sub && !sub.province_code) {
      var standard = R.toStandardRegion(sub.full_region_path || sub.city || '');
      if (standard) {
        Object.keys(standard).forEach(function (k) { sub[k] = standard[k]; });
        sub.region_unconfirmed = standard.region_confirmed === false;
        sub.updatedAt = Date.now();
      } else {
        sub.region_unconfirmed = true;
      }
      write(SUB_KEY, sub);
    }
  }

  /* ---------- 写入本地存储时自动标准化 ---------- */
  function installStorageHook() {
    var original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      try {
        if (key === PROFILE_KEY) {
          var profile = JSON.parse(value);
          var pending = global.SC_PENDING_PROFILE_REGION;
          if (pending && pending.province_code) {
            R.applyStandardRegion(profile, pending);
            profile.city = profile.full_region_path || profile.city_name;
            global.SC_PENDING_PROFILE_REGION = null;
          } else {
            migrateRecord(profile, ['city', 'full_region_path']);
            if (profile.city && !profile.region_unconfirmed && profile.full_region_path) profile.city = profile.full_region_path;
          }
          value = JSON.stringify(profile);
        } else if (key === PROGRESS_KEY || key === SAVED_KEY) {
          var list = JSON.parse(value);
          if (Array.isArray(list)) {
            list.forEach(function (rec) { migrateRecord(rec, ['location', 'city', 'full_region_path']); });
            value = JSON.stringify(list);
          }
        }
      } catch (e) {}
      return original.call(this, key, value);
    };
  }

  /* ---------- 岗位过滤：在核心渲染后按标准代码二次过滤 ---------- */
  var jobById = {};
  function indexJobs() {
    R.jobs().forEach(function (job) { jobById[String(job.id)] = job; });
  }

  function clearCaches() {
    CACHE_KEYS.forEach(function (key) { try { localStorage.removeItem(key); } catch (e) {} });
  }

  function applyRegionFilter(grid) {
    var sel = UI.getSelection();
    var visible = 0;
    var cards = grid.querySelectorAll('.job-card[data-jid]');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var job = jobById[card.getAttribute('data-jid')];
      var keep = R.matchJob(job, sel, {
        scope: sel.scope,
        includeRemote: sel.includeRemote,
        includeCrossDistrict: sel.scope === 'city',
        extraCityCodes: sel.extra_city_codes
      });
      card.style.display = keep ? '' : 'none';
      if (keep) visible++;
    }
    var oldEmpty = grid.querySelector('[data-sc-region-empty]');
    if (oldEmpty) oldEmpty.parentNode.removeChild(oldEmpty);
    if (!visible && cards.length) {
      var empty = document.createElement('div');
      empty.className = 'job-empty';
      empty.setAttribute('data-sc-region-empty', '1');
      empty.innerHTML = '当前地区筛选下没有岗位。可勾选「扩大到全市 / 跨区县」或清除地区重新选择。';
      grid.appendChild(empty);
    }
    var countEl = document.getElementById('jobsCount');
    if (countEl) {
      countEl.textContent = String(countEl.textContent || '').replace(/^共\s*\d+\s*个[^\s]*岗位/, '共 ' + visible + ' 个岗位');
    }
    updateSalaryPanel(sel);
    return visible;
  }

  function installGridHook() {
    var grid = document.getElementById('jobsGrid');
    if (!grid || grid._scRegionHooked) return;
    grid._scRegionHooked = true;
    var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    var originalSet = descriptor.set;
    var originalGet = descriptor.get;
    Object.defineProperty(grid, 'innerHTML', {
      configurable: true,
      get: function () { return originalGet.call(grid); },
      set: function (html) {
        originalSet.call(grid, html);
        applyRegionFilter(grid);
      }
    });
    // 首屏渲染可能已经完成。
    applyRegionFilter(grid);
  }

  /* ---------- 薪资分析：只使用同城市真实样本 ---------- */
  function updateSalaryPanel(sel) {
    var cityEl = document.getElementById('scSalaryCity');
    var bodyEl = document.getElementById('scSalaryBody');
    if (!cityEl || !bodyEl) return;
    if (!sel.city_code) {
      cityEl.textContent = '未选择城市';
      bodyEl.innerHTML = '请先选择城市，薪资分析只使用该城市的真实招聘样本。';
      return;
    }
    cityEl.textContent = R.pathOf(sel.city_code);
    var stats = R.salaryStats(R.jobs(), { city_code: sel.city_code });
    if (!stats.count) {
      bodyEl.innerHTML = '当前城市没有可用的真实薪资样本，不展示其他城市数据。';
    } else if (!stats.sufficient) {
      bodyEl.innerHTML = '样本不足（当前 <b>' + stats.count + '</b> 条真实样本），暂不展示统计值；不会用其他城市数据代替。';
    } else {
      bodyEl.innerHTML = '真实样本 <b>' + stats.count + '</b> 条 ｜ 月薪中位数约 <b>¥' + stats.median + '</b> ｜ 样本区间 ¥' + stats.min + '–¥' + stats.max +
        '。远程岗位与工作地点未知的岗位不参与统计。';
    }
  }

  /* ---------- 求职机会订阅 ---------- */
  function subscriptionMatches(sub) {
    var sel = {
      province_code: sub.province_code, city_code: sub.city_code,
      district_code: sub.district_code
    };
    return R.jobs().filter(function (job) {
      return R.matchJob(job, sel, {
        scope: sub.scope === 'city' ? 'city' : 'district',
        includeRemote: !!sub.includeRemote,
        extraCityCodes: sub.extra_city_codes || []
      });
    }).length;
  }

  function renderSubscription() {
    var stateEl = document.getElementById('scSubState');
    if (!stateEl) return;
    var sub = read(SUB_KEY, null);
    if (!sub) {
      stateEl.innerHTML = '尚未创建订阅。选择地区后可创建，并仅在该地区范围内寻找岗位。';
      return;
    }
    var path = sub.full_region_path || R.pathOf(sub.district_code || sub.city_code || sub.province_code);
    stateEl.innerHTML = '<div class="sc-sub-row">订阅地区：<b>' + escText(path || '未选择') + '</b></div>' +
      '<div class="sc-sub-row">搜索范围：<b>' + (sub.scope === 'city' ? '全市 / 跨区县' : '所选区县') + '</b>' +
      (sub.includeRemote ? ' ｜ 含远程岗位' : '') + '</div>' +
      '<div class="sc-sub-row">匹配岗位：<b>' + (sub.matchedCount || 0) + '</b> 条 ｜ 更新于 ' +
      new Date(sub.updatedAt || Date.now()).toLocaleString('zh-CN') + '</div>' +
      (sub.region_unconfirmed ? '<div class="sc-sub-note">旧订阅地区无法准确识别，请重新选择并确认。</div>' : '');
    var scopeSel = document.getElementById('scSubScope');
    if (scopeSel) scopeSel.value = sub.scope === 'city' ? 'city' : 'district';
    var remoteBox = document.getElementById('scSubIncludeRemote');
    if (remoteBox) remoteBox.checked = !!sub.includeRemote;
  }

  function escText(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function saveSubscriptionFromSelection(notify) {
    var sel = UI.getSelection();
    if (!sel.city_code && !sel.province_code) {
      if (notify) toast('请先选择订阅地区');
      return false;
    }
    var sub = read(SUB_KEY, {}) || {};
    var scopeSel = document.getElementById('scSubScope');
    var remoteBox = document.getElementById('scSubIncludeRemote');
    sub.province_code = sel.province_code;
    sub.province_name = sel.province_name;
    sub.city_code = sel.city_code;
    sub.city_name = sel.city_name;
    sub.district_code = sel.district_code;
    sub.district_name = sel.district_name;
    sub.full_region_path = sel.full_region_path;
    sub.extra_city_codes = sel.extra_city_codes.slice();
    sub.scope = scopeSel ? scopeSel.value : sel.scope;
    sub.includeRemote = remoteBox ? remoteBox.checked : sel.includeRemote;
    sub.region_unconfirmed = false;
    sub.updatedAt = Date.now();
    clearCaches();
    sub.matchedCount = subscriptionMatches(sub);
    write(SUB_KEY, sub);
    renderSubscription();
    if (notify) toast('订阅地区已更新，缓存与匹配结果已重新计算');
    return true;
  }

  function syncSubscriptionRegion(sel) {
    var sub = read(SUB_KEY, null);
    if (!sub) return;
    clearCaches();
    sub.province_code = sel.province_code;
    sub.province_name = sel.province_name;
    sub.city_code = sel.city_code;
    sub.city_name = sel.city_name;
    sub.district_code = sel.district_code;
    sub.district_name = sel.district_name;
    sub.full_region_path = sel.full_region_path;
    sub.extra_city_codes = sel.extra_city_codes.slice();
    sub.updatedAt = Date.now();
    sub.matchedCount = subscriptionMatches(sub);
    write(SUB_KEY, sub);
    renderSubscription();
  }

  function annotateUnconfirmedProfile() {
    var box = document.getElementById('meProfileBox');
    if (!box || box.querySelector('.sc-region-warning')) return;
    var profile = read(PROFILE_KEY, null);
    if (!profile || !profile.region_unconfirmed) return;
    var note = document.createElement('div');
    note.className = 'sc-region-warning';
    note.style.cssText = 'margin-top:10px;padding:9px 11px;border-radius:8px;background:#fff5e8;color:#8a6227;font-size:12px';
    note.textContent = '原地区记录「' + (profile.region_raw || profile.city || '') + '」无法准确匹配标准行政区划，请点击“编辑”重新选择。';
    box.appendChild(note);
  }

  function installSubscriptionPanel() {
    var profilePanel = document.getElementById('meProfileBox');
    if (!profilePanel) return;
    var host = profilePanel.closest('.panel');
    if (!host || document.getElementById('scSubscriptionPanel')) return;
    var panel = document.createElement('div');
    panel.className = 'panel sc-subscription-panel';
    panel.id = 'scSubscriptionPanel';
    panel.innerHTML =
      '<div class="scp-panel-head"><div><span class="small-cap">SUBSCRIPTION</span><h4>求职机会订阅</h4></div></div>' +
      '<div id="scSubState"></div>' +
      '<div class="sc-sub-row"><label>搜索范围 <select id="scSubScope">' +
      '<option value="district">所选区县</option><option value="city">全市 / 跨区县</option></select></label>' +
      '<label><input type="checkbox" id="scSubIncludeRemote"> 含远程岗位</label></div>' +
      '<div class="scp-btn-row"><button type="button" class="saved-tool-btn" id="scSubSave">保存当前地区为订阅条件</button>' +
      '<button type="button" class="saved-tool-btn" id="scSubClear">取消订阅</button></div>' +
      '<div class="sc-sub-note">订阅只在本机保存；修改筛选地区后会自动同步条件、清除不适用缓存并重新计算匹配。</div>';
    host.parentNode.insertBefore(panel, host.nextSibling);
    document.getElementById('scSubSave').onclick = function () { saveSubscriptionFromSelection(true); };
    document.getElementById('scSubClear').onclick = function () {
      try { localStorage.removeItem(SUB_KEY); } catch (e) {}
      clearCaches();
      renderSubscription();
      toast('订阅已取消');
    };
    renderSubscription();
  }

  /* ---------- 职业档案 / 求职记录表单补标准地区选择 ---------- */
  function augmentForm(inputId, kind) {
    var input = document.getElementById(inputId);
    if (!input || input._scRegionAugmented) return;
    input._scRegionAugmented = true;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'link-btn';
    btn.style.marginLeft = '8px';
    btn.textContent = '选择标准地区';
    btn.onclick = function () {
      var current = input.value ? R.toStandardRegion(input.value) : null;
      UI.open({
        initial: current ? {
          province_code: current.province_code,
          city_code: current.city_code,
          district_code: current.district_code
        } : null,
        onPick: function (sel) {
          input.value = sel.full_region_path;
          if (kind === 'profile') global.SC_PENDING_PROFILE_REGION = sel;
          else {
            var modal = document.getElementById('scpModal');
            modal.setAttribute('data-sc-region', JSON.stringify(sel));
          }
        }
      });
    };
    input.parentNode.appendChild(btn);
  }

  var formObserver = null;
  function watchForms() {
    var modal = document.getElementById('scpModal');
    if (!modal || formObserver) return;
    formObserver = new MutationObserver(function () {
      augmentForm('pfCity', 'profile');
      augmentForm('rfLocation', 'record');
    });
    formObserver.observe(modal, { childList: true, subtree: true });
    // 求职记录保存按钮由核心代码绑定；在 click 捕获阶段把标准字段挂到输入元素所在弹窗，
    // Storage 钩子会按弹窗中的标准地区补齐记录。
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.id || e.target.id !== 'rfSave') return;
      var raw = modal.getAttribute('data-sc-region');
      if (!raw) return;
      try {
        global.SC_PENDING_RECORD_REGION = JSON.parse(raw);
      } catch (err) {}
    }, true);
  }

  function installRecordHook() {
    var original = Storage.prototype.setItem;
    if (window.__SC_RECORD_HOOK__) return;
    window.__SC_RECORD_HOOK__ = true;
    Storage.prototype.setItem = function (key, value) {
      try {
        if (key === PROGRESS_KEY && global.SC_PENDING_RECORD_REGION) {
          var list = JSON.parse(value);
          var sel = global.SC_PENDING_RECORD_REGION;
          var last = list[list.length - 1];
          if (last) {
            ['province_code', 'province_name', 'city_code', 'city_name', 'district_code', 'district_name', 'full_region_path'].forEach(function (k) {
              last[k] = sel[k];
            });
            last.region_unconfirmed = false;
            last.location = sel.full_region_path;
          }
          value = JSON.stringify(list);
          global.SC_PENDING_RECORD_REGION = null;
        }
      } catch (e) {}
      return original.call(this, key, value);
    };
  }

  function setup() {
    indexJobs();
    migrateStoredData();
    installStorageHook();
    installRecordHook();
    installGridHook();
    watchForms();
    UI.onChange(function (sel) {
      updateSalaryPanel(sel);
      var grid = document.getElementById('jobsGrid');
      if (grid) applyRegionFilter(grid);
      syncSubscriptionRegion(sel);
    });
    // 个人中心是按需渲染的；监听节点出现后再挂载订阅面板。
    var observer = new MutationObserver(function () {
      watchForms();
      augmentForm('pfCity', 'profile');
      augmentForm('rfLocation', 'record');
      if (document.getElementById('meProfileBox')) {
        installSubscriptionPanel();
        annotateUnconfirmedProfile();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    updateSalaryPanel(UI.getSelection());
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();

  global.SCRegionIntegration = {
    migrateStoredData: migrateStoredData,
    applyRegionFilter: function () { var grid = document.getElementById('jobsGrid'); return grid ? applyRegionFilter(grid) : 0; },
    updateSalaryPanel: updateSalaryPanel,
    saveSubscriptionFromSelection: saveSubscriptionFromSelection,
    getSubscription: function () { return read(SUB_KEY, null); }
  };
}(typeof window !== 'undefined' ? window : globalThis));
