const PROCESSED_COUNTER_URL = "https://api.counterapi.dev/v1/gamedevtool-gdt/transparent-square-processed-images";

const state = {
  files: [],
  outputs: []
};

const els = {
  input: document.querySelector("#image-input"),
  dropZone: document.querySelector("#drop-zone"),
  clearFiles: document.querySelector("#clear-files"),
  fileList: document.querySelector("#file-list"),
  padding: document.querySelector("#padding-input"),
  squareMode: document.querySelector("#square-mode"),
  downloadZip: document.querySelector("#download-zip"),
  previewGrid: document.querySelector("#preview-grid"),
  fileCount: document.querySelector("#file-count"),
  outputCount: document.querySelector("#output-count"),
  processedCount: document.querySelector("#processed-count"),
  status: document.querySelector("#tool-status")
};

function safeName(value) {
  return String(value || "asset")
    .trim()
    .replace(/\.[^/.]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 54) || "asset";
}

function clampPadding(value) {
  const number = Number(value);
  if (Number.isNaN(number)) return 0;
  return Math.max(0, Math.min(2048, Math.floor(number)));
}

function setStatus(message) {
  els.status.textContent = message;
}

function updateMeta() {
  els.fileCount.textContent = `图片数：${state.files.length}`;
  els.outputCount.textContent = `已处理：${state.outputs.length}`;
  document.querySelector("#output-mode-chip").textContent = els.squareMode.checked ? "1:1" : "原比例";
  els.clearFiles.disabled = state.files.length === 0;
  els.downloadZip.disabled = state.outputs.length === 0;
}

function handleFiles(fileList) {
  const pngs = [...fileList].filter((file) => file.type === "image/png" || file.name.toLowerCase().endsWith(".png"));
  if (!pngs.length) {
    setStatus("请选择透明 PNG 图片。");
    return;
  }

  const nextFiles = pngs.map((file) => ({
    id: makeId(),
    file,
    name: file.name,
    url: URL.createObjectURL(file)
  }));
  state.files.push(...nextFiles);
  state.outputs = [];
  renderFileList();
  renderPreviews();
  updateMeta();
  processImages();
}

function makeId() {
  return Math.random().toString(36).slice(2, 9);
}

function renderFileList() {
  els.fileList.innerHTML = "";
  if (!state.files.length) {
    els.fileList.innerHTML = `<p>暂无图片</p>`;
    return;
  }

  state.files.forEach((entry) => {
    const item = document.createElement("article");
    item.className = "file-item";
    item.innerHTML = `
      <span title="${entry.name}">${entry.name}</span>
      <button type="button" aria-label="移除 ${entry.name}">×</button>
    `;
    item.querySelector("button").addEventListener("click", () => {
      URL.revokeObjectURL(entry.url);
      state.files = state.files.filter((file) => file.id !== entry.id);
      state.outputs = [];
      renderFileList();
      renderPreviews();
      updateMeta();
      if (state.files.length) {
        processImages();
      } else {
        setStatus("上传透明 PNG 后会自动处理。");
      }
    });
    els.fileList.appendChild(item);
  });
}

function clearFiles() {
  state.files.forEach((entry) => URL.revokeObjectURL(entry.url));
  state.outputs = [];
  state.files = [];
  els.input.value = "";
  renderFileList();
  renderPreviews();
  updateMeta();
  setStatus("上传透明 PNG 后会自动处理。");
}

async function processImages() {
  if (!state.files.length) return;
  const padding = clampPadding(els.padding.value);
  const keepSquare = els.squareMode.checked;
  els.padding.value = padding;
  setStatus(keepSquare ? "正在裁边并生成方图..." : "正在裁边并保留实际尺寸...");

  try {
    const outputs = [];
    for (const entry of state.files) {
      outputs.push(await processPng(entry, padding, keepSquare));
    }
    state.outputs = outputs;
    renderPreviews();
    updateMeta();
    incrementProcessedCount(outputs.length);
    setStatus(`已处理 ${outputs.length} 张 PNG。`);
  } catch (error) {
    console.error(error);
    setStatus("处理失败，请确认图片是可读取的 PNG。");
  }
}

