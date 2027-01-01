// Screens: Home (Chuyến đi) & Trip Detail (Lịch trình khung giờ · Ăn uống & Cà phê · Địa điểm dự phòng)
// Strict UI invariant: zero en-dash or em-dash anywhere; instant in-memory UI updates; Time Rail signature; "Sao chép" clipboard export.

import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import {
  CATEGORY_LABELS,
  PACE_LABELS,
  SOURCE_LABELS,
  TRANSPORT_LABELS,
  addDaysIso,
  clearNode,
  computeTripTiming,
  el,
  formatDateVi,
  formatVnd,
  icon,
  safeHttpUrl,
} from "./dom.js";

function renderTripHeaderStatusAndDiet(trip, { omitTiming = false } = {}) {
  const badges = [];
  const timing = computeTripTiming(trip.start_date, trip.days);

  if (trip.status === "generating") {
    badges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Đang tạo bằng AI" }));
  } else if (trip.status === "failed") {
    badges.push(el("span", { className: "ft-badge ft-badge-error", text: "Tạm dừng · Cần thử lại" }));
  } else if (!omitTiming) {
    if (timing.state === "upcoming" || timing.state === "ongoing") {
      badges.push(el("span", { className: "ft-badge ft-badge-ok", text: timing.label }));
    } else if (timing.label) {
      badges.push(el("span", { className: "ft-badge", text: timing.label }));
    }
  }

  if (trip.preferences && trip.preferences.allergies) {
    badges.push(
      el("span", {
        className: "ft-badge ft-badge-error",
        text: `Dị ứng: ${trip.preferences.allergies}`,
      })
    );
  }
  if (trip.preferences && trip.preferences.vegetarian) {
    badges.push(el("span", { className: "ft-badge ft-badge-ok", text: "Ăn chay" }));
  }

  return badges.length > 0 ? el("div", { className: "flex flex-wrap gap-1.5" }, badges) : null;
}

function formatGroupSummaryText(trip) {
  const parts = [`${trip.adults} người lớn`];
  if (trip.children > 0) parts.push(`${trip.children} trẻ em`);
  if (trip.elderly > 0) parts.push(`${trip.elderly} người lớn tuổi`);
  return parts.join(" · ");
}

function summarizeTripCounts(t) {
  const totalCount = (t.items_count || 0) + (t.food_count || 0) + (t.backup_count || 0);
  if (totalCount === 0) return "Chưa có lịch trình";
  const parts = [`${t.items_count || 0} mục lịch`];
  if (t.food_count) parts.push(`${t.food_count} quán`);
  if (t.backup_count) parts.push(`${t.backup_count} dự phòng`);
  return parts.join(" · ");
}

// --- HOME SCREEN ---

export async function renderTripsHome(container, ctx) {
  clearNode(container);
  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el(
        "div",
        { className: "flex items-center justify-between gap-2 mb-3" },
        el("h1", { className: "ft-page-title", text: "Chuyến đi gia đình" }),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-primary",
            onClick: () => ctx.navigate("create"),
          },
          icon("plus", 16),
          el("span", { text: "Tạo chuyến mới" })
        )
      ),
      el("div", { className: "ft-skeleton" }),
      el("div", { className: "ft-skeleton" })
    )
  );

  let trips = [];
  try {
    const res = await apiGet("/api/trips");
    trips = res.trips || [];
  } catch (err) {
    clearNode(container);
    container.appendChild(
      el(
        "div",
        { className: "ft-alert ft-alert-error space-y-2", role: "alert" },
        el("p", { className: "m-0", text: err.message || "Không thể tải danh sách chuyến đi" }),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn",
            onClick: () => renderTripsHome(container, ctx),
          },
          icon("refresh", 16),
          el("span", { text: "Thử lại" })
        )
      )
    );
    return;
  }

  clearNode(container);

  container.appendChild(
    el(
      "div",
      { className: "flex items-center justify-between gap-3 mb-5 flex-wrap" },
      el(
        "div",
        null,
        el("h1", { className: "ft-page-title", text: "Chuyến đi gia đình" }),
        el("p", {
          className: "ft-muted m-0 mt-1",
          text: "Sổ tay lịch trình khung giờ, quán ăn/cà phê và điểm dự phòng",
        })
      ),
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-primary",
          onClick: () => ctx.navigate("create"),
        },
        icon("plus", 16),
        el("span", { text: "Tạo chuyến mới" })
      )
    )
  );

  if (trips.length === 0) {
    container.appendChild(
      el(
        "section",
        { className: "ft-panel p-6 text-center space-y-3" },
        el("h2", { className: "ft-h2", text: "Chưa có chuyến đi nào" }),
        el("p", {
          className: "ft-muted m-0 max-w-md mx-auto",
          text: "Bạn có thể lưu trước quán ăn, cà phê hoặc điểm tham quan vào Kho địa điểm, hoặc bấm Tạo chuyến mới để dựng lịch trình ngay.",
        }),
        el(
          "div",
          { className: "flex justify-center gap-2 flex-wrap pt-1" },
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-primary",
              onClick: () => ctx.navigate("create"),
            },
            icon("plus", 16),
            el("span", { text: "Tạo chuyến đầu tiên" })
          ),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn",
              onClick: () => ctx.navigate("library"),
            },
            icon("mapPin", 16),
            el("span", { text: "Mở kho địa điểm" })
          )
        )
      )
    );
    return;
  }

  const activeGen = trips.filter((t) => t.status !== "ready");
  const readyTrips = trips.filter((t) => t.status === "ready");

  const upcomingReady = readyTrips
    .map((t) => ({ trip: t, timing: computeTripTiming(t.start_date, t.days) }))
    .filter((x) => x.timing.state === "upcoming" || x.timing.state === "ongoing")
    .sort((a, b) => a.trip.start_date.localeCompare(b.trip.start_date));

  const highlightedTrip = upcomingReady.length > 0 ? upcomingReady[0].trip : null;
  const remainingUpcoming = upcomingReady.slice(1).map((x) => x.trip);
  const pastTrips = readyTrips
    .filter((t) => {
      const st = computeTripTiming(t.start_date, t.days).state;
      return st !== "upcoming" && st !== "ongoing";
    })
    .sort((a, b) => b.start_date.localeCompare(a.start_date));

  const leftCol = el("div", { className: "space-y-4" });
  const rightCol = el("div", { className: "space-y-4" });

  for (const genTrip of activeGen) {
    leftCol.appendChild(
      el(
        "section",
        { className: "ft-panel p-4 space-y-3" },
        el(
          "div",
          { className: "flex items-start justify-between gap-2" },
          el(
            "div",
            null,
            el(
              "button",
              {
                type: "button",
                className: "ft-h2 text-left bg-transparent border-0 p-0 cursor-pointer hover:underline",
                onClick: () => ctx.openTrip(genTrip.id),
              },
              el("span", { text: genTrip.title })
            ),
            el("p", {
              className: "ft-muted m-0 mt-1 tabular-nums",
              text: `${genTrip.area ? `${genTrip.area}, ` : ""}${genTrip.province} · ${formatDateVi(genTrip.start_date)} (${genTrip.days} ngày)`,
            })
          ),
          el("span", {
            className: genTrip.status === "failed" ? "ft-badge ft-badge-error" : "ft-badge ft-badge-warn",
            text: genTrip.status === "failed" ? "Cần thử lại" : "Đang xử lý",
          })
        ),
        genTrip.error_message
          ? el("div", { className: "ft-alert ft-alert-error", text: genTrip.error_message })
          : el("p", { className: "ft-muted m-0", text: genTrip.stage_label_vi || "Đang khởi tạo lịch trình…" }),
        el(
          "div",
          null,
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-subtle w-full sm:w-auto",
              onClick: () => ctx.openTrip(genTrip.id),
            },
            icon("refresh", 16),
            el("span", { text: genTrip.status === "failed" ? "Mở để thử lại bước đang dở" : "Xem tiến độ tạo lịch" })
          )
        )
      )
    );
  }

  if (highlightedTrip) {
    const timing = computeTripTiming(highlightedTrip.start_date, highlightedTrip.days);
    const destText = `${highlightedTrip.area ? `${highlightedTrip.area}, ` : ""}${highlightedTrip.province}`;
    const costText = formatVnd(highlightedTrip.computed_total_cost) || "0\u00A0đ";
    const budgetText = highlightedTrip.budget_total ? ` / Ngân sách ${formatVnd(highlightedTrip.budget_total)}` : "";
    const dietBadges = renderTripHeaderStatusAndDiet(highlightedTrip, { omitTiming: true });

    leftCol.appendChild(
      el(
        "section",
        { className: "ft-panel p-4 space-y-3" },
        el(
          "div",
          { className: "flex items-center justify-between gap-2 flex-wrap" },
          el("span", { className: "ft-badge ft-badge-ok", text: `Sắp khởi hành · ${timing.label}` }),
          el("span", {
            className: "ft-muted tabular-nums",
            text: `${formatDateVi(highlightedTrip.start_date)} · ${highlightedTrip.days} ngày`,
          })
        ),
        el(
          "div",
          { className: "space-y-1" },
          el(
            "button",
            {
              type: "button",
              className: "ft-h1 text-left bg-transparent border-0 p-0 cursor-pointer hover:underline",
              onClick: () => ctx.openTrip(highlightedTrip.id),
            },
            el("span", { text: highlightedTrip.title })
          ),
          el("p", {
            className: "ft-muted m-0",
            text: `${destText} · ${formatGroupSummaryText(highlightedTrip)}`,
          }),
          dietBadges
        ),
        el(
          "div",
          { className: "ft-divider-strip flex flex-wrap items-center justify-between gap-2 text-xs" },
          el("span", { className: "text-[var(--color-ink-secondary)]", text: summarizeTripCounts(highlightedTrip) }),
          el("span", { className: "tabular-nums text-[var(--color-ink-secondary)]", text: `Dự kiến: ${costText}${budgetText}` })
        ),
        highlightedTrip.over_budget && highlightedTrip.budget_warning
          ? el("div", { className: "ft-alert ft-alert-warn", text: highlightedTrip.budget_warning })
          : null,
        el(
          "div",
          null,
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-subtle w-full sm:w-auto",
              onClick: () => ctx.openTrip(highlightedTrip.id),
            },
            icon("calendar", 16),
            el("span", { text: "Mở lịch trình & danh sách quán" })
          )
        )
      )
    );
  }

  function buildTripListSection(headingText, listTrips) {
    const panel = el(
      "section",
      { className: "ft-panel" },
      el(
        "div",
        { className: "ft-panel-header" },
        el("h2", { className: "ft-h3", text: headingText }),
        el("span", { className: "ft-muted tabular-nums", text: `${listTrips.length} chuyến` })
      )
    );

    if (listTrips.length === 0) {
      panel.appendChild(
        el("div", {
          className: "p-4 ft-muted",
          text: "Chưa có chuyến đi nào khác trong mục này",
        })
      );
      return panel;
    }

    const ul = el("ul", { className: "ft-list" });
    for (const t of listTrips) {
      const timing = computeTripTiming(t.start_date, t.days);
      const dest = `${t.area ? `${t.area}, ` : ""}${t.province}`;
      ul.appendChild(
        el(
          "li",
          { className: "ft-row flex items-center justify-between gap-3" },
          el(
            "div",
            { className: "min-w-0 flex-1 space-y-0.5" },
            el(
              "div",
              { className: "flex items-center gap-2 flex-wrap" },
              el(
                "button",
                {
                  type: "button",
                  className: "font-medium text-left bg-transparent border-0 p-0 text-[var(--color-ink-primary)] cursor-pointer hover:underline",
                  onClick: () => ctx.openTrip(t.id),
                },
                el("span", { text: t.title })
              ),
              el("span", {
                className: timing.state === "past" ? "ft-badge" : "ft-badge ft-badge-ok",
                text: timing.label,
              })
            ),
            el("p", {
              className: "ft-muted m-0 tabular-nums",
              text: `${dest} · ${formatDateVi(t.start_date)} (${t.days} ngày) · ${summarizeTripCounts(t)}`,
            })
          ),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-sm shrink-0",
              onClick: () => ctx.openTrip(t.id),
            },
            el("span", { text: "Xem" })
          )
        )
      );
    }
    panel.appendChild(ul);
    return panel;
  }

  if (remainingUpcoming.length > 0) {
    rightCol.appendChild(buildTripListSection("Chuyến sắp đi khác", remainingUpcoming));
  }
  if (pastTrips.length > 0 || remainingUpcoming.length === 0) {
    rightCol.appendChild(
      buildTripListSection(highlightedTrip ? "Chuyến đã đi" : "Danh sách chuyến đi", pastTrips)
    );
  }

  if (leftCol.childNodes.length > 0) {
    container.appendChild(el("div", { className: "ft-two-col" }, leftCol, rightCol));
  } else {
    container.appendChild(rightCol);
  }
}

