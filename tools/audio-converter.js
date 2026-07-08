const PROCESSED_COUNTER_URL = "https://api.counterapi.dev/v1/gamedevtool-gdt/audio-converter-processed-files";
const FFMPEG_CORE_BASE = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
const FFMPEG_WORKER_URL = "https://esm.sh/@ffmpeg/ffmpeg@0.12.10/es2022/worker.js";

const OUTPUT_PROFILES = {
  mp3: { extension: "mp3", mime: "audio/mpeg", args: (bitrate) => ["-vn", "-codec:a", "libmp3lame", "-b:a", bitrate] },
  wav: { extension: "wav", mime: "audio/wav", args: () => ["-vn", "-codec:a", "pcm_s16le"] },
  ogg: { extension: "ogg", mime: "audio/ogg", args: () => ["-vn", "-codec:a", "libvorbis", "-q:a", "5"] },
  flac: { extension: "flac", mime: "audio/flac", args: () => ["-vn", "-codec:a", "flac"] },
  m4a: { extension: "m4a", mime: "audio/mp4", args: (bitrate) => ["-vn", "-codec:a", "aac", "-b:a", bitrate] },
  aac: { extension: "aac", mime: "audio/aac", args: (bitrate) => ["-vn", "-codec:a", "aac", "-b:a", bitrate] },
  opus: { extension: "opus", mime: "audio/opus", args: (bitrate) => ["-vn", "-codec:a", "libopus", "-b:a", bitrate] },
  webm: { extension: "webm", mime: "audio/webm", args: (bitrate) => ["-vn", "-codec:a", "libopus", "-b:a", bitrate] },
  aiff: { extension: "aiff", mime: "audio/aiff", args: () => ["-vn", "-codec:a", "pcm_s16be"] }
};

const state = {
  files: [],
  outputs: [],
  converting: false,
  ffmpeg: null,
  fetchFile: null,
  toBlobURL: null,
  currentIndex: 0
};

const els = {
  input: document.querySelector("#audio-input"),
  dropZone: document.querySelector("#drop-zone"),
  clearFiles: document.querySelector("#clear-files"),
  fileList: document.querySelector("#file-list"),
  format: document.querySelector("#target-format"),
  bitrate: document.querySelector("#bitrate"),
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
  return String(value || "audio")
    .trim()
    .replace(/\.[^/.]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 54) || "audio";
}

function getInputExtension(file) {
  const match = file.name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : "audio";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function updateMeta() {
  els.fileCount.textContent = `音频数：${state.files.length}`;
  els.outputCount.textContent = `已转换：${state.outputs.length}`;
  els.clearFiles.disabled = state.files.length === 0 || state.converting;
  els.convert.disabled = state.files.length === 0 || state.converting;
  els.downloadZip.disabled = state.outputs.length === 0 || state.converting;
  els.format.disabled = state.converting;
  els.bitrate.disabled = state.converting;
  els.workspaceTitle.textContent = state.files.length ? "转换队列" : "等待音频文件";
}

function updateOverallProgress(percent) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  els.overallProgress.textContent = `${safePercent}%`;
  els.overallProgressBar.style.width = `${safePercent}%`;
}

function handleFiles(fileList) {
  const audioFiles = [...fileList].filter((file) => file.type.startsWith("audio/") || /\.(wav|mp3|ogg|flac|m4a|aac|opus|webm|aiff|aif|wma)$/i.test(file.name));

  if (!audioFiles.length) {
    setStatus("请选择音频文件。");
    return;
  }

  const nextFiles = audioFiles.map((file) => ({
    id: makeId(),
    file,
    name: file.name,
    size: file.size,
    status: "等待",
    progress: 0
  }));

  state.files.push(...nextFiles);
  state.outputs = [];
  updateOverallProgress(0);
  renderFileList();
  renderConversionList();
  updateMeta();
  setStatus(`已加入 ${audioFiles.length} 个音频文件。`);
}

function renderFileList() {
  els.fileList.innerHTML = "";
  if (!state.files.length) {
    els.fileList.innerHTML = `<p>暂无音频</p>`;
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
      state.outputs = state.outputs.filter((output) => output.id !== entry.id);
      renderFileList();
      renderConversionList();
      updateMeta();
      updateOverallProgress(state.files.length ? (state.outputs.length / state.files.length) * 100 : 0);
      setStatus(state.files.length ? "已更新音频队列。" : "上传音频后选择目标格式。");
    });
    els.fileList.appendChild(item);
  });
}

