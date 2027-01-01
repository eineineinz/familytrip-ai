// Screens: Home (Chuyến đi) & Trip Detail (Lịch trình khung giờ · Ăn uống & Cà phê · Địa điểm dự phòng)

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

function renderTripMetaBadges(trip) {
  const badges = [];
  const timing = computeTripTiming(trip.start_date, trip.days);
  if (trip.status === "generating") {
    badges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Đang tạo bằng AI" }));
  } else if (trip.status === "failed") {
    badges.push(el("span", { className: "ft-badge ft-badge-error", text: "Tạm dừng · Cần thử lại" }));
  } else if (timing.state === "upcoming" || timing.state === "ongoing") {
    badges.push(el("span", { className: "ft-badge ft-badge-ok", text: timing.label }));
  } else if (timing.label) {
    badges.push(el("span", { className: "ft-badge", text: timing.label }));
  }

  const groupParts = [`${trip.adults} người lớn`];
  if (trip.children > 0) groupParts.push(`${trip.children} trẻ em`);
  if (trip.elderly > 0) groupParts.push(`${trip.elderly} người lớn tuổi`);
  badges.push(el("span", { className: "ft-badge", text: groupParts.join(" · ") }));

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
  return el("div", { className: "flex flex-wrap gap-1.5 mt-2" }, badges);
}

