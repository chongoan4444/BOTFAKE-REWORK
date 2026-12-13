// vong6b.js — kiểm chứng #61: dấu "upload bị chặn" ghi 7 ngày nhưng không bao giờ được xoá.
// Chạy THẬT isUploadBlocked/setUploadBlocked/clearUploadBlocked của cả 2 bản.
const fs = require('fs');
const FIX = process.argv[2] || '0.5.62_0-fixed';
const src = fs.readFileSync(FIX + '/assets/background.js-EHsGnyIc.js', 'utf8');
const raw = fs.readFileSync('0.5.62_0/assets/background.js-EHsGnyIc.js', 'utf8');

let failed = 0;
const check = (n, c, d) => { console.log((c ? '  [x] ' : '  [ ] FAIL ') + n + (d ? '  — ' + d : '')); if (!c) failed++; };

function grab(sig, text) {
  const i = text.indexOf(sig);
  if (i < 0) throw new Error('không thấy ' + sig);
  let d = 0, started = false;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (c === '{') { d++; started = true; }
    else if (c === '}') { d--; if (started && d === 0) return text.slice(i, k + 1); }
  }
}

// dựng 1 InboxNormal tối thiểu chỉ để chạy 3 method này, với storage giả
function build(text) {
  const store = {};
  const q = {
    getItem: async k => (k in store ? store[k] : null),
    setItem: async (k, v) => { store[k] = v; },
    removeItems: async ks => { ks.forEach(k => delete store[k]); },
  };
  const logs = [];
  const C = { warning: m => logs.push(m), log: () => {}, error: () => {} };
  const seg = ['async isUploadBlocked(', 'async setUploadBlocked(']
    .map(s => grab(s, text)).join('');
  const hasClear = text.includes('async clearUploadBlocked(');
  const clearSeg = hasClear ? grab('async clearUploadBlocked(', text) : '';
  const cls = new Function('q', 'C', 'wl', `return class { ${seg}${clearSeg} }`)(q, C, 6048e5);
  return { o: new cls(), store, logs };
}

(async () => {
  console.log('61) dấu "upload bị chặn" phải được xoá khi upload lại THÀNH CÔNG');

  // ---------- bản gốc ----------
  {
    const b = build(raw);
    check('bản gốc: không có clearUploadBlocked()', !raw.includes('async clearUploadBlocked('));

    await b.o.setUploadBlocked('PAGE', { error: 3252001 });
    const blocked1 = await b.o.isUploadBlocked('PAGE');
    // 200 lần upload THÀNH CÔNG sau đó
    for (let i = 0; i < 200; i++) await b.o.setUploadBlocked('PAGE', { error: 0 });
    const blocked2 = await b.o.isUploadBlocked('PAGE');
    const exp = JSON.parse(b.store['uploadBlocked']).PAGE.expiredAt;
    const conLaiGio = Math.round((exp - Date.now()) / 3600000);

    check('bản gốc: dính 3252001 ⇒ bị coi là đang chặn', blocked1 === true);
    check('bản gốc: sau 200 lần upload thành công VẪN coi là đang chặn', blocked2 === true);
    check('bản gốc: dấu kéo dài ~168 giờ (7 ngày)', conLaiGio >= 167 && conLaiGio <= 168, conLaiGio + ' giờ');
  }

  // ---------- bản vá ----------
  {
    const b = build(src);
    check('bản vá: có clearUploadBlocked()', src.includes('async clearUploadBlocked('));

    await b.o.setUploadBlocked('PAGE', { error: 3252001 });
    check('bản vá: dính 3252001 ⇒ vẫn đánh dấu (giữ nguyên hành vi cũ)', await b.o.isUploadBlocked('PAGE') === true);

    // doUpload() của bản vá gọi clearUploadBlocked khi response có metadata[0]
    check('bản vá: doUpload gọi clearUploadBlocked khi upload có metadata',
      /E&&E\.payload&&E\.payload\.metadata&&E\.payload\.metadata\[0\]&&await s\.clearUploadBlocked\(t\)/.test(src));

    await b.o.clearUploadBlocked('PAGE');
    check('bản vá: sau khi xoá dấu ⇒ KHÔNG còn coi là đang chặn', await b.o.isUploadBlocked('PAGE') === false);
    check('bản vá: đã ghi log để truy vết', b.logs.some(m => m.includes('[UPLOAD_BLOCKED]')), JSON.stringify(b.logs));

    // không phá dấu của page KHÁC
    await b.o.setUploadBlocked('PAGE_A', { error: 3252001 });
    await b.o.setUploadBlocked('PAGE_B', { error: 3252001 });
    await b.o.clearUploadBlocked('PAGE_A');
    check('bản vá: chỉ xoá dấu của đúng page được upload',
      (await b.o.isUploadBlocked('PAGE_A')) === false && (await b.o.isUploadBlocked('PAGE_B')) === true);

    // storage hỏng ⇒ không ném, coi như không chặn
    b.store['uploadBlocked'] = '{khong-phai-json';
    let threw = false;
    try { await b.o.isUploadBlocked('PAGE'); } catch { threw = true; }
    check('bản vá: storage hỏng ⇒ không ném (#41 vẫn giữ)', threw === false);
    let threw2 = false;
    try { await b.o.clearUploadBlocked('PAGE'); } catch { threw2 = true; }
    check('bản vá: clearUploadBlocked không ném khi storage hỏng', threw2 === false);
  }

  // ---------- hệ quả dây chuyền trên getErrorHandler ----------
  console.log('61) hậu quả: getErrorHandler rẽ nhánh theo isUploadBlocked');
  {
    const g = grab('async getErrorHandler(e,t,a)', src);
    check('getErrorHandler còn nguyên 1545006/1545012 ⇒ isUploadBlocked ? ByApi : reuploadPhotos',
      /await this\.isUploadBlocked\(e\)\?"reuploadPhotosByApi":"reuploadPhotos"/.test(g));
    check('bản vá không đổi nhánh, chỉ làm cờ hết kẹt', g === grab('async getErrorHandler(e,t,a)', raw));
  }

  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('\n[!] harness loi:', e && e.stack || e); process.exit(1); });
