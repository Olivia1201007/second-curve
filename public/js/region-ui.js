/*
 * SECOND CURVE · 分级地区选择器
 * 省 → 市 → 区县；直辖市自动跳过重复的市级层；搜索结果绑定标准代码。
 * 不替换现有页面结构，只接管招聘筛选中的两个旧下拉框。
 */
(function (global) {
  'use strict';

  var R = global.SCRegion;
  if (!R) throw new Error('地区引擎未加载');

  var state = {
    province_code: '', city_code: '', district_code: '',
    extra_city_codes: [], scope: 'district', includeRemote: false
  };
  var listeners = [];
  var applying = false;
  var modal, panel, listEl, searchEl, crumbEl, backBtn, clearSearchBtn, resetBtn, confirmBtn;
  var provinceSelect, citySelect, districtSelect;
  var visible = false;
  var pickCallback = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function emit() {
    listeners.forEach(function (fn) { try { fn(getSelection()); } catch (e) { console.error(e); } });
  }

  function getSelection() {
    return {
      province_code: state.province_code,
      province_name: (R.get(state.province_code) || {}).name || '',
      city_code: state.city_code,
      city_name: (R.get(state.city_code) || {}).name || '',
      district_code: state.district_code,
      district_name: (R.get(state.district_code) || {}).name || '',
      full_region_path: state.district_code ? R.pathOf(state.district_code) :
        (state.city_code ? R.pathOf(state.city_code) : (state.province_code ? R.pathOf(state.province_code) : '')),
      extra_city_codes: state.extra_city_codes.slice(),
      scope: state.scope,
      includeRemote: state.includeRemote
    };
  }

  function provinceOptions() {
    var html = '<option value="">全部地区</option>';
    R.provinces().forEach(function (p) {
      html += '<option value="' + esc(p.name) + '">' + esc(p.name) + '</option>';
    });
    return html;
  }

  function cityOptions() {
    var html = '<option value="">全部城市</option>';
    R.cities(state.province_code).forEach(function (c) {
      html += '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>';
    });
    return html;
  }

  function districtOptions() {
    var html = '<option value="">全部区县</option>';
    R.districts(state.city_code).forEach(function (d) {
      html += '<option value="' + esc(d.name) + '">' + esc(d.name) + '</option>';
    });
    return html;
  }

  function patchInnerHTML(el, provider) {
    if (!el) return;
    var value = provider();
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get: function () { return value; },
      set: function () { value = provider(); }
    });
  }

  function syncHiddenSelects() {
    if (!provinceSelect || !citySelect || !districtSelect) return;
    var p = R.get(state.province_code);
    var c = R.get(state.city_code);
    var d = R.get(state.district_code);
    provinceSelect.value = p ? p.name : '';
    patchInnerHTML(citySelect, cityOptions);
    citySelect.innerHTML = cityOptions();
    citySelect.value = c ? c.name : '';
    patchInnerHTML(districtSelect, districtOptions);
    districtSelect.innerHTML = districtOptions();
    districtSelect.value = d ? d.name : '';
  }

  function notifyCore() {
    if (!provinceSelect || !citySelect) return;
    applying = true;
    provinceSelect.dispatchEvent(new Event('change', { bubbles: true }));
    citySelect.dispatchEvent(new Event('change', { bubbles: true }));
    applying = false;
  }

  function updateTrigger() {
    var trigger = document.getElementById('scRegionTrigger');
    var value = trigger && trigger.querySelector('.sc-region-value');
    if (!value) return;
    var sel = getSelection();
    value.textContent = sel.full_region_path || '全部地区';
    trigger.title = sel.full_region_path || '点击选择省 / 市 / 区县';
  }

  function applySelection(selection, options) {
    options = options || {};
    state.province_code = selection.province_code || '';
    state.city_code = selection.city_code || '';
    state.district_code = selection.district_code || '';
    state.extra_city_codes = (selection.extra_city_codes || []).slice();
    if (options.scope !== undefined) state.scope = options.scope;
    if (options.includeRemote !== undefined) state.includeRemote = !!options.includeRemote;
    syncHiddenSelects();
    updateTrigger();
    if (!options.silent) {
      notifyCore();
      emit();
    }
  }

  function resetSelection() {
    applySelection({ province_code: '', city_code: '', district_code: '', extra_city_codes: [] }, { silent: false });
  }

  function setSelection(value, options) {
    var standard = R.toStandardRegion(value);
    if (!standard) return false;
    applySelection({
      province_code: standard.province_code,
      city_code: standard.city_code,
      district_code: standard.district_code,
      extra_city_codes: (options && options.extra_city_codes) || []
    }, options);
    return true;
  }

  /* ---------- 弹窗渲染 ---------- */
  function stepOf() {
    if (searchEl && searchEl.value.trim()) return 'search';
    if (!state.province_code) return 'province';
    if (!state.city_code) return 'city';
    var city = R.get(state.city_code);
    if (!R.districts(state.city_code).length && !(city && city.special === 'municipality')) return 'city';
    return 'district';
  }

  function itemHtml(rec, mode) {
    var selected = rec.code === state.province_code || rec.code === state.city_code || rec.code === state.district_code;
    var path = rec.level === 'province' ? rec.name : rec.full_region_path;
    var label = mode === 'search' ? path : rec.name;
    var extra = false;
    if (rec.level === 'city' && state.extra_city_codes.indexOf(rec.code) >= 0) extra = true;
    var addBtn = rec.level === 'city' && mode !== 'quick'
      ? '<button type="button" class="sc-item-add' + (extra ? ' added' : '') + '" data-add="' + esc(rec.code) + '" aria-label="' + (extra ? '移除多城市' : '加入多城市搜索') + '">' + (extra ? '✓' : '+') + '</button>'
      : '';
    return '<button type="button" class="sc-region-item' + (selected ? ' selected' : '') + '" data-code="' + esc(rec.code) + '" data-level="' + esc(rec.level) + '">' +
      '<span class="sc-item-main">' + esc(label) +
      (mode === 'search' && rec.level === 'province' ? '' : '<span class="sc-item-path">' + esc(path) + '</span>') +
      '</span><span class="sc-item-code">' + esc(rec.code) + '</span>' + addBtn + '</button>';
  }

  function renderBreadcrumb() {
    var sel = getSelection();
    var parts = [sel.full_region_path || '未选择'];
    if (sel.extra_city_codes.length) {
      parts.push('另含 ' + sel.extra_city_codes.map(function (code) { return R.pathOf(code); }).join('、'));
    }
    crumbEl.textContent = parts.join('；');
  }

  function renderSteps() {
    var step = stepOf();
    var order = ['province', 'city', 'district'];
    var index = order.indexOf(step === 'search' ? 'province' : step);
    var host = modal.querySelector('.sc-region-steps');
    host.innerHTML = ['省份', '城市', '区县'].map(function (label, i) {
      var cls = i === index ? 'active' : (i < index ? 'done' : '');
      return '<span class="' + cls + '">' + (i + 1) + ' ' + label + '</span>';
    }).join('');
    backBtn.textContent = step === 'search' ? '清除搜索' : '← 上一步';
  }

  function renderList() {
    if (!listEl) return;
    var query = searchEl.value.trim();
    var html = '';
    if (query) {
      var results = R.search(query, 60);
      if (!results.length) {
        html = '<div class="sc-region-empty">没有找到「' + esc(query) + '」对应的标准地区。<br>可尝试输入完整名称或 6 位行政区划代码。</div>';
      } else {
        ['province', 'city', 'district'].forEach(function (level) {
          var group = results.filter(function (r) { return r.level === level; });
          if (!group.length) return;
          html += '<div class="sc-region-group">' + ({ province: '省级行政区', city: '地级行政区', district: '县级行政区' }[level]) + '</div>';
          html += group.map(function (r) { return itemHtml(r, 'search'); }).join('');
        });
      }
    } else {
      var step = stepOf();
      if (step === 'province') {
        html = '<div class="sc-region-group">请选择省份 / 直辖市 / 自治区</div>';
        html += R.provinces().map(function (r) { return itemHtml(r, 'step'); }).join('');
      } else if (step === 'city') {
        var cityList = R.cities(state.province_code);
        html = '<div class="sc-region-group">' + esc(R.pathOf(state.province_code)) + ' · 选择城市</div>';
        if (!cityList.length) {
          html += '<div class="sc-region-empty">该省级行政区在民政部数据中暂未公布下辖区县，可直接确认选择省级地区。</div>';
        } else {
          html += cityList.map(function (r) { return itemHtml(r, 'step'); }).join('');
        }
      } else {
        var city = R.get(state.city_code);
        var areas = R.districts(state.city_code);
        html = '<div class="sc-region-group">' + esc(R.pathOf(state.city_code)) + ' · 选择区县（可跳过）</div>';
        if (city && city.special === 'municipality') {
          html += '<div class="sc-region-group">直辖市不重复选择市级，直接选择区县即可。</div>';
        }
        if (!areas.length) {
          html += '<div class="sc-region-empty">该地区没有下辖区县，可直接确认选择市级。</div>';
        } else {
          html += areas.map(function (r) { return itemHtml(r, 'step'); }).join('');
        }
      }
    }
    listEl.innerHTML = html;
    renderSteps();
    renderBreadcrumb();
  }

  function chooseRecord(code) {
    var rec = R.get(code);
    if (!rec) return;
    searchEl.value = '';
    if (rec.level === 'province') {
      state.province_code = rec.code;
      // 直辖市不展示与省同名的虚拟市级层，直接进入区县选择。
      var cityList = R.cities(rec.code);
      var municipality = cityList.length === 1 && cityList[0].special === 'municipality' ? cityList[0] : null;
      state.city_code = municipality ? municipality.code : '';
      state.district_code = '';
      state.extra_city_codes = [];
    } else if (rec.level === 'city') {
      state.province_code = rec.parent_code;
      state.city_code = rec.code;
      state.district_code = '';
    } else {
      state.province_code = rec.province_code;
      state.city_code = rec.city_code;
      state.district_code = rec.code;
    }
    renderList();
  }

  function goBack() {
    if (searchEl.value.trim()) { searchEl.value = ''; renderList(); searchEl.focus(); return; }
    var step = stepOf();
    var city = R.get(state.city_code);
    if (step === 'district') {
      state.district_code = '';
      if (city && city.special === 'municipality') {
        state.city_code = '';
        state.province_code = '';
      }
    } else if (step === 'city') {
      state.city_code = '';
      state.extra_city_codes = [];
    }
    renderList();
  }

  function toggleExtraCity(code) {
    var index = state.extra_city_codes.indexOf(code);
    if (index >= 0) state.extra_city_codes.splice(index, 1);
    else state.extra_city_codes.push(code);
    renderList();
  }

  function open(options) {
    if (!modal) return;
    options = options || {};
    pickCallback = typeof options.onPick === 'function' ? options.onPick : null;
    if (options.initial) {
      state.province_code = options.initial.province_code || '';
      state.city_code = options.initial.city_code || '';
      state.district_code = options.initial.district_code || '';
      state.extra_city_codes = (options.initial.extra_city_codes || []).slice();
      renderList();
      updateTrigger();
    }
    visible = true;
    modal.hidden = false;
    renderList();
    adjustViewport();
    setTimeout(function () { searchEl.focus(); }, 0);
  }

  function close() {
    if (!modal) return;
    visible = false;
    modal.hidden = true;
    pickCallback = null;
  }

  function adjustViewport() {
    if (!panel || !global.visualViewport) return;
    var vv = global.visualViewport;
    panel.style.maxHeight = Math.min(vv.height * 0.9, 700) + 'px';
    // 手机键盘弹出时布局视口不缩小，需把底部弹窗上移，避免搜索框被遮挡。
    var keyboardInset = Math.max(0, (global.innerHeight || document.documentElement.clientHeight) - vv.height - (vv.offsetTop || 0));
    panel.style.transform = keyboardInset > 0 ? 'translateY(-' + keyboardInset + 'px)' : '';
    if (document.activeElement === searchEl) {
      try { searchEl.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  }

  function setup() {
    var bar = document.querySelector('.jobs-filters');
    if (!bar) return;
    provinceSelect = document.getElementById('fProvince');
    citySelect = document.getElementById('fCity');
    districtSelect = document.createElement('select');
    districtSelect.id = 'fDistrict';
    districtSelect.setAttribute('aria-label', '区县');
    districtSelect.hidden = true;
    if (citySelect) citySelect.parentNode.insertBefore(districtSelect, citySelect.nextSibling);

    var controls = document.createElement('div');
    controls.className = 'sc-region-controls';
    controls.innerHTML =
      '<button type="button" class="sc-region-trigger" id="scRegionTrigger">' +
      '<span class="sc-region-label">地区</span>' +
      '<span class="sc-region-value">全部地区</span>' +
      '<span class="sc-region-caret">⌄</span></button>' +
      '<div class="sc-quick-cities" id="scQuickCities"><span>常用：</span>' +
      ['440300', '440100', '110000', '310000', '330100', '610100', '370200', '620100'].map(function (code) {
        var city = R.get(code);
        return city ? '<button type="button" data-quick="' + esc(code) + '">' + esc(city.name) + '</button>' : '';
      }).join('') + '</div>' +
      '<div class="sc-region-options">' +
      '<label><input type="checkbox" id="scScopeCity"> 扩大到全市 / 跨区县</label>' +
      '<label><input type="checkbox" id="scIncludeRemote"> 含远程岗位</label>' +
      '</div>';
    bar.parentNode.insertBefore(controls, bar);

    var salary = document.createElement('div');
    salary.className = 'sc-salary-panel';
    salary.id = 'scSalaryPanel';
    salary.innerHTML = '<div class="sc-salary-head">地区薪资分析 <small id="scSalaryCity">未选择城市</small></div>' +
      '<div class="sc-salary-body" id="scSalaryBody">请先选择城市，薪资分析只使用该城市的真实招聘样本。</div>';
    bar.parentNode.insertBefore(salary, bar.nextSibling);

    modal = document.createElement('div');
    modal.className = 'sc-region-modal';
    modal.id = 'scRegionModal';
    modal.hidden = true;
    modal.innerHTML =
      '<div class="sc-region-mask" data-close="1"></div>' +
      '<div class="sc-region-panel" role="dialog" aria-modal="true" aria-label="选择地区">' +
      '<div class="sc-region-head">' +
      '<button type="button" id="scRegionBack">← 上一步</button>' +
      '<span class="sc-region-title">选择地区</span>' +
      '<button type="button" class="sc-region-close" id="scRegionClose" aria-label="关闭">×</button>' +
      '</div><div class="sc-region-steps"></div>' +
      '<div class="sc-region-search-wrap">' +
      '<input id="scRegionSearch" type="search" placeholder="搜索省 / 市 / 区县，如 深圳、南山" autocomplete="off">' +
      '<button type="button" class="sc-region-clear-search" id="scRegionClearSearch" aria-label="清除搜索">×</button>' +
      '</div><div class="sc-region-results" id="scRegionResults"></div>' +
      '<div class="sc-region-foot"><div class="sc-region-crumb" id="scRegionCrumb"></div>' +
      '<div class="sc-region-foot-actions">' +
      '<button type="button" id="scRegionReset">清除</button>' +
      '<button type="button" class="primary" id="scRegionConfirm">确定</button>' +
      '</div></div></div>';
    document.body.appendChild(modal);

    panel = modal.querySelector('.sc-region-panel');
    listEl = document.getElementById('scRegionResults');
    searchEl = document.getElementById('scRegionSearch');
    crumbEl = document.getElementById('scRegionCrumb');
    backBtn = document.getElementById('scRegionBack');
    clearSearchBtn = document.getElementById('scRegionClearSearch');
    resetBtn = document.getElementById('scRegionReset');
    confirmBtn = document.getElementById('scRegionConfirm');

    patchInnerHTML(provinceSelect, provinceOptions);
    patchInnerHTML(citySelect, cityOptions);
    syncHiddenSelects();

    controls.querySelector('#scRegionTrigger').onclick = open;
    controls.querySelector('#scQuickCities').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-quick]');
      if (!btn) return;
      var city = R.get(btn.getAttribute('data-quick'));
      if (!city) return;
      chooseRecord(city);
      if (!pickCallback) {
        applySelection({ province_code: city.province_code, city_code: city.code, district_code: '', extra_city_codes: [] }, { silent: false });
      }
    });
    var scopeBox = document.getElementById('scScopeCity');
    var remoteBox = document.getElementById('scIncludeRemote');
    scopeBox.checked = state.scope === 'city';
    remoteBox.checked = state.includeRemote;
    scopeBox.onchange = function () { state.scope = scopeBox.checked ? 'city' : 'district'; emit(); };
    remoteBox.onchange = function () { state.includeRemote = remoteBox.checked; emit(); };

    modal.querySelector('.sc-region-mask').onclick = close;
    document.getElementById('scRegionClose').onclick = close;
    backBtn.onclick = goBack;
    clearSearchBtn.onclick = function () { searchEl.value = ''; renderList(); searchEl.focus(); };
    searchEl.addEventListener('input', renderList);
    searchEl.addEventListener('focus', adjustViewport);
    listEl.addEventListener('click', function (e) {
      var add = e.target.closest('[data-add]');
      if (add) { toggleExtraCity(add.getAttribute('data-add')); return; }
      var item = e.target.closest('[data-code]');
      if (item) chooseRecord(item.getAttribute('data-code'));
    });
    resetBtn.onclick = function () {
      searchEl.value = '';
      if (pickCallback) {
        state.province_code = ''; state.city_code = ''; state.district_code = ''; state.extra_city_codes = [];
      } else {
        resetSelection();
      }
      renderList();
    };
    confirmBtn.onclick = function () {
      var selection = getSelection();
      var callback = pickCallback;
      if (callback) {
        close();
        callback(selection);
        return;
      }
      applySelection(selection, { silent: false });
      close();
    };
    document.addEventListener('keydown', function (e) {
      if (!visible) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && document.activeElement === searchEl) {
        var first = listEl.querySelector('.sc-region-item');
        if (first) chooseRecord(first.getAttribute('data-code'));
      }
    });
    document.addEventListener('change', function (e) {
      if (applying) return;
      if (e.target === provinceSelect) {
        var p = R.provinces().filter(function (x) { return x.name === provinceSelect.value; })[0];
        state.province_code = p ? p.code : '';
        state.city_code = '';
        state.district_code = '';
        state.extra_city_codes = [];
        syncHiddenSelects(); updateTrigger(); emit();
      } else if (e.target === citySelect) {
        var c = R.cities(state.province_code).filter(function (x) { return x.name === citySelect.value; })[0];
        state.city_code = c ? c.code : '';
        state.district_code = '';
        syncHiddenSelects(); updateTrigger(); emit();
      }
    }, true);
    if (global.visualViewport) global.visualViewport.addEventListener('resize', adjustViewport);
    updateTrigger();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();

  global.SCRegionUI = {
    getSelection: getSelection,
    setSelection: setSelection,
    applySelection: applySelection,
    reset: resetSelection,
    open: open,
    close: close,
    onChange: function (fn) { listeners.push(fn); },
    isOpen: function () { return visible; }
  };
}(typeof window !== 'undefined' ? window : globalThis));
