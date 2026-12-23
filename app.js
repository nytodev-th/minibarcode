'use strict';

const byId = id => document.getElementById(id);
const tabs = Array.from(document.querySelectorAll('[role=tab]'));
const segments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th') : null;
const count = value => (segments ? Array.from(segments.segment(value)).length : Array.from(value).length) + ' ตัวอักษร';

function activate(tab) {
  if (tab.id !== 'tab-scan') stopCamera();
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected', selected);
    item.tabIndex = selected ? 0 : -1;
    byId(item.getAttribute('aria-controls')).hidden = !selected;
  }
  if (tab.id === 'tab-history') refreshHistory();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => activate(tab));
  tab.addEventListener('keydown', event => {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    activate(tabs[next]);
    tabs[next].focus();
  });
});

const barcodeFormats = [
  'Aztec', 'Codabar', 'Code 39', 'Code 93', 'Code 128', 'Data Matrix',
  'EAN-8', 'EAN-13', 'ITF', 'MaxiCode', 'PDF417', 'QR Code',
  'GS1 DataBar', 'GS1 DataBar Expanded', 'UPC-A', 'UPC-E', 'UPC/EAN Extension'
];

function showResult(target, result, source) {
  const value = result.getText();
  const format = barcodeFormats[result.getBarcodeFormat()] ?? 'บาร์โค้ด';
  target.replaceChildren(byId('result-template').content.cloneNode(true));
  target.querySelector('.count').textContent = count(value);
  target.querySelector('.result').textContent = value;
  target.querySelector('.meta').textContent = format;
  target.querySelector('.copy').addEventListener('click', async () => {
    const status = target.querySelector('.status');
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = 'คัดลอกแล้ว';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(target.querySelector('.result'));
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = 'เลือกข้อความแล้ว สามารถคัดลอกจากเมนูของเครื่องได้';
    }
  });
  target.hidden = false;
  const saveStatus = target.querySelector('.history-save-status');
  saveHistory({ value, format, source, time: new Date().toISOString() }).catch(() => {
    saveStatus.textContent = 'บันทึกลงประวัติไม่สำเร็จ';
  });
}

const historyList = byId('history-list');
const historyStatus = byId('history-status');
const historyExport = byId('history-export');
const historyClear = byId('history-clear');
const historySearch = byId('history-search');
const historySource = byId('history-source');
const createdSource = 'สร้างโค้ด';
const historyLimit = 1000;
const historyDate = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
let historyDatabase;
let historyEntries = [];

function trimHistory(store) {
  const keys = store.getAllKeys();
  keys.onsuccess = () => {
    const cutoff = keys.result.length - historyLimit - 1;
    if (cutoff >= 0) store.delete(IDBKeyRange.upperBound(keys.result[cutoff]));
  };
}

function openHistory() {
  historyDatabase ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('minibarcode', 2);
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) {
        request.result.createObjectStore('history', { autoIncrement: true });
      } else {
        trimHistory(request.transaction.objectStore('history'));
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        historyDatabase = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {
    historyDatabase = undefined;
    throw error;
  });
  return historyDatabase;
}

async function updateHistory(update) {
  const database = await openHistory();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction('history', 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    update(transaction.objectStore('history'));
  });
  if (!byId('history').hidden) await refreshHistory();
}

function saveHistory(entry) {
  return updateHistory(store => {
    store.add(entry);
    trimHistory(store);
  });
}

async function readHistory() {
  const database = await openHistory();
  return new Promise((resolve, reject) => {
    const request = database.transaction('history').objectStore('history').getAll();
    request.onsuccess = () => resolve(request.result.reverse());
    request.onerror = () => reject(request.error);
  });
}

function matchingHistory() {
  const query = historySearch?.value.trim().toLowerCase() ?? '';
  const source = historySource?.value ?? 'all';
  return historyEntries.filter(entry => {
    const entrySource = entry.source === createdSource ? 'created' : 'read';
    return (source === 'all' || source === entrySource) && entry.value.toLowerCase().includes(query);
  });
}

