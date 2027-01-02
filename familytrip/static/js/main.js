// Main FamilyTrip AI Frontend Entry Point - Auth, Hash Routing, Navigation Shell, Dialog Focus & 8s Undo

import { apiGet, apiPost, onUnauthorized } from "./api.js";
import { clearNode, el, icon, setButtonBusy } from "./dom.js";
import { renderAccountScreen, renderAdminScreen } from "./screen_account.js";
import { hasUnsavedCreateDraft, renderCreateTripScreen } from "./screen_create.js";
import { renderLibraryScreen } from "./screen_library.js";
import { renderTripDetail, renderTripsHome } from "./screen_trips.js";

const bootScreen = document.getElementById("boot-screen");
const authRoot = document.getElementById("auth-root");
const appShell = document.getElementById("app-shell");
const sidebarEl = document.getElementById("app-sidebar");
const bottomNavEl = document.getElementById("app-bottom-nav");
const mainEl = document.getElementById("app-main");
const sheetDialog = document.getElementById("edit-sheet");
const undoBar = document.getElementById("undo-bar");
const toastBar = document.getElementById("toast-bar");

const VALID_ROUTES = new Set(["trips", "trip-detail", "library", "create", "account", "admin"]);

const appState = {
  user: null,
  provinces: [],
  route: "trips",
  activeTripId: null,
  tripView: { activeDay: 1, mobileSection: "timeline", foodFilter: "all" },
  libraryFilters: { search: "", province: "", category: "", status: "" },
};