export async function renderTripsHome(container, ctx) {
  clearNode(container);
  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el("div", { className: "flex items-center justify-between gap-2 mb-3" },
        el("h1", { className: "ft-h1", text: "Chuyến đi gia đình" }),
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
        el("p", { className: "m-0", text: err.message || "Không thể tải danh sách chuyến đi." }),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn",
            onClick: () => renderTripsHome(container, ctx),
          },
          icon("refresh", 15),
          el("span", { text: "Thử lại" })
        )
      )
    );
    return;
  }

  clearNode(container);

  const header = el(
    "div",
    { className: "flex items-center justify-between gap-3 mb-4 flex-wrap" },
    el(
      "div",
      null,
      el("h1", { className: "ft-h1", text: "Chuyến đi gia đình" }),
      el("p", { className: "ft-muted m-0 mt-0.5", text: "Lịch trình khung giờ, danh sách ăn uống/cà phê và điểm dự phòng" })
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
  );
  container.appendChild(header);

  if (trips.length === 0) {
    container.appendChild(
      el(
        "section",
        { className: "ft-panel p-6 text-center space-y-3" },
        el("h2", { className: "ft-h2", text: "Chưa có chuyến đi nào" }),
        el("p", {
          className: "ft-muted m-0 max-w-md mx-auto",
          text: "Bạn có thể góp trước các quán ăn, quán cà phê hoặc điểm check-in vào Kho địa điểm, hoặc bấm Tạo chuyến mới để AI gợi ý lịch trình ngay.",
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
            el("span", { text: "Tạo chuyến đi đầu tiên" })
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

  // Separate generating/upcoming highlight vs remaining trips
  const activeGen = trips.filter((t) => t.status !== "ready");
  const readyTrips = trips.filter((t) => t.status === "ready");

  const upcomingReady = readyTrips
    .map((t) => ({ trip: t, timing: computeTripTiming(t.start_date, t.days) }))
    .filter((x) => x.timing.state === "upcoming" || x.timing.state === "ongoing")
    .sort((a, b) => a.trip.start_date.localeCompare(b.trip.start_date));

  const highlightedTrip = upcomingReady.length > 0 ? upcomingReady[0].trip : null;
  const otherTrips = readyTrips.filter((t) => !highlightedTrip || t.id !== highlightedTrip.id);

  const leftCol = el("div", { className: "space-y-3" });
  const rightCol = el("div", { className: "space-y-3" });

  for (const genTrip of activeGen) {
    leftCol.appendChild(
      el(
        "section",
        { className: "ft-panel p-4 space-y-2.5" },
        el(
          "div",
          { className: "flex items-start justify-between gap-2" },
          el("div", null,
            el("h2", { className: "ft-h2", text: genTrip.title }),
            el("p", {
              className: "ft-muted m-0 mt-0.5",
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
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-primary w-full",
            onClick: () => ctx.openTrip(genTrip.id),
          },
          icon("refresh", 15),
          el("span", { text: genTrip.status === "failed" ? "Mở để thử lại bước đang dở" : "Xem tiến độ tạo lịch" })
        )
      )
    );
  }

  if (highlightedTrip) {
    const timing = computeTripTiming(highlightedTrip.start_date, highlightedTrip.days);
    const destText = `${highlightedTrip.area ? `${highlightedTrip.area}, ` : ""}${highlightedTrip.province}`;
    const costText = formatVnd(highlightedTrip.computed_total_cost) || "0\u00A0đ";
    const budgetText = highlightedTrip.budget_total ? ` / Ngân sách ${formatVnd(highlightedTrip.budget_total)}` : "";

    leftCol.appendChild(
      el(
        "section",
        { className: "ft-panel p-4 space-y-3" },
        el(
          "div",
          { className: "flex items-center justify-between gap-2 flex-wrap" },
          el("span", { className: "ft-badge ft-badge-ok", text: `Chuyến sắp tới · ${timing.label}` }),
          el("span", {
            className: "ft-muted tabular-nums",
            text: `${formatDateVi(highlightedTrip.start_date)} · ${highlightedTrip.days} ngày`,
          })
        ),
        el(
          "div",
          null,
          el("h2", { className: "ft-h1", text: highlightedTrip.title }),
          el("p", { className: "ft-muted m-0 mt-0.5", text: destText }),
          renderTripMetaBadges(highlightedTrip)
        ),
        el(
          "div",
          { className: "ft-panel-subtle p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs" },
          el("span", {
            text: `${highlightedTrip.items_count || 0} mục lịch · ${highlightedTrip.food_count || 0} quán ăn/cà phê · ${highlightedTrip.backup_count || 0} dự phòng`,
          }),
          el("span", { className: "tabular-nums", text: `Dự kiến: ${costText}${budgetText}` })
        ),
        highlightedTrip.over_budget && highlightedTrip.budget_warning
          ? el("div", { className: "ft-alert ft-alert-warn", text: highlightedTrip.budget_warning })
          : null,
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-primary w-full",
            onClick: () => ctx.openTrip(highlightedTrip.id),
          },
          icon("calendar", 16),
          el("span", { text: "Mở lịch trình & danh sách quán" })
        )
      )
    );
  }

  const listPanel = el(
    "section",
    { className: "ft-panel" },
    el(
      "div",
      { className: "ft-panel-header" },
      el("h2", { className: "ft-h3", text: highlightedTrip ? "Các chuyến khác & Đã đi" : "Danh sách chuyến đi" }),
      el("span", { className: "ft-muted", text: `${otherTrips.length} chuyến` })
    )
  );

  if (otherTrips.length === 0) {
    listPanel.appendChild(
      el("div", {
        className: "p-4 ft-muted",
        text: "Chưa có chuyến đi cũ hoặc chuyến đi nào khác.",
      })
    );
  } else {
    const ul = el("ul", { className: "ft-list" });
    for (const t of otherTrips) {
      const timing = computeTripTiming(t.start_date, t.days);
      const dest = `${t.area ? `${t.area}, ` : ""}${t.province}`;
      ul.appendChild(
        el(
          "li",
          { className: "ft-row flex items-center justify-between gap-3 flex-wrap" },
          el(
            "div",
            { className: "min-w-0 flex-1" },
            el(
              "div",
              { className: "flex items-center gap-2 flex-wrap" },
              el("span", { className: "font-medium", text: t.title }),
              el("span", {
                className: timing.state === "past" ? "ft-badge" : "ft-badge ft-badge-ok",
                text: timing.label,
              })
            ),
            el("p", {
              className: "ft-muted m-0 mt-0.5 tabular-nums",
              text: `${dest} · ${formatDateVi(t.start_date)} (${t.days} ngày) · ${t.items_count || 0} mục lịch · ${t.food_count || 0} quán`,
            })
          ),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-sm",
              onClick: () => ctx.openTrip(t.id),
            },
            icon("calendar", 14),
            el("span", { text: "Xem" })
          )
        )
      );
    }
    listPanel.appendChild(ul);
  }

  rightCol.appendChild(listPanel);

  if (leftCol.childNodes.length > 0) {
    container.appendChild(el("div", { className: "ft-two-col" }, leftCol, rightCol));
  } else {
    container.appendChild(rightCol);
  }
}

// --- TRIP DETAIL SCREEN ---

export async function renderTripDetail(container, tripId, ctx, viewState = {}) {
  clearNode(container);
  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el("div", { className: "ft-skeleton" }),
      el("div", { className: "ft-skeleton" })
    )
  );

  let trip;
  try {
    const res = await apiGet(`/api/trips/${tripId}`);
    trip = res.trip;
  } catch (err) {
    clearNode(container);
    container.appendChild(
      el(
        "div",
        { className: "ft-alert ft-alert-error space-y-2", role: "alert" },
        el("p", { className: "m-0", text: err.message || "Không thể tải chi tiết chuyến đi." }),
        el(
          "div",
          { className: "flex gap-2" },
          el(
            "button",
            {
              type: "button",
              className: "ft-btn",
              onClick: () => renderTripDetail(container, tripId, ctx, viewState),
            },
            icon("refresh", 14),
            el("span", { text: "Thử lại" })
          ),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn",
              onClick: () => ctx.navigate("trips"),
            },
            icon("chevronLeft", 14),
            el("span", { text: "Quay lại danh sách" })
          )
        )
      )
    );
    return;
  }

  if (trip.status !== "ready") {
    renderGeneratingPipelineView(container, trip, ctx);
    return;
  }

  const activeDay = Math.min(Math.max(1, viewState.activeDay || 1), trip.days);
  const mobileSection = viewState.mobileSection || "timeline"; // "timeline" | "food_list" | "backup"
  const foodFilter = viewState.foodFilter || "all"; // "all" | "food" | "cafe" | "unchecked"

  const rerender = (patch = {}) =>
    renderTripDetail(container, tripId, ctx, {
      activeDay,
      mobileSection,
      foodFilter,
      ...patch,
    });

  clearNode(container);

  // Top Header + Summary Bar
  const destLabel = `${trip.area ? `${trip.area}, ` : ""}${trip.province}`;
  const transportLabel = trip.transport ? ` · ${TRANSPORT_LABELS[trip.transport] || trip.transport}` : "";
  const paceLabel = trip.pace ? ` · Nhịp độ: ${PACE_LABELS[trip.pace] || trip.pace}` : "";

  const topActions = [
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: () => openEditTripHeaderSheet(trip, ctx, () => rerender()),
      },
      icon("edit", 14),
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
          onClick: () => openDeleteTripConfirmSheet(trip, ctx),
        },
        icon("trash", 14),
        el("span", { text: "Xóa chuyến" })
      )
    );
  }

  const headerBlock = el(
    "div",
    { className: "space-y-3 mb-4" },
    el(
      "div",
      { className: "flex items-center justify-between gap-2 flex-wrap" },
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: () => ctx.navigate("trips"),
        },
        icon("chevronLeft", 15),
        el("span", { text: "Chuyến đi" })
      ),
      el("div", { className: "flex items-center gap-1.5 flex-wrap" }, topActions)
    ),
    el(
      "section",
      { className: "ft-panel p-3.5 space-y-2.5" },
      el(
        "div",
        { className: "flex items-start justify-between gap-3 flex-wrap" },
        el(
          "div",
          null,
          el("h1", { className: "ft-h1", text: trip.title }),
          el("p", {
            className: "ft-muted m-0 mt-0.5 tabular-nums",
            text: `${destLabel} · Khởi hành ${formatDateVi(trip.start_date)} (${trip.days} ngày, đến ${trip.arrival_time} / về ${trip.departure_time})${transportLabel}${paceLabel}`,
          }),
          trip.lodging
            ? el("p", { className: "ft-muted m-0 mt-0.5", text: `Lưu trú: ${trip.lodging}` })
            : null,
          renderTripMetaBadges(trip)
        ),
        el(
          "div",
          { className: "ft-panel-subtle px-3 py-2 text-right tabular-nums" },
          el("div", { className: "ft-muted", text: "Tổng chi phí lịch trình" }),
          el("div", {
            className: "font-medium text-sm",
            text: formatVnd(trip.computed_total_cost) || "0\u00A0đ",
          }),
          trip.budget_total !== null && trip.budget_total !== undefined
            ? el("div", {
                className: "ft-muted",
                text: `Ngân sách: ${formatVnd(trip.budget_total)}`,
              })
            : el("div", { className: "ft-muted", text: "Chưa đặt trần ngân sách" })
        )
      ),
      trip.over_budget && trip.budget_warning
        ? el("div", { className: "ft-alert ft-alert-warn", role: "status", text: trip.budget_warning })
        : null
    )
  );
  container.appendChild(headerBlock);

  const timelineItems = trip.items || [];
  const foodItems = trip.food_items || [];
  const backupItems = trip.backup_items || [];

  // Mobile 3-section switcher (< 900px only)
  const mobileSwitcher = el(
    "div",
    { className: "ft-mobile-only ft-tabs-bar mb-3", role: "tablist", "aria-label": "Chế độ xem trong chuyến đi" },
    [
      ["timeline", "calendar", `Lịch trình (${timelineItems.length})`],
      ["food_list", "coffee", `Ăn uống & Cà phê (${foodItems.length})`],
      ["backup", "lifeBuoy", `Dự phòng (${backupItems.length})`],
    ].map(([secKey, icName, label]) =>
      el(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": mobileSection === secKey ? "true" : "false",
          className: `ft-chip flex-1 justify-center ${mobileSection === secKey ? "is-active" : ""}`,
          onClick: () => rerender({ mobileSection: secKey }),
        },
        icon(icName, 15),
        el("span", { text: label })
      )
    )
  );
  container.appendChild(mobileSwitcher);

  // Build Left Column: Timeline by Day
  const timelinePanel = buildTimelinePanel(trip, timelineItems, activeDay, ctx, rerender);

  // Build Right Column: Food & Cafe List + Backup Places List
  const foodPanel = buildFoodPanel(trip, foodItems, foodFilter, ctx, rerender);
  const backupPanel = buildBackupPanel(trip, backupItems, timelineItems, activeDay, ctx, rerender);

  // Responsive visibility: on < 900px show selected mobileSection; on >= 900px show both columns side by side
  if (mobileSection !== "timeline") {
    timelinePanel.classList.add("ft-mobile-inactive");
  }
  if (mobileSection !== "food_list") {
    foodPanel.classList.add("ft-mobile-inactive");
  }
  if (mobileSection !== "backup") {
    backupPanel.classList.add("ft-mobile-inactive");
  }

  const rightColumn = el("div", { className: "space-y-4", id: "trip-side-lists" }, foodPanel, backupPanel);
  container.appendChild(el("div", { className: "ft-two-col" }, timelinePanel, rightColumn));
}

