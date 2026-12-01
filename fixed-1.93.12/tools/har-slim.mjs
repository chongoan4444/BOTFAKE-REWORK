#!/usr/bin/env node
/**
 * har-slim.mjs — thu nhỏ tệp HAR để vừa giới hạn tải lên repo (25 MB), vẫn đủ số để phân tích.
 *
 * Vì sao cần: HAR "đầy đủ" của một lượt gửi vài trăm chat thường 10–60 MB, phần lớn dung lượng là
 * **thân phản hồi HTML/ảnh/JSON của những lệnh không liên quan**. Ba tệp ta thật sự cần số là:
 *   • khung websocket  (gói /ls_req · /ls_resp  — đo ACK, đếm lệnh gửi Socket)
 *   • POST …/messaging/send/            (làn Extension)
 *   • POST …/conversations/<id>/messages (làn API — gửi tin)
 *   • POST …/contents/facebook          (lấy fbId cho ảnh)
 *   • graphql / graphqlbatch            (dò global id — đo độ trễ dò)
 *   • GET  …/conversations/<id>/messages (đọc lịch sử — dùng để kiểm chứng)
 *
 * Cách dùng:
 *   node har-slim.mjs <vào.har> [ra.har]              # bỏ thân lệnh không liên quan, giữ lệnh cần
 *   node har-slim.mjs <vào.har> [ra.har] --gzip       # ghi thêm .gz (nhỏ hơn ~5–8 lần nữa)
 *   node har-slim.mjs <vào.har> [ra.har] --body=8000  # giữ tối đa 8000 ký tự thân cho lệnh cần
 *   node har-slim.mjs <vào.har> [ra.har] --repair     # tệp bị CẮT (JSON không đóng) vẫn đọc được
 *   node har-slim.mjs <vào.har> [ra.har] --no-headers # bỏ hẳn mảng header (nhỏ hơn ~3–4 lần nữa)
 *   node har-slim.mjs <vào.har> [ra.har] --ws-cap=2000 # cắt mỗi khung websocket còn 2000 ký tự
 *                                                     # (khung /ls_req · /ls_resp vốn rất nhỏ nên
 *                                                     #  vẫn đủ để ghép request_id ↔ ACK)
 *
 * MẶC ĐỊNH CÓ CHE BÍ MẬT: access_token / fb_dtsg / cookie / __s … bị thay bằng *** trước khi ghi,
 * vì HAR của Pancake/Facebook mang token phiên trong query string và header. Muốn giữ nguyên (chỉ
 * dùng máy mình): thêm --no-redact.
 *
 * Không sửa tệp gốc. Chỉ đọc rồi ghi tệp mới nhỏ hơn.
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const files = args.filter((a) => !a.startsWith('--'));
const bodyCap = (() => {
  const f = args.find((a) => a.startsWith('--body='));
  return f ? Math.max(0, parseInt(f.split('=')[1], 10) || 0) : 4000;
})();
if (!files.length) {
  console.error('Dùng: node har-slim.mjs <vào.har> [ra.har] [--gzip] [--body=N] [--repair]');
  process.exit(2);
}
/** Che token phiên trong URL / header / postData trước khi ghi ra tệp. */
const SECRET_PARAMS = /^(access_token|fb_dtsg|jazoest|__s|__hsi|__spin_t|__spin_r|lsd|token|password)$/i;
const SECRET_HEADERS = /^(cookie|set-cookie|authorization|x-fb-lsd|x-fb-gkvc)$/i;
const redactOn = !flags.has('--no-redact');
const maskUrl = (u) => {
  if (!redactOn || typeof u !== 'string' || !u.includes('?')) return u;
  const [base, qs] = u.split('?');
  const q2 = qs.split('&').map((kv) => {
    const i = kv.indexOf('=');
    if (i < 0) return kv;
    return SECRET_PARAMS.test(kv.slice(0, i)) ? `${kv.slice(0, i)}=***` : kv;
  }).join('&');
  return `${base}?${q2}`;
};
const maskHeaders = (arr) => {
  if (!redactOn || !Array.isArray(arr)) return arr;
  return arr.map((h) => (SECRET_HEADERS.test(String(h && h.name)) ? { ...h, value: '***' } : h));
};
const maskForm = (t) => {
  if (!redactOn || typeof t !== 'string') return t;
  return t.replace(/(^|&)(access_token|fb_dtsg|lsd|jazoest|__s)=[^&]*/g, '$1$2=***');
};

