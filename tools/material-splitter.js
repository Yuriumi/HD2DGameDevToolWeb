const MAX_RANGES = 10;
const PROCESSED_COUNTER_URL = "https://api.counterapi.dev/v1/gamedevtool-gdt/material-splitter-processed-images";

function createDefaultRanges() {
  return [
    { id: makeId(), name: "深色部", min: 0, max: 85 },
    { id: makeId(), name: "中间调", min: 86, max: 170 },
    { id: makeId(), name: "高光部", min: 171, max: 255 }
  ];
}

const state = {
  sourceDataUrl: "",
  sourceName: "material",
  imageSize: null,
  ranges: createDefaultRanges(),
  outputs: []
};

const els = {
  input: document.querySelector("#image-input"),
  dropZone: document.querySelector("#drop-zone"),
  dropCopy: document.querySelector("#drop-copy"),
  thumb: document.querySelector("#source-thumb"),
  clear: document.querySelector("#clear-image"),
  addRange: document.querySelector("#add-range"),
  resetRanges: document.querySelector("#reset-ranges"),
  rangeList: document.querySelector("#range-list"),
  process: document.querySelector("#process-image"),
  downloadZip: document.querySelector("#download-zip"),
  previewGrid: document.querySelector("#preview-grid"),
  imageSize: document.querySelector("#image-size"),
  layerCount: document.querySelector("#layer-count"),
  processedCount: document.querySelector("#processed-count"),
  status: document.querySelector("#tool-status")
};

function makeId() {
  return Math.random().toString(36).slice(2, 9);
}

function clampByte(value) {
  const number = Number(value);
  if (Number.isNaN(number)) return 0;
  return Math.max(0, Math.min(255, Math.floor(number)));
}

function safeName(value) {
  return String(value || "layer")
    .trim()
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 48) || "layer";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderRanges() {
  els.rangeList.innerHTML = "";
  els.addRange.disabled = state.ranges.length >= MAX_RANGES;
  els.addRange.textContent = state.ranges.length >= MAX_RANGES ? "已满" : "+ 添加";
  state.ranges.forEach((range, index) => {
    const item = document.createElement("article");
    item.className = "range-item";
    item.style.setProperty("--range-color", rangeColor(index));
    item.innerHTML = `
      <div class="range-row">
        <input class="range-name" value="${escapeHtml(range.name)}" aria-label="图层名称" />
        <button class="range-remove" type="button" aria-label="删除图层" ${state.ranges.length <= 1 ? "disabled" : ""}>×</button>
      </div>
      <div class="range-row">
        <label>最小 <input class="range-min" type="number" min="0" max="255" value="${range.min}" /></label>
        <label>最大 <input class="range-max" type="number" min="0" max="255" value="${range.max}" /></label>
      </div>
      <div class="range-track" aria-hidden="true"><span></span></div>
    `;

    const name = item.querySelector(".range-name");
    const min = item.querySelector(".range-min");
    const max = item.querySelector(".range-max");
    const remove = item.querySelector(".range-remove");

    name.addEventListener("input", () => {
      range.name = name.value;
      updateMeta();
    });
    min.addEventListener("input", () => {
      range.min = clampByte(min.value);
      min.value = range.min;
      updateRangeTrack(item, range);
    });
    max.addEventListener("input", () => {
      range.max = clampByte(max.value);
      max.value = range.max;
      updateRangeTrack(item, range);
    });
    remove.addEventListener("click", () => {
      state.ranges = state.ranges.filter((entry) => entry.id !== range.id);
      rebalanceRanges();
      state.outputs = [];
      renderRanges();
      renderPreviews();
      updateMeta();
    });

    els.rangeList.appendChild(item);
    updateRangeTrack(item, range);
  });
}

function updateRangeTrack(item, range) {
  const fill = item.querySelector(".range-track span");
  const start = Math.min(range.min, range.max);
  const end = Math.max(range.min, range.max);
  fill.style.left = `${(start / 255) * 100}%`;
  fill.style.width = `${((end - start) / 255) * 100}%`;
}