function buildTimelinePanel(trip, timelineItems, activeDay, ctx, rerender) {
  const dayTabs = el("div", { className: "ft-tabs-bar px-3.5 pt-2.5 pb-2 border-b border-[var(--color-border-subtle)]" });
  for (let d = 1; d <= trip.days; d++) {
    const dayDate = formatDateVi(addDaysIso(trip.start_date, d - 1)).slice(0, 5);
    const countOnDay = timelineItems.filter((it) => it.day_number === d).length;
    dayTabs.appendChild(
      el(
        "button",
        {
          type: "button",
          className: `ft-chip ${d === activeDay ? "is-active" : ""}`,
          "aria-pressed": d === activeDay ? "true" : "false",
          onClick: () => rerender({ activeDay: d }),
        },
        el("span", { className: "tabular-nums", text: `Ngày ${d} (${dayDate}) · ${countOnDay}` })
      )
    );
  }

  const dayItems = timelineItems.filter((it) => it.day_number === activeDay);
  const ul = el("ul", { className: "ft-list" });

  if (dayItems.length === 0) {
    ul.appendChild(
      el("li", {
        className: "p-4 ft-muted",
        text: `Ngày ${activeDay} chưa có mục nào. Bấm "+ Thêm mục" để bổ sung điểm đi hoặc khung giờ ăn uống.`,
      })
    );
  } else {
    dayItems.forEach((item, idx) => {
      ul.appendChild(
        renderTimelineRow(item, idx, dayItems.length, trip, ctx, rerender)
      );
    });
  }

  return el(
    "section",
    { className: "ft-panel" },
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
        { className: "flex items-center gap-1.5" },
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm",
            onClick: () => openAddItemSheet(trip, "timeline", activeDay, true, ctx, () => rerender()),
          },
          icon("coffee", 13),
          el("span", { text: "+ Khung giờ ăn/cafe" })
        ),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm ft-btn-primary",
            onClick: () => openAddItemSheet(trip, "timeline", activeDay, false, ctx, () => rerender()),
          },
          icon("plus", 13),
          el("span", { text: "+ Thêm điểm" })
        )
      )
    ),
    dayTabs,
    ul
  );
}

