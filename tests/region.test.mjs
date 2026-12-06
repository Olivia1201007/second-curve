import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function createContext() {
  const context = { console };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(read('public/js/regions-data.js'), context);

  const html = read('public/index.html');
  const start = html.indexOf('window.__REAL_JOBS__=') + 'window.__REAL_JOBS__='.length;
  const end = html.indexOf('];', start) + 1;
  context.window.__REAL_JOBS__ = JSON.parse(html.slice(start, end));

  vm.runInContext(read('public/js/region-engine.js'), context);
  return context;
}

const ctx = createContext();
const R = ctx.SCRegion;

function resolved(province, city, district) {
  const result = R.resolveLegacy(province, city, district);
  return {
    province_code: result.province?.code || '',
    city_code: result.city?.code || '',
    district_code: result.district?.code || '',
    full_region_path: R.regionFields(result).full_region_path,
    status: result.status
  };
}

test('数据集版本、来源与三级结构完整', () => {
  assert.equal(R.meta.data_version, 'MCA-2024');
  assert.match(R.meta.source, /民政部/);
  assert.equal(R.provinces().length, 34);
  assert.equal(R.records.filter(r => r.level === 'city').length, 369);
  assert.equal(R.records.filter(r => r.level === 'district').length, 2814);
  R.records.forEach(r => {
    assert.ok(/^\d{6}$/.test(r.code), r.code);
    assert.ok(r.full_region_path);
    assert.equal(r.data_version, 'MCA-2024');
    assert.match(r.data_source, /民政部/);
  });
});

test('1. 广东省 → 深圳市 → 南山区', () => {
  const r = resolved('广东', '深圳市', '南山区');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['440000', '440300', '440305']);
  assert.equal(r.full_region_path, '广东省 · 深圳市 · 南山区');
});

test('2. 广东省 → 广州市 → 天河区', () => {
  const r = resolved('广东省', '广州市', '天河区');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['440000', '440100', '440106']);
});

test('3. 北京市 → 朝阳区（直辖市不重复市级）', () => {
  const r = resolved('北京市', '北京市', '朝阳区');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['110000', '110000', '110105']);
  assert.equal(r.full_region_path, '北京市 · 朝阳区');
});

test('4. 上海市 → 浦东新区', () => {
  const r = resolved('上海市', '上海市', '浦东新区');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['310000', '310000', '310115']);
  assert.equal(r.full_region_path, '上海市 · 浦东新区');
});

test('5. 浙江省 → 杭州市 → 西湖区', () => {
  const r = resolved('浙江', '杭州市', '西湖区');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['330000', '330100', '330106']);
});

test('6. 山东省 → 青岛市', () => {
  const r = resolved('山东省', '青岛市', '');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['370000', '370200', '']);
  assert.equal(r.status, 'city');
});

test('7. 甘肃省 → 兰州市 → 七里河区', () => {
  const r = resolved('甘肃省', '兰州市', '七里河区');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['620000', '620100', '620103']);
});

test('8. 陕西省 → 西安市', () => {
  const r = resolved('陕西', '西安市', '西安市');
  assert.deepEqual([r.province_code, r.city_code, r.district_code], ['610000', '610100', '']);
});

test('9. 重名区县搜索显示完整上级路径，简称绑定标准代码', () => {
  const Shenzhen = R.search('深圳', 5)[0];
  assert.equal(Shenzhen.code, '440300');
  assert.equal(Shenzhen.full_region_path, '广东省 · 深圳市');
  const Nanshan = R.search('南山', 5).find(r => r.code === '440305');
  assert.ok(Nanshan);
  assert.equal(Nanshan.full_region_path, '广东省 · 深圳市 · 南山区');
  const chaoyang = R.search('朝阳', 10);
  assert.ok(chaoyang.some(r => r.full_region_path === '北京市 · 朝阳区'));
  assert.ok(chaoyang.some(r => r.full_region_path === '吉林省 · 长春市 · 朝阳区'));
  chaoyang.forEach(r => assert.ok(r.full_region_path.includes('·')));
});

