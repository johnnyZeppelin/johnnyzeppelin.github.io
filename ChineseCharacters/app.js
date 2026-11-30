const OVERSCAN = 7;
const STYLE_KEYS = ["seal", "cursive", "wei", "running"];

const viewport = document.querySelector("#viewport");
const stage = document.querySelector("#stage");
const locator = document.querySelector("#locator");
const position = document.querySelector("#position");
const coverage = document.querySelector("#coverage");
const status = document.querySelector("#status");
const divider = document.querySelector("#region-divider");
const boardShell = document.querySelector("#board-shell");
const rootStyle = document.documentElement.style;
let manualReadingWidth = false;
let dividerDrag = null;
let layoutRowHeight = rowHeight();

function compactLayout() {
  return window.matchMedia("(max-width: 760px)").matches;
}

function rowHeight() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--row-height"));
}

function readingDimensions() {
  const style = getComputedStyle(document.documentElement);
  const width = (name) => parseFloat(style.getPropertyValue(name));
  return {
    identity: width("--index-width") + width("--char-width"),
    middle: width("--middle-width"),
    old: width("--old-width"),
  };
}

function syncLayoutMetrics() {
  const dimensions = readingDimensions();
  const styleWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--style-width"));
  const oldLeft = dimensions.identity + dimensions.middle;
  const dividerPosition = oldLeft + dimensions.old;
  rootStyle.setProperty("--identity-width", `${dimensions.identity}px`);
  rootStyle.setProperty("--old-left", `${oldLeft}px`);
  rootStyle.setProperty("--divider-position", `${dividerPosition}px`);
  rootStyle.setProperty("--table-width", `${dividerPosition + STYLE_KEYS.length * styleWidth}px`);
}

function readingWidthLimits() {
  const identity = readingDimensions().identity;
  const min = 360;
  return {
    identity,
    min,
    max: Math.max(min, viewport.clientWidth - identity - 160),
  };
}

function setReadingWidth(width, ratio) {
  const dimensions = readingDimensions();
  const limits = readingWidthLimits();
  const total = Math.max(limits.min, Math.min(limits.max, width));
  const proportion = ratio ?? dimensions.middle / (dimensions.middle + dimensions.old);
  const middle = Math.round(total * proportion);
  rootStyle.setProperty("--middle-width", `${middle}px`);
  rootStyle.setProperty("--old-width", `${total - middle}px`);
  syncLayoutMetrics();
  divider.setAttribute("aria-valuemin", Math.round(limits.identity + limits.min));
  divider.setAttribute("aria-valuemax", Math.round(limits.identity + limits.max));
  divider.setAttribute("aria-valuenow", Math.round(limits.identity + total));
  divider.setAttribute("aria-valuetext", `古音區寬度 ${Math.round(limits.identity + total)} 像素`);
}

function fitReadingWidth() {
  if (!divider || !boardShell) return;
  if (compactLayout()) {
    manualReadingWidth = false;
    rootStyle.removeProperty("--middle-width");
    rootStyle.removeProperty("--old-width");
    syncLayoutMetrics();
    divider.setAttribute("aria-disabled", "true");
    return;
  }
  divider.setAttribute("aria-disabled", "false");
  if (!manualReadingWidth) {
    rootStyle.removeProperty("--middle-width");
    rootStyle.removeProperty("--old-width");
  }
  const dimensions = readingDimensions();
  setReadingWidth(dimensions.middle + dimensions.old);
}

divider?.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || compactLayout()) return;
  event.preventDefault();
  const dimensions = readingDimensions();
  dividerDrag = {
    pointerId: event.pointerId,
    x: event.clientX,
    width: dimensions.middle + dimensions.old,
    ratio: dimensions.middle / (dimensions.middle + dimensions.old),
  };
  divider.setPointerCapture(event.pointerId);
  boardShell.classList.add("resizing");
});

divider?.addEventListener("pointermove", (event) => {
  if (!dividerDrag || event.pointerId !== dividerDrag.pointerId) return;
  manualReadingWidth = true;
  setReadingWidth(dividerDrag.width + event.clientX - dividerDrag.x, dividerDrag.ratio);
});