function renderTimelineRow(item, idx, totalInDay, trip, ctx, rerender) {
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
    onChange: async (e) => {
      try {
        await apiPatch(`/api/trip-items/${item.id}/check`, { is_checked: e.target.checked });
        rerender();
      } catch (err) {
        e.target.checked = !e.target.checked;
        ctx.toastError(err.message);
      }
    },
  });

  const badges = [];
  if (isSlot) {
    badges.push(el("span", { className: "ft-badge", text: "Khung giờ mở" }));
  } else {
    badges.push(el("span", { className: "ft-badge", text: CATEGORY_LABELS[item.category] || item.category }));
    badges.push(el("span", { className: "ft-badge", text: SOURCE_LABELS[item.source] || item.source }));
    if (item.is_unverified) {
      badges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Chưa kiểm chứng" }));
    }
  }
  const vnd = formatVnd(item.cost_total);
  if (vnd) {
    badges.push(el("span", { className: "ft-badge tabular-nums", text: vnd }));
  }

  const actions = [];
  if (isSlot) {
    actions.push(
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: () => {
            rerender({ mobileSection: "food_list" });
            const elFood = document.getElementById("panel-food-list");
            if (elFood) elFood.scrollIntoView({ behavior: "smooth", block: "nearest" });
          },
        },
        icon("coffee", 13),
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
          icon("mapPin", 13),
          el("span", { text: "Chỉ đường" })
        )
      );
    }
    const safeSrc = safeHttpUrl(item.source_url || item.reference_url);
    if (safeSrc) {
      actions.push(
        el(
          "a",
          {
            href: safeSrc,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "ft-btn ft-btn-sm",
          },
          icon("externalLink", 13),
          el("span", { text: "Nguồn" })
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
        onClick: () => openEditItemSheet(item, trip, ctx, () => rerender()),
      },
      icon("edit", 13),
      el("span", { text: "Sửa" })
    )
  );

  if (idx > 0) {
    actions.push(
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: async () => {
            try {
              await apiPost(`/api/trip-items/${item.id}/reorder`, { direction: "up" });
              rerender();
            } catch (err) {
              ctx.toastError(err.message);
            }
          },
        },
        icon("arrowUp", 13),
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
          onClick: async () => {
            try {
              await apiPost(`/api/trip-items/${item.id}/reorder`, { direction: "down" });
              rerender();
            } catch (err) {
              ctx.toastError(err.message);
            }
          },
        },
        icon("arrowDown", 13),
        el("span", { text: "Xuống" })
      )
    );
  }

  actions.push(
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: () => handleDeleteItemWithUndo(item, trip.id, ctx, rerender),
      },
      icon("trash", 13),
      el("span", { text: "Xóa" })
    )
  );

  return el(
    "li",
    { className: rowClass },
    el(
      "div",
      { className: "flex items-start gap-2.5" },
      checkbox,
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
              text: `${item.start_time} – ${item.end_time}`,
            }),
            el("span", { className: "ft-item-title font-medium", text: item.place_name })
          ),
          el("div", { className: "flex flex-wrap gap-1" }, badges)
        ),
        !isSlot && item.address
          ? el("p", { className: "ft-muted m-0", text: `Địa chỉ: ${item.address}` })
          : null,
        item.travel_note
          ? el("p", { className: "ft-muted m-0", text: item.travel_note })
          : null,
        item.notes
          ? el("p", { className: "m-0 text-[0.8125rem] text-[var(--color-ink-secondary)]", text: item.notes })
          : null,
        el("div", { className: "flex flex-wrap gap-1.5 pt-1" }, actions)
      )
    )
  );
}