const wsCap = (() => {
  const f = args.find((a) => a.startsWith('--ws-cap='));
  return f ? Math.max(0, parseInt(f.split('=')[1], 10) || 0) : 0;
})();
const IN = files[0];
const OUT = files[1] || IN.replace(/\.har$/i, '') + '.slim.har';

/** Lệnh "cần số" — giữ thân phản hồi (cắt còn bodyCap ký tự). */
const KEEP = [
  /\/messaging\/send\//i,
  /\/conversations\/[^/]+\/messages(\?|$)/i,     // POST = gửi, GET = đọc lịch sử
  /\/contents\/facebook/i,
  /\/api\/graphql/i,                            // graphql + graphqlbatch
  /\/messages\/recent/i,
];
const isKeep = (url) => KEEP.some((re) => re.test(String(url || '')));

/** Đọc HAR, chịu được tệp bị cắt giữa chừng (JSON không đóng). */
function readHar(file) {
  const raw = fs.readFileSync(file, 'utf8');
  try {
    return { har: JSON.parse(raw), truncated: false };
  } catch (err) {
    if (!flags.has('--repair')) {
      throw new Error(
        `JSON không đóng (tệp bị cắt?) tại ${err.message}. Thêm --repair để đọc phần đọc được.`
      );
    }
  }
  // Vá: đọc từng entry liên tiếp bằng raw_decode, dừng ở entry hỏng.
  const i = raw.indexOf('"entries"');
  if (i < 0) throw new Error('Không thấy "entries" — không phải HAR?');
  const start = raw.indexOf('[', i) + 1;
  const dec = JSON.parse.bind(JSON);
  const entries = [];
  let pos = start;
  while (pos < raw.length) {
    while (pos < raw.length && ' \n\r\t,'.includes(raw[pos])) pos += 1;
    if (pos >= raw.length || raw[pos] === ']') break;
    // Tìm điểm kết thúc entry bằng cách quét cân bằng ngoặc (chuỗi JSON thoát \")
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let k = pos; k < raw.length; k += 1) {
      const ch = raw[k];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') depth += 1;
      else if (ch === '}' || ch === ']') {
        depth -= 1;
        if (depth === 0) { end = k + 1; break; }
      }
    }
    if (end < 0) break; // entry cuối bị cắt
    try {
      entries.push(dec(raw.slice(pos, end)));
    } catch {
      break;
    }
    pos = end;
  }
  return { har: { log: { version: '1.2', creator: { name: 'har-slim (repair)', version: '1' }, entries } }, truncated: true };
}

const { har, truncated } = readHar(IN);
const entries = (har.log && har.log.entries) || [];

