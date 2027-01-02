// Safe DOM construction (textContent only, never innerHTML), consistent SVG line icons, and Vietnamese formatters.

const SVG_NS = "http://www.w3.org/2000/svg";

export function clearNode(node) {
  if (node) {
    node.replaceChildren();
  }
}

const SAFE_HASH_HREF_RE = /^#[A-Za-z0-9/_?&=%+.-]*$/;

export function safeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

export function safeHref(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (SAFE_HASH_HREF_RE.test(trimmed)) {
    return trimmed;
  }
  return safeHttpUrl(trimmed);
}

export function el(tag, props = null, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === "className") {
        node.className = String(val);
      } else if (key === "text") {
        node.textContent = String(val);
      } else if (key === "dataset" && typeof val === "object") {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== undefined && dv !== null) {
            node.dataset[dk] = String(dv);
          }
        }
      } else if (key.startsWith("on") && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (key === "href") {
        const safe = safeHref(String(val));
        if (safe) {
          node.setAttribute("href", safe);
        }
      } else if (
        key === "disabled" ||
        key === "checked" ||
        key === "required" ||
        key === "selected" ||
        key === "open" ||
        key === "readOnly"
      ) {
        node[key] = Boolean(val);
      } else if (key === "value") {
        node.value = String(val);
      } else {
        node.setAttribute(key, val === true ? "" : String(val));
      }
    }
  }

  const appendChildSafe = (child) => {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (const nested of child) appendChildSafe(nested);
      return;
    }
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  };

  for (const child of children) {
    appendChildSafe(child);
  }
  return node;
}

// Single consistent 1.5px rounded SVG line-icon set (16px default, 18px mobile nav).
const ICON_PATHS = {
  copy: [
    ["rect", { x: "9", y: "9", width: "13", height: "13", rx: "2" }],
    ["path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }],
  ],
  sliders: [
    ["line", { x1: "4", y1: "21", x2: "4", y2: "14" }],
    ["line", { x1: "4", y1: "10", x2: "4", y2: "3" }],
    ["line", { x1: "12", y1: "21", x2: "12", y2: "12" }],
    ["line", { x1: "12", y1: "8", x2: "12", y2: "3" }],
    ["line", { x1: "20", y1: "21", x2: "20", y2: "16" }],
    ["line", { x1: "20", y1: "12", x2: "20", y2: "3" }],
    ["line", { x1: "1", y1: "14", x2: "7", y2: "14" }],
    ["line", { x1: "9", y1: "8", x2: "15", y2: "8" }],
    ["line", { x1: "17", y1: "16", x2: "23", y2: "16" }],
  ],
  calendar: [
    ["rect", { x: "3", y: "4", width: "18", height: "18", rx: "2" }],
    ["line", { x1: "16", y1: "2", x2: "16", y2: "6" }],
    ["line", { x1: "8", y1: "2", x2: "8", y2: "6" }],
    ["line", { x1: "3", y1: "10", x2: "21", y2: "10" }],
  ],
  mapPin: [
    ["path", { d: "M20 10c0 5.5-8 12-8 12S4 15.5 4 10a8 8 0 1 1 16 0Z" }],
    ["circle", { cx: "12", cy: "10", r: "3" }],
  ],
  plus: [
    ["line", { x1: "12", y1: "5", x2: "12", y2: "19" }],
    ["line", { x1: "5", y1: "12", x2: "19", y2: "12" }],
  ],
  user: [
    ["circle", { cx: "12", cy: "8", r: "4" }],
    ["path", { d: "M5 20a7 7 0 0 1 14 0" }],
  ],
  shield: [
    ["path", { d: "M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6l7-3Z" }],
  ],
  compass: [
    ["circle", { cx: "12", cy: "12", r: "9" }],
    ["polygon", { points: "15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" }],
  ],
  edit: [
    ["path", { d: "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z" }],
  ],
  trash: [
    ["polyline", { points: "3,6 5,6 21,6" }],
    ["path", { d: "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" }],
    ["path", { d: "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" }],
  ],
  arrowUp: [
    ["line", { x1: "12", y1: "19", x2: "12", y2: "5" }],
    ["polyline", { points: "6,11 12,5 18,11" }],
  ],
  arrowDown: [
    ["line", { x1: "12", y1: "5", x2: "12", y2: "19" }],
    ["polyline", { points: "6,13 12,19 18,13" }],
  ],
  search: [
    ["circle", { cx: "11", cy: "11", r: "7" }],
    ["line", { x1: "20", y1: "20", x2: "16.2", y2: "16.2" }],
  ],
  check: [
    ["polyline", { points: "4,12 9,17 20,6" }],
  ],
  refresh: [
    ["path", { d: "M21 12a9 9 0 1 1-2.6-6.4" }],
    ["polyline", { points: "21,3 21,9 15,9" }],
  ],
  download: [
    ["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }],
    ["polyline", { points: "7,10 12,15 17,10" }],
    ["line", { x1: "12", y1: "15", x2: "12", y2: "3" }],
  ],
  coffee: [
    ["path", { d: "M17 8h1a3 3 0 0 1 0 6h-1" }],
    ["path", { d: "M3 8h14v7a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8Z" }],
    ["line", { x1: "6", y1: "3", x2: "6", y2: "5" }],
    ["line", { x1: "10", y1: "3", x2: "10", y2: "5" }],
  ],
  lifeBuoy: [
    ["circle", { cx: "12", cy: "12", r: "9" }],
    ["circle", { cx: "12", cy: "12", r: "4" }],
    ["line", { x1: "5.6", y1: "5.6", x2: "9.2", y2: "9.2" }],
    ["line", { x1: "14.8", y1: "14.8", x2: "18.4", y2: "18.4" }],
    ["line", { x1: "18.4", y1: "5.6", x2: "14.8", y2: "9.2" }],
    ["line", { x1: "9.2", y1: "14.8", x2: "5.6", y2: "18.4" }],
  ],
  chevronLeft: [
    ["polyline", { points: "15,18 9,12 15,6" }],
  ],
  chevronDown: [
    ["polyline", { points: "6,9 12,15 18,9" }],
  ],
  externalLink: [
    ["path", { d: "M14 3h7v7" }],
    ["line", { x1: "10", y1: "14", x2: "21", y2: "3" }],
    ["path", { d: "M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" }],
  ],
  logOut: [
    ["path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" }],
    ["polyline", { points: "16,17 21,12 16,7" }],
    ["line", { x1: "21", y1: "12", x2: "9", y2: "12" }],
  ],
};

export function icon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.style.flexShrink = "0";

  const shapes = ICON_PATHS[name] || ICON_PATHS.compass;
  for (const [shapeTag, attrs] of shapes) {
    const child = document.createElementNS(SVG_NS, shapeTag);
    for (const [k, v] of Object.entries(attrs)) {
      child.setAttribute(k, v);
    }
    svg.appendChild(child);
  }
  return svg;
}

