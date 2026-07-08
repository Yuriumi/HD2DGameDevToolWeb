const PROCESSED_COUNTER_URL = "https://api.counterapi.dev/v1/gamedevtool-gdt/image-converter-processed-files";

const OUTPUT_FORMATS = {
  png: { extension: "png", mime: "image/png", transparent: true },
  jpg: { extension: "jpg", mime: "image/jpeg", transparent: false },
  webp: { extension: "webp", mime: "image/webp", transparent: true },
  avif: { extension: "avif", mime: "image/avif", transparent: true },
  bmp: { extension: "bmp", mime: "image/bmp", transparent: false }
};

const state = {
  files: [],
  outputs: [],
  converting: false
};

const els = {
  input: document.querySelector("#image-input"),
  dropZone: document.querySelector("#drop-zone"),
  clearFiles: document.querySelector("#clear-files"),
  fileList: document.querySelector("#file-list"),
  format: document.querySelector("#target-format"),
  quality: document.querySelector("#quality-input"),
  qualityLabel: document.querySelector("#quality-label"),
  background: document.querySelector("#background-color"),
  backgroundLabel: document.querySelector("#background-color-label"),
  convert: document.querySelector("#convert-files"),
  downloadZip: document.querySelector("#download-zip"),
  conversionList: document.querySelector("#conversion-list"),
  workspaceTitle: document.querySelector("#converter-workspace-title"),
  fileCount: document.querySelector("#file-count"),
  outputCount: document.querySelector("#output-count"),
  overallProgress: document.querySelector("#overall-progress"),
  overallProgressBar: document.querySelector("#overall-progress-bar"),
  status: document.querySelector("#tool-status"),
  processedCount: document.querySelector("#processed-count")
};

function setStatus(message) {
  els.status.textContent = message;
}

function makeId() {
  return Math.random().toString(36).slice(2, 9);
}

function safeName(value) {
  return String(value || "image")
    .trim()
    .replace(/\.[^/.]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 54) || "image";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isImageFile(file) {
  return file.type.startsWith("image/") || /\.(png|jpe?g|webp|avif|bmp|gif|svg|tiff?)$/i.test(file.name);
}

function updateMeta() {
  els.fileCount.textContent = `图片数：${state.files.length}`;
  els.outputCount.textContent = `已转换：${state.outputs.length}`;
  els.clearFiles.disabled = state.files.length === 0 || state.converting;
  els.convert.disabled = state.files.length === 0 || state.converting;
  els.downloadZip.disabled = state.outputs.length === 0 || state.converting;
  els.format.disabled = state.converting;
  els.quality.disabled = state.converting;
  els.background.disabled = state.converting;
  els.qualityLabel.textContent = `${els.quality.value}%`;
  els.backgroundLabel.textContent = els.background.value;
  els.workspaceTitle.textContent = state.files.length ? "转换队列" : "等待图片文件";
}

function updateOverallProgress(percent) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  els.overallProgress.textContent = `${safePercent}%`;
  els.overallProgressBar.style.width = `${safePercent}%`;
}

