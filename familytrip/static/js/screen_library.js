// Screen: Anonymous Shared Place Library (Kho địa điểm) - Visible Category Quick Add, In-Place Search & Quiet Meta

import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import {
  CATEGORY_LABELS,
  SOURCE_LABELS,
  clearNode,
  el,
  formatVnd,
  icon,
  safeHttpUrl,
  setButtonBusy,
  wireRadioGroupKeys,
} from "./dom.js";

const VEG_LABELS = {
  unknown: "Chưa rõ",
  yes: "Có món chay",
  no: "Không có món chay",
};

const QUICK_CATEGORIES = [
  ["tham_quan", "Tham quan"],
  ["an_uong", "Ăn uống & Cà phê"],
  ["luu_tru", "Lưu trú"],
  ["khac", "Khác"],
];

export async function renderLibraryScreen(container, ctx, initialState = {}) {
  clearNode(container);

  const filters = {
    search: initialState.search || "",
    province: initialState.province || "",
    category: initialState.category || "",
    status: initialState.status || "",
  };

  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el("h1", { className: "ft-page-title mb-2", text: "Kho địa điểm chung" }),
      el("div", { className: "ft-skeleton" }),
      el("div", { className: "ft-skeleton" })
    )
  );

  let provinces = ctx.provinces || [];
  let currentPlaces = [];
  let highlightedPlaceId = null;

  async function fetchFilteredPlaces() {
    const params = new URLSearchParams();
    if (filters.province) params.set("province", filters.province);
    if (filters.category) params.set("category", filters.category);
    if (filters.status) params.set("status", filters.status);
    if (filters.search) params.set("search", filters.search);
    const qs = params.toString();
    const res = await apiGet(`/api/places${qs ? `?${qs}` : ""}`);
    return res.places || [];
  }

  try {
    if (provinces.length === 0) {
      const pRes = await apiGet("/api/provinces");
      provinces = pRes.provinces || [];
      ctx.provinces = provinces;
    }
    currentPlaces = await fetchFilteredPlaces();
  } catch (err) {
    clearNode(container);
    container.appendChild(
      el(
        "div",
        { className: "ft-alert ft-alert-error space-y-2", role: "alert" },
        el("p", { className: "m-0", text: err.message || "Không thể tải kho địa điểm" }),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn",
            onClick: () => renderLibraryScreen(container, ctx, filters),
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
      { className: "mb-4" },
      el("h1", { className: "ft-page-title", text: "Kho địa điểm chung" }),
      el("p", {
        className: "ft-muted m-0 mt-1",
        text: "Kho lưu ẩn danh của cả nhà. Khi lập lịch, AI luôn ưu tiên địa điểm trong kho này trước khi tìm trên web",
      })
    )
  );

  const resultsHolder = el("div");
  const statusHelper = el("p", {
    className: `ft-muted m-0 ${filters.status === "unverified" ? "" : "hidden"}`,
    text: "Địa điểm AI tìm từ web được gắn nhãn Chưa kiểm chứng. Sau khi gia đình xác nhận thực tế, bấm Duyệt tin cậy để AI ưu tiên cho chuyến sau.",
  });

  async function refreshResultsInPlace(patch = {}) {
    Object.assign(filters, patch);
    if (ctx.syncLibraryFilters) {
      ctx.syncLibraryFilters(filters);
    }
    statusHelper.classList.toggle("hidden", filters.status !== "unverified");
    try {
      currentPlaces = await fetchFilteredPlaces();
      paintResultsList();
    } catch (err) {
      ctx.toastError(err.message || "Không thể lọc danh sách địa điểm");
    }
  }

  async function openPlaceById(placeId, triggerEl = null) {
    const found = currentPlaces.find((p) => p.id === placeId);
    if (found) {
      openEditPlaceSheet(found, provinces, ctx, () => refreshResultsInPlace(), triggerEl);
      return;
    }
    try {
      const allRes = await apiGet("/api/places");
      const target = (allRes.places || []).find((p) => p.id === placeId);
      if (target) {
        openEditPlaceSheet(target, provinces, ctx, () => refreshResultsInPlace(), triggerEl);
      }
    } catch (err) {
      ctx.toastError(err.message || "Không tìm thấy địa điểm");
    }
  }

  function paintResultsList() {
    clearNode(resultsHolder);

    if (currentPlaces.length === 0) {
      resultsHolder.appendChild(
        el(
          "div",
          { className: "p-6 text-center space-y-2" },
          el("p", { className: "m-0", text: "Không tìm thấy địa điểm nào khớp bộ lọc" }),
          filters.search || filters.province || filters.category || filters.status
            ? el(
                "button",
                {
                  type: "button",
                  className: "ft-btn ft-btn-sm",
                  onClick: () => {
                    searchInput.value = "";
                    provFilter.value = "";
                    syncChipStates("", "");
                    refreshResultsInPlace({ search: "", province: "", category: "", status: "" });
                  },
                },
                el("span", { text: "Xóa bộ lọc" })
              )
            : el("p", { className: "ft-muted m-0", text: "Hãy dùng khung Thêm nhanh để lưu địa điểm đầu tiên" })
        )
      );
      return;
    }

    const ordered = [...currentPlaces];
    if (highlightedPlaceId) {
      ordered.sort((a, b) => (a.id === highlightedPlaceId ? -1 : b.id === highlightedPlaceId ? 1 : 0));
    }

    const ul = el("ul", { className: "ft-list ft-list-virtual" });
    for (const place of ordered) {
      const statusBadges = [];
      if (place.id === highlightedPlaceId) {
        statusBadges.push(el("span", { className: "ft-badge ft-badge-ok", text: "Vừa thêm" }));
      }
      if (place.status === "unverified") {
        statusBadges.push(el("span", { className: "ft-badge ft-badge-warn", text: "Chưa kiểm chứng" }));
      } else if (place.status === "hidden") {
        statusBadges.push(el("span", { className: "ft-badge ft-badge-error", text: "Đã ẩn" }));
      }
      if (place.vegetarian_options === "yes") {
        statusBadges.push(el("span", { className: "ft-badge ft-badge-ok", text: "Có chay" }));
      }

      const metaParts = [
        CATEGORY_LABELS[place.category] || place.category,
        [place.area, place.province].filter(Boolean).join(", "),
        SOURCE_LABELS[place.source] || place.source,
      ];
      if (place.cost_per_person !== null && place.cost_per_person !== undefined) {
        metaParts.push(`${formatVnd(place.cost_per_person)}/người`);
      }
      if (place.opening_hours) {
        metaParts.push(`Mở cửa: ${place.opening_hours}`);
      }

      const actions = [];
      const safeMaps = safeHttpUrl(place.maps_url);
      if (safeMaps) {
        actions.push(
          el(
            "a",
            { href: safeMaps, target: "_blank", rel: "noopener noreferrer", className: "ft-btn ft-btn-sm" },
            icon("mapPin", 16),
            el("span", { text: "Chỉ đường" })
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
              onClick: async (e) => {
                const restoreBtn = setButtonBusy(e.currentTarget, "Đang duyệt…");
                try {
                  await apiPatch(`/api/places/${place.id}`, { status: "verified" });
                  ctx.toastOk(`Đã duyệt tin cậy "${place.name}"`);
                  refreshResultsInPlace();
                } catch (err) {
                  restoreBtn();
                  ctx.toastError(err.message);
                }
              },
            },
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
            onClick: (e) => openEditPlaceSheet(place, provinces, ctx, () => refreshResultsInPlace(), e.currentTarget),
          },
          el("span", { text: "Sửa" })
        )
      );

      const safeRef = safeHttpUrl(place.source_url || place.reference_url);
      if (safeRef) {
        actions.push(
          el(
            "a",
            {
              href: safeRef,
              target: "_blank",
              rel: "noopener noreferrer",
              className: "text-xs text-[var(--color-ink-muted)] underline underline-offset-4 px-2 py-1",
            },
            el("span", { text: "Nguồn" })
          )
        );
      }

      ul.appendChild(
        el(
          "li",
          { className: "ft-row space-y-1", dataset: { placeId: place.id } },
          el(
            "div",
            { className: "flex items-center justify-between gap-2 flex-wrap" },
            el("span", { className: "font-medium", text: place.name }),
            statusBadges.length > 0 ? el("div", { className: "flex flex-wrap gap-1.5" }, statusBadges) : null
          ),
          el("p", { className: "ft-muted m-0 tabular-nums", text: metaParts.join(" · ") }),
          place.address ? el("p", { className: "ft-muted m-0", text: place.address }) : null,
          place.notes
            ? el("p", { className: "m-0 text-[0.8125rem] text-[var(--color-ink-secondary)]", text: place.notes })
            : null,
          el("div", { className: "flex items-center flex-wrap gap-2 pt-1" }, actions)
        )
      );
    }

    resultsHolder.appendChild(ul);
  }

  // Right Column Controls (built once so searchInput never loses keyboard focus!)
  const searchInput = el("input", {
    type: "search",
    name: "place_search",
    className: "ft-input",
    value: filters.search,
    placeholder: "Tìm tên quán, khu vực…",
    autocomplete: "off",
    "aria-label": "Tìm kiếm địa điểm không phân biệt dấu",
  });

  const provFilter = el(
    "select",
    { name: "province_filter", className: "ft-select", "aria-label": "Lọc theo tỉnh thành" },
    el("option", { value: "", text: "Tất cả tỉnh / thành" }),
    provinces.map((p) => el("option", { value: p, selected: p === filters.province, text: p }))
  );

  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      refreshResultsInPlace({ search: searchInput.value.trim() });
    }, 200);
  });

  provFilter.addEventListener("change", () => {
    refreshResultsInPlace({ province: provFilter.value });
  });

  const catOptions = [
    ["", "Tất cả loại hình"],
    ["an_uong", "Ăn uống & Cà phê"],
    ["tham_quan", "Tham quan"],
    ["luu_tru", "Lưu trú"],
    ["khac", "Khác"],
  ];
  const statusOptions = [
    ["", "Đang dùng"],
    ["verified", "Đã kiểm chứng"],
    ["unverified", "Chưa kiểm chứng"],
    ["hidden", "Đã ẩn"],
  ];

  const catButtons = new Map();
  const statusButtons = new Map();

  function syncChipStates(nextCat, nextStatus) {
    for (const [val, btn] of catButtons.entries()) {
      const active = val === nextCat;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    }
    for (const [val, btn] of statusButtons.entries()) {
      const active = val === nextStatus;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    }
  }

  const catChips = wireRadioGroupKeys(
    el(
      "div",
      { className: "ft-filter-bar", role: "radiogroup", "aria-label": "Lọc theo loại hình" },
      catOptions.map(([val, lbl]) => {
        const active = filters.category === val;
        const btn = el(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": active ? "true" : "false",
            className: `ft-chip ${active ? "is-active" : ""}`,
            onClick: () => {
              syncChipStates(val, filters.status);
              refreshResultsInPlace({ category: val });
            },
          },
          el("span", { text: lbl })
        );
        catButtons.set(val, btn);
        return btn;
      })
    )
  );

  const statusChips = wireRadioGroupKeys(
    el(
      "div",
      { className: "ft-filter-bar", role: "radiogroup", "aria-label": "Lọc theo trạng thái kiểm chứng" },
      statusOptions.map(([val, lbl]) => {
        const active = filters.status === val;
        const btn = el(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": active ? "true" : "false",
            className: `ft-chip ${active ? "is-active" : ""}`,
            onClick: () => {
              syncChipStates(filters.category, val);
              refreshResultsInPlace({ status: val });
            },
          },
          el("span", { text: lbl })
        );
        statusButtons.set(val, btn);
        return btn;
      })
    )
  );

  const searchForm = el(
    "form",
    {
      className: "grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-2",
      onSubmit: (e) => {
        e.preventDefault();
        clearTimeout(searchTimer);
        refreshResultsInPlace({ search: searchInput.value.trim(), province: provFilter.value });
      },
    },
    searchInput,
    provFilter
  );

  const listColumn = el(
    "section",
    { className: "ft-panel" },
    el(
      "div",
      { className: "p-4 space-y-3 border-b border-[var(--color-border-subtle)]" },
      searchForm,
      catChips,
      statusChips,
      statusHelper
    ),
    resultsHolder
  );

  const quickAddPanel = buildQuickAddPanel(
    provinces,
    filters.province,
    ctx,
    async (createdPlace) => {
      highlightedPlaceId = createdPlace ? createdPlace.id : null;
      await refreshResultsInPlace();
    },
    openPlaceById
  );

  paintResultsList();

  container.appendChild(
    el("div", { className: "ft-two-col ft-two-col-library" }, quickAddPanel, listColumn)
  );
}