function renderConversionList() {
  els.conversionList.innerHTML = "";
  if (!state.files.length) {
    els.conversionList.innerHTML = `
      <div class="empty-preview converter-empty">
        <h3>等待音频</h3>
        <p>上传音频并开始转换后，这里会显示每个文件的进度与下载入口。</p>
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
  row.innerHTML = `
    <div class="conversion-main">
      <strong title="${entry.name}">${entry.name}</strong>
      <span>${output ? `${output.outputName} / ${formatBytes(output.bytes.length)}` : `${formatBytes(entry.size)} / ${entry.status}`}</span>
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

function clearFiles() {
  state.outputs.forEach((output) => URL.revokeObjectURL(output.url));
  state.files = [];
  state.outputs = [];
  els.input.value = "";
  updateOverallProgress(0);
  renderFileList();
  renderConversionList();
  updateMeta();
  setStatus("上传音频后选择目标格式。");
}

async function ensureFfmpeg() {
  if (state.ffmpeg) return state.ffmpeg;

  setStatus("正在加载音频转换核心...");
  const [{ FFmpeg }, util] = await Promise.all([
    import("https://esm.sh/@ffmpeg/ffmpeg@0.12.10"),
    import("https://esm.sh/@ffmpeg/util@0.12.1")
  ]);

  state.fetchFile = util.fetchFile;
  state.toBlobURL = util.toBlobURL;
  state.ffmpeg = new FFmpeg();
  state.ffmpeg.on("progress", ({ progress }) => {
    updateActiveProgress(Number.isFinite(progress) ? progress : 0);
  });

  await state.ffmpeg.load({
    classWorkerURL: await state.toBlobURL(FFMPEG_WORKER_URL, "text/javascript"),
    coreURL: await state.toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await state.toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, "application/wasm")
  });

  return state.ffmpeg;
}

function updateActiveProgress(progress) {
  if (!state.converting || !state.files.length) return;
  const entry = state.files[state.currentIndex];
  if (!entry) return;
  entry.progress = Math.max(entry.progress, Math.min(99, progress * 100));
  updateOverallProgress(((state.currentIndex + progress) / state.files.length) * 100);
  renderConversionList();
}

async function convertFiles() {
  if (!state.files.length || state.converting) return;

  state.converting = true;
  state.outputs.forEach((output) => URL.revokeObjectURL(output.url));
  state.outputs = [];
  state.files.forEach((file) => {
    file.status = "等待";
    file.progress = 0;
  });
  updateOverallProgress(0);
  renderFileList();
  renderConversionList();
  updateMeta();

  try {
    const ffmpeg = await ensureFfmpeg();
    const format = els.format.value;
    const profile = OUTPUT_PROFILES[format];
    const bitrate = els.bitrate.value;

    let failedCount = 0;
    for (let index = 0; index < state.files.length; index += 1) {
      const entry = state.files[index];
      state.currentIndex = index;
      entry.status = "转换中";
      entry.progress = 0;
      renderConversionList();
      setStatus(`正在转换 ${index + 1}/${state.files.length}：${entry.name}`);

      const inputName = `input_${index}.${getInputExtension(entry.file)}`;
      const outputName = `${safeName(entry.name)}.${profile.extension}`;
      try {
        await ffmpeg.writeFile(inputName, await state.fetchFile(entry.file));
        await ffmpeg.exec(["-y", "-i", inputName, ...profile.args(bitrate), outputName]);
        const data = await ffmpeg.readFile(outputName);
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const blob = new Blob([bytes], { type: profile.mime });
        const url = URL.createObjectURL(blob);

        state.outputs.push({
          id: entry.id,
          sourceName: entry.name,
          outputName,
          bytes,
          blob,
          url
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
        await cleanupFfmpegFiles(ffmpeg, inputName, outputName);
      }
    }

    setStatus(failedCount ? `已转换 ${state.outputs.length} 个音频文件，${failedCount} 个失败。` : `已转换 ${state.outputs.length} 个音频文件。`);
    if (state.outputs.length) incrementProcessedCount(state.outputs.length);
  } catch (error) {
    console.error(error);
    const active = state.files[state.currentIndex];
    if (active) active.status = "失败";
    setStatus("转换核心加载失败。请检查网络后重试。");
  } finally {
    state.converting = false;
    renderFileList();
    renderConversionList();
    updateMeta();
  }
}

async function cleanupFfmpegFiles(ffmpeg, inputName, outputName) {
  try {
    await ffmpeg.deleteFile(inputName);
  } catch {}
  try {
    await ffmpeg.deleteFile(outputName);
  } catch {}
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
  a.download = `gdt_audio_outputs_${els.format.value}.zip`;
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
  return Number(localStorage.getItem("gdt-audio-converter-processed") || "0");
}

function setLocalProcessedCount(value) {
  localStorage.setItem("gdt-audio-converter-processed", String(value));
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
els.format.addEventListener("change", () => {
  state.outputs.forEach((output) => URL.revokeObjectURL(output.url));
  state.outputs = [];
  state.files.forEach((file) => {
    file.status = "等待";
    file.progress = 0;
  });
  updateOverallProgress(0);
  renderConversionList();
  updateMeta();
});

renderFileList();
renderConversionList();
updateMeta();
loadProcessedCount();
setupTutorialDialog();