function isCafeText(item) {
  const hay = `${item.place_name || ""} ${item.travel_note || ""} ${item.notes || ""}`.toLowerCase();
  return hay.includes("cà phê") || hay.includes("ca phe") || hay.includes("cafe") || hay.includes("coffee") || hay.includes("trà");
}

function buildFoodPanel(trip, foodItems, foodFilter, ctx, rerender) {
  const filterBar = el(
    "div",
    { className: "ft-tabs-bar px-3.5 pt-2 pb-2 border-b border-[var(--color-border-subtle)]" },
    [
      ["all", `Tất cả (${foodItems.length})`],
      ["food", "Quán ăn / Đặc sản"],
      ["cafe", "Cà phê / Nước"],
      ["unchecked", "Chưa ghé"],
    ].map(([fKey, label]) =>
      el(
        "button",
        {
          type: "button",
          className: `ft-chip ${foodFilter === fKey ? "is-active" : ""}`,
          "aria-pressed": foodFilter === fKey ? "true" : "false",
          onClick: () => rerender({ foodFilter: fKey }),
        },
        el("span", { text: label })
      )
    )
  );

  const visible = foodItems.filter((it) => {
    if (foodFilter === "unchecked") return !it.is_checked;
    if (foodFilter === "cafe") return isCafeText(it);
    if (foodFilter === "food") return !isCafeText(it);
    return true;
  });

  const ul = el("ul", { className: "ft-list" });
  if (visible.length === 0) {
    ul.appendChild(
      el("li", {
        className: "p-4 ft-muted",
        text: "Chưa có quán nào trong bộ lọc này. Bấm '+ Thêm quán' để lưu quán ăn hoặc tiệm cà phê riêng cho chuyến đi.",
      })
    );
  } else {
    for (const item of visible) {
      ul.appendChild(renderChecklistSpotRow(item, "food_list", trip, [], 1, ctx, rerender));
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
        el("h2", { className: "ft-h3", text: "Danh sách Ăn uống & Cà phê" })
      ),
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm ft-btn-primary",
          onClick: () => openAddItemSheet(trip, "food_list", 1, false, ctx, () => rerender()),
        },
        icon("plus", 13),
        el("span", { text: "+ Thêm quán" })
      )
    ),
    filterBar,
    ul
  );
}

function buildBackupPanel(trip, backupItems, timelineItems, activeDay, ctx, rerender) {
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
      ul.appendChild(renderChecklistSpotRow(item, "backup", trip, timelineItems, activeDay, ctx, rerender));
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
        el("h2", { className: "ft-h3", text: "Địa điểm dự phòng (khi có sự cố)" })
      ),
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: () => openAddItemSheet(trip, "backup", activeDay, false, ctx, () => rerender()),
        },
        icon("plus", 13),
        el("span", { text: "+ Thêm dự phòng" })
      )
    ),
    ul
  );
}