// --- FOOD vs CAFE CLASSIFICATION (explicit prefix tag + safe keyword fallback without "trà đá" false positive) ---

function classifyFoodKind(item) {
  const tn = (item.travel_note || "").trim();
  if (tn.startsWith("[Cà phê]") || /^cà phê\b/i.test(tn) || /^cafe\b/i.test(tn)) {
    return "cafe";
  }
  if (tn.startsWith("[Quán ăn]") || /^quán ăn\b/i.test(tn) || /^ăn\b/i.test(tn)) {
    return "food";
  }
  const nameHay = (item.place_name || "").toLowerCase();
  if (
    nameHay.includes("cà phê") ||
    nameHay.includes("ca phe") ||
    nameHay.includes("cafe") ||
    nameHay.includes("coffee") ||
    nameHay.includes("tiệm trà") ||
    nameHay.includes("trà sữa")
  ) {
    return "cafe";
  }
  return "food";
}

function stripFoodKindPrefix(travelNote) {
  return (travelNote || "").replace(/^\[(Cà phê|Quán ăn)\]\s*·?\s*/i, "").trim();
}

function buildFoodTravelNote(kind, rawAreaText) {
  const prefix = kind === "cafe" ? "[Cà phê]" : "[Quán ăn]";
  const cleanArea = stripFoodKindPrefix(rawAreaText);
  return cleanArea ? `${prefix} · ${cleanArea}` : prefix;
}

// --- PLAIN TEXT CLIPBOARD FORMATTER ("Sao chép" - ZERO en/em-dash) ---

function buildPlainTextItinerary(trip) {
  const lines = [];
  const dest = `${trip.area ? `${trip.area}, ` : ""}${trip.province}`;
  lines.push(`${trip.title.toUpperCase()}`);
  lines.push(`Điểm đến: ${dest} | Khởi hành: ${formatDateVi(trip.start_date)} (${trip.days} ngày)`);
  if (trip.lodging) {
    lines.push(`Lưu trú: ${trip.lodging}`);
  }
  const totalStr = formatVnd(trip.computed_total_cost) || "0\u00A0đ";
  lines.push(
    trip.budget_total
      ? `Chi phí khung lịch: ${totalStr} / Ngân sách: ${formatVnd(trip.budget_total)}`
      : `Chi phí khung lịch: ${totalStr}`
  );
  lines.push("");

  const timeline = trip.items || [];
  for (let d = 1; d <= trip.days; d++) {
    const dayDate = formatDateVi(addDaysIso(trip.start_date, d - 1));
    lines.push(`[NGÀY ${d} - ${dayDate}]`);
    const dayItems = timeline.filter((it) => it.day_number === d);
    if (dayItems.length === 0) {
      lines.push("- Chưa có mục nào");
    } else {
      for (const it of dayItems) {
        const mark = it.is_checked ? "[x]" : "[ ]";
        const costPart = it.cost_total ? ` (${formatVnd(it.cost_total)})` : "";
        lines.push(`${mark} ${it.start_time} - ${it.end_time}: ${it.place_name}${costPart}`);
        if (!it.is_meal_slot && it.address) {
          lines.push(`    Địa chỉ: ${it.address}`);
        }
        if (it.notes) {
          lines.push(`    Ghi chú: ${it.notes}`);
        }
      }
    }
    lines.push("");
  }

  const foods = trip.food_items || [];
  if (foods.length > 0) {
    lines.push("[ĂN UỐNG & CÀ PHÊ]");
    for (const f of foods) {
      const mark = f.is_checked ? "[x]" : "[ ]";
      const kindLbl = classifyFoodKind(f) === "cafe" ? "Cà phê" : "Quán ăn";
      const addrPart = f.address ? ` - ${f.address}` : "";
      lines.push(`${mark} (${kindLbl}) ${f.place_name}${addrPart}`);
    }
    lines.push("");
  }

  const backups = trip.backup_items || [];
  if (backups.length > 0) {
    lines.push("[ĐỊA ĐIỂM DỰ PHÒNG]");
    for (const b of backups) {
      const notePart = b.notes ? ` - ${b.notes}` : "";
      lines.push(`- ${b.place_name}${notePart}`);
    }
  }

  return lines.join("\n").trim();
}