function processPng(entry, padding, keepSquare) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const sourceCanvas = document.createElement("canvas");
      sourceCanvas.width = image.width;
      sourceCanvas.height = image.height;
      const sourceCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });
      if (!sourceCtx) {
        reject(new Error("Canvas context unavailable"));
        return;
      }

      sourceCtx.drawImage(image, 0, 0);
      const sourceData = sourceCtx.getImageData(0, 0, image.width, image.height);
      const bounds = findOpaqueBounds(sourceData);
      const crop = bounds || { x: 0, y: 0, width: 1, height: 1, empty: true };
      const paddedWidth = Math.max(1, crop.width + padding * 2);
      const paddedHeight = Math.max(1, crop.height + padding * 2);
      const outputWidth = keepSquare ? Math.max(paddedWidth, paddedHeight) : paddedWidth;
      const outputHeight = keepSquare ? Math.max(paddedWidth, paddedHeight) : paddedHeight;
      const outputCanvas = document.createElement("canvas");
      outputCanvas.width = outputWidth;
      outputCanvas.height = outputHeight;
      const outputCtx = outputCanvas.getContext("2d");
      const drawX = Math.floor((outputWidth - crop.width) / 2);
      const drawY = Math.floor((outputHeight - crop.height) / 2);

      if (!crop.empty) {
        outputCtx.drawImage(sourceCanvas, crop.x, crop.y, crop.width, crop.height, drawX, drawY, crop.width, crop.height);
      }

      resolve({
        id: entry.id,
        name: entry.name,
        outputName: `${safeName(entry.name)}_${keepSquare ? "square" : "trimmed"}.png`,
        originalWidth: image.width,
        originalHeight: image.height,
        cropWidth: crop.empty ? 0 : crop.width,
        cropHeight: crop.empty ? 0 : crop.height,
        outputWidth,
        outputHeight,
        padding,
        keepSquare,
        empty: Boolean(crop.empty),
        dataUrl: outputCanvas.toDataURL("image/png")
      });
    };
    image.onerror = () => reject(new Error("Image load failed"));
    image.src = entry.url;
  });
}

function findOpaqueBounds(imageData) {
  const { width, height, data } = imageData;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1
  };
}

function renderPreviews() {
  els.previewGrid.innerHTML = "";
  if (!state.files.length) {
    els.previewGrid.innerHTML = `
      <div class="empty-preview">
        <h3>等待 PNG</h3>
        <p>上传透明 PNG 后，这里会显示原图参数和方形输出预览。</p>
      </div>
    `;
    return;
  }

  const entries = state.outputs.length ? state.outputs : state.files;
  entries.forEach((entry) => {
    const output = state.outputs.find((item) => item.id === entry.id);
    els.previewGrid.appendChild(output ? createOutputCard(output) : createPendingCard(entry));
  });
}

function createPendingCard(entry) {
  const card = document.createElement("article");
  card.className = "preview-card trim-card";
  card.innerHTML = `
    <div class="preview-card-head">
      <span title="${entry.name}">${entry.name}</span>
      <em>待处理</em>
    </div>
    <div class="trim-output-layout">
      <div class="trim-params">
        <span>状态</span>
        <strong>等待输出</strong>
      </div>
      <div class="preview-image-wrap pending-output"><span>等待输出</span></div>
    </div>
  `;
  return card;
}

function createOutputCard(output) {
  const card = document.createElement("article");
  card.className = "preview-card trim-card";
  card.innerHTML = `
    <div class="preview-card-head">
      <span title="${output.outputName}">${output.outputName}</span>
      <button type="button">下载</button>
    </div>
    <div class="trim-output-layout">
      <div class="trim-params">
        <span>原图尺寸</span>
        <strong>${output.originalWidth} x ${output.originalHeight}</strong>
        <span>裁后尺寸</span>
        <strong>${output.empty ? "全透明" : `${output.cropWidth} x ${output.cropHeight}`}</strong>
        <span>Padding</span>
        <strong>${output.padding}px</strong>
        <span>输出尺寸</span>
        <strong>${output.outputWidth} x ${output.outputHeight}</strong>
        <span>输出模式</span>
        <strong>${output.keepSquare ? "1:1 方图" : "保留实际尺寸"}</strong>
      </div>
      <div>
        <div class="preview-image-wrap"><img src="${output.dataUrl}" alt="${output.outputName}" /></div>
      </div>
    </div>
  `;
  card.querySelector("button").addEventListener("click", () => downloadDataUrl(output.dataUrl, output.outputName));
  return card;
}

