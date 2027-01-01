// Main FamilyTrip AI Frontend Entry Point — Auth, Navigation Shell, Bottom Sheet & 5-Second Undo

import { apiGet, apiPost, onUnauthorized } from "./api.js";
import { clearNode, el, icon } from "./dom.js";
import { renderAccountScreen, renderAdminScreen } from "./screen_account.js";
import { renderCreateTripScreen } from "./screen_create.js";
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

const appState = {
  user: null,
  provinces: [],
  route: "trips", // "trips" | "trip-detail" | "library" | "create" | "account" | "admin"
  activeTripId: null,
};

let undoTimerId = null;

function hideUndoBar() {
  if (undoTimerId) {
    clearInterval(undoTimerId);
    undoTimerId = null;
  }
  undoBar.classList.add("hidden");
  clearNode(undoBar);
}

function showUndo(messageText, onUndoAsync) {
  hideUndoBar();
  let remaining = 5;
  const msgSpan = el("span", { text: `${messageText} (${remaining}s)` });
  const undoBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-sm ft-btn-primary",
      onClick: async () => {
        undoBtn.disabled = true;
        clearInterval(undoTimerId);
        undoTimerId = null;
        try {
          await onUndoAsync();
        } catch (err) {
          toastError(err.message || "Không thể hoàn tác.");
        } finally {
          hideUndoBar();
        }
      },
    },
    icon("refresh", 13),
    el("span", { text: "Hoàn tác" })
  );

  undoBar.appendChild(msgSpan);
  undoBar.appendChild(undoBtn);
  undoBar.classList.remove("hidden");

  undoTimerId = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      hideUndoBar();
    } else {
      msgSpan.textContent = `${messageText} (${remaining}s)`;
    }
  }, 1000);
}

function toastError(message) {
  hideUndoBar();
  undoBar.appendChild(el("span", { text: message || "Đã xảy ra lỗi." }));
  undoBar.appendChild(
    el(
      "button",
      { type: "button", className: "ft-btn ft-btn-sm", onClick: hideUndoBar },
      el("span", { text: "Đóng" })
    )
  );
  undoBar.classList.remove("hidden");
  undoTimerId = setTimeout(hideUndoBar, 5000);
}

