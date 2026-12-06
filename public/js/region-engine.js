/*
 * SECOND CURVE · 标准行政区划引擎
 * 数据来源：民政部《2024年中华人民共和国县以上行政区划代码》
 * 数据文件由 scripts/build_regions.py 生成，禁止由模型临时编造地区。
 *
 * 本文件只负责数据与规则，不操作 DOM：
 * - 展开省/市/区县三级记录（每条记录含代码、名称、级别、父级、路径、版本、来源）。
 * - 名称/简称/代码搜索，重名返回完整上级路径。
 * - 历史地区字符串迁移，无法确认时标记 unknown，不猜测。
 * - 岗位地区字段标准化（province_code / city_code / district_code ...）。
 */
(function (global) {
  'use strict';

  var DATA = global.__SC_REGIONS_DATA__;
  if (!DATA || !DATA.meta || !Array.isArray(DATA.provinces)) {
    throw new Error('标准行政区划数据未加载：public/js/regions-data.js');
  }

  var META = DATA.meta;
  var VERSION = META.data_version;
  var SOURCE = META.source;
  var SEP = ' · ';

  var records = [];
  var byCode = Object.create(null);
  var children = Object.create(null);
  var byAlias = Object.create(null);

  var SUFFIXES = [
    '特别行政区', '维吾尔自治区', '壮族自治区', '回族自治区', '自治区',
    '土家族苗族自治州', '藏族自治州', '蒙古自治州', '回族自治州', '彝族自治州',
    '自治州', '地区', '林区', '新区', '市', '省', '县', '区', '旗', '盟'
  ];
  var ETHNIC = ['土家族', '苗族', '藏族', '蒙古族', '回族', '彝族', '满族', '壮族', '侗族', '布依族', '白族', '哈尼族', '哈萨克', '柯尔克孜', '塔吉克'];
  var POPULAR_CITY_CODES = {
    '110000': 30, '310000': 30, '440100': 30, '440300': 40, '330100': 20,
    '370200': 20, '610100': 20, '620100': 20, '320100': 15, '510100': 15,
    '420100': 15, '350100': 15, '500000': 15
  };
  var SPECIAL_SHORT = {
    '110000': '北京', '120000': '天津', '310000': '上海', '500000': '重庆',
    '150000': '内蒙古', '450000': '广西', '460000': '海南', '510000': '四川',
    '520000': '贵州', '530000': '云南', '640000': '宁夏', '650000': '新疆',
    '710000': '台湾', '810000': '香港', '820000': '澳门'
  };

  function cleanName(name) {
    return String(name || '').replace(/\s+/g, '').replace(/[＊*]/g, '').trim();
  }

  function shortName(name, level) {
    var n = cleanName(name);
    var short = n;
    for (var i = 0; i < SUFFIXES.length; i++) {
      if (short.length > SUFFIXES[i].length && short.slice(-SUFFIXES[i].length) === SUFFIXES[i]) {
        short = short.slice(0, -SUFFIXES[i].length);
        break;
      }
    }
    if (level === 'city') {
      for (var j = 0; j < ETHNIC.length; j++) {
        short = short.split(ETHNIC[j]).join('');
      }
    }
    if (short === n) short = '';
    return short;
  }

  function aliasesFor(record) {
    var list = [];
    var full = cleanName(record.name);
    if (full) list.push(full);
    var short = SPECIAL_SHORT[record.code] || shortName(record.name, record.level);
    if (short && short !== full) list.push(short);
    // 常见口语后缀：浦东新区 -> 浦东，平谷区 -> 平谷
    if (record.level === 'district' && /新区$/.test(full)) {
      var newArea = full.replace(/新区$/, '');
      if (newArea && newArea !== full) list.push(newArea);
    }
    return list.filter(function (value, index, arr) { return arr.indexOf(value) === index; });
  }

  function addAlias(key, record, kind) {
    var k = cleanName(key).toLowerCase();
    if (!k) return;
    if (!byAlias[k]) byAlias[k] = [];
    for (var i = 0; i < byAlias[k].length; i++) {
      if (byAlias[k][i].code === record.code) return;
    }
    byAlias[k].push({ record: record, kind: kind });
  }

  function makeRecord(fields) {
    var rec = {
      code: fields.code,
      name: fields.name,
      level: fields.level,
      parent_code: fields.parent_code || '',
      full_region_path: fields.full_region_path,
      province_code: fields.province_code || '',
      province_name: fields.province_name || '',
      city_code: fields.city_code || '',
      city_name: fields.city_name || '',
      district_code: fields.district_code || '',
      district_name: fields.district_name || '',
      special: fields.special || '',
      data_version: VERSION,
      data_source: SOURCE,
      aliases: aliasesFor({ code: fields.code, name: fields.name, level: fields.level })
    };
    records.push(rec);
    byCode[rec.code] = rec;
    if (!children[rec.parent_code]) children[rec.parent_code] = [];
    children[rec.parent_code].push(rec);
    rec.aliases.forEach(function (alias) { addAlias(alias, rec, alias === cleanName(rec.name) ? 'name' : 'alias'); });
    return rec;
  }

  (function expand() {
    DATA.provinces.forEach(function (pRaw) {
      var pCode = pRaw[0];
      var pName = cleanName(pRaw[1]);
      var province = makeRecord({
        code: pCode, name: pName, level: 'province', parent_code: '',
        full_region_path: pName, province_code: pCode, province_name: pName
      });
      (pRaw[2] || []).forEach(function (cRaw) {
        var cCode = cRaw[0];
        var cName = cleanName(cRaw[1]);
        var flags = cRaw[3] || [];
        var isMunicipality = flags.indexOf('municipality') >= 0;
        var cityPath = isMunicipality ? pName : pName + SEP + cName;
        var city = makeRecord({
          code: cCode, name: cName, level: 'city', parent_code: pCode,
          full_region_path: cityPath, province_code: pCode, province_name: pName,
          city_code: cCode, city_name: cName,
          special: isMunicipality ? 'municipality' : ''
        });
        (cRaw[2] || []).forEach(function (aRaw) {
          var aCode = aRaw[0];
          var aName = cleanName(aRaw[1]);
          makeRecord({
            code: aCode, name: aName, level: 'district', parent_code: cCode,
            full_region_path: (isMunicipality ? pName : cityPath) + SEP + aName,
            province_code: pCode, province_name: pName,
            city_code: cCode, city_name: cName,
            district_code: aCode, district_name: aName
          });
        });
      });
    });
    Object.keys(children).forEach(function (key) {
      children[key].sort(function (a, b) { return a.code.localeCompare(b.code); });
    });
  }());

  function get(code) { return byCode[String(code || '')] || null; }
  function provinces() { return (children[''] || []).slice(); }
  function cities(provinceCode) { return (children[String(provinceCode || '')] || []).filter(function (r) { return r.level === 'city'; }); }
  function districts(cityCode) { return (children[String(cityCode || '')] || []).filter(function (r) { return r.level === 'district'; }); }
  function pathOf(code) { var r = get(code); return r ? r.full_region_path : ''; }

  function scoreMatch(query, rec, kind) {
    var name = cleanName(rec.name).toLowerCase();
    if (name === query) return kind === 'name' ? 100 : 90;
    if (name.indexOf(query) === 0) return kind === 'name' ? 80 : 70;
    if (name.indexOf(query) >= 0) return kind === 'name' ? 60 : 50;
    return 0;
  }

  function search(query, limit) {
    var q = cleanName(query).toLowerCase();
    if (!q) return [];
    limit = limit || 20;
    var found = Object.create(null);
    if (/^\d{6}$/.test(q) && byCode[q]) {
      found[q] = { record: byCode[q], score: 120 };
    }
    Object.keys(byAlias).forEach(function (alias) {
      if (alias.indexOf(q) < 0) return;
      byAlias[alias].forEach(function (item) {
        var score = scoreMatch(q, item.record, item.kind);
        if (alias.toLowerCase() === q) score += 20;
        if (POPULAR_CITY_CODES[item.record.city_code]) score += POPULAR_CITY_CODES[item.record.city_code];
        if (!score) return;
        if (!found[item.record.code] || found[item.record.code].score < score) {
          found[item.record.code] = { record: item.record, score: score };
        }
      });
    });
    return Object.keys(found).map(function (code) { return found[code]; })
      .sort(function (a, b) {
        return b.score - a.score || a.record.code.localeCompare(b.record.code);
      })
      .slice(0, limit)
      .map(function (item) { return item.record; });
  }

  function exactMatches(name, pool) {
    var q = cleanName(name).toLowerCase();
    if (!q) return [];
    return (pool || records).filter(function (rec) {
      return rec.aliases.some(function (alias) { return cleanName(alias).toLowerCase() === q; });
    });
  }

  function matchWithin(name, pool) {
    var hits = exactMatches(name, pool);
    // 仅在唯一精确命中时才允许推断父级；多义名称交给搜索与人工确认。
    return hits.length === 1 ? hits[0] : null;
  }

  function resolveLegacy(provinceRaw, cityRaw, districtRaw, options) {
    options = options || {};
    var result = {
      province: null, city: null, district: null,
      status: 'unknown', confidence: 'none'
    };
    var allProvinces = provinces();
    var province = matchWithin(provinceRaw, allProvinces);
    if (!province && options.allowUniqueFallback) {
      province = matchWithin(provinceRaw || cityRaw, allProvinces);
    }
    if (!province) return result;
    result.province = province;

    var cityPool = cities(province.code);
    var allAreasInProvince = cityPool.reduce(function (acc, city) {
      return acc.concat(districts(city.code));
    }, []);
    var city = matchWithin(cityRaw, cityPool);
    if (!city) {
      var areaAsCity = matchWithin(cityRaw, allAreasInProvince);
      if (areaAsCity) city = get(areaAsCity.parent_code);
    }
    if (!city && cleanName(cityRaw) === cleanName(province.name)) {
      city = cityPool.filter(function (c) { return c.special === 'municipality'; })[0] || null;
    }
    if (!city) {
      result.status = 'province';
      result.confidence = 'partial';
      return result;
    }
    result.city = city;

    var areaPool = districts(city.code);
    var district = matchWithin(districtRaw, areaPool);
    if (!district && cityRaw && !areaAsCitySame(cityRaw, city)) {
      district = matchWithin(cityRaw, areaPool);
    }
    if (district) result.district = district;
    result.status = district ? 'district' : 'city';
    result.confidence = 'high';
    return result;
  }

  function areaAsCitySame(raw, city) {
    return cleanName(raw) === cleanName(city.name);
  }

  function regionFields(resolved) {
    var p = resolved.province;
    var c = resolved.city;
    var d = resolved.district;
    return {
      province_code: p ? p.code : '',
      province_name: p ? p.name : '',
      city_code: c ? c.code : '',
      city_name: c ? c.name : '',
      district_code: d ? d.code : '',
      district_name: d ? d.name : '',
      full_region_path: d ? d.full_region_path : (c ? c.full_region_path : (p ? p.full_region_path : '工作地点未知')),
      region_level: d ? 'district' : (c ? 'city' : (p ? 'province' : 'unknown')),
      region_status: resolved.status,
      location_unknown: !p || !c
    };
  }

  var REMOTE_WORDS = ['远程', '线上办公', '不限地点', '异地办公', 'remote'];
  function looksRemote(job) {
    var hay = [job.title, job.desc, job.company, (job.tags || []).join(' ')].join(' ').toLowerCase();
    return REMOTE_WORDS.some(function (word) { return hay.indexOf(word.toLowerCase()) >= 0; });
  }

  function normalizeJob(job) {
    if (!job || typeof job !== 'object') return job;
    if (job.region_status && job.province_code !== undefined) return job;
    job._raw_region = {
      province: job.province || '', city: job.city || '', district: job.district || ''
    };
    var resolved = resolveLegacy(job.province, job.city, job.district);
    var fields = regionFields(resolved);
    Object.keys(fields).forEach(function (key) { job[key] = fields[key]; });
    job.location_remote = looksRemote(job);
    // 核心页面仍用名称字符串渲染/筛选；这里统一替换为标准名称，避免同地异名。
    job.province = fields.province_name || '工作地点未知';
    job.city = fields.city_name || '工作地点未知';
    job.district = fields.district_name || '';
    return job;
  }

  function jobs() {
    return Array.isArray(global.__REAL_JOBS__) ? global.__REAL_JOBS__ : [];
  }

  function normalizeAllJobs() {
    var list = jobs();
    for (var i = 0; i < list.length; i++) normalizeJob(list[i]);
    return list;
  }

  function regionOfJob(job) {
    if (!job) return null;
    return get(job.district_code) || get(job.city_code) || get(job.province_code);
  }

  /* ---------- 历史数据迁移：不猜测，无法确认时显式要求重新确认 ---------- */
  function toStandardRegion(value) {
    if (!value) return null;
    if (typeof value === 'object' && value.province_code && byCode[value.province_code]) {
      var p = get(value.province_code);
      var c = value.city_code && get(value.city_code) ? get(value.city_code) : null;
      var d = value.district_code && get(value.district_code) ? get(value.district_code) : null;
      return regionFields({ province: p, city: c, district: d, status: d ? 'district' : (c ? 'city' : 'province') });
    }
    var text = typeof value === 'string' ? value : (value.full_region_path || value.city || value.location || '');
    var parts = String(text).split(/[\s·>＞/]+/).filter(Boolean);
    var guess = resolveLegacy(parts[0], parts[1], parts[2], { allowUniqueFallback: parts.length > 1 });
    if (!guess.province) return null;
    var result = regionFields(guess);
    // 完整路径（省+市，或省+市+区县）且逐级命中视为可确认；
    // 单个简称或推断出的层级保留 region_unconfirmed，要求用户复核。
    result.region_confirmed = parts.length >= 2 && !!guess.city && (parts.length < 3 || !!guess.district);
    result.region_raw = String(text);
    return result;
  }

  function migrateStored(profile) {
    if (!profile || typeof profile !== 'object') return profile;
    if (profile.region_migrated_at === VERSION) return profile;
    var previous = profile.city || profile.location || '';
    var converted = toStandardRegion(previous);
    if (converted) {
      profile.province_code = converted.province_code;
      profile.province_name = converted.province_name;
      profile.city_code = converted.city_code;
      profile.city_name = converted.city_name;
      profile.district_code = converted.district_code;
      profile.district_name = converted.district_name;
      profile.full_region_path = converted.full_region_path;
      profile.region_unconfirmed = converted.region_confirmed === false;
      profile.region_raw = converted.region_raw || previous;
    } else if (previous) {
      profile.region_unconfirmed = true;
      profile.region_raw = previous;
    }
    profile.region_migrated_at = VERSION;
    return profile;
  }

  function applyStandardRegion(target, value) {
    var fields = toStandardRegion(value);
    if (!fields) return false;
    Object.keys(fields).forEach(function (key) { target[key] = fields[key]; });
    target.region_unconfirmed = false;
    target.region_migrated_at = VERSION;
    return true;
  }

  function matchJob(job, selection, options) {
    options = options || {};
    if (!selection || !selection.province_code) return true;
    if (options.extraCityCodes && options.extraCityCodes.indexOf(job.city_code) >= 0) return true;
    if (job.location_remote && options.includeRemote) return true;
    var pCode = job.province_code;
    if (pCode !== selection.province_code) return false;
    if (!selection.city_code) return true;
    if (job.city_code !== selection.city_code) return false;
    if (!selection.district_code) return true;
    if (options.scope === 'city') return true;
    if (job.district_code === selection.district_code) return true;
    return options.includeCrossDistrict === true;
  }

  function salaryStats(list, selection) {
    var scoped = (list || []).filter(function (job) {
      return job && !job.location_unknown && job.city_code &&
        (!selection || !selection.city_code || job.city_code === selection.city_code);
    });
    var samples = scoped.map(function (job) {
      var min = Number(job.salaryMin);
      var max = Number(job.salaryMax);
      if (!isFinite(min) || !isFinite(max) || min <= 0) return null;
      return (min + max) / 2;
    }).filter(function (v) { return v !== null; }).sort(function (a, b) { return a - b; });
    if (!samples.length) {
      return { count: 0, sufficient: false, median: null, min: null, max: null, city_code: selection && selection.city_code || '' };
    }
    var mid = Math.floor(samples.length / 2);
    var median = samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2;
    return {
      count: samples.length,
      sufficient: samples.length >= 5,
      median: Math.round(median),
      min: samples[0],
      max: samples[samples.length - 1],
      city_code: selection.city_code || ''
    };
  }

  global.SCRegion = {
    meta: META,
    version: VERSION,
    source: SOURCE,
    records: records,
    get: get,
    provinces: provinces,
    cities: cities,
    districts: districts,
    pathOf: pathOf,
    search: search,
    resolveLegacy: resolveLegacy,
    regionFields: regionFields,
    normalizeJob: normalizeJob,
    normalizeAllJobs: normalizeAllJobs,
    jobs: jobs,
    regionOfJob: regionOfJob,
    toStandardRegion: toStandardRegion,
    migrateStored: migrateStored,
    applyStandardRegion: applyStandardRegion,
    matchJob: matchJob,
    salaryStats: salaryStats
  };

  // 在任何 UI 脚本绑定事件之前完成岗位标准化。
  normalizeAllJobs();
  global.SC_REGION_READY = true;
}(typeof window !== 'undefined' ? window : globalThis));