async function copyTextWithFallback(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await Promise.race([
        navigator.clipboard.writeText(text),
        new Promise((_, reject) => setTimeout(() => reject(new Error("clipboard_timeout")), 800)),
      ]);
      return true;
    } catch {
      // Fall through to offscreen textarea copy for WebViews / permission-gated environments
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

// --- TRIP DETAIL SCREEN (Fetch once, repaint synchronously in memory without skeleton flashes!) ---

export async function renderTripDetail(container, tripId, ctx, initialViewState = {}) {
  clearNode(container);
  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el("div", { className: "ft-skeleton" }),
      el("div", { className: "ft-skeleton" })
    )
  );

  let currentTrip;
  try {
    const res = await apiGet(`/api/trips/${tripId}`);
    currentTrip = res.trip;
  } catch (err) {
    clearNode(container);
    container.appendChild(
      el(
        "div",
        { className: "ft-alert ft-alert-error space-y-2", role: "alert" },
        el("p", { className: "m-0", text: err.message || "Không thể tải chi tiết chuyến đi" }),
        el(
          "div",
          { className: "flex gap-2" },
          el(
            "button",
            {
              type: "button",
              className: "ft-btn",
              onClick: () => renderTripDetail(container, tripId, ctx, initialViewState),
            },
            icon("refresh", 16),
            el("span", { text: "Thử lại" })
          ),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn",
              onClick: () => ctx.navigate("trips"),
            },
            icon("chevronLeft", 16),
            el("span", { text: "Quay lại danh sách" })
          )
        )
      )
    );
    return;
  }

  if (currentTrip.status !== "ready") {
    renderGeneratingPipelineView(container, currentTrip, ctx);
    return;
  }

  const state = {
    activeDay: Math.min(Math.max(1, initialViewState.activeDay || 1), currentTrip.days),
    mobileSection: initialViewState.mobileSection || "timeline",
    foodFilter: initialViewState.foodFilter || "all",
    arrangeMode: false,
  };

  let cachedProvincePlaces = null;
  async function ensureProvincePlaces() {
    if (cachedProvincePlaces !== null) return cachedProvincePlaces;
    try {
      const res = await apiGet(`/api/places?province=${encodeURIComponent(currentTrip.province)}`);
      cachedProvincePlaces = res.places || [];
    } catch {
      cachedProvincePlaces = [];
    }
    return cachedProvincePlaces;
  }

  // Silent background refresh of trip JSON (no skeleton wipe!)
  async function reloadTripSilently(patchState = {}) {
    Object.assign(state, patchState);
    const res = await apiGet(`/api/trips/${tripId}`);
    currentTrip = res.trip;
    state.activeDay = Math.min(Math.max(1, state.activeDay), currentTrip.days);
    ctx.syncTripViewParams({ activeDay: state.activeDay, mobileSection: state.mobileSection });
    paintTripWorkspace();
  }

  function applyTotalsPatch(totals) {
    if (!totals) return;
    currentTrip.computed_total_cost = totals.computed_total_cost;
    currentTrip.budget_total = totals.budget_total;
    currentTrip.over_budget = totals.over_budget;
    currentTrip.budget_warning = totals.budget_warning;
  }

  function updateViewInMemory(patchState = {}, { scrollToFood = false } = {}) {
    Object.assign(state, patchState);
    state.activeDay = Math.min(Math.max(1, state.activeDay), currentTrip.days);
    ctx.syncTripViewParams({ activeDay: state.activeDay, mobileSection: state.mobileSection });
    paintTripWorkspace();

    if (scrollToFood) {
      requestAnimationFrame(() => {
        const elFood = document.getElementById("panel-food-list");
        if (elFood) {
          elFood.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
  }

  function paintTripWorkspace() {
    clearNode(container);
    const trip = currentTrip;

    const destLabel = `${trip.area ? `${trip.area}, ` : ""}${trip.province}`;
    const transportLabel = trip.transport ? ` · ${TRANSPORT_LABELS[trip.transport] || trip.transport}` : "";
    const paceLabel = trip.pace ? ` · Nhịp độ: ${PACE_LABELS[trip.pace] || trip.pace}` : "";

    const topActions = [
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: async () => {
            const copied = await copyTextWithFallback(buildPlainTextItinerary(trip));
            if (copied) {
              ctx.toastOk("Đã sao chép lịch trình");
            } else {
              ctx.toastError("Trình duyệt không cho phép sao chép tự động");
            }
          },
        },
        icon("copy", 16),
        el("span", { text: "Sao chép" })
      ),
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: (e) => openEditTripHeaderSheet(trip, ctx, () => reloadTripSilently(), e.currentTarget),
        },
        icon("edit", 16),
        el("span", { text: "Sửa chuyến" })
      ),
    ];

    if (trip.can_delete) {
      topActions.push(
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm ft-btn-danger",
            onClick: (e) => openDeleteTripConfirmSheet(trip, ctx, e.currentTarget),
          },
          icon("trash", 16),
          el("span", { text: "Xóa chuyến" })
        )
      );
    }

    // Moment: Budget progress bar when budget_total > 0
    const hasBudget = trip.budget_total !== null && trip.budget_total !== undefined && trip.budget_total > 0;
    const ratio = hasBudget ? Math.min(1, Math.max(0, (trip.computed_total_cost || 0) / trip.budget_total)) : 0;
    const budgetProgressNode = hasBudget
      ? el(
          "div",
          { className: "ft-progress-track mt-1.5", "aria-hidden": "true" },
          el("div", {
            className: `ft-progress-fill ${trip.over_budget ? "ft-progress-fill-warn" : ""}`,
            style: `transform: scaleX(${ratio.toFixed(3)});`,
          })
        )
      : null;

    // Surface AI reviewer warnings (excluding duplicate budget_warning)
    const aiWarnings = (Array.isArray(trip.warnings) ? trip.warnings : []).filter(
      (w) => w && w !== trip.budget_warning
    );

    const dietBadges = renderTripHeaderStatusAndDiet(trip);

    const headerBlock = el(
      "div",
      { className: "space-y-3 mb-4" },
      el(
        "div",
        { className: "flex items-center justify-between gap-2 flex-wrap ft-no-print" },
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm",
            onClick: () => ctx.navigate("trips"),
          },
          icon("chevronLeft", 16),
          el("span", { text: "Chuyến đi" })
        ),
        el("div", { className: "flex items-center gap-2 flex-wrap" }, topActions)
      ),
      el(
        "section",
        { className: "ft-panel p-4 space-y-3" },
        el(
          "div",
          { className: "flex items-start justify-between gap-4 flex-wrap" },
          el(
            "div",
            { className: "space-y-1 min-w-0 flex-1" },
            el("h1", { className: "ft-page-title", text: trip.title }),
            el("p", {
              className: "ft-muted m-0 tabular-nums",
              text: `${destLabel} · ${formatDateVi(trip.start_date)} (${trip.days} ngày, ${trip.arrival_time} - ${trip.departure_time})${transportLabel}${paceLabel} · ${formatGroupSummaryText(trip)}`,
            }),
            trip.lodging ? el("p", { className: "ft-muted m-0", text: `Lưu trú: ${trip.lodging}` }) : null,
            dietBadges
          ),
          el(
            "div",
            { className: "min-w-[200px] sm:text-right tabular-nums" },
            el("div", { className: "ft-muted", text: "Chi phí khung lịch" }),
            el("div", {
              className: "font-medium text-base",
              text: formatVnd(trip.computed_total_cost) || "0\u00A0đ",
            }),
            trip.budget_total !== null && trip.budget_total !== undefined
              ? el("div", {
                  className: "ft-muted",
                  text: `Ngân sách: ${formatVnd(trip.budget_total)}`,
                })
              : el("div", { className: "ft-muted", text: "Giá quán lẻ bên cạnh để tham khảo" }),
            budgetProgressNode
          )
        ),
        trip.over_budget && trip.budget_warning
          ? el("div", { className: "ft-alert ft-alert-warn", role: "status", text: trip.budget_warning })
          : null,
        aiWarnings.length > 0
          ? el(
              "div",
              { className: "ft-alert ft-alert-warn space-y-1", role: "status" },
              aiWarnings.map((w) => el("p", { className: "m-0 text-xs", text: `Lưu ý rà soát: ${w}` }))
            )
          : null
      )
    );
    container.appendChild(headerBlock);

    const timelineItems = trip.items || [];
    const foodItems = trip.food_items || [];
    const backupItems = trip.backup_items || [];

    // Mobile 3-section segmented switcher (< 900px only, concise labels that never clip!)
    const sectionDefs = [
      ["timeline", `Lịch (${timelineItems.length})`, "panel-timeline-main"],
      ["food_list", `Quán (${foodItems.length})`, "panel-food-list"],
      ["backup", `Dự phòng (${backupItems.length})`, "panel-backup-list"],
    ];

    const mobileSwitcher = el(
      "div",
      {
        className: "ft-mobile-only ft-seg-bar mb-3",
        role: "tablist",
        "aria-label": "Chế độ xem trong chuyến đi",
        onKeydown: (e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const curIdx = sectionDefs.findIndex(([k]) => k === state.mobileSection);
          const nextIdx =
            e.key === "ArrowRight"
              ? (curIdx + 1) % sectionDefs.length
              : (curIdx - 1 + sectionDefs.length) % sectionDefs.length;
          updateViewInMemory({ mobileSection: sectionDefs[nextIdx][0] });
        },
      },
      sectionDefs.map(([secKey, label, panelId]) => {
        const isSel = state.mobileSection === secKey;
        return el(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": isSel ? "true" : "false",
            "aria-controls": panelId,
            tabIndex: isSel ? 0 : -1,
            className: `ft-seg-btn ${isSel ? "is-active" : ""}`,
            onClick: () => updateViewInMemory({ mobileSection: secKey }),
          },
          el("span", { className: "tabular-nums", text: label })
        );
      })
    );
    container.appendChild(mobileSwitcher);

    const helpers = {
      state,
      trip,
      ensureProvincePlaces,
      updateViewInMemory,
      reloadTripSilently,
      applyTotalsPatch,
      onToggleCheck: async (item, nextChecked, checkboxEl) => {
        const prev = item.is_checked;
        item.is_checked = nextChecked;
        paintTripWorkspace();
        try {
          const res = await apiPatch(`/api/trip-items/${item.id}/check`, { is_checked: nextChecked });
          Object.assign(item, res.item);
          paintTripWorkspace();
        } catch (err) {
          item.is_checked = prev;
          if (checkboxEl) checkboxEl.checked = prev;
          paintTripWorkspace();
          ctx.toastError(err.message);
        }
      },
      onReorderItem: async (item, direction) => {
        try {
          const res = await apiPost(`/api/trip-items/${item.id}/reorder`, { direction });
          currentTrip = res.trip;
          paintTripWorkspace();
        } catch (err) {
          ctx.toastError(err.message);
        }
      },
      onDeleteItemWithUndo: async (item) => {
        try {
          const res = await apiDelete(`/api/trip-items/${item.id}`);
          const snap = res.deleted_item || item;
          applyTotalsPatch(res.trip_totals);
          currentTrip.items = (currentTrip.items || []).filter((x) => x.id !== item.id);
          currentTrip.food_items = (currentTrip.food_items || []).filter((x) => x.id !== item.id);
          currentTrip.backup_items = (currentTrip.backup_items || []).filter((x) => x.id !== item.id);
          paintTripWorkspace();

          ctx.showUndo(`Đã xóa "${snap.place_name}"`, async () => {
            await apiPost(`/api/trips/${trip.id}/items`, {
              item_section: snap.item_section || "timeline",
              day_number: snap.day_number || 1,
              start_time: snap.start_time || "09:00",
              end_time: snap.end_time || "10:30",
              place_id: snap.place_id || null,
              place_name: snap.place_name,
              address: snap.address || null,
              category: snap.category || "tham_quan",
              cost_total: snap.cost_total,
              notes: snap.notes || null,
              travel_note: snap.travel_note || null,
              is_checked: Boolean(snap.is_checked),
              source: snap.source || "manual",
              sort_order: snap.sort_order ?? null,
            });
            await reloadTripSilently();
          });
        } catch (err) {
          ctx.toastError(err.message);
        }
      },
    };

    const timelinePanel = buildTimelinePanel(timelineItems, ctx, helpers);
    const foodPanel = buildFoodPanel(foodItems, ctx, helpers);
    const backupPanel = buildBackupPanel(backupItems, timelineItems, ctx, helpers);

    if (state.mobileSection !== "timeline") {
      timelinePanel.classList.add("ft-mobile-inactive");
    }
    if (state.mobileSection !== "food_list") {
      foodPanel.classList.add("ft-mobile-inactive");
    }
    if (state.mobileSection !== "backup") {
      backupPanel.classList.add("ft-mobile-inactive");
    }

    const rightColumn = el("div", { className: "space-y-4", id: "trip-side-lists" }, foodPanel, backupPanel);
    container.appendChild(el("div", { className: "ft-two-col" }, timelinePanel, rightColumn));
  }

  paintTripWorkspace();
}