function renderChecklistSpotRow(item, sectionKind, trip, timelineItems, activeDay, ctx, rerender) {
  const checkbox = el("input", {
    type: "checkbox",
    className: "ft-check",
    checked: item.is_checked,
    "aria-label": `Đánh dấu đã ghé ${item.place_name}`,
    onChange: async (e) => {
      try {
        await apiPatch(`/api/trip-items/${item.id}/check`, { is_checked: e.target.checked });
        rerender();
      } catch (err) {
        e.target.checked = !e.target.checked;
        ctx.toastError(err.message);
      }
    },
  });

  const badges = [
    el("span", { className: "ft-badge", text: SOURCE_LABELS[item.source] || item.source }),
  ];
  if (sectionKind === "food_list") {
    badges.unshift(el("span", { className: "ft-badge", text: isCafeText(item) ? "Cà phê" : "Ăn uống" }));
  }
  if (item.is_unverified) {
    badges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Chưa kiểm chứng" }));
  }
  const vnd = formatVnd(item.cost_total);
  if (vnd && item.cost_total > 0) {
    badges.push(el("span", { className: "ft-badge tabular-nums", text: vnd }));
  }

  const actions = [];
  if (sectionKind === "backup") {
    actions.push(
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm ft-btn-primary",
          onClick: () => openPromoteBackupSheet(item, trip, timelineItems, activeDay, ctx, () => rerender()),
        },
        icon("calendar", 13),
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
        icon("mapPin", 13),
        el("span", { text: "Chỉ đường" })
      )
    );
  }

  const safeSrc = safeHttpUrl(item.source_url || item.reference_url);
  if (safeSrc) {
    actions.push(
      el(
        "a",
        {
          href: safeSrc,
          target: "_blank",
          rel: "noopener noreferrer",
          className: "ft-btn ft-btn-sm",
        },
        icon("externalLink", 13),
        el("span", { text: "Nguồn" })
      )
    );
  }

  actions.push(
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: () => openEditItemSheet(item, trip, ctx, () => rerender()),
      },
      icon("edit", 13),
      el("span", { text: "Sửa" })
    ),
    el(
      "button",
      {
        type: "button",
        className: "ft-btn ft-btn-sm",
        onClick: () => handleDeleteItemWithUndo(item, trip.id, ctx, rerender),
      },
      icon("trash", 13),
      el("span", { text: "Xóa" })
    )
  );

  return el(
    "li",
    { className: `ft-row ${item.is_checked ? "ft-row-checked" : ""}` },
    el(
      "div",
      { className: "flex items-start gap-2.5" },
      checkbox,
      el(
        "div",
        { className: "min-w-0 flex-1 space-y-1" },
        el(
          "div",
          { className: "flex items-center justify-between gap-2 flex-wrap" },
          el("span", { className: "ft-item-title font-medium", text: item.place_name }),
          el("div", { className: "flex flex-wrap gap-1" }, badges)
        ),
        item.address
          ? el("p", { className: "ft-muted m-0", text: item.address })
          : null,
        item.travel_note
          ? el("p", { className: "ft-muted m-0", text: item.travel_note })
          : null,
        item.notes
          ? el("p", { className: "m-0 text-[0.8125rem] text-[var(--color-ink-secondary)]", text: item.notes })
          : null,
        el("div", { className: "flex flex-wrap gap-1.5 pt-1" }, actions)
      )
    )
  );
}

async function handleDeleteItemWithUndo(item, tripId, ctx, rerender) {
  try {
    const res = await apiDelete(`/api/trip-items/${item.id}`);
    const snap = res.deleted_item || item;
    rerender();
    ctx.showUndo(`Đã xóa "${snap.place_name}"`, async () => {
      await apiPost(`/api/trips/${tripId}/items`, {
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
      });
      rerender();
    });
  } catch (err) {
    ctx.toastError(err.message);
  }
}

// --- STEP-BY-STEP AI PIPELINE PROGRESS VIEW ---

function renderGeneratingPipelineView(container, initialTrip, ctx) {
  clearNode(container);

  const stagesOrder = [
    ["search", "Bước 1: Tìm địa điểm"],
    ["draft", "Bước 2: Dựng lịch trình & quán ăn"],
    ["review", "Bước 3: Rà soát lịch trình"],
  ];

  const timerText = el("span", { className: "ft-muted tabular-nums shrink-0 whitespace-nowrap", text: "0 giây" });
  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const retryBtn = el(
    "button",
    { type: "button", className: "ft-btn ft-btn-primary hidden" },
    icon("refresh", 15),
    el("span", { text: "Thử lại bước hiện tại" })
  );
  const stepsList = el("ul", { className: "ft-list" });

  function updateStageListUI(currentStage, status) {
    clearNode(stepsList);
    const currentIdx = stagesOrder.findIndex(([k]) => k === currentStage);
    stagesOrder.forEach(([key, label], idx) => {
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
          el("span", { className: idx === currentIdx ? "font-medium" : "", text: label }),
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
      icon("chevronLeft", 15),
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
            text: "Đang tạo lịch trình (khoảng 20–45 giây)",
          })
        ),
        timerText
      ),
      stepsList,
      el("div", { className: "p-3.5 space-y-2.5" }, errorBox, retryBtn)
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
      errorBox.textContent = err.message || "Không thể hoàn tất bước hiện tại.";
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