window.addEventListener("beforeunload", (e) => {
  if (appState.user && appState.route === "create" && hasUnsavedCreateDraft()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

let suppressHashHandler = false;
let undoTimerId = null;
let undoPaused = false;
let toastTimerId = null;
let sheetReturnFocusEl = null;

// --- URL HASH ROUTING (Back button, F5 reload & shareable in-session URLs) ---

function parseHashRoute() {
  const emptyLib = { search: "", province: "", category: "", status: "" };
  const emptyTripView = { activeDay: 1, mobileSection: "timeline", foodFilter: "all" };
  const raw = (window.location.hash || "").replace(/^#/, "").trim();
  if (!raw) {
    return { route: "trips", tripId: null, tripView: emptyTripView, libraryFilters: emptyLib };
  }
  const [pathPart, queryPart = ""] = raw.split("?");
  const params = new URLSearchParams(queryPart);

  if (pathPart.startsWith("trip/")) {
    const idNum = Number(pathPart.slice(5));
    if (Number.isInteger(idNum) && idNum > 0) {
      const dayNum = Math.max(1, Number(params.get("day")) || 1);
      const sec = params.get("sec");
      const validSec = sec === "food_list" || sec === "backup" ? sec : "timeline";
      const food = params.get("food");
      const validFood = food === "food" || food === "cafe" || food === "unchecked" ? food : "all";
      return {
        route: "trip-detail",
        tripId: idNum,
        tripView: { activeDay: dayNum, mobileSection: validSec, foodFilter: validFood },
        libraryFilters: emptyLib,
      };
    }
  }

  if (pathPart === "library") {
    return {
      route: "library",
      tripId: null,
      tripView: emptyTripView,
      libraryFilters: {
        search: params.get("q") || "",
        province: params.get("prov") || "",
        category: params.get("cat") || "",
        status: params.get("status") || "",
      },
    };
  }

  if (VALID_ROUTES.has(pathPart) && pathPart !== "trip-detail") {
    return { route: pathPart, tripId: null, tripView: emptyTripView, libraryFilters: emptyLib };
  }
  return { route: "trips", tripId: null, tripView: emptyTripView, libraryFilters: emptyLib };
}

function buildHashString(route, tripId = null, tripView = null, libraryFilters = null) {
  if (route === "trip-detail" && tripId) {
    const qs = new URLSearchParams();
    if (tripView && tripView.activeDay > 1) qs.set("day", String(tripView.activeDay));
    if (tripView && tripView.mobileSection && tripView.mobileSection !== "timeline") {
      qs.set("sec", tripView.mobileSection);
    }
    if (tripView && tripView.foodFilter && tripView.foodFilter !== "all") {
      qs.set("food", tripView.foodFilter);
    }
    const suffix = qs.toString();
    return `#trip/${tripId}${suffix ? `?${suffix}` : ""}`;
  }
  if (route === "library" && libraryFilters) {
    const qs = new URLSearchParams();
    if (libraryFilters.search) qs.set("q", libraryFilters.search);
    if (libraryFilters.province) qs.set("prov", libraryFilters.province);
    if (libraryFilters.category) qs.set("cat", libraryFilters.category);
    if (libraryFilters.status) qs.set("status", libraryFilters.status);
    const suffix = qs.toString();
    return `#library${suffix ? `?${suffix}` : ""}`;
  }
  return `#${route || "trips"}`;
}

function pushOrReplaceHash(hashStr, replace = false) {
  if (window.location.hash === hashStr) return;
  suppressHashHandler = true;
  if (replace) {
    window.history.replaceState(null, "", hashStr);
  } else {
    window.location.hash = hashStr;
  }
  setTimeout(() => {
    suppressHashHandler = false;
  }, 0);
}

window.addEventListener("hashchange", () => {
  if (suppressHashHandler || !appState.user) return;
  const parsed = parseHashRoute();
  if (parsed.route === "admin" && appState.user.role !== "admin") {
    pushOrReplaceHash("#trips", true);
    appState.route = "trips";
    appState.activeTripId = null;
  } else {
    appState.route = parsed.route;
    appState.activeTripId = parsed.tripId;
    appState.tripView = parsed.tripView;
    appState.libraryFilters = parsed.libraryFilters;
  }
  closeSheet();
  renderNavigation();
  renderActiveRoute();
  window.scrollTo({ top: 0, behavior: "instant" });
});

// --- SEPARATE 8-SECOND PAUSABLE UNDO BAR & TOAST BAR ---

function hideUndoBar() {
  if (undoTimerId) {
    clearInterval(undoTimerId);
    undoTimerId = null;
  }
  undoPaused = false;
  undoBar.classList.add("hidden");
  clearNode(undoBar);
}

function showUndo(messageText, onUndoAsync) {
  hideUndoBar();
  let remaining = 8;
  const msgSpan = el("span", { className: "tabular-nums", text: `${messageText} (${remaining}s)` });
  const undoBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-sm ft-btn-primary shrink-0",
      onClick: async () => {
        undoBtn.disabled = true;
        clearInterval(undoTimerId);
        undoTimerId = null;
        try {
          await onUndoAsync();
        } catch (err) {
          toastError(err.message || "Không thể hoàn tác");
        } finally {
          hideUndoBar();
        }
      },
    },
    icon("refresh", 16),
    el("span", { text: "Hoàn tác" })
  );

  undoBar.appendChild(msgSpan);
  undoBar.appendChild(undoBtn);
  undoBar.classList.remove("hidden");

  undoTimerId = setInterval(() => {
    if (undoPaused) return;
    remaining -= 1;
    if (remaining <= 0) {
      hideUndoBar();
    } else {
      msgSpan.textContent = `${messageText} (${remaining}s)`;
    }
  }, 1000);
}

undoBar.addEventListener("mouseenter", () => {
  undoPaused = true;
});
undoBar.addEventListener("mouseleave", () => {
  undoPaused = false;
});
undoBar.addEventListener("focusin", () => {
  undoPaused = true;
});
undoBar.addEventListener("focusout", () => {
  undoPaused = false;
});

function hideToastBar() {
  if (toastTimerId) {
    clearTimeout(toastTimerId);
    toastTimerId = null;
  }
  if (toastBar) {
    toastBar.classList.add("hidden");
    clearNode(toastBar);
  }
}

function showToast(message, kind = "error") {
  if (!toastBar) return;
  hideToastBar();
  const isError = kind === "error";
  toastBar.setAttribute("role", isError ? "alert" : "status");
  toastBar.setAttribute("aria-live", isError ? "assertive" : "polite");
  toastBar.className = `ft-toast-bar ${kind === "ok" ? "ft-toast-ok" : "ft-toast-error"}`;
  toastBar.appendChild(el("span", { text: message || "Đã cập nhật" }));
  toastBar.appendChild(
    el(
      "button",
      { type: "button", className: "ft-btn ft-btn-sm shrink-0", onClick: hideToastBar },
      el("span", { text: "Đóng" })
    )
  );
  toastBar.classList.remove("hidden");
  toastTimerId = setTimeout(hideToastBar, 4500);
}

function toastError(message) {
  showToast(message || "Đã xảy ra lỗi", "error");
}

function toastOk(message) {
  showToast(message || "Đã thực hiện", "ok");
}

// --- ACCESSIBLE DIALOG / BOTTOM SHEET WITH FOCUS RESTORATION ---

function openSheet(titleText, contentNode, returnFocusTo = null) {
  sheetReturnFocusEl =
    returnFocusTo instanceof HTMLElement
      ? returnFocusTo
      : document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  clearNode(sheetDialog);
  const headingEl = el("h2", { id: "edit-sheet-title", className: "ft-h2", tabIndex: -1, text: titleText });
  sheetDialog.appendChild(
    el(
      "div",
      { className: "ft-panel-header sticky top-0 bg-[var(--color-surface)] z-10" },
      headingEl,
      el(
        "button",
        { type: "button", className: "ft-btn ft-btn-sm", onClick: closeSheet },
        el("span", { text: "Đóng" })
      )
    )
  );
  sheetDialog.appendChild(contentNode);
  if (!sheetDialog.open) {
    sheetDialog.showModal();
  }

  requestAnimationFrame(() => {
    const isDesktopPointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
    if (isDesktopPointer) {
      const firstField = contentNode.querySelector(
        "input:not([type='hidden']):not(:disabled), select:not(:disabled), textarea:not(:disabled)"
      );
      if (firstField instanceof HTMLElement) {
        firstField.focus();
        return;
      }
    }
    headingEl.focus();
  });
}

function closeSheet() {
  if (sheetDialog.open) {
    sheetDialog.close();
  }
  clearNode(sheetDialog);
  if (sheetReturnFocusEl && document.body.contains(sheetReturnFocusEl)) {
    const target = sheetReturnFocusEl;
    sheetReturnFocusEl = null;
    requestAnimationFrame(() => target.focus());
  } else {
    sheetReturnFocusEl = null;
  }
}

sheetDialog.addEventListener("click", (e) => {
  if (e.target === sheetDialog) {
    closeSheet();
  }
});

const ctx = {
  get user() {
    return appState.user;
  },
  get provinces() {
    return appState.provinces;
  },
  set provinces(val) {
    appState.provinces = val;
  },
  navigate(route, { replaceHash = false } = {}) {
    const targetRoute = route === "admin" && (!appState.user || appState.user.role !== "admin") ? "trips" : route;
    appState.route = targetRoute;
    appState.activeTripId = null;
    appState.tripView = { activeDay: 1, mobileSection: "timeline", foodFilter: "all" };
    appState.libraryFilters = { search: "", province: "", category: "", status: "" };
    pushOrReplaceHash(buildHashString(targetRoute), replaceHash);
    renderNavigation();
    renderActiveRoute();
    window.scrollTo({ top: 0, behavior: "instant" });
  },
  openTrip(tripId, viewPatch = {}) {
    appState.route = "trip-detail";
    appState.activeTripId = tripId;
    appState.tripView = {
      activeDay: viewPatch.activeDay || 1,
      mobileSection: viewPatch.mobileSection || "timeline",
      foodFilter: viewPatch.foodFilter || "all",
    };
    pushOrReplaceHash(buildHashString("trip-detail", tripId, appState.tripView));
    renderNavigation();
    renderActiveRoute();
    window.scrollTo({ top: 0, behavior: "instant" });
  },
  syncTripViewParams(viewPatch = {}) {
    if (appState.route !== "trip-detail" || !appState.activeTripId) return;
    appState.tripView = { ...appState.tripView, ...viewPatch };
    pushOrReplaceHash(buildHashString("trip-detail", appState.activeTripId, appState.tripView), true);
  },
  syncLibraryFilters(filterPatch = {}) {
    if (appState.route !== "library") return;
    appState.libraryFilters = { ...appState.libraryFilters, ...filterPatch };
    pushOrReplaceHash(buildHashString("library", null, null, appState.libraryFilters), true);
  },
  onLoggedOut() {
    appState.user = null;
    closeSheet();
    hideUndoBar();
    hideToastBar();
    pushOrReplaceHash("#trips", true);
    showLoginScreen();
  },
  openSheet,
  closeSheet,
  showUndo,
  toastError,
  toastOk,
};

function sidebarItemsForUser(user) {
  const items = [
    ["trips", "calendar", "Chuyến đi"],
    ["library", "mapPin", "Kho địa điểm"],
    ["create", "plus", "Tạo mới"],
    ["account", "user", "Tài khoản"],
  ];
  if (user && user.role === "admin") {
    items.push(["admin", "shield", "Quản trị"]);
  }
  return items;
}

// Mobile bottom nav stays strictly at 4 core tabs so labels never wrap on narrow viewports;
// Admin reaches "Quản trị" from inside "Tài khoản" on mobile.
const MOBILE_NAV_ITEMS = [
  ["trips", "calendar", "Chuyến đi"],
  ["library", "mapPin", "Kho địa điểm"],
  ["create", "plus", "Tạo mới"],
  ["account", "user", "Tài khoản"],
];

function renderNavigation() {
  clearNode(sidebarEl);
  clearNode(bottomNavEl);
  if (!appState.user) return;

  const currentDesktopKey = appState.route === "trip-detail" ? "trips" : appState.route;
  const currentMobileKey =
    appState.route === "trip-detail"
      ? "trips"
      : appState.route === "admin"
      ? "account"
      : appState.route;

  // Desktop Sidebar (>= 900px) - uses real <a href="#..."> links for Cmd/Ctrl+Click & middle-click
  const navGroup = el(
    "div",
    { className: "space-y-1" },
    el(
      "div",
      { className: "px-3 pb-4 mb-3 border-b border-[var(--color-border-subtle)]" },
      el("div", { className: "font-medium text-base tracking-tight", translate: "no", text: "FamilyTrip AI" }),
      el("div", { className: "ft-muted", text: "Sổ tay lịch trình" })
    ),
    sidebarItemsForUser(appState.user).map(([key, ic, label]) =>
      el(
        "a",
        {
          href: `#${key}`,
          className: "ft-side-btn",
          "aria-current": currentDesktopKey === key ? "page" : null,
        },
        icon(ic, 16),
        el("span", { text: label })
      )
    )
  );

  const hasSeparateDisplay =
    appState.user.display_name &&
    appState.user.display_name.toLowerCase() !== appState.user.username.toLowerCase();
  const userFooter = el(
    "div",
    { className: "pt-3 border-t border-[var(--color-border-subtle)] px-3 text-xs text-[var(--color-ink-muted)]" },
    el("div", {
      className: "text-[var(--color-ink-primary)]",
      translate: hasSeparateDisplay ? null : "no",
      text: hasSeparateDisplay ? appState.user.display_name : `@${appState.user.username}`,
    }),
    hasSeparateDisplay ? el("div", { translate: "no", text: `@${appState.user.username}` }) : null
  );

  sidebarEl.appendChild(navGroup);
  sidebarEl.appendChild(userFooter);

  // Mobile Fixed 4-Tab Bottom Navigation (< 900px) - real <a href="#..."> links
  for (const [key, ic, label] of MOBILE_NAV_ITEMS) {
    bottomNavEl.appendChild(
      el(
        "a",
        {
          href: `#${key}`,
          className: "ft-bottom-btn",
          "aria-current": currentMobileKey === key ? "page" : null,
        },
        icon(ic, 18),
        el("span", { text: label })
      )
    );
  }
}

function renderActiveRoute() {
  if (!appState.user) return;
  if (appState.route === "trip-detail" && appState.activeTripId) {
    renderTripDetail(mainEl, appState.activeTripId, ctx, appState.tripView);
  } else if (appState.route === "library") {
    renderLibraryScreen(mainEl, ctx, appState.libraryFilters);
  } else if (appState.route === "create") {
    renderCreateTripScreen(mainEl, ctx);
  } else if (appState.route === "account") {
    renderAccountScreen(mainEl, ctx);
  } else if (appState.route === "admin" && appState.user.role === "admin") {
    renderAdminScreen(mainEl, ctx);
  } else {
    renderTripsHome(mainEl, ctx);
  }
}

function buildLoginProductPreview() {
  const sampleRow = (isSlot, timeText, titleText, metaText) =>
    el(
      "div",
      { className: `${isSlot ? "ft-row-slot" : "ft-row"} flex items-start gap-3` },
      el("div", { className: "ft-rail" }, el("span", { className: isSlot ? "ft-rail-dot-slot" : "ft-rail-dot" })),
      el(
        "div",
        { className: "min-w-0 flex-1 space-y-0.5" },
        el(
          "div",
          { className: "flex items-baseline justify-between gap-2 flex-wrap" },
          el(
            "div",
            { className: "flex items-baseline gap-2" },
            el("span", { className: "text-xs tabular-nums text-[var(--color-accent)]", text: timeText }),
            el("span", { className: "font-medium", text: titleText })
          ),
          isSlot ? el("span", { className: "ft-badge", text: "Khung giờ mở" }) : null
        ),
        el("p", { className: "ft-muted m-0", text: metaText })
      )
    );

  return el(
    "aside",
    { className: "ft-auth-preview space-y-4", "aria-label": "Minh họa cấu trúc sổ tay 3 bảng" },
    el(
      "div",
      { className: "space-y-1" },
      el("h2", { className: "ft-h1", text: "Sổ tay lịch trình tách riêng quán ăn và điểm dự phòng" }),
      el("p", {
        className: "ft-muted m-0",
        text: "Giữ khung giờ tham quan rõ ràng, tách danh sách ăn uống/cà phê để chọn linh hoạt theo hứng và xoay nhanh sang điểm dự phòng khi gặp mưa.",
      })
    ),
    el(
      "div",
      { className: "ft-panel" },
      el(
        "div",
        { className: "ft-panel-header" },
        el("span", { className: "ft-h3", text: "Đà Lạt 3N2Đ · Ngày 1" }),
        el("span", { className: "ft-muted tabular-nums", text: "Chi phí khung lịch: 1.760.000\u00A0đ" })
      ),
      sampleRow(false, "09:00 - 11:00", "Vườn hoa thành phố Đà Lạt", "2 Trần Nhân Tông · 500.000\u00A0đ · Kho gia đình"),
      sampleRow(true, "11:30 - 13:00", "Khung giờ ăn trưa", "Chọn linh hoạt 1 quán từ bảng Ăn uống & Cà phê"),
      sampleRow(false, "16:30 - 18:00", "Ga Đà Lạt cổ", "1 Quang Trung · 250.000\u00A0đ · Kho gia đình")
    ),
    el(
      "div",
      { className: "grid grid-cols-2 gap-3" },
      el(
        "div",
        { className: "ft-panel p-3 space-y-1" },
        el("div", { className: "text-xs text-[var(--color-accent)]", text: "Ăn uống & Cà phê (4 quán)" }),
        el("div", { className: "text-sm line-through text-[var(--color-ink-muted)]", text: "Bánh căn Nhà Chung" }),
        el("div", { className: "text-sm", text: "Nhà hàng chay Hoa Sen" }),
        el("div", { className: "text-sm", text: "Tiệm cà phê Túi Mơ To" })
      ),
      el(
        "div",
        { className: "ft-panel p-3 space-y-1" },
        el("div", { className: "text-xs text-[var(--color-ink-muted)]", text: "Địa điểm dự phòng (2 điểm)" }),
        el("div", { className: "text-sm", text: "Bảo tàng Lâm Đồng" }),
        el("div", { className: "ft-muted", text: "Trong nhà · Thay thế khi mưa" })
      )
    )
  );
}

function showLoginScreen(initialMode = "login") {
  bootScreen.classList.add("hidden");
  appShell.classList.add("hidden");
  authRoot.classList.remove("hidden");
  clearNode(authRoot);

  let mode = initialMode === "register" ? "register" : "login";

  const userInput = el("input", {
    type: "text",
    id: "login-username",
    name: "username",
    className: "ft-input",
    required: true,
    autocomplete: "username",
    spellcheck: "false",
    autocapitalize: "off",
  });
  const pwInput = el("input", {
    type: "password",
    id: "login-password",
    name: "password",
    className: "ft-input",
    required: true,
  });
  const pwHint = el("p", { className: "ft-muted m-0 mt-1 hidden" });
  const errBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const submitLabel = el("span", { text: "Đăng nhập" });
  const submitBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    submitLabel
  );

  const tabLogin = el(
    "button",
    {
      type: "button",
      id: "tab-auth-login",
      role: "tab",
      "aria-controls": "panel-auth-form",
      className: "ft-seg-btn",
      onClick: () => applyMode("login"),
    },
    el("span", { text: "Đăng nhập" })
  );
  const tabRegister = el(
    "button",
    {
      type: "button",
      id: "tab-auth-register",
      role: "tab",
      "aria-controls": "panel-auth-form",
      className: "ft-seg-btn",
      onClick: () => applyMode("register"),
    },
    el("span", { text: "Đăng ký" })
  );

  const tabBar = el(
    "div",
    {
      className: "ft-seg-bar",
      role: "tablist",
      "aria-label": "Chọn đăng nhập hoặc đăng ký",
      onKeydown: (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const next = mode === "login" ? "register" : "login";
          applyMode(next);
          (next === "login" ? tabLogin : tabRegister).focus();
        }
      },
    },
    tabLogin,
    tabRegister
  );

  const authForm = el(
    "form",
    {
      id: "panel-auth-form",
      role: "tabpanel",
      className: "space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        errBox.classList.add("hidden");
        const restoreBtn = setButtonBusy(
          submitBtn,
          mode === "register" ? "Đang tạo tài khoản…" : "Đang đăng nhập…"
        );
        const endpoint = mode === "register" ? "/api/auth/register" : "/api/auth/login";
        try {
          const res = await apiPost(
            endpoint,
            {
              username: userInput.value.trim(),
              password: pwInput.value,
            },
            { skipAuthRedirect: true }
          );
          appState.user = res.user;
          enterAuthenticatedShell();
        } catch (err) {
          errBox.textContent =
            err.message || (mode === "register" ? "Đăng ký không thành công" : "Đăng nhập không thành công");
          errBox.classList.remove("hidden");
          (userInput.value.trim() ? pwInput : userInput).focus();
        } finally {
          restoreBtn();
        }
      },
    },
    errBox,
    el("div", null, el("label", { className: "ft-label", for: "login-username", text: "Tên đăng nhập" }), userInput),
    el("div", null, el("label", { className: "ft-label", for: "login-password", text: "Mật khẩu" }), pwInput, pwHint),
    submitBtn
  );

  function applyMode(nextMode) {
    mode = nextMode;
    errBox.classList.add("hidden");
    const isReg = mode === "register";
    tabLogin.classList.toggle("is-active", !isReg);
    tabLogin.setAttribute("aria-selected", !isReg ? "true" : "false");
    tabLogin.tabIndex = !isReg ? 0 : -1;
    tabRegister.classList.toggle("is-active", isReg);
    tabRegister.setAttribute("aria-selected", isReg ? "true" : "false");
    tabRegister.tabIndex = isReg ? 0 : -1;
    authForm.setAttribute("aria-labelledby", isReg ? "tab-auth-register" : "tab-auth-login");

    userInput.placeholder = isReg ? "3-32 ký tự (a-z, 0-9, _, ., -)…" : "Tên đăng nhập…";
    pwInput.placeholder = isReg ? "Tối thiểu 8 ký tự…" : "Mật khẩu…";
    pwInput.setAttribute("autocomplete", isReg ? "new-password" : "current-password");
    if (isReg) {
      pwInput.setAttribute("minlength", "8");
      pwHint.textContent = "Chỉ cần tên đăng nhập và mật khẩu từ 8 ký tự để vào ngay";
      pwHint.classList.remove("hidden");
      submitLabel.textContent = "Đăng ký & Vào ngay";
    } else {
      pwInput.removeAttribute("minlength");
      pwHint.classList.add("hidden");
      submitLabel.textContent = "Đăng nhập";
    }
  }

  applyMode(mode);

  const card = el(
    "section",
    { className: "ft-panel w-full p-5 space-y-4" },
    el(
      "div",
      null,
      el("h1", { className: "ft-page-title", translate: "no", text: "FamilyTrip AI" }),
      el("p", {
        className: "ft-muted m-0 mt-1",
        text: "Sổ tay lịch trình và kho địa điểm du lịch gia đình",
      })
    ),
    tabBar,
    authForm
  );

  authRoot.appendChild(el("div", { className: "ft-auth-grid" }, card, buildLoginProductPreview()));
}

function enterAuthenticatedShell() {
  bootScreen.classList.add("hidden");
  authRoot.classList.add("hidden");
  appShell.classList.remove("hidden");

  const parsed = parseHashRoute();
  if (parsed.route === "admin" && appState.user.role !== "admin") {
    appState.route = "trips";
    appState.activeTripId = null;
    pushOrReplaceHash("#trips", true);
  } else {
    appState.route = parsed.route;
    appState.activeTripId = parsed.tripId;
    appState.tripView = parsed.tripView;
    appState.libraryFilters = parsed.libraryFilters;
    pushOrReplaceHash(
      buildHashString(appState.route, appState.activeTripId, appState.tripView, appState.libraryFilters),
      true
    );
  }

  renderNavigation();
  renderActiveRoute();
}

onUnauthorized(() => {
  appState.user = null;
  closeSheet();
  showLoginScreen();
});

async function bootstrap() {
  try {
    const res = await apiGet("/api/auth/me", { skipAuthRedirect: true });
    if (res && res.authenticated && res.user) {
      appState.user = res.user;
      enterAuthenticatedShell();
      return;
    }
  } catch {
    // Not logged in yet
  }
  showLoginScreen();
}

bootstrap();