function buildTimelinePanel(timelineItems, ctx, helpers) {
  const { trip, state, updateViewInMemory, reloadTripSilently, ensureProvincePlaces } = helpers;

  const dayTabs = el(
    "div",
    {
      className: "ft-filter-bar px-4 py-2.5 border-b border-[var(--color-border-subtle)]",
      role: "radiogroup",
      "aria-label": "Chọn ngày trong lịch trình",
    }
  );
  for (let d = 1; d <= trip.days; d++) {
    const dayDate = formatDateVi(addDaysIso(trip.start_date, d - 1)).slice(0, 5);
    const countOnDay = timelineItems.filter((it) => it.day_number === d).length;
    const isSel = d === state.activeDay;
    dayTabs.appendChild(
      el(
        "button",
        {
          type: "button",
          role: "radio",
          "aria-checked": isSel ? "true" : "false",
          className: `ft-chip ${isSel ? "is-active" : ""}`,
          onClick: () => updateViewInMemory({ activeDay: d }),
        },
        el("span", { className: "tabular-nums", text: `Ngày ${d} (${dayDate}) · ${countOnDay}` })
      )
    );
  }

  const dayItems = timelineItems.filter((it) => it.day_number === state.activeDay);
  const ul = el("ul", { className: "ft-list" });

  if (dayItems.length === 0) {
    ul.appendChild(
      el("li", {
        className: "p-4 ft-muted",
        text: `Ngày ${state.activeDay} chưa có mục nào. Bấm Thêm điểm hoặc Khung giờ ăn để bổ sung.`,
      })
    );
  } else {
    dayItems.forEach((item, idx) => {
      ul.appendChild(renderTimelineRow(item, idx, dayItems.length, ctx, helpers));
    });
  }

  return el(
    "section",
    { className: "ft-panel", id: "panel-timeline-main" },
    el(
      "div",
      { className: "ft-panel-header" },
      el(
        "div",
        { className: "flex items-center gap-2" },
        icon("calendar", 16),
        el("h2", { className: "ft-h3", text: "Lịch trình khung giờ" })
      ),
      el(
        "div",
        { className: "flex items-center gap-1.5 flex-wrap ft-no-print" },
        dayItems.length > 1
          ? el(
              "button",
              {
                type: "button",
                "aria-pressed": state.arrangeMode ? "true" : "false",
                className: `ft-btn ft-btn-sm ${state.arrangeMode ? "ft-btn-subtle" : ""}`,
                onClick: () => updateViewInMemory({ arrangeMode: !state.arrangeMode }),
              },
              icon("sliders", 16),
              el("span", { text: state.arrangeMode ? "Xong sắp xếp" : "Sắp xếp" })
            )
          : null,
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm",
            onClick: (e) =>
              openAddItemSheet(trip, "timeline", state.activeDay, true, ensureProvincePlaces, ctx, () => reloadTripSilently(), e.currentTarget),
          },
          icon("coffee", 16),
          el("span", { text: "Khung giờ ăn" })
        ),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm ft-btn-subtle",
            onClick: (e) =>
              openAddItemSheet(trip, "timeline", state.activeDay, false, ensureProvincePlaces, ctx, () => reloadTripSilently(), e.currentTarget),
          },
          icon("plus", 16),
          el("span", { text: "Thêm điểm" })
        )
      )
    ),
    dayTabs,
    ul
  );
}

function renderTimelineRow(item, idx, totalInDay, ctx, helpers) {
  const { trip, state, updateViewInMemory, reloadTripSilently, onToggleCheck, onReorderItem, onDeleteItemWithUndo } = helpers;
  const isSlot = Boolean(item.is_meal_slot);
  const rowClass = [
    isSlot ? "ft-row-slot" : "ft-row",
    item.is_checked ? "ft-row-checked" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const checkbox = el("input", {
    type: "checkbox",
    className: "ft-check",
    checked: item.is_checked,
    "aria-label": `Đánh dấu đã hoàn thành ${item.place_name}`,
    onChange: (e) => onToggleCheck(item, e.target.checked, checkbox),
  });
  const checkHit = el("label", { className: "ft-check-hit" }, checkbox);

  const railNode = el(
    "div",
    { className: "ft-rail", "aria-hidden": "true" },
    el("span", { className: isSlot ? "ft-rail-dot-slot" : "ft-rail-dot" })
  );

  // Exception badges only ("Khung giờ mở", "Chưa kiểm chứng"); routine metadata stays quiet text
  const exceptionBadges = [];
  if (isSlot) {
    exceptionBadges.push(el("span", { className: "ft-badge", text: "Khung giờ mở" }));
  } else if (item.is_unverified) {
    exceptionBadges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Chưa kiểm chứng" }));
  }

  const metaParts = [];
  const vnd = formatVnd(item.cost_total);
  if (vnd && item.cost_total > 0) {
    metaParts.push(vnd);
  }
  if (!isSlot) {
    metaParts.push(CATEGORY_LABELS[item.category] || item.category);
    if (item.source === "family") metaParts.push("Kho gia đình");
    else if (item.source === "web_search") metaParts.push("Tìm từ web");
  }

  // Row actions: strictly 2 clean buttons in normal mode ("Chỉ đường" / "Chọn quán Ăn/Cafe" + "Sửa")
  const actions = [];
  if (isSlot) {
    actions.push(
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: () => updateViewInMemory({ mobileSection: "food_list" }, { scrollToFood: true }),
        },
        icon("coffee", 16),
        el("span", { text: "Chọn quán Ăn/Cafe" })
      )
    );
  } else {
    const safeMaps = safeHttpUrl(item.maps_url);
    if (safeMaps) {
      actions.push(
        el(
          "a",
          {
            href: safeMaps,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "ft-btn ft-btn-sm",
          },
          icon("mapPin", 16),
          el("span", { text: "Chỉ đường" })
        )
      );
    }
  }

  actions.push(
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: (e) =>
          openEditItemSheet(
            item,
            trip,
            { canUp: idx > 0, canDown: idx < totalInDay - 1 },
            ctx,
            () => reloadTripSilently(),
            onReorderItem,
            onDeleteItemWithUndo,
            e.currentTarget
          ),
      },
      el("span", { text: "Sửa" })
    )
  );

  if (state.arrangeMode) {
    if (idx > 0) {
      actions.push(
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm",
            onClick: () => onReorderItem(item, "up"),
          },
          icon("arrowUp", 16),
          el("span", { text: "Lên" })
        )
      );
    }
    if (idx < totalInDay - 1) {
      actions.push(
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm",
            onClick: () => onReorderItem(item, "down"),
          },
          icon("arrowDown", 16),
          el("span", { text: "Xuống" })
        )
      );
    }
  }

  const safeSrc = !isSlot ? safeHttpUrl(item.source_url || item.reference_url) : null;
  if (safeSrc) {
    actions.push(
      el(
        "a",
        {
          href: safeSrc,
          target: "_blank",
          rel: "noopener noreferrer",
          className: "text-xs text-[var(--color-ink-muted)] underline underline-offset-4 px-1.5 py-1",
        },
        el("span", { text: "Nguồn" })
      )
    );
  }

  return el(
    "li",
    { className: rowClass, dataset: { itemId: item.id } },
    el(
      "div",
      { className: "flex items-start gap-2.5" },
      checkHit,
      railNode,
      el(
        "div",
        { className: "min-w-0 flex-1 space-y-1" },
        el(
          "div",
          { className: "flex items-baseline justify-between gap-2 flex-wrap" },
          el(
            "div",
            { className: "flex items-baseline gap-2 flex-wrap" },
            el("span", {
              className: "text-xs tabular-nums text-[var(--color-accent)]",
              text: `${item.start_time} - ${item.end_time}`,
            }),
            el("span", { className: "ft-item-title font-medium", text: item.place_name })
          ),
          exceptionBadges.length > 0 ? el("div", { className: "flex flex-wrap gap-1.5" }, exceptionBadges) : null
        ),
        metaParts.length > 0
          ? el("p", { className: "ft-muted m-0 tabular-nums", text: metaParts.join(" · ") })
          : null,
        !isSlot && item.address
          ? el("p", { className: "ft-muted m-0", text: item.address })
          : null,
        item.travel_note ? el("p", { className: "ft-muted m-0", text: item.travel_note }) : null,
        item.notes
          ? el("p", { className: "m-0 text-[0.8125rem] text-[var(--color-ink-secondary)]", text: item.notes })
          : null,
        el("div", { className: "flex items-center flex-wrap gap-2 pt-1 ft-no-print" }, actions)
      )
    )
  );
}