// --- BOTTOM SHEETS: EDIT ITEM (WITH 409 CONFLICT HANDLING), ADD ITEM, PROMOTE BACKUP, EDIT/DELETE TRIP ---

function openEditItemSheet(initialItem, trip, ctx, onSaved) {
  let workingVersion = initialItem.version;
  const isTimeline = (initialItem.item_section || "timeline") === "timeline";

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
    value: initialItem.travel_note || "",
    maxLength: 500,
    placeholder: isTimeline ? "Ghi chú di chuyển / khu vực…" : "Phân loại (ví dụ: Cà phê · Khu trung tâm)…",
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
    icon("check", 16),
    el("span", { text: "Lưu thay đổi" })
  );

  async function submitPatch(versionToUse) {
    errorBox.classList.add("hidden");
    conflictBox.classList.add("hidden");
    saveBtn.disabled = true;

    const costRaw = costInput.value.trim();
    const payload = {
      version: versionToUse,
      place_name: nameInput.value.trim(),
      category: catSelect.value,
      cost_total: costRaw === "" ? null : Number(costRaw),
      address: addrInput.value.trim() || null,
      travel_note: travelInput.value.trim() || null,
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
            text: err.message || "Mục này vừa được một thiết bị khác cập nhật trước bạn.",
          })
        );
        const latestSummary = [
          `Tên mới nhất: ${latest.place_name}`,
          isTimeline ? `Giờ: Ngày ${latest.day_number} (${latest.start_time} – ${latest.end_time})` : null,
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
                  travelInput.value = latest.travel_note || "";
                  notesInput.value = latest.notes || "";
                  conflictBox.classList.add("hidden");
                },
              },
              icon("refresh", 13),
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
              icon("check", 13),
              el("span", { text: "Giữ bản của tôi & lưu tiếp" })
            )
          )
        );
        conflictBox.classList.remove("hidden");
      } else {
        errorBox.textContent = err.message || "Không thể lưu thay đổi.";
        errorBox.classList.remove("hidden");
      }
    } finally {
      saveBtn.disabled = false;
    }
  }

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
    el(
      "div",
      { className: "grid grid-cols-2 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "ed-cat", text: "Loại hình" }), Object.assign(catSelect, { id: "ed-cat" })),
      el("div", null, el("label", { className: "ft-label", for: "ed-cost", text: "Chi phí cả đoàn (VNĐ)" }), Object.assign(costInput, { id: "ed-cost" }))
    ),
    el("div", null, el("label", { className: "ft-label", for: "ed-addr", text: "Địa chỉ" }), Object.assign(addrInput, { id: "ed-addr" })),
    el("div", null, el("label", { className: "ft-label", for: "ed-travel", text: isTimeline ? "Khu vực / Di chuyển" : "Nhãn phân loại & Khu vực" }), Object.assign(travelInput, { id: "ed-travel" })),
    el("div", null, el("label", { className: "ft-label", for: "ed-notes", text: "Ghi chú" }), Object.assign(notesInput, { id: "ed-notes" })),
    el(
      "div",
      { className: "pt-1 space-y-2" },
      saveBtn,
      el(
        "button",
        { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() },
        el("span", { text: "Đóng" })
      )
    )
  );

  ctx.openSheet("Chỉnh sửa mục", form);
}