function finishDividerDrag(event) {
  if (!dividerDrag || event.pointerId !== dividerDrag.pointerId) return;
  dividerDrag = null;
  boardShell.classList.remove("resizing");
  if (divider.hasPointerCapture(event.pointerId)) {
    divider.releasePointerCapture(event.pointerId);
  }
}

divider?.addEventListener("pointerup", finishDividerDrag);
divider?.addEventListener("pointercancel", finishDividerDrag);
divider?.addEventListener("lostpointercapture", finishDividerDrag);
divider?.addEventListener("dblclick", () => {
  manualReadingWidth = false;
  fitReadingWidth();
});
divider?.addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const dimensions = readingDimensions();
  const limits = readingWidthLimits();
  let width = dimensions.middle + dimensions.old;
  if (event.key === "Home") width = limits.min;
  else if (event.key === "End") width = limits.max;
  else width += event.key === "ArrowLeft" ? -20 : 20;
  manualReadingWidth = true;
  setReadingWidth(width);
});

let entries = [];
let meta = null;
let renderedStart = -1;
let renderedEnd = -1;
let renderFrame = 0;
let statusTimer = 0;
let imageHydrationTimer = 0;

const imageObserver = new IntersectionObserver(
  (observations) => {
    for (const observation of observations) {
      if (!observation.isIntersecting) continue;
      const image = observation.target;
      imageObserver.unobserve(image);
      image.src = image.dataset.src;
      image.removeAttribute("data-src");
    }
  },
  { root: viewport, rootMargin: "500px 700px" }
);

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function readingMarkup(readings, old = false) {
  if (!readings?.length) {
    return '<span class="empty">—</span>';
  }
  return readings
    .map(
      (reading) => `
        <div class="reading ${old ? "old-reading" : ""}">
          <span class="reading-value">${escapeHtml(reading.value)}</span>
          ${reading.system ? `<span class="reading-system">${escapeHtml(reading.system)}</span>` : ""}
        </div>
      `
    )
    .join("");
}

function creditMarkup(credit) {
  const parts = String(credit || "")
    .split("·")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return '<span class="work">來源未標</span>';
  if (parts.length === 1) {
    return `<span class="work">${escapeHtml(parts[0])}</span>`;
  }
  if (parts.length === 2) {
    return `
      <span class="dynasty">${escapeHtml(parts[0])}</span>
      <span class="work">${escapeHtml(parts[1])}</span>
    `;
  }
  return `
    <span class="dynasty">${escapeHtml(parts[0])}</span>
    <span class="author">${escapeHtml(parts[1])}</span>
    <span class="work">${escapeHtml(parts.slice(2).join(" · "))}</span>
  `;
}

function imageSource(image) {
  if (window.location.protocol === "https:" && image.startsWith("http://")) {
    return `https://wsrv.nl/?url=${encodeURIComponent(image)}`;
  }
  return image;
}

function calligraphyMarkup(item) {
  if (!item?.image) {
    return '<span class="empty">—</span>';
  }
  return `
    <div class="glyph-frame">
      <img
        data-src="${escapeHtml(imageSource(item.image))}"
        alt=""
        loading="lazy"
        decoding="async"
        fetchpriority="low"
        referrerpolicy="no-referrer"
        onerror="this.classList.add('image-failed'); this.parentElement.classList.add('calligraphy-empty'); this.parentElement.textContent='—'"
      />
    </div>
    <div class="calligraphy-credit">${creditMarkup(item.credit)}</div>
  `;
}

function rowMarkup(entry, rowIndex, height) {
  const calligraphy = entry.calligraphy || {};
  const cells = STYLE_KEYS.map(
    (key) => `
      <div class="cell calligraphy-cell" role="cell">
        ${calligraphyMarkup(calligraphy[key])}
      </div>
    `
  ).join("");

  return `
    <div
      class="grid data-row"
      role="row"
      aria-rowindex="${entry.index + 1}"
      style="transform: translateY(${rowIndex * height}px)"
    >
      <div class="cell index-cell sticky-index" role="cell">${String(entry.index).padStart(4, "0")}</div>
      <div class="cell char-cell sticky-char" role="rowheader">
        <span class="hanzi">${escapeHtml(entry.char)}</span>
        <span class="unicode">${entry.unicode}</span>
      </div>
      <div class="cell reading-cell sticky-middle" role="cell">${readingMarkup(entry.middle)}</div>
      <div class="cell reading-cell sticky-old" role="cell">${readingMarkup(entry.old, true)}</div>
      ${cells}
    </div>
  `;
}

