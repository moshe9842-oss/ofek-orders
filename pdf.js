/* יצירת PDF בצד הלקוח: כל דף .page מצויר על canvas ונשמר כתמונת JPEG בתוך PDF.
 * כך העברית והלוגואים נראים בדיוק כמו בהדפסה, בלי ספרייה חיצונית. הנתונים נשארים בזיכרון בלבד. */
(function () {
'use strict';

function loadImage(src) {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = function () { reject(new Error('לא ניתן לטעון תמונה')); };
    img.src = src;
  });
}

function blobToDataUrl(blob) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(r.result); };
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

async function inlineImages(root) {
  var imgs = Array.prototype.slice.call(root.querySelectorAll('img'));
  for (var i = 0; i < imgs.length; i++) {
    var src = imgs[i].getAttribute('src');
    if (!src || src.indexOf('data:') === 0) continue;
    var blob = await (await fetch(new URL(src, location.href).href)).blob();
    imgs[i].setAttribute('src', await blobToDataUrl(blob));
  }
}

async function rasterize(page, css) {
  await inlineImages(page);
  var width = page.offsetWidth || 794;
  var height = Math.max(page.offsetHeight, Math.round(width * 297 / 210));
  var clone = page.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  clone.style.margin = '0';
  var html = new XMLSerializer().serializeToString(clone);
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" dir="rtl" style="background:#fff">' +
    '<style>' + css.replace(/<\/style/gi, '') + '</style>' + html + '</div></foreignObject></svg>';
  var img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  var scale = 2;
  var canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  var ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  var dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  var bin = atob(dataUrl.split(',')[1]);
  var bytes = new Uint8Array(bin.length);
  for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
  return { bytes: bytes, width: canvas.width, height: canvas.height };
}

function buildPdf(pages, title) {
  var enc = new TextEncoder();
  var chunks = [];
  var offsets = [];
  var length = 0;
  function add(x) {
    var b = typeof x === 'string' ? enc.encode(x) : x;
    chunks.push(b);
    length += b.length;
  }
  function obj(id, body) {
    offsets[id] = length;
    add(id + ' 0 obj\n' + body + '\nendobj\n');
  }
  function stream(id, dict, data) {
    offsets[id] = length;
    add(id + ' 0 obj\n<< ' + dict + ' /Length ' + data.length + ' >>\nstream\n');
    add(data);
    add('\nendstream\nendobj\n');
  }
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  var kids = pages.map(function (_, i) { return (4 + i * 3) + ' 0 R'; }).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>');
  obj(3, '<< /Title (' + String(title || '').replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '') + ') >>');
  pages.forEach(function (p, i) {
    var id = 4 + i * 3;
    obj(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.2756 841.8898] /Resources << /XObject << /Im0 ' + (id + 1) + ' 0 R >> >> /Contents ' + (id + 2) + ' 0 R >>');
    stream(id + 1, '/Type /XObject /Subtype /Image /Width ' + p.width + ' /Height ' + p.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', p.bytes);
    var content = 'q\n595.2756 0 0 841.8898 0 0 cm\n/Im0 Do\nQ\n';
    stream(id + 2, '', enc.encode(content));
  });
  var xref = length;
  var count = 4 + pages.length * 3;
  add('xref\n0 ' + count + '\n0000000000 65535 f \n');
  for (var k = 1; k < count; k++) add(String(offsets[k] || 0).padStart(10, '0') + ' 00000 n \n');
  add('trailer\n<< /Size ' + count + ' /Root 1 0 R /Info 3 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(chunks, { type: 'application/pdf' });
}

async function generate(container, name) {
  var link = document.querySelector('link[rel="stylesheet"][href*="styles.css"]');
  var css = await (await fetch(link ? link.href : './styles.css')).text();
  if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
  var sources = Array.prototype.slice.call(container.querySelectorAll('.page'));
  if (!sources.length) throw new Error('אין דפים להדפסה');
  var pages = [];
  for (var i = 0; i < sources.length; i++) pages.push(await rasterize(sources[i], css));
  var blob = buildPdf(pages, name);
  return new File([blob], name, { type: 'application/pdf' });
}

function toBase64(file) {
  return blobToDataUrl(file).then(function (d) { return String(d).split(',')[1]; });
}

window.OFEK_ORDERS_PDF = { generate: generate, toBase64: toBase64 };
})();