function buildFoodPanel(foodItems, ctx, helpers) {
  const { trip, state, updateViewInMemory, reloadTripSilently, ensureProvincePlaces } = helpers;

  const checkedCount = foodItems.filter((it) => it.is_checked).length;

  const filterBar = el(
    "div",
    {
      className: "ft-filter-bar px-4 py-2.5 border-b border-[var(--color-border-subtle)]",
      role: "radiogroup",
      "aria-label": "Lọc danh sách ăn uống và cà phê",
    },
    [
      ["all", `Tất cả (${foodItems.length})`],
      ["food", "Quán ăn"],
      ["cafe", "Cà phê / Nước"],
      ["unchecked", "Chưa ghé"],
    ].map(([fKey, label]) => {
      const isSel = state.foodFilter === fKey;
      return el(
        "button",
        {
          type: "button",
          role: "radio",
          "aria-checked": isSel ? "true" : "false",
          className: `ft-chip ${isSel ? "is-active" : ""}`,
          onClick: () => updateViewInMemory({ foodFilter: fKey }),
        },
        el("span", { className: "tabular-nums", text: label })
      );
    })
  );

  const visible = foodItems.filter((it) => {
    if (state.foodFilter === "unchecked") return !it.is_checked;
    if (state.foodFilter === "cafe") return classifyFoodKind(it) === "cafe";
    if (state.foodFilter === "food") return classifyFoodKind(it) === "food";
    return true;
  });

  const ul = el("ul", { className: "ft-list" });
  if (visible.length === 0) {
    ul.appendChild(
      el("li", {
        className: "p-4 ft-muted",
        text: "Chưa có quán nào trong bộ lọc này. Bấm Thêm quán để lưu quán ăn hoặc tiệm cà phê cho chuyến đi.",
      })
    );
  } else {
    for (const item of visible) {
      ul.appendChild(renderChecklistSpotRow(item, "food_list", [], ctx, helpers));
    }
  }

  return el(
    "section",
    { className: "ft-panel", id: "panel-food-list" },
    el(
      "div",
      { className: "ft-panel-header" },
      el(
        "div",
        { className: "flex items-center gap-2" },
        icon("coffee", 16),
        el("div", null,
          el("h2", { className: "ft-h3", text: "Ăn uống & Cà phê" }),
          foodItems.length > 0
            ? el("div", { className: "ft-muted tabular-nums", text: `Đã ghé ${checkedCount}/${foodItems.length} quán` })
            : null
        )
      ),
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm ft-btn-subtle ft-no-print",
          onClick: (e) =>
            openAddItemSheet(trip, "food_list", 1, false, ensureProvincePlaces, ctx, () => reloadTripSilently(), e.currentTarget),
        },
        icon("plus", 16),
        el("span", { text: "Thêm quán" })
      )
    ),
    filterBar,
    ul
  );
}

function buildBackupPanel(backupItems, timelineItems, ctx, helpers) {
  const { trip, state, reloadTripSilently, ensureProvincePlaces } = helpers;

  const ul = el("ul", { className: "ft-list" });
  if (backupItems.length === 0) {
    ul.appendChild(
      el("li", {
        className: "p-4 ft-muted",
        text: "Chưa có địa điểm dự phòng nào. Thêm vài phương án B để xoay chuyển nhanh khi mưa hoặc đông khách.",
      })
    );
  } else {
    for (const item of backupItems) {
      ul.appendChild(renderChecklistSpotRow(item, "backup", timelineItems, ctx, helpers));
    }
  }

  return el(
    "section",
    { className: "ft-panel", id: "panel-backup-list" },
    el(
      "div",
      { className: "ft-panel-header" },
      el(
        "div",
        { className: "flex items-center gap-2" },
        icon("lifeBuoy", 16),
        el("h2", { className: "ft-h3", text: "Địa điểm dự phòng" })
      ),
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm ft-no-print",
          onClick: (e) =>
            openAddItemSheet(trip, "backup", state.activeDay, false, ensureProvincePlaces, ctx, () => reloadTripSilently(), e.currentTarget),
        },
        icon("plus", 16),
        el("span", { text: "Thêm dự phòng" })
      )
    ),
    ul
  );
}

function renderChecklistSpotRow(item, sectionKind, timelineItems, ctx, helpers) {
  const { trip, state, reloadTripSilently, onToggleCheck, onReorderItem, onDeleteItemWithUndo } = helpers;

  const checkbox = el("input", {
    type: "checkbox",
    className: "ft-check",
    checked: item.is_checked,
    "aria-label": `Đánh dấu đã ghé ${item.place_name}`,
    onChange: (e) => onToggleCheck(item, e.target.checked, checkbox),
  });
  const checkHit = el("label", { className: "ft-check-hit" }, checkbox);

  const exceptionBadges = [];
  if (item.is_unverified) {
    exceptionBadges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Chưa kiểm chứng" }));
  }

  const metaParts = [];
  if (sectionKind === "food_list") {
    metaParts.push(classifyFoodKind(item) === "cafe" ? "Cà phê / Nước" : "Quán ăn");
  }
  const cleanArea = stripFoodKindPrefix(item.travel_note);
  if (cleanArea) metaParts.push(cleanArea);
  const vnd = formatVnd(item.cost_total);
  if (vnd && item.cost_total > 0) {
    metaParts.push(vnd);
  }
  if (item.source === "family") metaParts.push("Kho gia đình");
  else if (item.source === "web_search") metaParts.push("Tìm từ web");

  const actions = [];
  if (sectionKind === "backup") {
    actions.push(
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm ft-btn-subtle",
          onClick: (e) =>
            openPromoteBackupSheet(
              item,
              trip,
              timelineItems,
              state.activeDay,
              ctx,
              (chosenDay) => reloadTripSilently({ activeDay: chosenDay, mobileSection: "timeline" }),
              e.currentTarget
            ),
        },
        icon("calendar", 16),
        el("span", { text: "Đưa vào lịch" })
      )
    );
  }

  const safeMaps = safeHttpUrl(item.maps_url);
  if (safeMaps) {
    actions.push(
      el(
        "a",
        {
          href: safeMaps,
          target: "_blank",
          rel: "noopener noreferrer",
          className: "ft-btn ft-btn-sm",
        },
        icon("mapPin", 16),
        el("span", { text: "Chỉ đường" })
      )
    );
  }

  actions.push(
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: (e) =>
          openEditItemSheet(
            item,
            trip,
            { canUp: false, canDown: false },
            ctx,
            () => reloadTripSilently(),
            onReorderItem,
            onDeleteItemWithUndo,
            e.currentTarget
          ),
      },
      el("span", { text: "Sửa" })
    )
  );

  const safeSrc = safeHttpUrl(item.source_url || item.reference_url);
  if (safeSrc) {
    actions.push(
      el(
        "a",
        {
          href: safeSrc,
          target: "_blank",
          rel: "noopener noreferrer",
          className: "text-xs text-[var(--color-ink-muted)] underline underline-offset-4 px-1.5 py-1",
        },
        el("span", { text: "Nguồn" })
      )
    );
  }

  return el(
    "li",
    { className: `ft-row ${item.is_checked ? "ft-row-checked" : ""}`, dataset: { itemId: item.id } },
    el(
      "div",
      { className: "flex items-start gap-2.5" },
      checkHit,
      el(
        "div",
        { className: "min-w-0 flex-1 space-y-1" },
        el(
          "div",
          { className: "flex items-center justify-between gap-2 flex-wrap" },
          el("span", { className: "ft-item-title font-medium", text: item.place_name }),
          exceptionBadges.length > 0 ? el("div", { className: "flex flex-wrap gap-1.5" }, exceptionBadges) : null
        ),
        metaParts.length > 0
          ? el("p", { className: "ft-muted m-0 tabular-nums", text: metaParts.join(" · ") })
          : null,
        item.address ? el("p", { className: "ft-muted m-0", text: item.address }) : null,
        item.notes
          ? el("p", { className: "m-0 text-[0.8125rem] text-[var(--color-ink-secondary)]", text: item.notes })
          : null,
        el("div", { className: "flex items-center flex-wrap gap-2 pt-1 ft-no-print" }, actions)
      )
    )
  );
}

// --- STEP-BY-STEP AI PIPELINE PROGRESS VIEW ---

function renderGeneratingPipelineView(container, initialTrip, ctx) {
  clearNode(container);

  const stagesOrder = [
    ["search", "Bước 1: Tìm địa điểm", "Ưu tiên kho gia đình và tìm bổ sung từ web"],
    ["draft", "Bước 2: Dựng lịch trình & quán ăn", "Tách riêng khung giờ ăn mở, quán ngon và điểm dự phòng"],
    ["review", "Bước 3: Rà soát lịch trình", "Kiểm tra điều kiện dị ứng, sức khỏe và khung giờ"],
  ];

  const timerText = el("span", { className: "ft-muted tabular-nums shrink-0 whitespace-nowrap", text: "0 giây" });
  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const retryBtn = el(
    "button",
    { type: "button", className: "ft-btn ft-btn-primary hidden" },
    icon("refresh", 16),
    el("span", { text: "Thử lại bước hiện tại" })
  );
  const stepsList = el("ul", { className: "ft-list" });

  function updateStageListUI(currentStage, status) {
    clearNode(stepsList);
    const currentIdx = stagesOrder.findIndex(([k]) => k === currentStage);
    stagesOrder.forEach(([key, label, subDesc], idx) => {
      let badgeText = "Chờ";
      let badgeCls = "ft-badge";
      if (status === "ready" || (currentIdx > idx && currentIdx !== -1)) {
        badgeText = "Xong";
        badgeCls = "ft-badge ft-badge-ok";
      } else if (idx === currentIdx) {
        if (status === "failed") {
          badgeText = "Tạm dừng";
          badgeCls = "ft-badge ft-badge-error";
        } else {
          badgeText = "Đang xử lý…";
          badgeCls = "ft-badge ft-badge-warn";
        }
      }
      stepsList.appendChild(
        el(
          "li",
          { className: "ft-row flex items-center justify-between gap-3" },
          el(
            "div",
            { className: "min-w-0 flex-1" },
            el("div", { className: idx === currentIdx ? "font-medium" : "", text: label }),
            idx === currentIdx ? el("p", { className: "ft-muted m-0 mt-0.5", text: subDesc }) : null
          ),
          el("span", { className: `${badgeCls} shrink-0 whitespace-nowrap`, text: badgeText })
        )
      );
    });
  }

  const card = el(
    "div",
    { className: "max-w-xl mx-auto space-y-3" },
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: () => ctx.navigate("trips"),
      },
      icon("chevronLeft", 16),
      el("span", { text: "Danh sách chuyến đi" })
    ),
    el(
      "section",
      { className: "ft-panel" },
      el(
        "div",
        { className: "ft-panel-header" },
        el(
          "div",
          null,
          el("h1", { className: "ft-h2", text: initialTrip.title }),
          el("p", {
            className: "ft-muted m-0 mt-0.5",
            text: "Đang tạo lịch trình (khoảng 20-45 giây, các bước đã xong luôn được giữ lại)",
          })
        ),
        timerText
      ),
      stepsList,
      el("div", { className: "p-4 space-y-3" }, errorBox, retryBtn)
    )
  );
  container.appendChild(card);

  let currentTrip = initialTrip;
  let activeRun = false;
  const startedMs = Date.now();
  const intervalId = setInterval(() => {
    if (!document.body.contains(card)) {
      clearInterval(intervalId);
      return;
    }
    if (activeRun) {
      const sec = Math.round((Date.now() - startedMs) / 1000);
      timerText.textContent = `${sec} giây`;
    }
  }, 1000);

  async function drivePipeline() {
    if (activeRun) return;
    activeRun = true;
    errorBox.classList.add("hidden");
    retryBtn.classList.add("hidden");
    updateStageListUI(currentTrip.stage || "search", "generating");

    try {
      while (document.body.contains(card)) {
        const res = await apiPost(`/api/trips/${currentTrip.id}/advance`, {});
        currentTrip = res.trip;
        if (res.completed || currentTrip.status === "ready") {
          clearInterval(intervalId);
          renderTripDetail(container, currentTrip.id, ctx);
          return;
        }
        updateStageListUI(currentTrip.stage, currentTrip.status);
      }
    } catch (err) {
      if (err instanceof ApiError && err.payload && err.payload.trip) {
        currentTrip = err.payload.trip;
      }
      updateStageListUI(currentTrip.stage || "search", "failed");
      errorBox.textContent = err.message || "Không thể hoàn tất bước hiện tại";
      errorBox.classList.remove("hidden");
      retryBtn.classList.remove("hidden");
    } finally {
      activeRun = false;
    }
  }

  retryBtn.addEventListener("click", () => drivePipeline());

  if (initialTrip.status === "failed" && initialTrip.error_message) {
    updateStageListUI(initialTrip.stage || "search", "failed");
    errorBox.textContent = initialTrip.error_message;
    errorBox.classList.remove("hidden");
    retryBtn.classList.remove("hidden");
  } else {
    drivePipeline();
  }
}