test('10. 切换城市后岗位列表按标准代码更新', () => {
  const xian = { province_code: '610000', city_code: '610100', district_code: '' };
  const lanzhou = { province_code: '620000', city_code: '620100', district_code: '' };
  const xianJobs = R.jobs().filter(j => R.matchJob(j, xian, {}));
  const lanzhouJobs = R.jobs().filter(j => R.matchJob(j, lanzhou, {}));
  assert.ok(xianJobs.length > 0);
  assert.ok(lanzhouJobs.length > 0);
  assert.ok(xianJobs.every(j => j.city_code === '610100'));
  assert.ok(lanzhouJobs.every(j => j.city_code === '620100'));
  assert.notEqual(xianJobs.length, lanzhouJobs.length);
});

test('11. 修改订阅地区后旧地区岗位不再匹配', () => {
  const subscribe = (sel) => ({
    region: sel,
    matched: R.jobs().filter(j => R.matchJob(j, sel, {})).map(j => j.id)
  });
  const before = subscribe({ province_code: '610000', city_code: '610100', district_code: '610113' });
  const after = subscribe({ province_code: '620000', city_code: '620100', district_code: '' });
  assert.ok(before.matched.length > 0);
  assert.ok(after.matched.length > 0);
  assert.ok(before.matched.every(id => !after.matched.includes(id)));
});

test('12. 地区清除与重新选择', () => {
  const all = R.jobs().filter(j => R.matchJob(j, {}, {}));
  assert.equal(all.length, R.jobs().length);
  const selected = R.jobs().filter(j => R.matchJob(j, { province_code: '610000', city_code: '610100', district_code: '610113' }, {}));
  assert.ok(selected.length > 0);
  assert.ok(selected.length < all.length);
});

test('13. 手机键盘弹窗上移逻辑存在于选择器实现', () => {
  const ui = read('public/js/region-ui.js');
  assert.match(ui, /visualViewport\.addEventListener\('resize'/);
  assert.match(ui, /translateY\(-/);
  const css = read('public/css/region-ui.css');
  assert.match(css, /position:\s*sticky/);
});

test('14. 历史地区数据兼容：可确认的迁移，不可确认的要求重新确认', () => {
  const good = R.migrateStored({ city: '陕西省 · 西安市 · 雁塔区' });
  assert.equal(good.city_code, '610100');
  assert.equal(good.district_code, '610113');
  assert.equal(good.region_unconfirmed, false);
  const bad = R.migrateStored({ city: '某地未知区域' });
  assert.equal(bad.region_unconfirmed, true);
  assert.equal(bad.city_code, undefined);
});

test('15. 未知地区不猜测、不串省推荐', () => {
  const unknown = resolved('火星省', '某城市', '某区县');
  assert.equal(unknown.province_code, '');
  assert.equal(unknown.status, 'unknown');
  const job = R.jobs()[0];
  assert.equal(R.matchJob(job, { province_code: '610000', city_code: '610100', district_code: '610113' }, { includeCrossDistrict: false, includeRemote: false }), false);
  assert.equal(job.province_code !== undefined, true);
  assert.equal(job.data_version_check, undefined);
});

test('岗位已写入完整标准地区字段', () => {
  R.jobs().forEach(job => {
    for (const key of ['province_code', 'province_name', 'city_code', 'city_name', 'district_code', 'district_name', 'full_region_path', 'region_level', 'region_status', 'location_unknown']) {
      assert.notEqual(job[key], undefined, `${job.id}.${key}`);
    }
  });
});

test('薪资分析只使用同城市样本，样本不足时标记', () => {
  const beijing = R.salaryStats(R.jobs(), { city_code: '110000' });
  assert.equal(beijing.sufficient, false);
  assert.ok(beijing.count > 0);
  const xian = R.salaryStats(R.jobs(), { city_code: '610100' });
  assert.equal(xian.sufficient, true);
  assert.equal(xian.city_code, '610100');
  const direct = R.salaryStats([{ salaryMin: 1000, salaryMax: 2000, city_code: '610100' }, { salaryMin: 9000, salaryMax: 10000, city_code: '440300' }], { city_code: '610100' });
  assert.equal(direct.count, 1);
  assert.equal(direct.median, 1500);
});

test('远程岗位与跨城市需用户主动选择', () => {
  const job = { province_code: '110000', city_code: '110000', district_code: '', location_remote: true };
  const sel = { province_code: '440000', city_code: '440300', district_code: '' };
  assert.equal(R.matchJob(job, sel, { includeRemote: false }), false);
  assert.equal(R.matchJob(job, sel, { includeRemote: true }), true);
  assert.equal(R.matchJob(job, sel, { extraCityCodes: ['110000'] }), true);
});