const VND_FORMATTER = new Intl.NumberFormat("vi-VN");
const VI_DATE_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

export function formatVnd(amount) {
  if (amount === null || amount === undefined || amount === "") {
    return null;
  }
  const num = Number(amount);
  if (!Number.isFinite(num)) return null;
  if (num === 0) return "0\u00A0đ";
  return `${VND_FORMATTER.format(Math.round(num))}\u00A0đ`;
}

export function formatDateVi(isoDate) {
  if (!isoDate || typeof isoDate !== "string") return "";
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return isoDate;
  return VI_DATE_FORMATTER.format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])));
}

export function setButtonBusy(btnEl, busyText) {
  if (!btnEl) return () => {};
  const labelSpan = btnEl.querySelector("span") || btnEl;
  const origText = labelSpan.textContent;
  btnEl.disabled = true;
  btnEl.setAttribute("aria-busy", "true");
  if (busyText) {
    labelSpan.textContent = busyText;
  }
  return () => {
    btnEl.disabled = false;
    btnEl.removeAttribute("aria-busy");
    labelSpan.textContent = origText;
  };
}

export function wireRadioGroupKeys(groupEl) {
  if (!groupEl) return groupEl;
  const syncRovingTabIndex = () => {
    const radios = Array.from(groupEl.querySelectorAll("[role='radio']"));
    let hasChecked = false;
    for (const r of radios) {
      const checked = r.getAttribute("aria-checked") === "true";
      if (checked) hasChecked = true;
      r.tabIndex = checked ? 0 : -1;
    }
    if (!hasChecked && radios.length > 0) {
      radios[0].tabIndex = 0;
    }
  };
  syncRovingTabIndex();

  groupEl.addEventListener("click", () => {
    requestAnimationFrame(syncRovingTabIndex);
  });

  groupEl.addEventListener("keydown", (e) => {
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(e.key)) {
      return;
    }
    const radios = Array.from(groupEl.querySelectorAll("[role='radio']:not(:disabled)"));
    if (radios.length === 0) return;
    e.preventDefault();
    const curIdx = Math.max(
      0,
      radios.findIndex((r) => r === document.activeElement || r.getAttribute("aria-checked") === "true")
    );
    let nextIdx = curIdx;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (curIdx + 1) % radios.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (curIdx - 1 + radios.length) % radios.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = radios.length - 1;
    }
    const target = radios[nextIdx];
    target.click();
    syncRovingTabIndex();
    target.focus();
  });
  return groupEl;
}

export function addDaysIso(isoDate, offsetDays) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function computeTripTiming(startDateStr, daysCount) {
  if (!startDateStr) return { state: "unknown", label: "" };
  const nowVnStr = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date());

  const [ty, tm, td] = nowVnStr.split("-").map(Number);
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const diffDays = Math.round((startUtc - todayUtc) / 86400000);
  const span = Math.max(1, Number(daysCount) || 1);

  if (diffDays > 0) {
    return { state: "upcoming", diffDays, label: `Còn ${diffDays} ngày` };
  }
  if (diffDays <= 0 && diffDays > -span) {
    return { state: "ongoing", diffDays: 0, label: "Đang diễn ra" };
  }
  return { state: "past", diffDays, label: "Đã đi" };
}

export const CATEGORY_LABELS = {
  an_uong: "Ăn uống & Cà phê",
  tham_quan: "Tham quan",
  luu_tru: "Lưu trú",
  khac: "Khác",
};

export const SOURCE_LABELS = {
  family: "Gia đình",
  web_search: "Tìm từ web",
  manual: "Tự thêm",
};

export const TRANSPORT_LABELS = {
  own_car: "Xe riêng",
  plane: "Máy bay",
  coach: "Xe khách",
  train: "Tàu hỏa",
};

export const PACE_LABELS = {
  relaxed: "Thư thả",
  moderate: "Vừa phải",
  full: "Đi nhiều",
};