function rebalanceRanges() {
  const total = state.ranges.length;
  state.ranges.forEach((range, index) => {
    range.min = Math.floor((index * 256) / total);
    range.max = index === total - 1 ? 255 : Math.floor(((index + 1) * 256) / total) - 1;
  });
}

function resetRanges() {
  state.ranges = createDefaultRanges();
  state.outputs = [];
  els.downloadZip.disabled = true;
  renderRanges();
  renderPreviews();
  updateMeta();
  setStatus("明度范围已恢复为默认三层。");
}

function rangeColor(index) {
  return ["#60d394", "#f4b860", "#5bc0eb", "#b98cff", "#e26d6d"][index % 5];
}

function handleFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    setStatus("请选择图片文件。");
    return;
  }

  state.sourceName = file.name.replace(/\.[^/.]+$/, "") || "material";
  const reader = new FileReader();
  reader.onload = () => {
    state.sourceDataUrl = String(reader.result);
    state.outputs = [];
    els.thumb.src = state.sourceDataUrl;
    els.thumb.hidden = false;
    els.dropCopy.hidden = true;
    els.clear.disabled = false;
    els.process.disabled = false;

    const image = new Image();
    image.onload = () => {
      state.imageSize = { width: image.width, height: image.height };
      updateMeta();
      renderPreviews();
      setStatus("图像已载入，可以开始拆分。");
    };
    image.src = state.sourceDataUrl;
  };
  reader.readAsDataURL(file);
}

function clearImage() {
  state.sourceDataUrl = "";
  state.imageSize = null;
  state.outputs = [];
  els.input.value = "";
  els.thumb.removeAttribute("src");
  els.thumb.hidden = true;
  els.dropCopy.hidden = false;
  els.clear.disabled = true;
  els.process.disabled = true;
  els.downloadZip.disabled = true;
  updateMeta();
  renderPreviews();
  setStatus("上传图像并设置明度范围后开始处理。");
}

async function processImage() {
  if (!state.sourceDataUrl) return;
  els.process.disabled = true;
  setStatus("正在处理图像...");

  try {
    state.outputs = await splitByLuminance(state.sourceDataUrl, state.ranges);
    renderPreviews();
    els.downloadZip.disabled = state.outputs.length === 0;
    incrementProcessedCount();
    setStatus(`已生成 ${state.outputs.length} 个透明 PNG 图层。`);
  } catch (error) {
    console.error(error);
    setStatus("处理失败，请换一张图片重试。");
  } finally {
    els.process.disabled = false;
  }
}

function splitByLuminance(dataUrl, ranges) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        reject(new Error("Canvas context unavailable"));
        return;
      }

      ctx.drawImage(image, 0, 0);
      const source = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const outputs = ranges.map((range) => {
        const layerCanvas = document.createElement("canvas");
        layerCanvas.width = image.width;
        layerCanvas.height = image.height;
        const layerCtx = layerCanvas.getContext("2d", { willReadFrequently: true });
        const imageData = layerCtx.createImageData(image.width, image.height);
        const target = imageData.data;
        const min = Math.min(range.min, range.max);
        const max = Math.max(range.min, range.max);

        for (let i = 0; i < source.length; i += 4) {
          const red = source[i];
          const green = source[i + 1];
          const blue = source[i + 2];
          const alpha = source[i + 3];
          if (alpha === 0) continue;

          const luminance = Math.round(0.299 * red + 0.587 * green + 0.114 * blue);
          if (luminance >= min && luminance <= max) {
            target[i] = red;
            target[i + 1] = green;
            target[i + 2] = blue;
            target[i + 3] = alpha;
          }
        }

        layerCtx.putImageData(imageData, 0, 0);
        return {
          id: range.id,
          name: range.name,
          min,
          max,
          dataUrl: layerCanvas.toDataURL("image/png")
        };
      });
      resolve(outputs);
    };
    image.onerror = () => reject(new Error("Image load failed"));
    image.src = dataUrl;
  });
}

