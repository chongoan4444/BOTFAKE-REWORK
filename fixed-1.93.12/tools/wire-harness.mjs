#!/usr/bin/env node
/**
 * wire-harness.mjs — chạy THẬT khối "trần kết nối của origin" (v1.93.16) trong môi trường giả.
 *
 *   node tools/wire-harness.mjs
 *
 * Vì sao cần: `test-verify.mjs` chỉ kiểm các hàm THUẦN (wirePickProto / wireCapPlan). Tệp này cắt
 * nguyên khối mã từ userscript (không copy) rồi chạy `wireProbe()` với 6 tình huống thật, để chắc:
 *   • origin HTTP/1.1  ⇒ siết 96→6 / 96→3 / 96→3 / 8→2;
 *   • origin h2, h3   ⇒ KHÔNG siết;
 *   • không đọc được   ⇒ KHÔNG đổi gì, không đoán, chỉ 1 dòng log;
 *   • chỉ tạo thêm request khi trang chưa có entry nào.
 *
 * Bối cảnh số đo: docs/CHAM-DI-2026-12-01.md §15 (6 HAR) — `wait` mỗi tin 908 → 1 071 ms,
 * nhưng số tin bay cùng lúc 19 → 6 ⇒ 20,9 → 5,6 tin/s.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, '..', 'pancake-send-lite.user.js'), 'utf8');

const a = SRC.indexOf('  const WIRE_H1_CONN = 6;');
const b = SRC.indexOf('  function busEnqueue(fn) {', a);
if (a < 0 || b < 0) throw new Error('không tìm thấy khối WIRE trong userscript');
const BLOCK = SRC.slice(a, b);

function makeEnv({ entries = [], fetchProto = null }) {
  const pre = `
  const laneFactory = (n) => { let lim = n; return { getLimit: () => lim, setLimit: (x) => { lim = Math.max(1, Math.round(x) || 1); return lim; } }; };
  const API_SEND_PARALLEL = 96, CTX_FETCH_MAX = 96, PHOTO_UPLOAD_PARALLEL = 96, SIDE_EFFECT_PARALLEL = 8;
  const logs = [];
  const logLine = (m) => logs.push(m);
  const apiSendLane = laneFactory(96), ctxFetchLane = laneFactory(96), photoUploadLane = laneFactory(96), sideEffectLane = laneFactory(8);
  const location = { host: 'pancake.vn', origin: 'https://pancake.vn' };
  const window = {};
  const ROWS = ${JSON.stringify(entries)};
  const FETCH_PROTO = ${JSON.stringify(fetchProto)};
  const performance = { getEntriesByType: () => ROWS };
  let fetchCalls = 0;
  const fetch = async (u) => { fetchCalls++; if (FETCH_PROTO) ROWS.push({ name: u, nextHopProtocol: FETCH_PROTO }); return {}; };
  const setTimeout = (f) => { f(); return 0; };
  const setInterval = () => 0;
  `;
  const post = `
  return { WIRE, wireProbe, wirePickProto, wireCapPlan, window, logs,
    lanes: () => ({ api: apiSendLane.getLimit(), ctx: ctxFetchLane.getLimit(), photo: photoUploadLane.getLimit(), side: sideEffectLane.getLimit() }),
    fetchCalls: () => fetchCalls };
  `;
  return new Function(pre + BLOCK + post)();
}

/** Để lần tự dò (setTimeout 300 ms) kịp chạy xong trong môi trường giả. */
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

let pass = 0;
const fails = [];
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  fails.push(`${name}\n     nhận: ${g} | mong đợi: ${w}`);
};

const CASES = [
  ['trang đã tải API http/1.1', { entries: [{ name: 'https://pancake.vn/api/v1/me', nextHopProtocol: 'http/1.1' }] },
    { api: 6, ctx: 3, photo: 3, side: 2 }, 0],
  ['trang đã tải API h2', { entries: [{ name: 'https://pancake.vn/api/v1/me', nextHopProtocol: 'h2' }] },
    { api: 96, ctx: 96, photo: 96, side: 8 }, 0],
  ['trang đã tải API http/2.0', { entries: [{ name: 'https://pancake.vn/api/x', nextHopProtocol: 'http/2.0' }] },
    { api: 96, ctx: 96, photo: 96, side: 8 }, 0],
  ['entry nextHopProtocol rỗng (khác miền) không được dùng', { entries: [{ name: 'https://pancake.vn/x.png', nextHopProtocol: '' }], fetchProto: 'http/1.1' },
    { api: 6, ctx: 3, photo: 3, side: 2 }, 1],
  ['không có entry → tự dò 1 lệnh, ra h2', { entries: [], fetchProto: 'h2' },
    { api: 96, ctx: 96, photo: 96, side: 8 }, 1],
  ['không có entry → tự dò 1 lệnh, ra http/1.1', { entries: [], fetchProto: 'http/1.1' },
    { api: 6, ctx: 3, photo: 3, side: 2 }, 1],
  ['không đọc được gì → KHÔNG đổi làn', { entries: [], fetchProto: null },
    { api: 96, ctx: 96, photo: 96, side: 8 }, 1],
];

for (const [name, cfg, want, wantFetch] of CASES) {
  const env = makeEnv(cfg);
  await settle();
  eq(name + ' — trần lane', env.lanes(), want);
  eq(name + ' — số request tự tạo', env.fetchCalls(), wantFetch);
  if (want.api === 96) {
    eq(name + ' — KHÔNG có dòng log siết', env.logs.filter((l) => l.indexOf('siết') > -1).length, 0);
  }
}

/* Chẩn đoán __ssbWire() phải trả đúng trạng thái. */
{
  const env = makeEnv({ entries: [{ name: 'https://pancake.vn/api/v1/me', nextHopProtocol: 'http/1.1' }] });
  await settle();
  const w = env.window.__ssbWire();
  eq('__ssbWire() đọc được giao thức', w.proto, 'http/1.1');
  eq('__ssbWire() cờ h1', w.h1, true);
  eq('__ssbWire().lanes.api = 6', w.lanes.api, 6);
}

if (fails.length) {
  console.log(`✗ ${fails.length}/${pass + fails.length} tình huống THẤT BẠI:\n`);
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
console.log(`✓ ${pass} tình huống đều đúng (trần kết nối của origin: HTTP/1.1 ⇒ 6 luồng, h2/h3 ⇒ 96).`);
console.log('  Nguồn số đo: docs/CHAM-DI-2026-12-01.md §15 — 6 HAR, wait 908→1 071 ms, song song 19→6.');
