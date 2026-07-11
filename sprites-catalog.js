const SPRITES_PER_PAGE = 20;
const LOCAL_COUNT_KEY = "gdt:sprite-downloads:local:v1";
const INITIAL_UPLOAD_TIME = Date.UTC(2026, 6, 11, 12, 0, 0);

const catalogGrid = document.querySelector(".sprite-grid");
const sortButtons = [...document.querySelectorAll("[data-sprite-sort]")];
const directionButton = document.querySelector("[data-sort-direction]");
const directionIcon = directionButton?.querySelector("[data-direction-icon]");
const directionLabel = directionButton?.querySelector("[data-direction-label]");
const rangeLabel = document.querySelector("[data-catalog-range]");
const sourceLabel = document.querySelector("[data-count-source]");
const previousButton = document.querySelector("[data-page-previous]");
const nextButton = document.querySelector("[data-page-next]");
const pageNumbers = document.querySelector("[data-page-numbers]");

const catalogItems = [...document.querySelectorAll(".sprite-card")].map((card, index) => {
  const name = card.querySelector(".model-meta-list dd")?.textContent.trim() || `素材-${index + 1}`;
  const link = card.querySelector(".sprite-info a[download]");
  const actions = document.createElement("div");
  const count = document.createElement("span");

  card.dataset.spriteId = name;
  card.dataset.createdAt ||= new Date(INITIAL_UPLOAD_TIME - index * 60_000).toISOString();
  actions.className = "sprite-actions";
  count.className = "sprite-download-count";
  count.dataset.downloadCount = "";
  count.textContent = "下载 0";
  count.setAttribute("aria-live", "polite");
  link?.before(actions);
  if (link) actions.append(link, count);

  return {
    card,
    link,
    id: name,
    createdAt: Date.parse(card.dataset.createdAt) || 0,
    originalIndex: index,
    randomRank: 0,
  };
});

const urlState = new URLSearchParams(window.location.search);
const initialSort = ["downloads", "latest", "random"].includes(urlState.get("sort"))
  ? urlState.get("sort")
  : "downloads";
const initialOrder = ["asc", "desc"].includes(urlState.get("order"))
  ? urlState.get("order")
  : "desc";

const state = {
  sort: initialSort,
  order: initialOrder,
  page: Math.max(1, Number.parseInt(urlState.get("page"), 10) || 1),
  seed: Number.parseInt(urlState.get("seed"), 10) || createRandomSeed(),
  counts: loadLocalCounts(),
  source: "local",
};

function createRandomSeed() {
  if (window.crypto?.getRandomValues) {
    return window.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 0xffffffff);
}