let kept = 0;
let droppedBody = 0;
let bytesSaved = 0;
const outp = entries.map((e) => {
  const url = e.request && e.request.url;
  const keep = isKeep(url) || !!e._webSocketMessages;
  const copy = { ...e };
  if (copy.request) {
    copy.request = { ...copy.request, url: maskUrl(copy.request.url) };
    copy.request.headers = maskHeaders(copy.request.headers);
    if (copy.request.cookies) copy.request.cookies = [];
    if (copy.request.queryString && redactOn) {
      copy.request.queryString = copy.request.queryString.map((q) =>
        SECRET_PARAMS.test(String(q && q.name)) ? { ...q, value: '***' } : q);
    }
    if (copy.request.postData && typeof copy.request.postData.text === 'string') {
      copy.request.postData = { ...copy.request.postData, text: maskForm(copy.request.postData.text) };
    }
  }
  if (copy.response) {
    copy.response = { ...copy.response, headers: maskHeaders(copy.response.headers) };
    if (copy.response.cookies) copy.response.cookies = [];
  }
  if (wsCap > 0 && Array.isArray(copy._webSocketMessages)) {
    copy._webSocketMessages = copy._webSocketMessages.map((m) => {
      if (typeof m.data !== 'string' || m.data.length <= wsCap) return m;
      bytesSaved += m.data.length - wsCap;
      return { ...m, data: m.data.slice(0, wsCap) };
    });
  }
  // `_initiator` là ngăn xếp gọi JS (5–6 KB mỗi lệnh) — không dùng cho phân tích tốc độ.
  if (!flags.has('--keep-init') && copy._initiator) {
    bytesSaved += JSON.stringify(copy._initiator).length;
    delete copy._initiator;
  }
  if (flags.has('--no-headers')) {
    if (copy.request) copy.request = { ...copy.request, headers: [], headersSize: -1 };
    if (copy.response) copy.response = { ...copy.response, headers: [], headersSize: -1 };
  }
  if (keep) {
    kept += 1;
    // Cắt thân phản hồi cho gọn nhưng vẫn đủ đọc
    const c = copy.response && copy.response.content;
    if (c && typeof c.text === 'string' && c.text.length > bodyCap) {
      bytesSaved += c.text.length - bodyCap;
      copy.response = { ...copy.response, content: { ...c, text: c.text.slice(0, bodyCap) + '…[cắt]' } };
    }
    // postData của lệnh cần thì giữ, nhưng cắt luôn cho an toàn
    const pd = copy.request && copy.request.postData;
    if (pd && typeof pd.text === 'string' && pd.text.length > bodyCap) {
      bytesSaved += pd.text.length - bodyCap;
      copy.request = { ...copy.request, postData: { ...pd, text: pd.text.slice(0, bodyCap) + '…[cắt]' } };
    }
  } else {
    // Lệnh không cần: bỏ hẳn thân phản hồi + postData, giữ url/thời gian/status
    const c = copy.response && copy.response.content;
    if (c) {
      bytesSaved += typeof c.text === 'string' ? c.text.length : 0;
      copy.response = { ...copy.response, content: { ...c, text: '' } };
    }
    const pd = copy.request && copy.request.postData;
    if (pd) {
      bytesSaved += typeof pd.text === 'string' ? pd.text.length : 0;
      copy.request = { ...copy.request, postData: { ...pd, text: '' } };
    }
    droppedBody += 1;
  }
  return copy;
});

const slim = {
  log: {
    version: (har.log && har.log.version) || '1.2',
    creator: { name: 'har-slim', version: '1', comment: `lọc từ ${path.basename(IN)}${truncated ? ' (tệp gốc bị cắt)' : ''}` },
    pages: (har.log && har.log.pages) || undefined,
    entries: outp,
  },
};
fs.writeFileSync(OUT, JSON.stringify(slim));
const before = fs.statSync(IN).size;
const after = fs.statSync(OUT).size;
let gzLine = '';
if (flags.has('--gzip')) {
  const gz = OUT + '.gz';
  fs.writeFileSync(gz, zlib.gzipSync(fs.readFileSync(OUT), { level: 9 }));
  gzLine = ` · gzip: ${(fs.statSync(gz).size / 1048576).toFixed(2)} MB (${gz})`;
}
console.log(
  `Vào: ${(before / 1048576).toFixed(2)} MB · ${entries.length} lệnh${truncated ? ' (đã vá tệp bị cắt)' : ''}\n` +
  `Ra : ${(after / 1048576).toFixed(2)} MB · giữ ${kept} lệnh cần số · bỏ thân ${droppedBody} lệnh khác${gzLine}\n` +
  `Giảm ${(100 * (1 - after / before)).toFixed(1)}% dung lượng.`
);