function openAddItemSheet(trip, itemSection, defaultDay, isMealSlotPreset, ctx, onAdded) {
  const isTimeline = itemSection === "timeline";
  const defaultCat = itemSection === "food_list" || isMealSlotPreset ? "an_uong" : "tham_quan";
  const defaultTitle = isMealSlotPreset ? "Khung giờ ăn trưa" : "";

  const nameInput = el("input", {
    type: "text",
    name: "place_name",
    autocomplete: "off",
    className: "ft-input",
    value: defaultTitle,
    maxLength: 200,
    placeholder: isMealSlotPreset
      ? "Ví dụ: Khung giờ ăn trưa / Khung giờ cà phê chiều…"
      : itemSection === "food_list"
      ? "Ví dụ: Bánh căn Nhà Chung / Cafe Lưng Chừng…"
      : "Tên địa điểm…",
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
    placeholder:
      itemSection === "food_list"
        ? "Ví dụ: Cà phê · Phường 3 hoặc Ăn sáng · Gần chợ…"
        : itemSection === "backup"
        ? "Khu vực / Tuyến đường…"
        : "Ghi chú di chuyển / khu vực…",
  });
  const notesInput = el("textarea", {
    name: "notes",
    className: "ft-textarea",
    maxLength: 1500,
    placeholder:
      itemSection === "backup"
        ? "Ví dụ: Dự phòng khi trời mưa hoặc khi điểm chính quá đông…"
        : "Ghi chú thêm (tùy chọn)…",
  });

  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("plus", 16),
    el("span", { text: "Thêm vào chuyến đi" })
  );

  const headingMap = {
    timeline: isMealSlotPreset ? "Thêm khung giờ Ăn uống / Cà phê" : "Thêm điểm vào lịch trình",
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
        try {
          await apiPost(`/api/trips/${trip.id}/items`, {
            item_section: itemSection,
            day_number: isTimeline ? Number(daySelect.value) : 1,
            start_time: isTimeline ? startInput.value : "00:00",
            end_time: isTimeline ? endInput.value : "23:59",
            place_name: nameInput.value.trim(),
            category: defaultCat,
            cost_total: costRaw === "" ? null : Number(costRaw),
            address: isMealSlotPreset ? null : addrInput.value.trim() || null,
            travel_note: travelInput.value.trim() || null,
            notes: notesInput.value.trim() || null,
          });
          ctx.closeSheet();
          onAdded();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể thêm mục mới.";
          errorBox.classList.remove("hidden");
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    errorBox,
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
    el("div", null, el("label", { className: "ft-label", for: "add-cost", text: "Chi phí dự kiến cả đoàn (VNĐ)" }), Object.assign(costInput, { id: "add-cost" })),
    !isMealSlotPreset
      ? el("div", null, el("label", { className: "ft-label", for: "add-addr", text: "Địa chỉ" }), Object.assign(addrInput, { id: "add-addr" }))
      : null,
    el("div", null, el("label", { className: "ft-label", for: "add-travel", text: itemSection === "food_list" ? "Phân loại (Ăn uống / Cà phê) & Khu vực" : "Khu vực / Di chuyển" }), Object.assign(travelInput, { id: "add-travel" })),
    el("div", null, el("label", { className: "ft-label", for: "add-notes", text: "Ghi chú" }), Object.assign(notesInput, { id: "add-notes" })),
    el(
      "div",
      { className: "pt-1 space-y-2" },
      saveBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Hủy" }))
    )
  );

  ctx.openSheet(headingMap[itemSection] || "Thêm mục", form);
}

function openPromoteBackupSheet(backupItem, trip, timelineItems, defaultDay, ctx, onPromoted) {
  const daySelect = el(
    "select",
    { className: "ft-select" },
    Array.from({ length: trip.days }, (_, i) =>
      el("option", { value: i + 1, selected: defaultDay === i + 1, text: `Ngày ${i + 1}` })
    )
  );
  const startInput = el("input", { type: "time", className: "ft-input tabular-nums", value: "14:30" });
  const endInput = el("input", { type: "time", className: "ft-input tabular-nums", value: "16:30" });
  const replaceSelect = el("select", { className: "ft-select" });

  function rebuildReplaceOptions() {
    clearNode(replaceSelect);
    replaceSelect.appendChild(el("option", { value: "", text: "-- Giữ nguyên các điểm cũ (chỉ chèn thêm) --" }));
    const chosenDay = Number(daySelect.value);
    for (const it of timelineItems.filter((x) => x.day_number === chosenDay && !x.is_meal_slot)) {
      replaceSelect.appendChild(
        el("option", {
          value: it.id,
          dataset: { start: it.start_time, end: it.end_time },
          text: `Thay cho: ${it.start_time}–${it.end_time} · ${it.place_name} (đẩy về Dự phòng)`,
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
        try {
          await apiPost(`/api/trip-items/${backupItem.id}/promote`, {
            day_number: Number(daySelect.value),
            start_time: startInput.value,
            end_time: endInput.value,
            replace_item_id: replaceSelect.value ? Number(replaceSelect.value) : null,
          });
          ctx.closeSheet();
          onPromoted();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể đưa địa điểm vào lịch.";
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

  ctx.openSheet("Đưa địa điểm dự phòng vào lịch", form);
}

function openEditTripHeaderSheet(trip, ctx, onSaved) {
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
    icon("check", 16),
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
          onSaved();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể cập nhật chuyến đi.";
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

  ctx.openSheet("Sửa thông tin chuyến đi", form);
}

function openDeleteTripConfirmSheet(trip, ctx) {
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
          ctx.navigate("trips");
        } catch (err) {
          errorBox.textContent = err.message || "Không thể xóa chuyến đi.";
          errorBox.classList.remove("hidden");
          delBtn.disabled = false;
        }
      },
    },
    icon("trash", 16),
    el("span", { text: "Xác nhận xóa vĩnh viễn chuyến đi này" })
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

  ctx.openSheet("Xóa chuyến đi", body);
}
