// Screen: Anonymous Shared Place Library (Kho địa điểm) — Quick Add, Diacritic Search, Filter Chips

import { apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import {
  CATEGORY_LABELS,
  SOURCE_LABELS,
  clearNode,
  el,
  formatVnd,
  icon,
  safeHttpUrl,
} from "./dom.js";

const VEG_LABELS = {
  unknown: "Chưa rõ",
  yes: "Có món chay",
  no: "Không có món chay",
};

export async function renderLibraryScreen(container, ctx, state = {}) {
  clearNode(container);

  const filters = {
    search: state.search || "",
    province: state.province || "",
    category: state.category || "",
    status: state.status || "",
  };

  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el("h1", { className: "ft-h1 mb-2", text: "Kho địa điểm chung" }),
      el("div", { className: "ft-skeleton" }),
      el("div", { className: "ft-skeleton" })
    )
  );

  let provinces = ctx.provinces || [];
  let places = [];
  try {
    if (provinces.length === 0) {
      const pRes = await apiGet("/api/provinces");
      provinces = pRes.provinces || [];
      ctx.provinces = provinces;
    }
    const params = new URLSearchParams();
    if (filters.province) params.set("province", filters.province);
    if (filters.category) params.set("category", filters.category);
    if (filters.status) params.set("status", filters.status);
    if (filters.search) params.set("search", filters.search);
    const qs = params.toString();
    const res = await apiGet(`/api/places${qs ? `?${qs}` : ""}`);
    places = res.places || [];
  } catch (err) {
    clearNode(container);
    container.appendChild(
      el(
        "div",
        { className: "ft-alert ft-alert-error space-y-2", role: "alert" },
        el("p", { className: "m-0", text: err.message || "Không thể tải kho địa điểm." }),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn",
            onClick: () => renderLibraryScreen(container, ctx, filters),
          },
          icon("refresh", 14),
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
      { className: "mb-4" },
      el("h1", { className: "ft-h1", text: "Kho địa điểm chung" }),
      el("p", {
        className: "ft-muted m-0 mt-0.5",
        text: "Kho lưu ẩn danh của cả nhà. Khi lập lịch, AI luôn ưu tiên địa điểm trong kho này trước khi tìm trên web.",
      })
    )
  );

  const reload = (patch = {}) =>
    renderLibraryScreen(container, ctx, { ...filters, ...patch });

  // Left Column: Quick Add Form (only Name + Province required; rest expandable)
  const quickAddPanel = buildQuickAddPanel(provinces, filters.province, ctx, () => reload());

  // Right Column: Search, Filter Chips, and Places List
  const listColumn = buildPlacesListColumn(places, provinces, filters, ctx, reload);

  container.appendChild(
    el("div", { className: "ft-two-col ft-two-col-library" }, quickAddPanel, listColumn)
  );
}