// --- BOTTOM SHEETS: EDIT ITEM (409 CONFLICT + REORDER + DELETE), ADD ITEM (CONNECTED TO KHO ĐỊA ĐIỂM), PROMOTE, TRIP EDIT ---

function openEditItemSheet(initialItem, trip, moveCaps, ctx, onSaved, onReorderItem, onDeleteItemWithUndo, triggerEl = null) {
  let workingVersion = initialItem.version;
  const itemSection = initialItem.item_section || "timeline";
  const isTimeline = itemSection === "timeline";
  const isFood = itemSection === "food_list";

  let foodKind = isFood ? classifyFoodKind(initialItem) : "food";
  const nameInput = el("input", { type: "text", name: "place_name", autocomplete: "off", className: "ft-input", value: initialItem.place_name, maxLength: 200 });
  const daySelect = el(
    "select",
    { name: "day_number", className: "ft-select" },
    Array.from({ length: trip.days }, (_, i) =>
      el("option", { value: i + 1, selected: initialItem.day_number === i + 1, text: `Ngày ${i + 1}` })
    )
  );
  const startInput = el("input", { type: "time", name: "start_time", className: "ft-input tabular-nums", value: initialItem.start_time });
  const endInput = el("input", { type: "time", name: "end_time", className: "ft-input tabular-nums", value: initialItem.end_time });
  const catSelect = el(
    "select",
    { name: "category", className: "ft-select" },
    Object.entries(CATEGORY_LABELS).map(([val, lbl]) =>
      el("option", { value: val, selected: initialItem.category === val, text: lbl })
    )
  );

  const foodKindSeg = isFood
    ? buildFoodKindSegmented(foodKind, (nextK) => {
        foodKind = nextK;
      })
    : null;

  const costInput = el("input", {
    type: "number",
    name: "cost_total",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    step: "1000",
    className: "ft-input tabular-nums",
    value: initialItem.cost_total ?? "",
    placeholder: "Ví dụ: 250000…",
  });
  const addrInput = el("input", {
    type: "text",
    name: "address",
    autocomplete: "off",
    className: "ft-input",
    value: initialItem.address || "",
    maxLength: 500,
    placeholder: "Địa chỉ hoặc cần gọi xác nhận…",
  });
  const travelInput = el("input", {
    type: "text",
    name: "travel_note",
    autocomplete: "off",
    className: "ft-input",
    value: isFood ? stripFoodKindPrefix(initialItem.travel_note) : initialItem.travel_note || "",
    maxLength: 500,
    placeholder: isFood ? "Khu vực / buổi ăn (ví dụ: Phường 3, Ăn sáng)…" : "Ghi chú di chuyển / khu vực…",
  });
  const notesInput = el("textarea", {
    name: "notes",
    className: "ft-textarea",
    value: initialItem.notes || "",
    maxLength: 1500,
    placeholder: "Ghi chú món ăn, lưu ý dị ứng hoặc tình huống dự phòng…",
  });

  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const conflictBox = el("div", { className: "ft-alert ft-alert-error hidden space-y-2", role: "alert" });

  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    el("span", { text: "Lưu thay đổi" })
  );

  async function submitPatch(versionToUse) {
    errorBox.classList.add("hidden");
    conflictBox.classList.add("hidden");
    saveBtn.disabled = true;

    const costRaw = costInput.value.trim();
    const rawTravel = travelInput.value.trim();
    const finalTravel = isFood ? buildFoodTravelNote(foodKind, rawTravel) : rawTravel || null;

    const payload = {
      version: versionToUse,
      place_name: nameInput.value.trim(),
      category: isFood ? "an_uong" : catSelect.value,
      cost_total: costRaw === "" ? null : Number(costRaw),
      address: addrInput.value.trim() || null,
      travel_note: finalTravel,
      notes: notesInput.value.trim() || null,
    };
    if (isTimeline) {
      payload.day_number = Number(daySelect.value);
      payload.start_time = startInput.value;
      payload.end_time = endInput.value;
    }

    try {
      await apiPatch(`/api/trip-items/${initialItem.id}`, payload);
      ctx.closeSheet();
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.payload && err.payload.latest_item) {
        const latest = err.payload.latest_item;
        clearNode(conflictBox);
        conflictBox.appendChild(
          el("p", {
            className: "m-0 font-medium",
            text: err.message || "Mục này vừa được một thiết bị khác cập nhật trước bạn",
          })
        );
        const latestSummary = [
          `Tên mới nhất: ${latest.place_name}`,
          isTimeline ? `Giờ: Ngày ${latest.day_number} (${latest.start_time} - ${latest.end_time})` : null,
          `Chi phí: ${formatVnd(latest.cost_total) || "Chưa đặt"}`,
          latest.notes ? `Ghi chú: ${latest.notes}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        conflictBox.appendChild(el("p", { className: "m-0 text-xs", text: latestSummary }));
        conflictBox.appendChild(
          el(
            "div",
            { className: "flex flex-wrap gap-2 pt-1" },
            el(
              "button",
              {
                type: "button",
                className: "ft-btn ft-btn-sm",
                onClick: () => {
                  workingVersion = latest.version;
                  nameInput.value = latest.place_name || "";
                  if (isTimeline) {
                    daySelect.value = String(latest.day_number);
                    startInput.value = latest.start_time;
                    endInput.value = latest.end_time;
                  }
                  catSelect.value = latest.category;
                  costInput.value = latest.cost_total ?? "";
                  addrInput.value = latest.address || "";
                  travelInput.value = isFood ? stripFoodKindPrefix(latest.travel_note) : latest.travel_note || "";
                  notesInput.value = latest.notes || "";
                  conflictBox.classList.add("hidden");
                },
              },
              icon("refresh", 16),
              el("span", { text: "Nạp nội dung mới nhất vào ô sửa" })
            ),
            el(
              "button",
              {
                type: "button",
                className: "ft-btn ft-btn-sm ft-btn-danger",
                onClick: () => {
                  workingVersion = latest.version;
                  submitPatch(latest.version);
                },
              },
              el("span", { text: "Giữ bản của tôi & lưu tiếp" })
            )
          )
        );
        conflictBox.classList.remove("hidden");
      } else {
        errorBox.textContent = err.message || "Không thể lưu thay đổi";
        errorBox.classList.remove("hidden");
      }
    } finally {
      saveBtn.disabled = false;
    }
  }

  const moveRow =
    isTimeline && (moveCaps.canUp || moveCaps.canDown)
      ? el(
          "div",
          { className: "flex gap-2" },
          moveCaps.canUp
            ? el(
                "button",
                {
                  type: "button",
                  className: "ft-btn flex-1",
                  onClick: async () => {
                    ctx.closeSheet();
                    await onReorderItem(initialItem, "up");
                  },
                },
                icon("arrowUp", 16),
                el("span", { text: "Đổi lên khung giờ trên" })
              )
            : null,
          moveCaps.canDown
            ? el(
                "button",
                {
                  type: "button",
                  className: "ft-btn flex-1",
                  onClick: async () => {
                    ctx.closeSheet();
                    await onReorderItem(initialItem, "down");
                  },
                },
                icon("arrowDown", 16),
                el("span", { text: "Đổi xuống khung giờ dưới" })
              )
            : null
        )
      : null;

  const form = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: (e) => {
        e.preventDefault();
        submitPatch(workingVersion);
      },
    },
    errorBox,
    conflictBox,
    el("div", null, el("label", { className: "ft-label", for: "ed-name", text: "Tên mục / địa điểm" }), Object.assign(nameInput, { id: "ed-name" })),
    isTimeline
      ? el(
          "div",
          { className: "grid grid-cols-3 gap-2" },
          el("div", null, el("label", { className: "ft-label", for: "ed-day", text: "Ngày" }), Object.assign(daySelect, { id: "ed-day" })),
          el("div", null, el("label", { className: "ft-label", for: "ed-start", text: "Bắt đầu" }), Object.assign(startInput, { id: "ed-start" })),
          el("div", null, el("label", { className: "ft-label", for: "ed-end", text: "Kết thúc" }), Object.assign(endInput, { id: "ed-end" }))
        )
      : null,
    isFood
      ? el("div", null, el("span", { className: "ft-label", text: "Nhóm quán" }), foodKindSeg)
      : null,
    el(
      "div",
      { className: isFood ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2" },
      !isFood
        ? el("div", null, el("label", { className: "ft-label", for: "ed-cat", text: "Loại hình" }), Object.assign(catSelect, { id: "ed-cat" }))
        : null,
      el(
        "div",
        null,
        el("label", {
          className: "ft-label",
          for: "ed-cost",
          text: isTimeline ? "Chi phí cả đoàn (VNĐ)" : "Chi phí tham khảo cả đoàn (VNĐ)",
        }),
        Object.assign(costInput, { id: "ed-cost" })
      )
    ),
    el("div", null, el("label", { className: "ft-label", for: "ed-addr", text: "Địa chỉ" }), Object.assign(addrInput, { id: "ed-addr" })),
    el("div", null, el("label", { className: "ft-label", for: "ed-travel", text: isFood ? "Khu vực / Buổi ăn" : "Khu vực / Di chuyển" }), Object.assign(travelInput, { id: "ed-travel" })),
    el("div", null, el("label", { className: "ft-label", for: "ed-notes", text: "Ghi chú" }), Object.assign(notesInput, { id: "ed-notes" })),
    el(
      "div",
      { className: "pt-2 space-y-2 border-t border-[var(--color-border-subtle)]" },
      saveBtn,
      moveRow,
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-danger w-full",
          onClick: () => {
            ctx.closeSheet();
            onDeleteItemWithUndo(initialItem);
          },
        },
        icon("trash", 16),
        el("span", { text: "Xóa mục này (có Hoàn tác 8s)" })
      )
    )
  );

  ctx.openSheet("Chỉnh sửa mục", form, triggerEl);
}

function buildFoodKindSegmented(initialKind, onChange) {
  let cur = initialKind;
  const btnFood = el(
    "button",
    {
      type: "button",
      role: "radio",
      "aria-checked": cur === "food" ? "true" : "false",
      className: `ft-seg-btn ${cur === "food" ? "is-active" : ""}`,
      onClick: () => {
        cur = "food";
        btnFood.classList.add("is-active");
        btnFood.setAttribute("aria-checked", "true");
        btnCafe.classList.remove("is-active");
        btnCafe.setAttribute("aria-checked", "false");
        onChange("food");
      },
    },
    el("span", { text: "Quán ăn / Đặc sản" })
  );
  const btnCafe = el(
    "button",
    {
      type: "button",
      role: "radio",
      "aria-checked": cur === "cafe" ? "true" : "false",
      className: `ft-seg-btn ${cur === "cafe" ? "is-active" : ""}`,
      onClick: () => {
        cur = "cafe";
        btnCafe.classList.add("is-active");
        btnCafe.setAttribute("aria-checked", "true");
        btnFood.classList.remove("is-active");
        btnFood.setAttribute("aria-checked", "false");
        onChange("cafe");
      },
    },
    el("span", { text: "Cà phê / Nước" })
  );
  return el("div", { className: "ft-seg-bar", role: "radiogroup", "aria-label": "Chọn nhóm quán ăn hoặc cà phê" }, btnFood, btnCafe);
}

function openAddItemSheet(trip, itemSection, defaultDay, isMealSlotPreset, ensureProvincePlaces, ctx, onAdded, triggerEl = null) {
  const isTimeline = itemSection === "timeline";
  const isFood = itemSection === "food_list";
  const defaultCat = isFood || isMealSlotPreset ? "an_uong" : "tham_quan";
  const defaultTitle = isMealSlotPreset ? "Khung giờ ăn trưa" : "";

  let selectedPlaceId = null;
  let foodKind = "food";

  const nameInput = el("input", {
    type: "text",
    name: "place_name",
    autocomplete: "off",
    className: "ft-input",
    value: defaultTitle,
    maxLength: 200,
    placeholder: isMealSlotPreset
      ? "Ví dụ: Khung giờ ăn trưa / Khung giờ cà phê chiều…"
      : isFood
      ? "Ví dụ: Bánh căn Nhà Chung, Túi Mơ To…"
      : "Tên địa điểm…",
    onInput: () => {
      selectedPlaceId = null;
    },
  });
  const daySelect = el(
    "select",
    { name: "day_number", className: "ft-select" },
    Array.from({ length: trip.days }, (_, i) =>
      el("option", { value: i + 1, selected: defaultDay === i + 1, text: `Ngày ${i + 1}` })
    )
  );
  const startInput = el("input", {
    type: "time",
    name: "start_time",
    className: "ft-input tabular-nums",
    value: isMealSlotPreset ? "11:30" : "09:00",
  });
  const endInput = el("input", {
    type: "time",
    name: "end_time",
    className: "ft-input tabular-nums",
    value: isMealSlotPreset ? "13:00" : "10:30",
  });
  const foodKindSeg = isFood
    ? buildFoodKindSegmented(foodKind, (nextK) => {
        foodKind = nextK;
      })
    : null;
  const costInput = el("input", {
    type: "number",
    name: "cost_total",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    step: "1000",
    className: "ft-input tabular-nums",
    placeholder: "Ví dụ: 300000…",
  });
  const addrInput = el("input", {
    type: "text",
    name: "address",
    autocomplete: "off",
    className: "ft-input",
    maxLength: 500,
    placeholder: "Địa chỉ (tùy chọn)…",
  });
  const travelInput = el("input", {
    type: "text",
    name: "travel_note",
    autocomplete: "off",
    className: "ft-input",
    maxLength: 500,
    placeholder: isFood ? "Khu vực / buổi ăn (ví dụ: Phường 3)…" : "Khu vực / tuyến đường…",
  });
  const notesInput = el("textarea", {
    name: "notes",
    className: "ft-textarea",
    maxLength: 1500,
    placeholder:
      itemSection === "backup"
        ? "Ví dụ: Dự phòng trong nhà khi trời mưa…"
        : "Ghi chú thêm (tùy chọn)…",
  });

  // Connect directly to Kho địa điểm (F6)!
  let libraryPickerBlock = null;
  if (!isMealSlotPreset) {
    const libSearchInput = el("input", {
      type: "search",
      autocomplete: "off",
      className: "ft-input",
      placeholder: `Tìm nhanh từ Kho địa điểm (${trip.province})…`,
      "aria-label": "Chọn nhanh từ Kho địa điểm gia đình",
    });
    const libChipsBox = el("div", { className: "ft-filter-bar mt-2" });
    let allProvPlaces = [];

    function renderLibSuggestions(query) {
      clearNode(libChipsBox);
      const q = (query || "").trim().toLowerCase();
      const pool = allProvPlaces.filter((p) => {
        if (p.status === "hidden") return false;
        if (isFood && p.category !== "an_uong") return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.normalized_name && p.normalized_name.includes(q)) ||
          (p.area && p.area.toLowerCase().includes(q))
        );
      });

      for (const pl of pool.slice(0, 6)) {
        libChipsBox.appendChild(
          el(
            "button",
            {
              type: "button",
              className: "ft-chip",
              onClick: () => {
                selectedPlaceId = pl.id;
                nameInput.value = pl.name;
                addrInput.value = pl.address || "";
                travelInput.value = pl.area || "";
                notesInput.value = pl.notes || "";
                if (pl.cost_per_person !== null && pl.cost_per_person !== undefined) {
                  costInput.value = String(pl.cost_per_person * Math.max(1, trip.adults || 2));
                }
              },
            },
            icon("mapPin", 16),
            el("span", { text: pl.name })
          )
        );
      }
    }

    libSearchInput.addEventListener("input", () => renderLibSuggestions(libSearchInput.value));

    ensureProvincePlaces().then((places) => {
      allProvPlaces = places || [];
      if (allProvPlaces.length > 0) {
        renderLibSuggestions("");
      } else {
        libSearchInput.placeholder = `Kho địa điểm chưa có mục nào ở ${trip.province}`;
      }
    });

    libraryPickerBlock = el(
      "div",
      { className: "pb-3 border-b border-[var(--color-border-subtle)]" },
      el("span", { className: "ft-label", text: `Chọn nhanh từ Kho địa điểm (${trip.province})` }),
      libSearchInput,
      libChipsBox
    );
  }

  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("plus", 16),
    el("span", { text: "Thêm vào chuyến đi" })
  );

  const headingMap = {
    timeline: isMealSlotPreset ? "Thêm khung giờ ăn uống / cà phê" : "Thêm điểm vào lịch trình",
    food_list: "Thêm quán vào Ăn uống & Cà phê",
    backup: "Thêm địa điểm dự phòng",
  };

  const form = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.classList.add("hidden");
        saveBtn.disabled = true;
        const costRaw = costInput.value.trim();
        const rawTravel = travelInput.value.trim();
        const finalTravel = isFood ? buildFoodTravelNote(foodKind, rawTravel) : rawTravel || null;

        try {
          await apiPost(`/api/trips/${trip.id}/items`, {
            item_section: itemSection,
            day_number: isTimeline ? Number(daySelect.value) : 1,
            start_time: isTimeline ? startInput.value : "00:00",
            end_time: isTimeline ? endInput.value : "23:59",
            place_id: selectedPlaceId,
            place_name: nameInput.value.trim(),
            category: defaultCat,
            cost_total: costRaw === "" ? null : Number(costRaw),
            address: isMealSlotPreset ? null : addrInput.value.trim() || null,
            travel_note: finalTravel,
            notes: notesInput.value.trim() || null,
          });
          ctx.closeSheet();
          onAdded();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể thêm mục mới";
          errorBox.classList.remove("hidden");
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    errorBox,
    libraryPickerBlock,
    el("div", null, el("label", { className: "ft-label", for: "add-name", text: isMealSlotPreset ? "Tên khung giờ" : "Tên địa điểm / quán" }), Object.assign(nameInput, { id: "add-name" })),
    isTimeline
      ? el(
          "div",
          { className: "grid grid-cols-3 gap-2" },
          el("div", null, el("label", { className: "ft-label", for: "add-day", text: "Ngày" }), Object.assign(daySelect, { id: "add-day" })),
          el("div", null, el("label", { className: "ft-label", for: "add-start", text: "Bắt đầu" }), Object.assign(startInput, { id: "add-start" })),
          el("div", null, el("label", { className: "ft-label", for: "add-end", text: "Kết thúc" }), Object.assign(endInput, { id: "add-end" }))
        )
      : null,
    isFood ? el("div", null, el("span", { className: "ft-label", text: "Nhóm quán" }), foodKindSeg) : null,
    el(
      "div",
      null,
      el("label", {
        className: "ft-label",
        for: "add-cost",
        text: isTimeline ? "Chi phí dự kiến cả đoàn (VNĐ)" : "Chi phí tham khảo cả đoàn (VNĐ, không cộng vào tổng lịch)",
      }),
      Object.assign(costInput, { id: "add-cost" })
    ),
    !isMealSlotPreset
      ? el("div", null, el("label", { className: "ft-label", for: "add-addr", text: "Địa chỉ" }), Object.assign(addrInput, { id: "add-addr" }))
      : null,
    el("div", null, el("label", { className: "ft-label", for: "add-travel", text: isFood ? "Khu vực / Buổi ăn" : "Khu vực / Di chuyển" }), Object.assign(travelInput, { id: "add-travel" })),
    el("div", null, el("label", { className: "ft-label", for: "add-notes", text: "Ghi chú" }), Object.assign(notesInput, { id: "add-notes" })),
    el(
      "div",
      { className: "pt-1 space-y-2" },
      saveBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Hủy" }))
    )
  );

  ctx.openSheet(headingMap[itemSection] || "Thêm mục", form, triggerEl);
}

function openPromoteBackupSheet(backupItem, trip, timelineItems, defaultDay, ctx, onPromoted, triggerEl = null) {
  const daySelect = el(
    "select",
    { name: "day_number", className: "ft-select" },
    Array.from({ length: trip.days }, (_, i) =>
      el("option", { value: i + 1, selected: defaultDay === i + 1, text: `Ngày ${i + 1}` })
    )
  );
  const startInput = el("input", { type: "time", name: "start_time", className: "ft-input tabular-nums", value: "14:30" });
  const endInput = el("input", { type: "time", name: "end_time", className: "ft-input tabular-nums", value: "16:30" });
  const replaceSelect = el("select", { name: "replace_item_id", className: "ft-select" });

  function rebuildReplaceOptions() {
    clearNode(replaceSelect);
    replaceSelect.appendChild(el("option", { value: "", text: "-- Giữ nguyên điểm cũ (chèn thêm đúng thứ tự giờ) --" }));
    const chosenDay = Number(daySelect.value);
    for (const it of timelineItems.filter((x) => x.day_number === chosenDay && !x.is_meal_slot)) {
      replaceSelect.appendChild(
        el("option", {
          value: it.id,
          dataset: { start: it.start_time, end: it.end_time },
          text: `Thay cho: ${it.start_time} - ${it.end_time} · ${it.place_name} (đẩy về Dự phòng)`,
        })
      );
    }
  }

  daySelect.addEventListener("change", rebuildReplaceOptions);
  replaceSelect.addEventListener("change", () => {
    const opt = replaceSelect.selectedOptions[0];
    if (opt && opt.dataset.start && opt.dataset.end) {
      startInput.value = opt.dataset.start;
      endInput.value = opt.dataset.end;
    }
  });
  rebuildReplaceOptions();

  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const submitBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("calendar", 16),
    el("span", { text: "Xác nhận đưa vào lịch trình" })
  );

  const form = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.classList.add("hidden");
        submitBtn.disabled = true;
        const chosenDay = Number(daySelect.value);
        try {
          await apiPost(`/api/trip-items/${backupItem.id}/promote`, {
            day_number: chosenDay,
            start_time: startInput.value,
            end_time: endInput.value,
            replace_item_id: replaceSelect.value ? Number(replaceSelect.value) : null,
          });
          ctx.closeSheet();
          ctx.toastOk(`Đã đưa "${backupItem.place_name}" vào Ngày ${chosenDay}`);
          onPromoted(chosenDay);
        } catch (err) {
          errorBox.textContent = err.message || "Không thể đưa địa điểm vào lịch";
          errorBox.classList.remove("hidden");
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    errorBox,
    el("p", { className: "m-0 text-sm", text: `Đưa "${backupItem.place_name}" vào lịch trình chính:` }),
    el("div", null, el("label", { className: "ft-label", for: "pr-replace", text: "Thay thế điểm đang gặp sự cố (tùy chọn)" }), Object.assign(replaceSelect, { id: "pr-replace" })),
    el(
      "div",
      { className: "grid grid-cols-3 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "pr-day", text: "Ngày" }), Object.assign(daySelect, { id: "pr-day" })),
      el("div", null, el("label", { className: "ft-label", for: "pr-start", text: "Bắt đầu" }), Object.assign(startInput, { id: "pr-start" })),
      el("div", null, el("label", { className: "ft-label", for: "pr-end", text: "Kết thúc" }), Object.assign(endInput, { id: "pr-end" }))
    ),
    el(
      "div",
      { className: "pt-1 space-y-2" },
      submitBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Hủy" }))
    )
  );

  ctx.openSheet("Đưa địa điểm dự phòng vào lịch", form, triggerEl);
}

function openEditTripHeaderSheet(trip, ctx, onSaved, triggerEl = null) {
  const titleInput = el("input", { type: "text", name: "title", autocomplete: "off", className: "ft-input", value: trip.title, maxLength: 200 });
  const dateInput = el("input", { type: "date", name: "start_date", className: "ft-input tabular-nums", value: trip.start_date });
  const arrInput = el("input", { type: "time", name: "arrival_time", className: "ft-input tabular-nums", value: trip.arrival_time });
  const depInput = el("input", { type: "time", name: "departure_time", className: "ft-input tabular-nums", value: trip.departure_time });
  const budgetInput = el("input", {
    type: "number",
    name: "budget_total",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    step: "100000",
    className: "ft-input tabular-nums",
    value: trip.budget_total ?? "",
    placeholder: "Để trống nếu không giới hạn…",
  });
  const lodgingInput = el("input", { type: "text", name: "lodging", autocomplete: "off", className: "ft-input", value: trip.lodging || "", maxLength: 300 });
  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    el("span", { text: "Lưu thông tin chuyến đi" })
  );

  const form = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.classList.add("hidden");
        saveBtn.disabled = true;
        try {
          const bRaw = budgetInput.value.trim();
          await apiPatch(`/api/trips/${trip.id}`, {
            title: titleInput.value.trim(),
            start_date: dateInput.value,
            arrival_time: arrInput.value,
            departure_time: depInput.value,
            budget_total: bRaw === "" ? null : Number(bRaw),
            lodging: lodgingInput.value.trim() || null,
          });
          ctx.closeSheet();
          ctx.toastOk("Đã cập nhật thông tin chuyến đi");
          onSaved();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể cập nhật chuyến đi";
          errorBox.classList.remove("hidden");
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    errorBox,
    el("div", null, el("label", { className: "ft-label", for: "tr-title", text: "Tên chuyến đi" }), Object.assign(titleInput, { id: "tr-title" })),
    el(
      "div",
      { className: "grid grid-cols-3 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "tr-date", text: "Ngày đi" }), Object.assign(dateInput, { id: "tr-date" })),
      el("div", null, el("label", { className: "ft-label", for: "tr-arr", text: "Giờ đến" }), Object.assign(arrInput, { id: "tr-arr" })),
      el("div", null, el("label", { className: "ft-label", for: "tr-dep", text: "Giờ về" }), Object.assign(depInput, { id: "tr-dep" }))
    ),
    el("div", null, el("label", { className: "ft-label", for: "tr-budget", text: "Tổng ngân sách đoàn (VNĐ)" }), Object.assign(budgetInput, { id: "tr-budget" })),
    el("div", null, el("label", { className: "ft-label", for: "tr-lodging", text: "Khách sạn / Chỗ ở đã đặt" }), Object.assign(lodgingInput, { id: "tr-lodging" })),
    el(
      "div",
      { className: "pt-1 space-y-2" },
      saveBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Đóng" }))
    )
  );

  ctx.openSheet("Sửa thông tin chuyến đi", form, triggerEl);
}

function openDeleteTripConfirmSheet(trip, ctx, triggerEl = null) {
  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const delBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-danger w-full",
      onClick: async () => {
        delBtn.disabled = true;
        try {
          await apiDelete(`/api/trips/${trip.id}`);
          ctx.closeSheet();
          ctx.toastOk(`Đã xóa chuyến "${trip.title}"`);
          ctx.navigate("trips");
        } catch (err) {
          errorBox.textContent = err.message || "Không thể xóa chuyến đi";
          errorBox.classList.remove("hidden");
          delBtn.disabled = false;
        }
      },
    },
    icon("trash", 16),
    el("span", { text: "Xác nhận xóa vĩnh viễn chuyến đi" })
  );

  const body = el(
    "div",
    { className: "p-4 space-y-3" },
    errorBox,
    el("p", {
      className: "m-0 text-sm",
      text: `Bạn có chắc muốn xóa chuyến "${trip.title}"? Các địa điểm đã lưu trong Kho địa điểm chung của gia đình vẫn được giữ nguyên.`,
    }),
    delBtn,
    el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Giữ lại" }))
  );

  ctx.openSheet("Xóa chuyến đi", body, triggerEl);
}