function buildQuickAddPanel(provinces, defaultProvince, ctx, onCreated, openPlaceById) {
  let selectedCategory = "tham_quan";

  const nameInput = el("input", {
    type: "text",
    id: "qa-name",
    name: "place_name",
    autocomplete: "off",
    className: "ft-input",
    maxLength: 200,
    required: true,
    placeholder: "Ví dụ: Đồi chè Cầu Đất, Bánh căn…",
  });

  const provSelect = el(
    "select",
    { id: "qa-province", name: "province", className: "ft-select", required: true },
    el("option", { value: "", text: "-- Chọn tỉnh / thành --" }),
    provinces.map((p) => el("option", { value: p, selected: p === defaultProvince, text: p }))
  );

  const catBtnMap = new Map();
  const catPicker = wireRadioGroupKeys(
    el(
      "div",
      { className: "grid grid-cols-2 gap-1.5", role: "radiogroup", "aria-label": "Chọn loại hình địa điểm" },
      QUICK_CATEGORIES.map(([val, lbl]) => {
        const active = val === selectedCategory;
        const btn = el(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": active ? "true" : "false",
            className: `ft-seg-btn border border-[var(--color-border-subtle)] ${active ? "is-active" : ""}`,
            onClick: () => {
              selectedCategory = val;
              for (const [k, b] of catBtnMap.entries()) {
                const isSel = k === val;
                b.classList.toggle("is-active", isSel);
                b.setAttribute("aria-checked", isSel ? "true" : "false");
              }
            },
          },
          el("span", { text: lbl })
        );
        catBtnMap.set(val, btn);
        return btn;
      })
    )
  );

  const areaInput = el("input", {
    type: "text",
    id: "qa-area",
    name: "area",
    className: "ft-input",
    maxLength: 120,
    placeholder: "Đà Lạt, Vũng Tàu, Hội An…",
    autocomplete: "off",
  });
  const addrInput = el("input", {
    type: "text",
    id: "qa-addr",
    name: "address",
    autocomplete: "off",
    className: "ft-input",
    maxLength: 500,
    placeholder: "Số nhà, đường, phường…",
  });
  const costInput = el("input", {
    type: "number",
    id: "qa-cost",
    name: "cost_per_person",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    step: "1000",
    className: "ft-input tabular-nums",
    placeholder: "VNĐ / người…",
  });
  const hoursInput = el("input", {
    type: "text",
    id: "qa-hours",
    name: "opening_hours",
    autocomplete: "off",
    className: "ft-input",
    maxLength: 200,
    placeholder: "07:00 - 21:00…",
  });
  const refUrlInput = el("input", {
    type: "url",
    id: "qa-url",
    name: "reference_url",
    autocomplete: "off",
    className: "ft-input",
    maxLength: 1000,
    placeholder: "https://…",
  });
  const vegSelect = el(
    "select",
    { id: "qa-veg", name: "vegetarian_options", className: "ft-select" },
    Object.entries(VEG_LABELS).map(([k, v]) => el("option", { value: k, text: v }))
  );
  const kidCheck = el("input", { type: "checkbox", id: "qa-kid", className: "ft-check" });
  const elderlyCheck = el("input", { type: "checkbox", id: "qa-elderly", className: "ft-check" });
  const notesInput = el("textarea", {
    id: "qa-notes",
    name: "notes",
    autocomplete: "off",
    className: "ft-textarea",
    maxLength: 2000,
    placeholder: "Món nên gọi, chỗ đậu xe, lưu ý đường đi…",
  });

  const expandableBox = el(
    "div",
    { className: "hidden space-y-3 pt-3 border-t border-[var(--color-border-subtle)]" },
    el("div", null, el("label", { className: "ft-label", for: "qa-area", text: "Khu vực / Thành phố" }), areaInput),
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
    el("div", null, el("label", { className: "ft-label", for: "qa-url", text: "Link tham khảo" }), refUrlInput),
    el("div", null, el("label", { className: "ft-label", for: "qa-notes", text: "Ghi chú kinh nghiệm" }), notesInput)
  );

  let expanded = false;
  const toggleBtnText = el("span", { text: "Thêm chi tiết (giá, địa chỉ, giờ mở cửa…)" });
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
        toggleBtnText.textContent = expanded ? "Thu gọn chi tiết" : "Thêm chi tiết (giá, địa chỉ, giờ mở cửa…)";
      },
    },
    icon("chevronDown", 16),
    toggleBtnText
  );

  const feedbackBox = el("div", { className: "ft-alert hidden space-y-2", role: "status", "aria-live": "polite" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("plus", 16),
    el("span", { text: "Lưu vào kho gia đình" })
  );

  const form = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        feedbackBox.classList.add("hidden");
        clearNode(feedbackBox);

        if (!nameInput.value.trim() || !provSelect.value) {
          feedbackBox.className = "ft-alert ft-alert-error";
          feedbackBox.textContent = "Vui lòng nhập Tên địa điểm và chọn Tỉnh / Thành";
          feedbackBox.classList.remove("hidden");
          (!nameInput.value.trim() ? nameInput : provSelect).focus();
          return;
        }
        const restoreBtn = setButtonBusy(saveBtn, "Đang lưu…");
        try {
          const costRaw = costInput.value.trim();
          const res = await apiPost("/api/places", {
            name: nameInput.value.trim(),
            province: provSelect.value,
            area: areaInput.value.trim() || null,
            category: selectedCategory,
            address: addrInput.value.trim() || null,
            cost_per_person: costRaw === "" ? null : Number(costRaw),
            opening_hours: hoursInput.value.trim() || null,
            vegetarian_options: vegSelect.value,
            kid_friendly: kidCheck.checked ? true : null,
            elderly_friendly: elderlyCheck.checked ? true : null,
            reference_url: refUrlInput.value.trim() || null,
            notes: notesInput.value.trim() || null,
          });
          const savedPlace = res.place;
          nameInput.value = "";
          addrInput.value = "";
          costInput.value = "";
          hoursInput.value = "";
          refUrlInput.value = "";
          notesInput.value = "";
          kidCheck.checked = false;
          elderlyCheck.checked = false;

          feedbackBox.className = "ft-alert ft-alert-ok";
          feedbackBox.textContent = `Đã lưu "${savedPlace.name}" (${CATEGORY_LABELS[savedPlace.category]}) vào kho gia đình`;
          feedbackBox.classList.remove("hidden");
          await onCreated(savedPlace);
        } catch (err) {
          feedbackBox.className = "ft-alert ft-alert-error space-y-2";
          feedbackBox.appendChild(el("p", { className: "m-0", text: err.message || "Không thể lưu địa điểm" }));
          if (err instanceof ApiError && err.status === 409 && err.payload && err.payload.existing_place_id) {
            const exId = err.payload.existing_place_id;
            feedbackBox.appendChild(
              el(
                "button",
                {
                  type: "button",
                  className: "ft-btn ft-btn-sm",
                  onClick: (ev) => openPlaceById(exId, ev.currentTarget),
                },
                el("span", { text: "Mở địa điểm đã có để xem hoặc sửa" })
              )
            );
          }
          feedbackBox.classList.remove("hidden");
        } finally {
          restoreBtn();
        }
      },
    },
    feedbackBox,
    el("div", null, el("label", { className: "ft-label", for: "qa-name", text: "Tên địa điểm *" }), nameInput),
    el("div", null, el("label", { className: "ft-label", for: "qa-province", text: "Tỉnh / Thành phố *" }), provSelect),
    el("div", null, el("span", { className: "ft-label", text: "Loại hình *" }), catPicker),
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