function renderHistory() {
  const matches = matchingHistory();
  historyExport.disabled = !matches.length;
  const items = document.createDocumentFragment();
  for (const entry of matches) {
    const item = document.createElement('li');
    item.className = 'card';
    const result = document.createElement('div');
    result.className = 'result';
    result.textContent = entry.value;
    const details = document.createElement('div');
    details.className = 'meta';
    details.textContent = [entry.format, entry.source, historyDate.format(new Date(entry.time))].join(' · ');
    const reuse = document.createElement('button');
    reuse.type = 'button';
    reuse.className = 'secondary';
    reuse.textContent = 'ใช้สร้างใหม่';
    reuse.addEventListener('click', () => {
      value.value = entry.value;
      format.value = Object.keys(createFormats).find(key => createFormats[key].title === entry.format) ?? 'qr';
      refreshInput();
      activate(byId('tab-create'));
      value.focus();
    });
    item.append(result, details, reuse);
    items.append(item);
  }
  historyList.replaceChildren(items);
  if (!historyEntries.length) {
    historyStatus.textContent = 'ยังไม่มีประวัติ';
  } else {
    historyStatus.textContent = matches.length ? '' : 'ไม่พบประวัติที่ตรงกับการค้นหา';
  }
}

async function refreshHistory() {
  try {
    historyEntries = await readHistory();
    historyClear?.toggleAttribute('disabled', !historyEntries.length);
    renderHistory();
  } catch {
    historyEntries = [];
    historyList.replaceChildren();
    historyExport.disabled = true;
    historyClear?.toggleAttribute('disabled', true);
    historyStatus.textContent = 'เปิดประวัติในเบราว์เซอร์นี้ไม่สำเร็จ';
  }
}

historySearch?.addEventListener('input', renderHistory);
historySource?.addEventListener('change', renderHistory);

historyClear?.addEventListener('click', async () => {
  if (!window.confirm('ล้างประวัติทั้งหมดบนอุปกรณ์นี้หรือไม่?')) return;
  historyClear.disabled = true;
  try {
    await updateHistory(store => store.clear());
  } catch {
    historyClear.disabled = false;
    historyStatus.textContent = 'ล้างประวัติไม่สำเร็จ';
  }
});

