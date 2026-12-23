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
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => activate(tab));
  tab.addEventListener('keydown', event => {
    const next = {ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2}[event.key];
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

function showResult(target, result) {
  const value = result.getText();
  target.replaceChildren(byId('result-template').content.cloneNode(true));
  target.querySelector('.count').textContent = count(value);
  target.querySelector('.result').textContent = value;
  target.querySelector('.meta').textContent = barcodeFormats[result.getBarcodeFormat()] ?? 'บาร์โค้ด';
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
}

const cameraButton = byId('camera-button');
const video = byId('video');
const cameraLabel = byId('camera-label');
const scanStatus = byId('scan-status');
const scanOutput = byId('scan').querySelector('.output');
let camera;
let opening = false;

function stopDecoder(session, controls = session.controls) {
  if (!controls || session.decoderStopped) return;
  session.decoderStopped = true;
  Promise.resolve(controls.stop()).catch(() => {});
}

function stopCamera(message = '') {
  const previous = camera;
  camera = undefined;
  if (previous) stopDecoder(previous);
  previous?.stream?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  video.hidden = true;
  cameraLabel.textContent = 'กล้องปิดอยู่';
  cameraButton.textContent = 'เปิดกล้อง';
  cameraButton.disabled = opening;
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
      video: { facingMode: { ideal: 'environment' } }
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
    const reader = new ZXingBrowser.BrowserMultiFormatReader();
    video.hidden = false;
    cameraLabel.textContent = 'กำลังสแกน';
    scanStatus.textContent = '';
    session.controls = await reader.decodeFromStream(session.stream, video, (result, error, controls) => {
      if (camera !== session) {
        stopDecoder(session, controls);
        return;
      }
      if (!result) return;
      session.controls = controls;
      showResult(scanOutput, result);
      stopCamera('อ่านโค้ดสำเร็จ');
    });
    if (camera !== session) stopDecoder(session);
  } catch (error) {
    if (camera === session) stopCamera(cameraError(error));
  } finally {
    opening = false;
    cameraButton.disabled = false;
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
pick.addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const image = file.files[0];
  if (!image) return;
  file.value = '';
  byId('filename').textContent = image.name;
  readOutput.hidden = true;
  if (!window.ZXingBrowser) {
    readStatus.textContent = 'โหลดเครื่องมืออ่านรูปไม่สำเร็จ ลองเปิดหน้าเว็บใหม่';
    return;
  }
  pick.disabled = true;
  readStatus.textContent = 'กำลังอ่านรูป…';
  const url = URL.createObjectURL(image);
  try {
    const reader = new ZXingBrowser.BrowserMultiFormatReader();
    showResult(readOutput, await reader.decodeFromImageUrl(url));
    readStatus.textContent = '';
  } catch {
    readStatus.textContent = 'อ่านโค้ดจากรูปนี้ไม่ได้ ลองใช้ภาพที่คมชัดและเห็นโค้ดครบ';
  } finally {
    URL.revokeObjectURL(url);
    pick.disabled = false;
  }
});

const value = byId('value');
const format = byId('format');
const canvas = byId('code');
const created = byId('created');
const createStatus = byId('create-status');
const formatHint = byId('format-hint');

function refreshInput() {
  byId('length').textContent = count(value.value);
  formatHint.hidden = format.value !== 'bar';
  created.hidden = true;
  createStatus.textContent = '';
}
value.addEventListener('input', refreshInput);
format.addEventListener('change', refreshInput);
byId('creator').addEventListener('submit', event => {
  event.preventDefault();
  const qr = format.value === 'qr';
  const input = value.value;
  created.hidden = true;
  if (!qr && /[^\x20-\x7e]/.test(input)) {
    createStatus.textContent = 'Code 128 ในหน้านี้รองรับอักขระ ASCII ที่พิมพ์ได้ ใช้ QR Code สำหรับภาษาไทยหรือหลายบรรทัด';
    return;
  }
  if (!window.bwipjs) {
    createStatus.textContent = 'โหลดเครื่องมือสร้างโค้ดไม่สำเร็จ ลองเปิดหน้าเว็บใหม่';
    return;
  }
  try {
    bwipjs.toCanvas(canvas, {
      bcid: qr ? 'qrcode' : 'code128',
      text: input,
      scale: qr ? 5 : 3,
      paddingwidth: qr ? 4 : 10,
      paddingheight: qr ? 4 : 3,
      backgroundcolor: 'FFFFFF',
      ...(qr ? {} : { height: 18 })
    });
    byId('preview-title').textContent = qr ? 'QR Code' : 'Code 128';
    byId('preview-length').textContent = count(input);
    createStatus.textContent = '';
    created.hidden = false;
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
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'minibarcode.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
});
refreshInput();