function renderVisibleRows(force = false) {
  if (!entries.length) return;
  const height = rowHeight();
  const top = Math.max(0, viewport.scrollTop);
  const visibleCount = Math.ceil(Math.min(viewport.clientHeight, window.innerHeight) / height);
  const start = Math.max(0, Math.floor(top / height) - OVERSCAN);
  const end = Math.min(entries.length, start + visibleCount + OVERSCAN * 2);
  const firstVisible = Math.min(entries.length, Math.max(1, Math.floor(top / height) + 1));
  const lastVisible = Math.min(entries.length, firstVisible + visibleCount - 1);
  position.textContent = `${String(firstVisible).padStart(4, "0")}–${String(lastVisible).padStart(4, "0")} / 4808`;

  if (!force && start === renderedStart && end === renderedEnd) return;
  renderedStart = start;
  renderedEnd = end;
  stage.innerHTML = entries
    .slice(start, end)
    .map((entry, offset) => rowMarkup(entry, start + offset, height))
    .join("");
  clearTimeout(imageHydrationTimer);
  imageHydrationTimer = window.setTimeout(() => {
    stage.querySelectorAll("img[data-src]").forEach((image) => imageObserver.observe(image));
  }, 500);
}

function scheduleRender() {
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    renderVisibleRows();
  });
}

function showStatus(message) {
  clearTimeout(statusTimer);
  status.textContent = message;
  status.classList.add("visible");
  statusTimer = window.setTimeout(() => status.classList.remove("visible"), 2200);
}

function locate(value) {
  const query = value.trim();
  if (!query) return;
  let index = -1;
  if (/^\d+$/.test(query)) {
    const number = Number(query);
    if (number >= 1 && number <= entries.length) index = number - 1;
  } else {
    index = entries.findIndex((entry) => entry.char === [...query][0]);
  }
  if (index < 0) {
    showStatus(`未找到「${query}」`);
    return;
  }
  viewport.scrollTo({
    top: index * rowHeight(),
    left: viewport.scrollLeft,
    behavior: "smooth",
  });
}

async function init() {
  try {
    const [entriesResponse, metaResponse] = await Promise.all([fetch("./data/characters.json"), fetch("./data/meta.json")]);
    if (!entriesResponse.ok || !metaResponse.ok) {
      throw new Error("資料檔讀取失敗");
    }
    [entries, meta] = await Promise.all([entriesResponse.json(), metaResponse.json()]);
    layoutRowHeight = rowHeight();
    stage.style.height = `${entries.length * layoutRowHeight}px`;
    const glyphs = meta.calligraphyCoverage;
    coverage.textContent =
      `中古 ${meta.middleChineseCoverage.toLocaleString()} · ` +
      `上古 ${meta.oldChineseCoverage.toLocaleString()} · ` +
      `篆 ${glyphs.seal.toLocaleString()} · 草 ${glyphs.cursive.toLocaleString()} · ` +
      `魏 ${glyphs.wei.toLocaleString()} · 行 ${glyphs.running.toLocaleString()}`;
    renderVisibleRows(true);
  } catch (error) {
    coverage.textContent = "資料載入失敗";
    showStatus(error.message);
  }
}

viewport.addEventListener("scroll", scheduleRender, { passive: true });
window.addEventListener("resize", () => {
  fitReadingWidth();
  const nextRowHeight = rowHeight();
  if (entries.length) {
    const rowOffset = viewport.scrollTop / layoutRowHeight;
    stage.style.height = `${entries.length * nextRowHeight}px`;
    viewport.scrollTop = rowOffset * nextRowHeight;
  }
  layoutRowHeight = nextRowHeight;
  renderVisibleRows(true);
});
locator.addEventListener("change", (event) => locate(event.target.value));
locator.addEventListener("keydown", (event) => {
  if (event.key === "Enter") locate(event.currentTarget.value);
});

fitReadingWidth();
init();