function csvField(value) {
  // Treat scanned values that could be formulas as text in spreadsheet apps.
  const text = /^[\s]*[=+@\-\uFF1D\uFF0B\uFF20\uFF0D]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + text.replace(/"/g, '""') + '"';
}

historyExport.addEventListener('click', () => {
  const matches = matchingHistory();
  if (!matches.length) return;
  try {
    const rows = [
      ['ข้อมูล', 'ประเภทโค้ด', 'แหล่งที่มา', 'เวลา (UTC)'],
      ...matches.map(({ value, format, source, time }) => [value, format, source, time])
    ];
    const csv = rows.map(row => row.map(csvField).join(',')).join('\r\n');
    downloadBlob(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), 'minibarcode-history.csv');
  } catch {
    historyStatus.textContent = 'ส่งออกประวัติไม่สำเร็จ';
  }
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const cameraButton = byId('camera-button');
const captureButton = byId('capture-button');
const video = byId('video');
const scanFrame = byId('scan').querySelector('.frame');
const cameraLabel = byId('camera-label');
const scanStatus = byId('scan-status');
const scanOutput = byId('scan').querySelector('.output');
let camera;
let opening = false;
let readingCapture = false;

function videoScanArea() {
  const bounds = video.getBoundingClientRect();
  const guide = scanFrame.getBoundingClientRect();
  const { videoWidth: width, videoHeight: height } = video;
  const fit = getComputedStyle(video).objectFit === 'cover' ? Math.max : Math.min;
  const scale = fit(bounds.width / width, bounds.height / height);
  const left = bounds.left + (bounds.width - width * scale) / 2;
  const top = bounds.top + (bounds.height - height * scale) / 2;
  const x = Math.max(0, Math.ceil((guide.left - left) / scale));
  const y = Math.max(0, Math.ceil((guide.top - top) / scale));
  const right = Math.min(width, Math.floor((guide.right - left) / scale));
  const bottom = Math.min(height, Math.floor((guide.bottom - top) / scale));
  return right > x && bottom > y ? [x, y, right - x, bottom - y] : null;
}

function decodeCanvas(reader, canvas) {
  try {
    return reader.decodeFromCanvas(canvas);
  } catch (error) {
    if (!['NotFoundException', 'ChecksumException', 'FormatException'].includes(error.constructor.kind)) throw error;
    return null;
  }
}

function scanVideo(session) {
  const reader = new ZXingBrowser.BrowserMultiFormatReader();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let nextFullScan;

  function readArea([x, y, width, height]) {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.drawImage(video, x, y, width, height, 0, 0, width, height);
    return decodeCanvas(reader, canvas);
  }

  function scan() {
    if (camera !== session) return;
    try {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
        const now = performance.now();
        nextFullScan ??= now + 2000;
        const area = videoScanArea();
        let result = area && readArea(area);
        if (!result && now >= nextFullScan) {
          result = readArea([0, 0, video.videoWidth, video.videoHeight]);
          nextFullScan = now + 1000;
        }
        if (result) {
          showResult(scanOutput, result, 'สแกนสด');
          stopCamera('อ่านโค้ดสำเร็จ');
          return;
        }
      }
      session.scanTimer = setTimeout(scan, 200);
    } catch {
      stopCamera('อ่านภาพจากกล้องไม่สำเร็จ ลองเปิดกล้องอีกครั้ง');
    }
  }

  scan();
}

function stopCamera(message = '') {
  const previous = camera;
  camera = undefined;
  clearTimeout(previous?.scanTimer);
  previous?.stream?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  video.hidden = true;
  document.body.classList.remove('camera-open');
  cameraLabel.textContent = 'กล้องปิดอยู่';
  cameraButton.textContent = 'เปิดกล้อง';
  cameraButton.disabled = opening || readingCapture;
  scanStatus.textContent = message;
}

function cameraError(error) {
  switch (error.name) {
    case 'NotAllowedError': return 'เปิดกล้องไม่ได้ ตรวจสอบสิทธิ์การใช้กล้องในเบราว์เซอร์';
    case 'NotFoundError': return 'ไม่พบกล้องในเครื่องนี้';
    case 'NotReadableError': return 'เปิดกล้องไม่ได้ กล้องอาจถูกใช้งานอยู่';
    default: return 'เปิดกล้องไม่สำเร็จ ลองเปิดกล้องอีกครั้ง';
  }
}

cameraButton.addEventListener('click', async () => {
  if (camera) {
    stopCamera();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    scanStatus.textContent = 'เบราว์เซอร์นี้เปิดกล้องจากหน้านี้ไม่ได้ ลองเปิดเว็บผ่าน HTTPS';
    return;
  }
  if (!window.ZXingBrowser) {
    scanStatus.textContent = 'โหลดเครื่องมือสแกนไม่สำเร็จ ลองเปิดหน้าเว็บใหม่';
    return;
  }

  const session = {};
  camera = session;
  opening = true;
  cameraButton.textContent = 'ปิดกล้อง';
  scanOutput.hidden = true;
  scanStatus.textContent = 'กำลังเปิดกล้อง…';
  try {
    session.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      }
    });
    if (camera !== session) {
      session.stream.getTracks().forEach(track => track.stop());
      return;
    }
    for (const track of session.stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (camera === session) stopCamera('การเชื่อมต่อกับกล้องสิ้นสุดแล้ว');
      });
    }
    video.hidden = false;
    document.body.classList.add('camera-open');
    video.srcObject = session.stream;
    await video.play();
    if (camera !== session) return;
    cameraLabel.textContent = 'กำลังสแกน';
    scanStatus.textContent = '';
    scanVideo(session);
  } catch (error) {
    if (camera === session) stopCamera(cameraError(error));
  } finally {
    opening = false;
    cameraButton.disabled = readingCapture;
  }
});

captureButton.addEventListener('click', async () => {
  if (!camera || readingCapture) return;
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    cameraLabel.textContent = 'รอภาพจากกล้องสักครู่';
    return;
  }

  readingCapture = true;
  const frame = document.createElement('canvas');
  try {
    const area = videoScanArea();
    frame.width = width;
    frame.height = height;
    frame.getContext('2d').drawImage(video, 0, 0);
    stopCamera('กำลังอ่านรูปที่ถ่าย…');
    await afterPreviewPaint();
    const result = readPhoto(frame, area);
    if (result) showResult(scanOutput, result, 'ถ่ายจากกล้อง');
    scanStatus.textContent = result
      ? 'อ่านโค้ดจากรูปที่ถ่ายสำเร็จ'
      : 'อ่านโค้ดจากรูปที่ถ่ายไม่ได้ ลองถ่ายให้เห็นโค้ดและขอบครบ';
  } catch {
    stopCamera('ประมวลผลรูปที่ถ่ายไม่สำเร็จ ลองเปิดกล้องอีกครั้ง');
  } finally {
    frame.width = frame.height = 1;
    readingCapture = false;
    cameraButton.disabled = opening;
  }
});