function openEditPlaceSheet(place, provinces, ctx, onSaved, triggerEl = null) {
  const isAdmin = ctx.user && ctx.user.role === "admin";
  const nameInput = el("input", { type: "text", name: "name", autocomplete: "off", className: "ft-input", value: place.name, maxLength: 200 });
  const provSelect = el(
    "select",
    { name: "province", className: "ft-select" },
    provinces.map((p) => el("option", { value: p, selected: p === place.province, text: p }))
  );
  const areaInput = el("input", { type: "text", name: "area", autocomplete: "off", className: "ft-input", value: place.area || "", maxLength: 120 });
  const catSelect = el(
    "select",
    { name: "category", className: "ft-select" },
    Object.entries(CATEGORY_LABELS).map(([val, lbl]) =>
      el("option", { value: val, selected: place.category === val, text: lbl })
    )
  );
  const statusSelect = el(
    "select",
    { name: "status", className: "ft-select" },
    [
      ["verified", "Đã kiểm chứng"],
      ["unverified", "Chưa kiểm chứng"],
      ["hidden", "Đã ẩn (không đưa vào AI)"],
    ].map(([val, lbl]) => el("option", { value: val, selected: place.status === val, text: lbl }))
  );
  const addrInput = el("input", { type: "text", name: "address", autocomplete: "off", className: "ft-input", value: place.address || "", maxLength: 500, placeholder: "Số nhà, đường, phường…" });
  const costInput = el("input", { type: "number", name: "cost_per_person", inputmode: "numeric", autocomplete: "off", min: "0", step: "1000", className: "ft-input tabular-nums", value: place.cost_per_person ?? "", placeholder: "VNĐ / người…" });
  const hoursInput = el("input", { type: "text", name: "opening_hours", autocomplete: "off", className: "ft-input", value: place.opening_hours || "", maxLength: 200, placeholder: "07:00 - 21:00…" });
  const refInput = el("input", { type: "url", name: "reference_url", autocomplete: "off", className: "ft-input", value: place.reference_url || "", maxLength: 1000, placeholder: "https://…" });
  const notesInput = el("textarea", { name: "notes", autocomplete: "off", className: "ft-textarea", value: place.notes || "", maxLength: 2000, placeholder: "Món nên gọi, chỗ đậu xe, lưu ý đường đi…" });

  const errorBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    el("span", { text: "Lưu cập nhật địa điểm" })
  );

  const form = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.classList.add("hidden");
        const restoreBtn = setButtonBusy(saveBtn, "Đang lưu…");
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
          ctx.toastOk("Đã cập nhật địa điểm");
          onSaved();
        } catch (err) {
          errorBox.textContent = err.message || "Không thể cập nhật địa điểm";
          errorBox.classList.remove("hidden");
          nameInput.focus();
        } finally {
          restoreBtn();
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
      isAdmin
        ? el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-danger w-full",
              onClick: () => openDeletePlaceConfirmSheet(place, ctx, onSaved),
            },
            icon("trash", 16),
            el("span", { text: "Xóa khỏi kho gia đình" })
          )
        : null,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Đóng" }))
    )
  );

  ctx.openSheet("Chỉnh sửa địa điểm", form, triggerEl);
}

function openDeletePlaceConfirmSheet(place, ctx, onDeleted) {
  const errBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const delBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-danger w-full",
      onClick: async () => {
        const restoreBtn = setButtonBusy(delBtn, "Đang xóa…");
        try {
          await apiDelete(`/api/places/${place.id}`);
          ctx.closeSheet();
          ctx.toastOk(`Đã xóa "${place.name}"`);
          onDeleted();
        } catch (err) {
          errBox.textContent = err.message || "Không thể xóa địa điểm";
          errBox.classList.remove("hidden");
          restoreBtn();
        }
      },
    },
    icon("trash", 16),
    el("span", { text: `Xác nhận xóa "${place.name}"` })
  );

  ctx.openSheet(
    "Xóa địa điểm khỏi kho chung",
    el(
      "div",
      { className: "p-4 space-y-3" },
      errBox,
      el("p", {
        className: "m-0 text-sm",
        text: `Xóa "${place.name}" khỏi Kho địa điểm? Các chuyến đi cũ đã dẫn chiếu tới địa điểm này vẫn giữ nguyên tên và ghi chú trong lịch trình.`,
      }),
      delBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Hủy" }))
    )
  );
}