function buildQuickAddPanel(provinces, defaultProvince, ctx, onCreated) {
  const nameInput = el("input", {
    type: "text",
    id: "qa-name",
    className: "ft-input",
    maxLength: 200,
    required: true,
    placeholder: "Ví dụ: Bánh căn Nhà Chung / Cafe Lưng Chừng",
  });

  const provSelect = el(
    "select",
    { id: "qa-province", className: "ft-select", required: true },
    el("option", { value: "", text: "-- Chọn tỉnh / thành (34 đơn vị) --" }),
    provinces.map((p) => el("option", { value: p, selected: p === defaultProvince, text: p }))
  );

  const areaInput = el("input", {
    type: "text",
    id: "qa-area",
    className: "ft-input",
    maxLength: 120,
    placeholder: "Ví dụ: Đà Lạt, Vũng Tàu, Hội An…",
    autocomplete: "off",
  });
  const catSelect = el(
    "select",
    { id: "qa-cat", className: "ft-select" },
    Object.entries(CATEGORY_LABELS).map(([val, lbl]) => el("option", { value: val, text: lbl }))
  );
  const addrInput = el("input", { type: "text", id: "qa-addr", autocomplete: "off", className: "ft-input", maxLength: 500, placeholder: "Số nhà, đường, phường…" });
  const costInput = el("input", { type: "number", id: "qa-cost", inputmode: "numeric", min: "0", step: "1000", className: "ft-input tabular-nums", placeholder: "VNĐ / người" });
  const hoursInput = el("input", { type: "text", id: "qa-hours", autocomplete: "off", className: "ft-input", maxLength: 200, placeholder: "Ví dụ: 07:00 - 21:00" });
  const refUrlInput = el("input", { type: "url", id: "qa-url", autocomplete: "off", className: "ft-input", maxLength: 1000, placeholder: "https://facebook.com/…" });
  const vegSelect = el(
    "select",
    { id: "qa-veg", className: "ft-select" },
    Object.entries(VEG_LABELS).map(([k, v]) => el("option", { value: k, text: v }))
  );
  const kidCheck = el("input", { type: "checkbox", id: "qa-kid", className: "ft-check" });
  const elderlyCheck = el("input", { type: "checkbox", id: "qa-elderly", className: "ft-check" });
  const notesInput = el("textarea", { id: "qa-notes", autocomplete: "off", className: "ft-textarea", maxLength: 2000, placeholder: "Món ngon nên gọi, lưu ý chỗ đậu xe, đường đi…" });

  const expandableBox = el(
    "div",
    { className: "hidden space-y-2.5 pt-2 border-t border-[var(--color-border-subtle)]" },
    el(
      "div",
      { className: "grid grid-cols-2 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "qa-area", text: "Khu vực / Thành phố" }), areaInput),
      el("div", null, el("label", { className: "ft-label", for: "qa-cat", text: "Loại hình" }), catSelect)
    ),
    el("div", null, el("label", { className: "ft-label", for: "qa-addr", text: "Địa chỉ" }), addrInput),
    el(
      "div",
      { className: "grid grid-cols-2 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "qa-cost", text: "Giá / người (VNĐ)" }), costInput),
      el("div", null, el("label", { className: "ft-label", for: "qa-hours", text: "Giờ mở cửa" }), hoursInput)
    ),
    el("div", null, el("label", { className: "ft-label", for: "qa-veg", text: "Lựa chọn món chay" }), vegSelect),
    el(
      "div",
      { className: "flex flex-wrap gap-4 pt-1" },
      el("label", { className: "flex items-center gap-2 text-xs cursor-pointer", for: "qa-kid" }, kidCheck, el("span", { text: "Hợp trẻ nhỏ" })),
      el("label", { className: "flex items-center gap-2 text-xs cursor-pointer", for: "qa-elderly" }, elderlyCheck, el("span", { text: "Hợp người lớn tuổi" }))
    ),
    el("div", null, el("label", { className: "ft-label", for: "qa-url", text: "Link tham khảo (Facebook/Web)" }), refUrlInput),
    el("div", null, el("label", { className: "ft-label", for: "qa-notes", text: "Ghi chú kinh nghiệm" }), notesInput)
  );

  let expanded = false;
  const toggleBtnText = el("span", { text: "Mở rộng chi tiết (loại hình, giá, địa chỉ…)" });
  const toggleBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-sm w-full",
      "aria-expanded": "false",
      onClick: () => {
        expanded = !expanded;
        expandableBox.classList.toggle("hidden", !expanded);
        toggleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
        toggleBtnText.textContent = expanded ? "Thu gọn chi tiết" : "Mở rộng chi tiết (loại hình, giá, địa chỉ…)";
      },
    },
    icon("chevronDown", 14),
    toggleBtnText
  );

  const feedbackBox = el("div", { className: "ft-alert hidden", role: "status" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("plus", 15),
    el("span", { text: "Lưu vào kho gia đình" })
  );

  const form = el(
    "form",
    {
      className: "p-3.5 space-y-2.5",
      onSubmit: async (e) => {
        e.preventDefault();
        feedbackBox.classList.add("hidden");
        if (!nameInput.value.trim() || !provSelect.value) {
          feedbackBox.className = "ft-alert ft-alert-error";
          feedbackBox.textContent = "Vui lòng nhập Tên địa điểm và chọn Tỉnh/Thành.";
          feedbackBox.classList.remove("hidden");
          return;
        }
        saveBtn.disabled = true;
        try {
          const costRaw = costInput.value.trim();
          await apiPost("/api/places", {
            name: nameInput.value.trim(),
            province: provSelect.value,
            area: areaInput.value.trim() || null,
            category: catSelect.value,
            address: addrInput.value.trim() || null,
            cost_per_person: costRaw === "" ? null : Number(costRaw),
            opening_hours: hoursInput.value.trim() || null,
            vegetarian_options: vegSelect.value,
            kid_friendly: kidCheck.checked ? true : null,
            elderly_friendly: elderlyCheck.checked ? true : null,
            reference_url: refUrlInput.value.trim() || null,
            notes: notesInput.value.trim() || null,
          });
          onCreated();
        } catch (err) {
          feedbackBox.className = "ft-alert ft-alert-error";
          feedbackBox.textContent = err.message || "Không thể lưu địa điểm.";
          feedbackBox.classList.remove("hidden");
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    feedbackBox,
    el("div", null, el("label", { className: "ft-label", for: "qa-name", text: "Tên địa điểm *" }), nameInput),
    el("div", null, el("label", { className: "ft-label", for: "qa-province", text: "Tỉnh / Thành phố *" }), provSelect),
    toggleBtn,
    expandableBox,
    saveBtn
  );

  return el(
    "section",
    { className: "ft-panel" },
    el(
      "div",
      { className: "ft-panel-header" },
      el("h2", { className: "ft-h3", text: "Thêm nhanh địa điểm" })
    ),
    form
  );
}

function buildPlacesListColumn(places, provinces, filters, ctx, reload) {
  const searchInput = el("input", {
    type: "search",
    className: "ft-input",
    value: filters.search,
    placeholder: "Tìm không dấu (ví dụ: banh can, da lat, ca phe…)",
    autocomplete: "off",
    "aria-label": "Tìm kiếm địa điểm không phân biệt dấu",
  });

  const provFilter = el(
    "select",
    { className: "ft-select", "aria-label": "Lọc theo tỉnh thành" },
    el("option", { value: "", text: "Tất cả 34 tỉnh/thành" }),
    provinces.map((p) => el("option", { value: p, selected: p === filters.province, text: p }))
  );

  const searchForm = el(
    "form",
    {
      className: "grid grid-cols-1 sm:grid-cols-[1fr_200px_auto] gap-2",
      onSubmit: (e) => {
        e.preventDefault();
        reload({ search: searchInput.value.trim(), province: provFilter.value });
      },
    },
    searchInput,
    provFilter,
    el(
      "button",
      { type: "submit", className: "ft-btn ft-btn-primary" },
      icon("search", 15),
      el("span", { text: "Tìm" })
    )
  );

  provFilter.addEventListener("change", () => {
    reload({ search: searchInput.value.trim(), province: provFilter.value });
  });

  const catChips = el(
    "div",
    { className: "ft-tabs-bar" },
    [
      ["", "Tất cả loại hình"],
      ["an_uong", "Ăn uống & Cà phê"],
      ["tham_quan", "Tham quan"],
      ["luu_tru", "Lưu trú"],
      ["khac", "Khác"],
    ].map(([val, lbl]) =>
      el(
        "button",
        {
          type: "button",
          className: `ft-chip ${filters.category === val ? "is-active" : ""}`,
          "aria-pressed": filters.category === val ? "true" : "false",
          onClick: () => reload({ category: val, search: searchInput.value.trim() }),
        },
        el("span", { text: lbl })
      )
    )
  );

  const statusChips = el(
    "div",
    { className: "ft-tabs-bar" },
    [
      ["", "Đang dùng"],
      ["verified", "Đã kiểm chứng"],
      ["unverified", "Chưa kiểm chứng"],
      ["hidden", "Đã ẩn"],
    ].map(([val, lbl]) =>
      el(
        "button",
        {
          type: "button",
          className: `ft-chip ${filters.status === val ? "is-active" : ""}`,
          "aria-pressed": filters.status === val ? "true" : "false",
          onClick: () => reload({ status: val, search: searchInput.value.trim() }),
        },
        el("span", { text: lbl })
      )
    )
  );

  const panel = el(
    "section",
    { className: "ft-panel" },
    el(
      "div",
      { className: "p-3.5 space-y-2.5 border-b border-[var(--color-border-subtle)]" },
      searchForm,
      catChips,
      statusChips
    )
  );

  if (places.length === 0) {
    panel.appendChild(
      el(
        "div",
        { className: "p-6 text-center space-y-2" },
        el("p", { className: "m-0", text: "Không tìm thấy địa điểm nào khớp bộ lọc." }),
        filters.search || filters.province || filters.category || filters.status
          ? el(
              "button",
              {
                type: "button",
                className: "ft-btn ft-btn-sm",
                onClick: () => reload({ search: "", province: "", category: "", status: "" }),
              },
              icon("refresh", 13),
              el("span", { text: "Xóa bộ lọc" })
            )
          : el("p", { className: "ft-muted m-0", text: "Hãy dùng khung Thêm nhanh để lưu địa điểm đầu tiên." })
      )
    );
    return panel;
  }

  const ul = el("ul", { className: "ft-list" });
  const isAdmin = ctx.user && ctx.user.role === "admin";

  for (const place of places) {
    const badges = [
      el("span", { className: "ft-badge", text: CATEGORY_LABELS[place.category] || place.category }),
      el("span", { className: "ft-badge", text: SOURCE_LABELS[place.source] || place.source }),
    ];
    if (place.status === "unverified") {
      badges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Chưa kiểm chứng" }));
    } else if (place.status === "hidden") {
      badges.push(el("span", { className: "ft-badge ft-badge-error", text: "Đã ẩn" }));
    }
    if (place.cost_per_person !== null && place.cost_per_person !== undefined) {
      badges.push(el("span", { className: "ft-badge tabular-nums", text: `${formatVnd(place.cost_per_person)}/người` }));
    }
    if (place.vegetarian_options === "yes") {
      badges.push(el("span", { className: "ft-badge ft-badge-ok", text: "Có chay" }));
    }

    const actions = [];
    const safeMaps = safeHttpUrl(place.maps_url);
    if (safeMaps) {
      actions.push(
        el(
          "a",
          { href: safeMaps, target: "_blank", rel: "noopener noreferrer", className: "ft-btn ft-btn-sm" },
          icon("mapPin", 13),
          el("span", { text: "Chỉ đường" })
        )
      );
    }
    const safeRef = safeHttpUrl(place.source_url || place.reference_url);
    if (safeRef) {
      actions.push(
        el(
          "a",
          { href: safeRef, target: "_blank", rel: "noopener noreferrer", className: "ft-btn ft-btn-sm" },
          icon("externalLink", 13),
          el("span", { text: "Nguồn" })
        )
      );
    }

    if (place.status === "unverified") {
      actions.push(
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm",
            onClick: async () => {
              try {
                await apiPatch(`/api/places/${place.id}`, { status: "verified" });
                reload();
              } catch (err) {
                ctx.toastError(err.message);
              }
            },
          },
          icon("check", 13),
          el("span", { text: "Duyệt tin cậy" })
        )
      );
    }

    actions.push(
      el(
        "button",
        {
          type: "button",
          className: "ft-btn ft-btn-sm",
          onClick: () => openEditPlaceSheet(place, provinces, ctx, () => reload()),
        },
        icon("edit", 13),
        el("span", { text: "Sửa" })
      )
    );

    if (isAdmin) {
      actions.push(
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm ft-btn-danger",
            onClick: () => openDeletePlaceConfirmSheet(place, ctx, () => reload()),
          },
          icon("trash", 13),
          el("span", { text: "Xóa" })
        )
      );
    }

    const regionText = [place.area, place.province].filter(Boolean).join(", ");
    const subParts = [regionText];
    if (place.address) subParts.push(place.address);
    if (place.opening_hours) subParts.push(`Giờ mở cửa: ${place.opening_hours}`);

    ul.appendChild(
      el(
        "li",
        { className: "ft-row space-y-1" },
        el(
          "div",
          { className: "flex items-center justify-between gap-2 flex-wrap" },
          el("span", { className: "font-medium", text: place.name }),
          el("div", { className: "flex flex-wrap gap-1" }, badges)
        ),
        el("p", { className: "ft-muted m-0", text: subParts.join(" · ") }),
        place.notes
          ? el("p", { className: "m-0 text-[0.8125rem] text-[var(--color-ink-secondary)]", text: place.notes })
          : null,
        el("div", { className: "flex flex-wrap gap-1.5 pt-1" }, actions)
      )
    );
  }

  panel.appendChild(ul);
  return panel;
}

