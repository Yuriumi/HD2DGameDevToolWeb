const PROCESSED_COUNTER_URL = "https://api.counterapi.dev/v1/gamedevtool-gdt/audio-cutter-processed-clips";

const state = {
  file: null,
  objectUrl: "",
  audioBuffer: null,
  start: 0,
  end: 0,
  activeHandle: null,
  zoom: 1
};

const els = {
  input: document.querySelector("#audio-input"),
  dropZone: document.querySelector("#drop-zone"),
  clear: document.querySelector("#clear-audio"),
  fileMeta: document.querySelector("#audio-file-meta"),
  format: document.querySelector("#audio-format"),
  duration: document.querySelector("#audio-duration"),
  start: document.querySelector("#start-time"),
  end: document.querySelector("#end-time"),
  play: document.querySelector("#play-selection"),
  download: document.querySelector("#download-clip"),
  status: document.querySelector("#tool-status"),
  chip: document.querySelector("#selection-chip"),
  canvas: document.querySelector("#waveform-canvas"),
  shell: document.querySelector(".waveform-shell"),
  zoomLabel: document.querySelector("#wave-zoom-label"),
  hint: document.querySelector("#waveform-hint"),
  audio: document.querySelector("#audio-player"),
  processedCount: document.querySelector("#processed-count")
};

const canvasContext = els.canvas.getContext("2d");
const CANVAS_HEIGHT = 320;
const MIN_SELECTION_SECONDS = 0.01;
const MIN_ZOOM = 1;
const MAX_ZOOM = 24;
const WHEEL_ZOOM_FACTOR = 1.16;
const HANDLE_HITBOX_PX = 22;

function setStatus(message) {
  els.status.textContent = message;
}

function formatTime(seconds) {
  return `${Math.max(0, seconds).toFixed(2)}s`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function safeName(value) {
  return String(value || "audio")
    .trim()
    .replace(/\.[^/.]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 54) || "audio";
}

function updateUi() {
  const hasAudio = Boolean(state.audioBuffer);
  els.clear.disabled = !hasAudio;
  els.start.disabled = !hasAudio;
  els.end.disabled = !hasAudio;
  els.play.disabled = !hasAudio || state.end <= state.start;
  els.download.disabled = !hasAudio || state.end <= state.start;
  els.zoomLabel.textContent = `${state.zoom.toFixed(1)}x`;
  els.duration.textContent = `时长：${hasAudio ? formatTime(state.audioBuffer.duration) : "0.00s"}`;
  els.chip.textContent = `${formatTime(state.start)} - ${formatTime(state.end)}`;
  if (hasAudio) {
    els.start.value = state.start.toFixed(2);
    els.end.value = state.end.toFixed(2);
  }
}

async function handleFile(file) {
  if (!file || !file.type.startsWith("audio/")) {
    setStatus("请选择音频文件。");
    return;
  }

  clearAudio(false);
  state.file = file;
  state.objectUrl = URL.createObjectURL(file);
  els.audio.src = state.objectUrl;
  els.format.textContent = file.type || "音频文件";
  els.fileMeta.textContent = `${file.name} / ${(file.size / 1024 / 1024).toFixed(2)} MB`;
  setStatus("正在解析音频...");

  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    state.audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
    await audioContext.close();
    state.start = 0;
    state.end = state.audioBuffer.duration;
    els.hint.hidden = true;
    drawWaveform();
    updateUi();
    setStatus("音频已载入，可缩放波形并拖动左右边界裁切。");
  } catch (error) {
    console.error(error);
    setStatus("音频解析失败，请换一个浏览器支持的音频格式。");
    clearAudio();
  }
}

function clearAudio(resetStatus = true) {
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.file = null;
  state.objectUrl = "";
  state.audioBuffer = null;
  state.start = 0;
  state.end = 0;
  state.activeHandle = null;
  state.zoom = 1;
  els.canvas.classList.remove("is-adjusting");
  els.canvas.style.cursor = "default";
  els.input.value = "";
  els.audio.removeAttribute("src");
  els.audio.load();
  els.fileMeta.textContent = "暂无音频";
  els.format.textContent = "未载入音频";
  els.hint.hidden = false;
  clearCanvas();
  updateUi();
  if (resetStatus) setStatus("上传音频后开始裁切。");
}

function clearCanvas() {
  canvasContext.clearRect(0, 0, els.canvas.width, els.canvas.height);
}

function resizeCanvasForZoom() {
  const shellWidth = Math.max(1, Math.floor(els.shell.clientWidth || els.canvas.clientWidth || 1200));
  const targetWidth = Math.max(shellWidth, Math.round(shellWidth * state.zoom));

  if (els.canvas.width !== targetWidth) els.canvas.width = targetWidth;
  if (els.canvas.height !== CANVAS_HEIGHT) els.canvas.height = CANVAS_HEIGHT;
  els.canvas.style.width = `${targetWidth}px`;
  els.canvas.style.height = `${CANVAS_HEIGHT}px`;
}