function handleFiles(fileList) {
  const imageFiles = [...fileList].filter(isImageFile);

  if (!imageFiles.length) {
    setStatus("请选择图片文件。");
    return;
  }

  const nextFiles = imageFiles.map((file) => ({
    id: makeId(),
    file,
    name: file.name,
    size: file.size,
    status: "等待",
    progress: 0
  }));

  state.files.push(...nextFiles);
  resetOutputs();
  updateOverallProgress(0);
  renderFileList();
  renderConversionList();
  updateMeta();
  setStatus(`已加入 ${imageFiles.length} 张图片。`);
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
      <button type="button" aria-label="移除 ${entry.name}" ${state.converting ? "disabled" : ""}>×</button>
    `;
    item.querySelector("button").addEventListener("click", () => {
      state.files = state.files.filter((file) => file.id !== entry.id);
      state.outputs = state.outputs.filter((output) => {
        if (output.id === entry.id) URL.revokeObjectURL(output.url);
        return output.id !== entry.id;
      });
      renderFileList();
      renderConversionList();
      updateMeta();
      updateOverallProgress(state.files.length ? (state.outputs.length / state.files.length) * 100 : 0);
      setStatus(state.files.length ? "已更新图片队列。" : "上传图片后选择目标格式。");
    });
    els.fileList.appendChild(item);
  });
}

function renderConversionList() {
  els.conversionList.innerHTML = "";
  if (!state.files.length) {
    els.conversionList.innerHTML = `
      <div class="empty-preview converter-empty">
        <h3>等待图片</h3>
        <p>上传图片并开始转换后，这里会显示每张图片的进度与下载入口。</p>
      </div>
    `;
    return;
  }

  state.files.forEach((entry) => {
    const output = state.outputs.find((item) => item.id === entry.id);
    els.conversionList.appendChild(createConversionRow(entry, output));
  });
}

function createConversionRow(entry, output) {
  const row = document.createElement("article");
  row.className = `conversion-row${output ? " is-done" : ""}`;
  const progress = output ? 100 : entry.progress;
  const detail = output
    ? `${output.outputName} / ${output.width} x ${output.height} / ${formatBytes(output.bytes.length)}`
    : `${formatBytes(entry.size)} / ${entry.status}`;

  row.innerHTML = `
    <div class="conversion-main">
      <strong title="${entry.name}">${entry.name}</strong>
      <span>${detail}</span>
    </div>
    <div class="conversion-progress" aria-label="${entry.name} 转换进度">
      <span style="width: ${Math.max(0, Math.min(100, progress))}%"></span>
    </div>
    <div class="conversion-actions">
      ${output ? '<button type="button">下载</button>' : `<em>${Math.round(progress)}%</em>`}
    </div>
  `;
  if (output) {
    row.querySelector("button").addEventListener("click", () => downloadOutput(output));
  }
  return row;
}

function resetOutputs() {
  state.outputs.forEach((output) => URL.revokeObjectURL(output.url));
  state.outputs = [];
}

function resetQueueState() {
  resetOutputs();
  state.files.forEach((file) => {
    file.status = "等待";
    file.progress = 0;
  });
  updateOverallProgress(0);
  renderConversionList();
  updateMeta();
}

function clearFiles() {
  resetOutputs();
  state.files = [];
  els.input.value = "";
  updateOverallProgress(0);
  renderFileList();
  renderConversionList();
  updateMeta();
  setStatus("上传图片后选择目标格式。");
}

async function convertFiles() {
  if (!state.files.length || state.converting) return;

  state.converting = true;
  resetOutputs();
  state.files.forEach((file) => {
    file.status = "等待";
    file.progress = 0;
  });
  updateOverallProgress(0);
  renderFileList();
  renderConversionList();
  updateMeta();

  const format = els.format.value;
  const profile = OUTPUT_FORMATS[format];
  const quality = Number(els.quality.value) / 100;
  const background = els.background.value;
  let failedCount = 0;

  for (let index = 0; index < state.files.length; index += 1) {
    const entry = state.files[index];
    entry.status = "转换中";
    entry.progress = 12;
    renderConversionList();
    setStatus(`正在转换 ${index + 1}/${state.files.length}：${entry.name}`);

    try {
      const decoded = await decodeImage(entry.file);
      entry.progress = 48;
      renderConversionList();
      const canvas = drawToCanvas(decoded, profile.transparent ? null : background);
      entry.progress = 72;
      renderConversionList();
      const blob = format === "bmp" ? encodeBmpBlob(canvas) : await canvasToBlob(canvas, profile.mime, quality);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const outputName = `${safeName(entry.name)}.${profile.extension}`;
      const url = URL.createObjectURL(blob);

      state.outputs.push({
        id: entry.id,
        sourceName: entry.name,
        outputName,
        bytes,
        blob,
        url,
        width: canvas.width,
        height: canvas.height
      });
      entry.status = "完成";
      entry.progress = 100;
    } catch (error) {
      console.error(error);
      failedCount += 1;
      entry.status = "失败";
      entry.progress = 0;
    } finally {
      updateOverallProgress(((index + 1) / state.files.length) * 100);
      renderConversionList();
    }
  }

  state.converting = false;
  renderFileList();
  renderConversionList();
  updateMeta();
  setStatus(failedCount ? `已转换 ${state.outputs.length} 张图片，${failedCount} 张失败。` : `已转换 ${state.outputs.length} 张图片。`);
  if (state.outputs.length) incrementProcessedCount(state.outputs.length);
}

async function decodeImage(file) {
  if (window.createImageBitmap) {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {}
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function drawToCanvas(decoded, background) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, decoded.width);
  canvas.height = Math.max(1, decoded.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
  decoded.close?.();
  return canvas;
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error(`${mime} is not supported by this browser`));
        return;
      }
      resolve(blob);
    }, mime, quality);
  });
}

function encodeBmpBlob(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height).data;
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelSize = rowSize * height;
  const fileSize = 54 + pixelSize;
  const bytes = new Uint8Array(fileSize);
  const view = new DataView(bytes.buffer);

  view.setUint16(0, 0x4d42, true);
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelSize, true);

  let offset = 54;
  for (let y = height - 1; y >= 0; y -= 1) {
    const rowStart = offset;
    for (let x = 0; x < width; x += 1) {
      const sourceIndex = (y * width + x) * 4;
      bytes[offset] = imageData[sourceIndex + 2];
      bytes[offset + 1] = imageData[sourceIndex + 1];
      bytes[offset + 2] = imageData[sourceIndex];
      offset += 3;
    }
    offset = rowStart + rowSize;
  }

  return new Blob([bytes], { type: "image/bmp" });
}

function downloadOutput(output) {
  const a = document.createElement("a");
  a.href = output.url;
  a.download = output.outputName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadZip() {
  if (!state.outputs.length) return;
  const zip = createStoredZip(state.outputs.map((output) => ({
    name: output.outputName,
    bytes: output.bytes
  })));
  const url = URL.createObjectURL(zip);
  const a = document.createElement("a");
  a.href = url;
  a.download = `gdt_image_outputs_${els.format.value}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function readCounterValue(data) {
  const value = data?.count ?? data?.value ?? data?.result?.count;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function setProcessedCount(value) {
  if (!els.processedCount) return;
  els.processedCount.textContent = Number.isFinite(Number(value)) ? String(value) : "暂不可用";
}

function getLocalProcessedCount() {
  return Number(localStorage.getItem("gdt-image-converter-processed") || "0");
}

function setLocalProcessedCount(value) {
  localStorage.setItem("gdt-image-converter-processed", String(value));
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
els.convert.addEventListener("click", convertFiles);
els.downloadZip.addEventListener("click", downloadZip);
els.quality.addEventListener("input", () => {
  els.qualityLabel.textContent = `${els.quality.value}%`;
  if (state.outputs.length) resetQueueState();
  updateMeta();
});
els.format.addEventListener("change", () => {
  resetQueueState();
});
els.background.addEventListener("change", () => {
  resetQueueState();
});
els.background.addEventListener("input", updateMeta);

renderFileList();
renderConversionList();
updateMeta();
loadProcessedCount();
setupTutorialDialog();