window.addEventListener('pagehide', () => stopCamera());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && camera) stopCamera();
});

const file = byId('file');
const pick = byId('pick');
const readOutput = byId('read').querySelector('.output');
const readStatus = byId('read-status');
const photoPreview = byId('photo-preview');
let photoUrl;

function enhancePhoto(context, width, height) {
  const pixels = context.getImageData(0, 0, width, height);
  const {data} = pixels;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const gray = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
    data[i] = gray;
    histogram[gray]++;
  }
  const trim = Math.floor(width * height * 0.005);
  let low = 0;
  let high = 255;
  for (let sum = histogram[low]; sum <= trim; sum += histogram[++low]) {}
  for (let sum = histogram[high]; sum <= trim; sum += histogram[--high]) {}
  if (high - low < 8 || high - low > 235) return false;

  const scale = 255 / (high - low);
  for (let i = 0; i < data.length; i += 4) {
    const gray = (data[i] - low) * scale;
    data[i] = data[i + 1] = data[i + 2] = gray;
  }
  context.putImageData(pixels, 0, 0);
  return true;
}

function afterPreviewPaint() {
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function readPhoto(image, scanArea) {
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const surface = document.createElement('canvas');
  const context = surface.getContext('2d', { willReadFrequently: true });
  // DecodeHintType.TRY_HARDER in the bundled ZXing version.
  const reader = new ZXingBrowser.BrowserMultiFormatReader(new Map([[3, true]]));

  function attempt(x, y, sourceWidth, sourceHeight, size, { rotate = false, enhance = false, darkBars = false } = {}) {
    const scale = Math.min(1, size / Math.max(sourceWidth, sourceHeight));
    const scaledWidth = Math.max(1, Math.round(sourceWidth * scale));
    const scaledHeight = Math.max(1, Math.round(sourceHeight * scale));
    surface.width = rotate ? scaledHeight : scaledWidth;
    surface.height = rotate ? scaledWidth : scaledHeight;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, surface.width, surface.height);
    context.imageSmoothingQuality = 'high';
    if (rotate) context.setTransform(0, 1, -1, 0, scaledHeight, 0);
    context.drawImage(image, x, y, sourceWidth, sourceHeight, 0, 0, scaledWidth, scaledHeight);
    if (enhance && !enhancePhoto(context, surface.width, surface.height)) return null;
    if (darkBars) {
      // Keep near-black ink while removing saturated backgrounds around a label.
      const pixels = context.getImageData(0, 0, surface.width, surface.height);
      const { data } = pixels;
      for (let i = 0; i < data.length; i += 4) {
        const gray = Math.max(data[i], data[i + 1], data[i + 2]) < 90 ? 0 : 255;
        data[i] = data[i + 1] = data[i + 2] = gray;
      }
      context.putImageData(pixels, 0, 0);
    }
    return decodeCanvas(reader, surface);
  }

  try {
    const full = [0, 0, width, height];
    const center = [width / 8, height / 8, width * 0.75, height * 0.75];
    const result = (scanArea && (attempt(...scanArea, 1920) || attempt(...scanArea, 480)))
      || attempt(...full, 1280)
      // Downsampling can suppress the pixel grid in photos of screens.
      || (Math.max(width, height) > 480 && attempt(...full, 480))
      || (Math.max(width, height) > 320 && attempt(...full, 320))
      || (Math.max(width, height) > 1280 && attempt(...full, 2560))
      || attempt(...full, 2560, { darkBars: true })
      || attempt(...full, 2560, { rotate: true })
      || attempt(...center, 2560)
      || attempt(...center, 2048, { enhance: true })
      || attempt(...full, 2048, { enhance: true });
    if (result || Math.max(width, height) <= 2560) return result;

    // Overlap the crops so a barcode near a boundary can fit in another crop.
    for (const y of [0, height * 0.4]) {
      for (const x of [0, width * 0.4]) {
        const crop = [x, y, width * 0.6, height * 0.6, 2560];
        const result = attempt(...crop) || attempt(...crop, { rotate: true });
        if (result) return result;
      }
    }
    return null;
  } finally {
    surface.width = surface.height = 1;
  }
}