function drawWaveform() {
  resizeCanvasForZoom();
  clearCanvas();
  if (!state.audioBuffer) return;

  const width = els.canvas.width;
  const height = els.canvas.height;
  const data = state.audioBuffer.getChannelData(0);
  const samplesPerPixel = Math.max(1, Math.floor(data.length / width));
  const center = height / 2;

  canvasContext.fillStyle = "#151820";
  canvasContext.fillRect(0, 0, width, height);
  canvasContext.strokeStyle = "rgba(243, 240, 223, 0.12)";
  canvasContext.beginPath();
  canvasContext.moveTo(0, center);
  canvasContext.lineTo(width, center);
  canvasContext.stroke();

  canvasContext.strokeStyle = "#18e69b";
  canvasContext.lineWidth = 1;
  canvasContext.beginPath();
  for (let x = 0; x < width; x += 1) {
    let min = 1;
    let max = -1;
    const startSample = x * samplesPerPixel;
    for (let i = 0; i < samplesPerPixel && startSample + i < data.length; i += 1) {
      const sample = data[startSample + i];
      if (sample < min) min = sample;
      if (sample > max) max = sample;
    }
    canvasContext.moveTo(x, center + min * center * 0.86);
    canvasContext.lineTo(x, center + max * center * 0.86);
  }
  canvasContext.stroke();
  drawSelection();
}

function drawSelection() {
  if (!state.audioBuffer) return;
  const width = els.canvas.width;
  const height = els.canvas.height;
  const startX = timeToCanvasX(state.start);
  const endX = timeToCanvasX(state.end);
  const startHandleX = clamp(startX - 4, 0, width - 8);
  const endHandleX = clamp(endX - 4, 0, width - 8);

  canvasContext.fillStyle = "rgba(96, 211, 148, 0.18)";
  canvasContext.fillRect(startX, 0, Math.max(1, endX - startX), height);
  canvasContext.fillStyle = "#60d394";
  canvasContext.fillRect(startHandleX, 0, 8, height);
  canvasContext.fillRect(endHandleX, 0, 8, height);
  canvasContext.fillStyle = "#151820";
  canvasContext.fillRect(startHandleX + 2, 12, 1, height - 24);
  canvasContext.fillRect(startHandleX + 5, 12, 1, height - 24);
  canvasContext.fillRect(endHandleX + 2, 12, 1, height - 24);
  canvasContext.fillRect(endHandleX + 5, 12, 1, height - 24);
}

function timeToCanvasX(time) {
  if (!state.audioBuffer) return 0;
  return (time / state.audioBuffer.duration) * els.canvas.width;
}

function canvasX(event) {
  const rect = els.canvas.getBoundingClientRect();
  const scale = els.canvas.width / rect.width;
  return clamp((event.clientX - rect.left) * scale, 0, els.canvas.width);
}

function canvasTime(event) {
  return (canvasX(event) / els.canvas.width) * state.audioBuffer.duration;
}

function hitHandle(event) {
  if (!state.audioBuffer) return null;
  const x = canvasX(event);
  const startDistance = Math.abs(x - timeToCanvasX(state.start));
  const endDistance = Math.abs(x - timeToCanvasX(state.end));
  const minDistance = Math.min(startDistance, endDistance);

  if (minDistance > HANDLE_HITBOX_PX) return null;
  return startDistance <= endDistance ? "start" : "end";
}

function setCanvasCursor(event) {
  if (!state.audioBuffer || state.activeHandle) return;
  els.canvas.style.cursor = hitHandle(event) ? "ew-resize" : "default";
}

function zoomWaveformAt(event) {
  if (!state.audioBuffer) return;
  event.preventDefault();

  const shellRect = els.shell.getBoundingClientRect();
  const anchorTime = canvasTime(event);
  const anchorXInShell = clamp(event.clientX - shellRect.left, 0, els.shell.clientWidth);
  const factor = event.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR;
  const nextZoom = clamp(state.zoom * factor, MIN_ZOOM, MAX_ZOOM);

  if (Math.abs(nextZoom - state.zoom) < 0.001) return;
  state.zoom = nextZoom;
  drawWaveform();

  const maxScroll = Math.max(0, els.canvas.width - els.shell.clientWidth);
  els.shell.scrollLeft = clamp(timeToCanvasX(anchorTime) - anchorXInShell, 0, maxScroll);
  updateUi();
}

function setSelection(start, end) {
  if (!state.audioBuffer) return;
  const duration = state.audioBuffer.duration;
  const minLength = Math.min(MIN_SELECTION_SECONDS, duration);
  let nextStart = clamp(Math.min(start, end), 0, duration);
  let nextEnd = clamp(Math.max(start, end), 0, duration);

  if (nextEnd - nextStart < minLength) {
    nextEnd = clamp(nextStart + minLength, 0, duration);
    if (nextEnd - nextStart < minLength) {
      nextStart = clamp(nextEnd - minLength, 0, duration);
    }
  }

  state.start = nextStart;
  state.end = nextEnd;
  drawWaveform();
  updateUi();
}