function loadLocalCounts() {
  try {
    const value = JSON.parse(window.localStorage.getItem(LOCAL_COUNT_KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch (error) {
    return {};
  }
}

function saveLocalCounts() {
  window.localStorage.setItem(LOCAL_COUNT_KEY, JSON.stringify(state.counts));
}

function getCount(id) {
  return Math.max(0, Number.parseInt(state.counts[id], 10) || 0);
}

function seededRank(value, seed) {
  let hash = seed ^ 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getSortedItems() {
  const direction = state.order === "asc" ? 1 : -1;
  const items = [...catalogItems];

  if (state.sort === "random") {
    items.forEach((item) => {
      item.randomRank = seededRank(item.id, state.seed);
    });
    return items.sort((first, second) => first.randomRank - second.randomRank);
  }

  return items.sort((first, second) => {
    const comparison = state.sort === "latest"
      ? first.createdAt - second.createdAt
      : getCount(first.id) - getCount(second.id);
    return comparison === 0
      ? first.originalIndex - second.originalIndex
      : comparison * direction;
  });
}

function updateUrl() {
  const params = new URLSearchParams(window.location.search);
  params.set("sort", state.sort);
  params.set("page", String(state.page));
  if (state.sort === "random") {
    params.delete("order");
    params.set("seed", String(state.seed));
  } else {
    params.set("order", state.order);
    params.delete("seed");
  }
  window.history.replaceState(null, "", `${window.location.pathname}?${params}${window.location.hash}`);
}

function renderPagination(totalPages) {
  if (!pageNumbers || !previousButton || !nextButton) return;
  pageNumbers.replaceChildren();

  for (let page = 1; page <= totalPages; page += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "page-number";
    button.textContent = String(page);
    button.setAttribute("aria-label", `第 ${page} 页`);
    button.setAttribute("aria-current", page === state.page ? "page" : "false");
    button.addEventListener("click", () => {
      state.page = page;
      renderCatalog({ scroll: true });
    });
    pageNumbers.append(button);
  }

  previousButton.disabled = state.page <= 1;
  nextButton.disabled = state.page >= totalPages;
}

function renderCatalog(options = {}) {
  if (!catalogGrid) return;
  const sortedItems = getSortedItems();
  const totalPages = Math.max(1, Math.ceil(sortedItems.length / SPRITES_PER_PAGE));
  state.page = Math.min(Math.max(1, state.page), totalPages);
  const start = (state.page - 1) * SPRITES_PER_PAGE;
  const end = Math.min(start + SPRITES_PER_PAGE, sortedItems.length);

  sortedItems.forEach((item, index) => {
    item.card.hidden = index < start || index >= end;
    item.card.querySelector("[data-download-count]").textContent = `下载 ${getCount(item.id)}`;
    catalogGrid.append(item.card);
  });

  sortButtons.forEach((button) => {
    const active = button.dataset.spriteSort === state.sort;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  if (directionButton) {
    directionButton.hidden = state.sort === "random";
    directionButton.setAttribute("aria-label", state.order === "asc" ? "切换为倒序" : "切换为正序");
  }
  if (directionIcon) directionIcon.textContent = state.order === "asc" ? "↑" : "↓";
  if (directionLabel) directionLabel.textContent = state.order === "asc" ? "正序" : "倒序";
  if (rangeLabel) rangeLabel.textContent = `${start + 1}-${end} / ${sortedItems.length}`;
  if (sourceLabel) sourceLabel.textContent = state.source === "remote" ? "全站下载统计" : "本地预览计数";

  renderPagination(totalPages);
  updateUrl();

  if (options.scroll) {
    document.querySelector(".sprite-catalog-toolbar")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

async function loadRemoteCounts() {
  try {
    const response = await fetch("/api/sprite-downloads", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`统计读取失败：${response.status}`);
    const payload = await response.json();
    state.counts = payload.counts || {};
    state.source = "remote";
  } catch (error) {
    state.source = "local";
  }
  renderCatalog();
}

async function recordDownload(id) {
  try {
    const response = await fetch("/api/sprite-downloads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      keepalive: true,
    });
    if (!response.ok) throw new Error(`统计写入失败：${response.status}`);
    const payload = await response.json();
    state.counts[id] = payload.count;
    state.source = "remote";
  } catch (error) {
    state.counts[id] = getCount(id) + 1;
    state.source = "local";
    saveLocalCounts();
  }
  renderCatalog();
}

function setupDownloads() {
  catalogItems.forEach((item) => {
    if (!item.link) return;
    item.link.addEventListener("click", async (event) => {
      event.preventDefault();
      if (item.link.classList.contains("is-downloading")) return;

      const targetUrl = new URL(item.link.href, window.location.href);
      const originalText = item.link.textContent;
      item.link.classList.add("is-downloading");
      item.link.setAttribute("aria-disabled", "true");
      item.link.textContent = "处理中";
      const countRequest = recordDownload(item.id);

      try {
        const response = await fetch(targetUrl.href, { mode: "cors" });
        if (!response.ok) throw new Error(`下载失败：${response.status}`);
        const objectUrl = URL.createObjectURL(await response.blob());
        const downloader = document.createElement("a");
        downloader.href = objectUrl;
        downloader.download = item.link.getAttribute("download") || `${item.id}.png`;
        downloader.click();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      } catch (error) {
        window.open(targetUrl.href, "_blank", "noopener,noreferrer");
      } finally {
        await countRequest;
        item.link.classList.remove("is-downloading");
        item.link.removeAttribute("aria-disabled");
        item.link.textContent = originalText;
      }
    });
  });
}

sortButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const nextSort = button.dataset.spriteSort;
    if (nextSort === "random" && state.sort === "random") state.seed = createRandomSeed();
    if (nextSort === "random" && state.sort !== "random") state.seed = createRandomSeed();
    state.sort = nextSort;
    state.page = 1;
    renderCatalog();
  });
});

directionButton?.addEventListener("click", () => {
  state.order = state.order === "asc" ? "desc" : "asc";
  state.page = 1;
  renderCatalog();
});

previousButton?.addEventListener("click", () => {
  if (state.page <= 1) return;
  state.page -= 1;
  renderCatalog({ scroll: true });
});

nextButton?.addEventListener("click", () => {
  const totalPages = Math.ceil(catalogItems.length / SPRITES_PER_PAGE);
  if (state.page >= totalPages) return;
  state.page += 1;
  renderCatalog({ scroll: true });
});

setupDownloads();
renderCatalog();
loadRemoteCounts();