function openEditPlaceSheet(place, provinces, ctx, onSaved) {
  const nameInput = el("input", { type: "text", className: "ft-input", value: place.name, maxLength: 200 });
  const provSelect = el(
    "select",
    { className: "ft-select" },
    provinces.map((p) => el("option", { value: p, selected: p === place.province, text: p }))
  );
  const areaInput = el("input", { type: "text", className: "ft-input", value: place.area || "", maxLength: 120 });
  const catSelect = el(
    "select",
    { className: "ft-select" },
    Object.entries(CATEGORY_LABELS).map(([val, lbl]) =>
      el("option", { value: val, selected: place.category === val, text: lbl })
    )
  );
  const statusSelect = el(
    "select",
    { className: "ft-select" },
    [
      ["verified", "Đã kiểm chứng"],
      ["unverified", "Chưa kiểm chứng"],
      ["hidden", "Đã ẩn (không đưa vào AI)"],
    ].map(([val, lbl]) => el("option", { value: val, selected: place.status === val, text: lbl }))
  );
  const addrInput = el("input", { type: "text", className: "ft-input", value: place.address || "", maxLength: 500 });
  const costInput = el("input", { type: "number", min: "0", step: "1000", className: "ft-input tabular-nums", value: place.cost_per_person ?? "" });
  const hoursInput = el("input", { type: "text", className: "ft-input", value: place.opening_hours || "", maxLength: 200 });
  const refInput = el("input", { type: "url", className: "ft-input", value: place.reference_url || "", maxLength: 1000 });
  const notesInput = el("textarea", { className: "ft-textarea", value: place.notes || "", maxLength: 2000 });

  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("check", 15),
    el("span", { text: "Lưu cập nhật địa điểm" })
  );

  const form = el(
    "form",
    {
      className: "p-4 space-y-2.5",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.classList.add("hidden");
        saveBtn.disabled = true;
        try {
          const cRaw = costInput.value.trim();
          await apiPatch(`/api/places/${place.id}`, {
            name: nameInput.value.trim(),
            province: provSelect.value,
            area: areaInput.value.trim() || null,
            category: catSelect.value,
            status: statusSelect.value,
            address: addrInput.value.trim() || null,
            cost_per_person: cRaw === "" ? null : Number(cRaw),
            opening_hours: hoursInput.value.trim() || null,
            reference_url: refInput.value.trim() || null,
            notes: notesInput.value.trim() || null,
          });
          ctx.closeSheet();
          onSaved();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể cập nhật địa điểm.";
          errorBox.classList.remove("hidden");
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    errorBox,
    el("div", null, el("label", { className: "ft-label", for: "ep-name", text: "Tên địa điểm" }), Object.assign(nameInput, { id: "ep-name" })),
    el(
      "div",
      { className: "grid grid-cols-2 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "ep-prov", text: "Tỉnh / Thành" }), Object.assign(provSelect, { id: "ep-prov" })),
      el("div", null, el("label", { className: "ft-label", for: "ep-area", text: "Khu vực" }), Object.assign(areaInput, { id: "ep-area" }))
    ),
    el(
      "div",
      { className: "grid grid-cols-2 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "ep-cat", text: "Loại hình" }), Object.assign(catSelect, { id: "ep-cat" })),
      el("div", null, el("label", { className: "ft-label", for: "ep-status", text: "Trạng thái" }), Object.assign(statusSelect, { id: "ep-status" }))
    ),
    el("div", null, el("label", { className: "ft-label", for: "ep-addr", text: "Địa chỉ" }), Object.assign(addrInput, { id: "ep-addr" })),
    el(
      "div",
      { className: "grid grid-cols-2 gap-2" },
      el("div", null, el("label", { className: "ft-label", for: "ep-cost", text: "Giá / người (VNĐ)" }), Object.assign(costInput, { id: "ep-cost" })),
      el("div", null, el("label", { className: "ft-label", for: "ep-hours", text: "Giờ mở cửa" }), Object.assign(hoursInput, { id: "ep-hours" }))
    ),
    el("div", null, el("label", { className: "ft-label", for: "ep-ref", text: "Link tham khảo (http/https)" }), Object.assign(refInput, { id: "ep-ref" })),
    el("div", null, el("label", { className: "ft-label", for: "ep-notes", text: "Ghi chú" }), Object.assign(notesInput, { id: "ep-notes" })),
    el(
      "div",
      { className: "pt-1 space-y-2" },
      saveBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Đóng" }))
    )
  );

  ctx.openSheet("Chỉnh sửa địa điểm", form);
}

function openDeletePlaceConfirmSheet(place, ctx, onDeleted) {
  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const delBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-danger w-full",
      onClick: async () => {
        delBtn.disabled = true;
        try {
          await apiDelete(`/api/places/${place.id}`);
          ctx.closeSheet();
          onDeleted();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể xóa địa điểm.";
          errorBox.classList.remove("hidden");
          delBtn.disabled = false;
        }
      },
    },
    icon("trash", 15),
    el("span", { text: "Xác nhận xóa khỏi kho địa điểm" })
  );

  ctx.openSheet(
    "Xóa địa điểm",
    el(
      "div",
      { className: "p-4 space-y-3" },
      errorBox,
      el("p", {
        className: "m-0 text-sm",
        text: `Xóa "${place.name}" (${place.province}) khỏi kho chung? Nếu chỉ muốn tạm ngưng gợi ý, bạn có thể đổi trạng thái sang "Đã ẩn" thay vì xóa.`,
      }),
      delBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Giữ lại" }))
    )
  );
}