pick.addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const image = file.files[0];
  if (!image) return;
  file.value = '';
  byId('filename').textContent = image.name;
  readOutput.hidden = true;
  photoPreview.hidden = true;
  photoPreview.removeAttribute('src');
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = undefined;
  if (!window.ZXingBrowser) {
    readStatus.textContent = 'โหลดเครื่องมืออ่านรูปไม่สำเร็จ ลองเปิดหน้าเว็บใหม่';
    return;
  }
  pick.disabled = true;
  readStatus.textContent = 'กำลังอ่านรูป…';
  photoUrl = URL.createObjectURL(image);
  try {
    photoPreview.src = photoUrl;
    await photoPreview.decode();
    photoPreview.hidden = false;
    // Let the preview paint before reading the image on the main thread.
    await afterPreviewPaint();
    const result = readPhoto(photoPreview);
    if (result) showResult(readOutput, result, 'อ่านจากรูป');
    readStatus.textContent = result ? '' : 'อ่านโค้ดจากรูปนี้ไม่ได้ ลองถ่ายให้โค้ดคมชัด เห็นครบทั้งโค้ดและขอบ และเลี่ยงแสงสะท้อน';
  } catch {
    readStatus.textContent = photoPreview.hidden
      ? 'เปิดรูปนี้ไม่ได้ ลองเลือกรูป JPG หรือ PNG'
      : 'ประมวลผลรูปไม่สำเร็จ ลองเลือกรูปอีกครั้ง';
  } finally {
    pick.disabled = false;
  }
});

const value = byId('value');
const format = byId('format');
const canvas = byId('code');
const created = byId('created');
const createStatus = byId('create-status');
const formatHint = byId('format-hint');
const createFormats = {
  qr: { bcid: 'qrcode', title: 'QR Code' },
  bar: {
    bcid: 'code128',
    title: 'Code 128',
    invalid: /[^\x20-\x7e]/,
    hint: 'Code 128 รองรับอักขระ ASCII ที่พิมพ์ได้'
  },
  code39: {
    bcid: 'code39',
    title: 'Code 39',
    invalid: /[^A-Z0-9 .$\/+%\-]/,
    hint: 'Code 39 รองรับ A–Z ตัวพิมพ์ใหญ่, 0–9, ช่องว่าง และสัญลักษณ์ - . $ / + %'
  }
};

function refreshInput() {
  byId('length').textContent = count(value.value);
  const { hint } = createFormats[format.value];
  formatHint.textContent = hint ?? '';
  formatHint.hidden = !hint;
  created.hidden = true;
  createStatus.textContent = '';
}
value.addEventListener('input', refreshInput);
format.addEventListener('change', refreshInput);
byId('creator').addEventListener('submit', event => {
  event.preventDefault();
  const { bcid, title, invalid, hint } = createFormats[format.value];
  const qr = format.value === 'qr';
  const input = value.value;
  created.hidden = true;
  if (invalid?.test(input)) {
    createStatus.textContent = hint + ' ใช้ QR Code สำหรับภาษาไทยหรือหลายบรรทัด';
    return;
  }
  if (!window.bwipjs) {
    createStatus.textContent = 'โหลดเครื่องมือสร้างโค้ดไม่สำเร็จ ลองเปิดหน้าเว็บใหม่';
    return;
  }
  try {
    bwipjs.toCanvas(canvas, {
      bcid,
      text: input,
      scale: qr ? 5 : 3,
      paddingwidth: qr ? 4 : 10,
      paddingheight: qr ? 4 : 3,
      backgroundcolor: 'FFFFFF',
      ...(qr ? {} : { height: 18 })
    });
    byId('preview-title').textContent = title;
    byId('preview-length').textContent = count(input);
    createStatus.textContent = '';
    created.hidden = false;
    saveHistory({ value: input, format: title, source: createdSource, time: new Date().toISOString() }).catch(() => {
      createStatus.textContent = 'บันทึกลงประวัติไม่สำเร็จ';
    });
  } catch {
    createStatus.textContent = 'สร้างโค้ดไม่ได้ ลองลดความยาวของข้อมูล';
  }
});

byId('download').addEventListener('click', () => {
  canvas.toBlob(blob => {
    if (!blob) {
      createStatus.textContent = 'บันทึกรูปไม่สำเร็จ';
      return;
    }
    downloadBlob(blob, 'minibarcode.png');
  }, 'image/png');
});
refreshInput();