function renderPreviews() {
  els.previewGrid.innerHTML = "";
  if (!state.sourceDataUrl) {
    els.previewGrid.innerHTML = `
      <div class="empty-preview">
        <h3>等待图像</h3>
        <p>上传图片后，这里会显示原图和拆分后的 PNG 图层。</p>
      </div>
    `;
    return;
  }

  els.previewGrid.appendChild(createPreviewCard("原始图像", state.sourceDataUrl, state.sourceName, ""));
  state.outputs.forEach((output, index) => {
    const card = createPreviewCard(
      `拆分_${output.name}.png`,
      output.dataUrl,
      `${output.min}-${output.max}`,
      "下载",
      () => downloadDataUrl(output.dataUrl, `${state.sourceName}_${safeName(output.name)}.png`)
    );
    card.style.setProperty("--range-color", rangeColor(index));
    els.previewGrid.appendChild(card);
  });
}

function createPreviewCard(title, src, meta, actionText, onAction) {
  const card = document.createElement("article");
  card.className = "preview-card";
  card.innerHTML = `
    <div class="preview-card-head">
      <span title="${title}">${title}</span>
      ${actionText ? `<button type="button">${actionText}</button>` : `<em>${meta}</em>`}
    </div>
    <div class="preview-image-wrap">
      <img src="${src}" alt="${title}" />
    </div>
  `;
  const button = card.querySelector("button");
  if (button && onAction) button.addEventListener("click", onAction);
  return card;
}

function updateMeta() {
  els.imageSize.textContent = state.imageSize ? `${state.imageSize.width} x ${state.imageSize.height} 像素` : "未载入图片";
  els.layerCount.textContent = `图层数：${state.ranges.length}`;
}

function setStatus(message) {
  els.status.textContent = message;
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
  return Number(localStorage.getItem("gdt-material-splitter-processed") || "0");
}

function setLocalProcessedCount(value) {
  localStorage.setItem("gdt-material-splitter-processed", String(value));
}

async function loadProcessedCount() {
  if (!els.processedCount) return;
  try {
    const response = await fetch(`${PROCESSED_COUNTER_URL}/`, { cache: "no-store" });
    if (!response.ok) throw new Error("counter unavailable");
    const value = readCounterValue(await response.json());
    setProcessedCount(value ?? getLocalProcessedCount());
  } catch {
    setProcessedCount(getLocalProcessedCount());
  }
}

async function incrementProcessedCount() {
  try {
    const response = await fetch(`${PROCESSED_COUNTER_URL}/up`, { cache: "no-store" });
    if (!response.ok) throw new Error("counter unavailable");
    const value = readCounterValue(await response.json());
    if (value !== null) setProcessedCount(value);
  } catch {
    const next = getLocalProcessedCount() + 1;
    setLocalProcessedCount(next);
    setProcessedCount(next);
  }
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
    state.outputs.map(async (output, index) => ({
      name: `${state.sourceName}_${safeName(output.name)}_${index + 1}.png`,
      bytes: await dataUrlToBytes(output.dataUrl)
    }))
  );
  const zip = createStoredZip(files);
  const url = URL.createObjectURL(zip);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.sourceName}_layers.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function dataUrlToBytes(dataUrl) {
  const response = await fetch(dataUrl);
  return new Uint8Array(await response.arrayBuffer());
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

els.input.addEventListener("change", (event) => handleFile(event.target.files?.[0]));
els.dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  els.dropZone.classList.add("is-dragging");
});
els.dropZone.addEventListener("dragleave", () => els.dropZone.classList.remove("is-dragging"));
els.dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  els.dropZone.classList.remove("is-dragging");
  handleFile(event.dataTransfer.files?.[0]);
});
els.clear.addEventListener("click", clearImage);
els.resetRanges.addEventListener("click", resetRanges);
els.addRange.addEventListener("click", () => {
  if (state.ranges.length >= MAX_RANGES) {
    setStatus(`明度范围最多支持 ${MAX_RANGES} 层。`);
    return;
  }
  state.ranges.push({ id: makeId(), name: `新图层 ${state.ranges.length + 1}`, min: 0, max: 255 });
  rebalanceRanges();
  state.outputs = [];
  renderRanges();
  renderPreviews();
  updateMeta();
});
els.process.addEventListener("click", processImage);
els.downloadZip.addEventListener("click", downloadZip);

renderRanges();
updateMeta();
loadProcessedCount();
setupTutorialDialog();