function setHandleTime(handle, time) {
  if (!state.audioBuffer) return;
  const duration = state.audioBuffer.duration;
  const minLength = Math.min(MIN_SELECTION_SECONDS, duration);

  if (handle === "start") {
    state.start = clamp(time, 0, Math.max(0, state.end - minLength));
  } else {
    state.end = clamp(time, Math.min(duration, state.start + minLength), duration);
  }

  drawWaveform();
  updateUi();
}

function syncSelectionFromInputs() {
  if (!state.audioBuffer) return;
  setSelection(Number(els.start.value), Number(els.end.value));
}

function playSelection() {
  if (!state.audioBuffer) return;
  els.audio.currentTime = state.start;
  els.audio.play();
  const stopAt = state.end;
  const stop = () => {
    if (els.audio.currentTime >= stopAt) {
      els.audio.pause();
      els.audio.removeEventListener("timeupdate", stop);
    }
  };
  els.audio.addEventListener("timeupdate", stop);
}

function downloadClip() {
  if (!state.audioBuffer || state.end <= state.start) return;
  const clip = sliceAudioBuffer(state.audioBuffer, state.start, state.end);
  const wav = encodeWav(clip);
  const url = URL.createObjectURL(wav);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeName(state.file?.name)}_${state.start.toFixed(2)}-${state.end.toFixed(2)}.wav`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  incrementProcessedCount();
}

function sliceAudioBuffer(buffer, start, end) {
  const sampleRate = buffer.sampleRate;
  const first = Math.floor(start * sampleRate);
  const last = Math.min(buffer.length, Math.ceil(end * sampleRate));
  const length = Math.max(1, last - first);
  const channels = [];

  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    channels.push(buffer.getChannelData(channel).slice(first, first + length));
  }

  return { sampleRate, channels, length };
}

function encodeWav(clip) {
  const channelCount = clip.channels.length;
  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const dataSize = clip.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  let offset = 0;

  writeString(view, offset, "RIFF"); offset += 4;
  view.setUint32(offset, 36 + dataSize, true); offset += 4;
  writeString(view, offset, "WAVE"); offset += 4;
  writeString(view, offset, "fmt "); offset += 4;
  view.setUint32(offset, 16, true); offset += 4;
  view.setUint16(offset, 1, true); offset += 2;
  view.setUint16(offset, channelCount, true); offset += 2;
  view.setUint32(offset, clip.sampleRate, true); offset += 4;
  view.setUint32(offset, clip.sampleRate * blockAlign, true); offset += 4;
  view.setUint16(offset, blockAlign, true); offset += 2;
  view.setUint16(offset, bytesPerSample * 8, true); offset += 2;
  writeString(view, offset, "data"); offset += 4;
  view.setUint32(offset, dataSize, true); offset += 4;

  for (let i = 0; i < clip.length; i += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = clamp(clip.channels[channel][i] || 0, -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i += 1) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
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
  return Number(localStorage.getItem("gdt-audio-cutter-processed") || "0");
}

function setLocalProcessedCount(value) {
  localStorage.setItem("gdt-audio-cutter-processed", String(value));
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
els.clear.addEventListener("click", () => clearAudio());
els.start.addEventListener("input", syncSelectionFromInputs);
els.end.addEventListener("input", syncSelectionFromInputs);
els.play.addEventListener("click", playSelection);
els.download.addEventListener("click", downloadClip);
els.shell.addEventListener("wheel", zoomWaveformAt, { passive: false });
els.canvas.addEventListener("mousemove", setCanvasCursor);
els.canvas.addEventListener("mouseleave", () => {
  if (!state.activeHandle) els.canvas.style.cursor = "default";
});
els.canvas.addEventListener("mousedown", (event) => {
  if (!state.audioBuffer || event.button !== 0) return;
  const handle = hitHandle(event);
  if (!handle) return;
  event.preventDefault();
  state.activeHandle = handle;
  els.canvas.classList.add("is-adjusting");
  els.canvas.style.cursor = "ew-resize";
  setHandleTime(state.activeHandle, canvasTime(event));
});
window.addEventListener("mousemove", (event) => {
  if (!state.activeHandle || !state.audioBuffer) return;
  if (event.buttons === 0) {
    state.activeHandle = null;
    els.canvas.classList.remove("is-adjusting");
    els.canvas.style.cursor = "default";
    return;
  }
  setHandleTime(state.activeHandle, canvasTime(event));
});
window.addEventListener("mouseup", () => {
  state.activeHandle = null;
  els.canvas.classList.remove("is-adjusting");
  els.canvas.style.cursor = "default";
});
window.addEventListener("resize", () => {
  if (!state.audioBuffer) return;
  drawWaveform();
});

clearCanvas();
updateUi();
loadProcessedCount();
setupTutorialDialog();