function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadZip() {
  if (!state.outputs.length) return;
  const files = await Promise.all(
    state.outputs.map(async (output) => ({
      name: output.outputName,
      bytes: await dataUrlToBytes(output.dataUrl)
    }))
  );
  const zip = createStoredZip(files);
  const url = URL.createObjectURL(zip);
  const a = document.createElement("a");
  a.href = url;
  a.download = "transparent_square_outputs.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function dataUrlToBytes(dataUrl) {
  const response = await fetch(dataUrl);
  return new Uint8Array(await response.arrayBuffer());
}

function readCounterValue(data) {
  const value = data?.count ?? data?.value ?? data?.result?.count;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function setProcessedCount(value) {
  if (!els.processedCount) return;
  els.processedCount.textContent = Number.isFinite(Number(value)) ? String(value) : "暂不可用";
}

function setupTutorialDialog() {
  const dialog = document.querySelector("#tutorial-dialog");
  const open = document.querySelector("[data-tutorial-open]");
  const close = document.querySelector("[data-tutorial-close]");
  if (!dialog || !open || !close) return;

  open.addEventListener("click", () => dialog.showModal());
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function getLocalProcessedCount() {
  return Number(localStorage.getItem("gdt-transparent-square-processed") || "0");
}

function setLocalProcessedCount(value) {
  localStorage.setItem("gdt-transparent-square-processed", String(value));
}

async function loadProcessedCount() {
  try {
    const response = await fetch(`${PROCESSED_COUNTER_URL}/`, { cache: "no-store" });
    if (!response.ok) throw new Error("counter unavailable");
    const value = readCounterValue(await response.json());
    setProcessedCount(value ?? getLocalProcessedCount());
  } catch {
    setProcessedCount(getLocalProcessedCount());
  }
}

async function incrementProcessedCount(amount) {
  try {
    let value = null;
    for (let i = 0; i < amount; i += 1) {
      const response = await fetch(`${PROCESSED_COUNTER_URL}/up`, { cache: "no-store" });
      if (!response.ok) throw new Error("counter unavailable");
      value = readCounterValue(await response.json());
    }
    if (value !== null) setProcessedCount(value);
  } catch {
    const next = getLocalProcessedCount() + amount;
    setLocalProcessedCount(next);
    setProcessedCount(next);
  }
}

function createStoredZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach((file) => {
    const name = encoder.encode(file.name);
    const crc = crc32(file.bytes);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, file.bytes.length, true);
    view.setUint32(22, file.bytes.length, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, file.bytes);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, file.bytes.length, true);
    centralView.setUint32(24, file.bytes.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + file.bytes.length;
  });

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

els.input.addEventListener("change", (event) => handleFiles(event.target.files || []));
els.dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  els.dropZone.classList.add("is-dragging");
});
els.dropZone.addEventListener("dragleave", () => els.dropZone.classList.remove("is-dragging"));
els.dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  els.dropZone.classList.remove("is-dragging");
  handleFiles(event.dataTransfer.files || []);
});
els.clearFiles.addEventListener("click", clearFiles);
els.padding.addEventListener("input", () => {
  els.padding.value = clampPadding(els.padding.value);
  state.outputs = [];
  renderPreviews();
  updateMeta();
  if (state.files.length) processImages();
});
els.squareMode.addEventListener("change", () => {
  state.outputs = [];
  renderPreviews();
  updateMeta();
  if (state.files.length) processImages();
});
els.downloadZip.addEventListener("click", downloadZip);

renderFileList();
renderPreviews();
updateMeta();
loadProcessedCount();
setupTutorialDialog();