function openSheet(titleText, contentNode) {
  clearNode(sheetDialog);
  sheetDialog.appendChild(
    el(
      "div",
      { className: "ft-panel-header sticky top-0 bg-[var(--color-surface)] z-10" },
      el("h2", { id: "edit-sheet-title", className: "ft-h2", text: titleText }),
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
}

function closeSheet() {
  if (sheetDialog.open) {
    sheetDialog.close();
  }
  clearNode(sheetDialog);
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
  navigate(route) {
    appState.route = route;
    appState.activeTripId = null;
    renderNavigation();
    renderActiveRoute();
    window.scrollTo({ top: 0, behavior: "instant" });
  },
  openTrip(tripId) {
    appState.route = "trip-detail";
    appState.activeTripId = tripId;
    renderNavigation();
    renderActiveRoute();
    window.scrollTo({ top: 0, behavior: "instant" });
  },
  onLoggedOut() {
    appState.user = null;
    closeSheet();
    hideUndoBar();
    showLoginScreen();
  },
  openSheet,
  closeSheet,
  showUndo,
  toastError,
};

function navItemsForUser(user) {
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

function renderNavigation() {
  clearNode(sidebarEl);
  clearNode(bottomNavEl);
  if (!appState.user) return;

  const currentNavKey = appState.route === "trip-detail" ? "trips" : appState.route;
  const items = navItemsForUser(appState.user);

  // Desktop Sidebar (>= 900px)
  const navGroup = el(
    "div",
    { className: "space-y-1" },
    el(
      "div",
      { className: "px-2.5 pb-3 mb-2 border-b border-[var(--color-border-subtle)]" },
      el("div", { className: "font-medium text-base tracking-tight", text: "FamilyTrip AI" }),
      el("div", { className: "ft-muted", text: "Sổ tay lịch trình" })
    ),
    items.map(([key, ic, label]) =>
      el(
        "button",
        {
          type: "button",
          className: "ft-side-btn",
          "aria-current": currentNavKey === key ? "page" : null,
          onClick: () => ctx.navigate(key),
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
    { className: "pt-3 border-t border-[var(--color-border-subtle)] px-2 text-xs text-[var(--color-ink-muted)]" },
    el("div", {
      className: "text-[var(--color-ink-primary)]",
      text: hasSeparateDisplay ? appState.user.display_name : `@${appState.user.username}`,
    }),
    hasSeparateDisplay ? el("div", { text: `@${appState.user.username}` }) : null
  );

  sidebarEl.appendChild(navGroup);
  sidebarEl.appendChild(userFooter);

  // Mobile Fixed Bottom Navigation (< 900px)
  for (const [key, ic, label] of items) {
    bottomNavEl.appendChild(
      el(
        "button",
        {
          type: "button",
          className: "ft-bottom-btn",
          "aria-current": currentNavKey === key ? "page" : null,
          onClick: () => ctx.navigate(key),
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
    renderTripDetail(mainEl, appState.activeTripId, ctx);
  } else if (appState.route === "library") {
    renderLibraryScreen(mainEl, ctx);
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
      role: "tab",
      className: "ft-chip flex-1 justify-center",
      onClick: () => applyMode("login"),
    },
    el("span", { text: "Đăng nhập" })
  );
  const tabRegister = el(
    "button",
    {
      type: "button",
      role: "tab",
      className: "ft-chip flex-1 justify-center",
      onClick: () => applyMode("register"),
    },
    el("span", { text: "Đăng ký" })
  );

  function applyMode(nextMode) {
    mode = nextMode;
    errBox.classList.add("hidden");
    const isReg = mode === "register";
    tabLogin.classList.toggle("is-active", !isReg);
    tabLogin.setAttribute("aria-selected", !isReg ? "true" : "false");
    tabRegister.classList.toggle("is-active", isReg);
    tabRegister.setAttribute("aria-selected", isReg ? "true" : "false");

    userInput.placeholder = isReg ? "3–32 ký tự (chữ thường, số, _, ., -)…" : "Tên đăng nhập…";
    pwInput.placeholder = isReg ? "Tối thiểu 8 ký tự…" : "Mật khẩu…";
    pwInput.setAttribute("autocomplete", isReg ? "new-password" : "current-password");
    if (isReg) {
      pwInput.setAttribute("minlength", "8");
      pwHint.textContent = "Chỉ cần tên đăng nhập và mật khẩu (>= 8 ký tự) để tạo tài khoản ngay.";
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
    { className: "ft-panel w-full max-w-sm p-5 space-y-4" },
    el(
      "div",
      null,
      el("h1", { className: "ft-h1", text: "FamilyTrip AI" }),
      el("p", {
        className: "ft-muted m-0 mt-1",
        text: "Đăng nhập hoặc đăng ký nhanh sổ tay lịch trình và kho địa điểm",
      })
    ),
    el(
      "div",
      { className: "ft-tabs-bar", role: "tablist", "aria-label": "Chọn đăng nhập hoặc đăng ký" },
      tabLogin,
      tabRegister
    ),
    el(
      "form",
      {
        className: "space-y-3",
        onSubmit: async (e) => {
          e.preventDefault();
          errBox.classList.add("hidden");
          submitBtn.disabled = true;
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
              err.message || (mode === "register" ? "Đăng ký không thành công." : "Đăng nhập không thành công.");
            errBox.classList.remove("hidden");
          } finally {
            submitBtn.disabled = false;
          }
        },
      },
      errBox,
      el("div", null, el("label", { className: "ft-label", for: "login-username", text: "Tên đăng nhập" }), userInput),
      el("div", null, el("label", { className: "ft-label", for: "login-password", text: "Mật khẩu" }), pwInput, pwHint),
      submitBtn
    )
  );

  authRoot.appendChild(card);
}

function enterAuthenticatedShell() {
  bootScreen.classList.add("hidden");
  authRoot.classList.add("hidden");
  appShell.classList.remove("hidden");
  appState.route = "trips";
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
