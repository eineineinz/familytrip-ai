// Screen: 3-Step Create Trip Form (Tạo mới) - Accessible Stepper, Progressive Disclosure, Draft Reset & Zero n/m Dash

import { ApiError, apiGet, apiPost } from "./api.js";
import { PACE_LABELS, TRANSPORT_LABELS, clearNode, el, icon, setButtonBusy } from "./dom.js";

const INTEREST_CHIPS = [
  "Cà phê view đẹp",
  "Ẩm thực địa phương",
  "Thiên nhiên & đồi núi",
  "Check-in chụp ảnh",
  "Văn hóa - Lịch sử",
  "Trong nhà / Tránh mưa",
  "Khu vui chơi trẻ em",
  "Dạo bộ nhẹ nhàng",
];

const PRIVACY_ACK_KEY = "familytrip_gemini_privacy_seen_v1";

function defaultDraftState() {
  const nextWeek = new Date(Date.now() + 86400000 * 7);
  const iso = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(nextWeek);
  return {
    step: 1,
    maxStepReached: 1,
    showMoreStep1: false,
    destinationQuery: "",
    province: "",
    area: "",
    title: "",
    start_date: iso,
    days: 3,
    departure_from: "",
    arrival_time: "09:00",
    departure_time: "17:00",
    transport: "",

    adults: "",
    children: "",
    children_ages: [],
    elderly: "",
    limited_mobility: false,
    avoid_climbing: false,
    motion_sickness: false,
    vegetarian: false,
    allergies: "",
    food_to_avoid: "",

    budget_total: "",
    pace: "",
    interests: [],
    lodging: "",
    must_visit: "",
    avoid_places: "",
    notes: "",
  };
}

let cachedDraft = null;

export function hasUnsavedCreateDraft() {
  return Boolean(cachedDraft && isDraftDirty(cachedDraft));
}

function isDraftDirty(d) {
  return Boolean(
    d.step > 1 ||
      d.destinationQuery ||
      d.province ||
      d.area ||
      d.title ||
      d.departure_from ||
      d.transport ||
      d.adults !== "" ||
      d.children !== "" ||
      d.elderly !== "" ||
      d.allergies ||
      d.food_to_avoid ||
      d.budget_total !== "" ||
      d.interests.length > 0 ||
      d.lodging ||
      d.must_visit ||
      d.avoid_places ||
      d.notes
  );
}

export async function renderCreateTripScreen(container, ctx) {
  if (!cachedDraft) {
    cachedDraft = defaultDraftState();
  }

  if (!ctx.provinces || ctx.provinces.length === 0) {
    try {
      const pRes = await apiGet("/api/provinces");
      ctx.provinces = pRes.provinces || [];
    } catch {
      ctx.provinces = [];
    }
  }

  let lastGroupData = null;
  try {
    const lg = await apiGet("/api/trips/last-group");
    if (lg && lg.has_last_group) {
      lastGroupData = lg.group;
    }
  } catch {
    lastGroupData = null;
  }

  function renderCurrentStep(errorMsg = null, existingTripId = null, focusId = null) {
    clearNode(container);
    const d = cachedDraft;
    if (d.step > d.maxStepReached) {
      d.maxStepReached = d.step;
    }

    const stepTitles = [
      [1, "1. Điểm đến"],
      [2, "2. Thành viên"],
      [3, "3. Sở thích"],
    ];

    const stepper = el(
      "ol",
      { className: "ft-seg-bar mb-4", "aria-label": "Các bước tạo chuyến đi" },
      stepTitles.map(([num, lbl]) => {
        const isCurrent = d.step === num;
        const canJump = num <= d.maxStepReached;
        return el(
          "li",
          { className: "flex-1 flex min-w-0" },
          el(
            "button",
            {
              type: "button",
              disabled: !canJump,
              "aria-current": isCurrent ? "step" : null,
              className: `ft-seg-btn w-full ${isCurrent ? "is-active" : ""}`,
              onClick: () => {
                if (canJump && num !== d.step) {
                  d.step = num;
                  renderCurrentStep();
                }
              },
            },
            el("span", { text: lbl })
          )
        );
      })
    );

    const errBanner = errorMsg
      ? el(
          "div",
          { className: "ft-alert ft-alert-error mb-3 space-y-2", role: "alert" },
          el("p", { className: "m-0", text: errorMsg }),
          existingTripId
            ? el(
                "a",
                {
                  href: `#trip/${existingTripId}`,
                  className: "ft-btn ft-btn-sm",
                },
                icon("calendar", 16),
                el("span", { text: "Mở chuyến đi đang tạo" })
              )
            : null
        )
      : null;

    let stepPanel = null;
    if (d.step === 1) {
      stepPanel = buildStep1(
        d,
        ctx.provinces,
        () => {
          d.step = 2;
          d.maxStepReached = Math.max(d.maxStepReached, 2);
          renderCurrentStep();
        },
        (msg, fieldId) => renderCurrentStep(msg, null, fieldId)
      );
    } else if (d.step === 2) {
      stepPanel = buildStep2(
        d,
        lastGroupData,
        () => {
          d.step = 1;
          renderCurrentStep();
        },
        () => {
          d.step = 3;
          d.maxStepReached = Math.max(d.maxStepReached, 3);
          renderCurrentStep();
        },
        () => renderCurrentStep(),
        (msg, fieldId) => renderCurrentStep(msg, null, fieldId)
      );
    } else {
      stepPanel = buildStep3(
        d,
        () => {
          d.step = 2;
          renderCurrentStep();
        },
        async () => {
          await submitGenerate(d, ctx, (msg, exId) => renderCurrentStep(msg, exId));
        }
      );
    }

    container.appendChild(
      el(
        "div",
        { className: "max-w-2xl mx-auto" },
        el(
          "div",
          { className: "flex items-start justify-between gap-3 mb-3 flex-wrap" },
          el(
            "div",
            null,
            el("h1", { className: "ft-page-title", text: "Tạo chuyến đi mới" }),
            el("p", {
              className: "ft-muted m-0 mt-1",
              text: "Dựng lịch trình khung giờ, tách danh sách ăn uống/cà phê và địa điểm dự phòng",
            })
          ),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-sm",
              onClick: () => {
                cachedDraft = defaultDraftState();
                renderCurrentStep();
              },
            },
            icon("refresh", 16),
            el("span", { text: "Làm mới" })
          )
        ),
        stepper,
        errBanner,
        stepPanel
      )
    );

    if (focusId) {
      requestAnimationFrame(() => {
        const target = document.getElementById(focusId);
        if (target instanceof HTMLElement) {
          target.focus();
        }
      });
    }
  }

  renderCurrentStep();
}

function buildStep1(d, provinces, onNext, onError) {
  const destSearchInput = el("input", {
    type: "text",
    id: "s1-dest",
    name: "destination_query",
    className: "ft-input",
    value: d.destinationQuery,
    maxLength: 120,
    placeholder: "Ví dụ: Đà Lạt, Hội An, Phú Quốc…",
    autocomplete: "off",
  });
  const suggestionBox = el("div", { className: "ft-filter-bar mt-2", role: "status", "aria-live": "polite" });

  const provSelect = el(
    "select",
    { id: "s1-prov", name: "province", className: "ft-select", required: true },
    el("option", { value: "", text: "-- Chọn tỉnh / thành --" }),
    provinces.map((p) => el("option", { value: p, selected: p === d.province, text: p }))
  );
  const areaInput = el("input", {
    type: "text",
    id: "s1-area",
    name: "area",
    className: "ft-input",
    value: d.area,
    maxLength: 120,
    placeholder: "Đà Lạt, Bảo Lộc, Mũi Né…",
    autocomplete: "off",
  });

  let suggestTimer = null;
  destSearchInput.addEventListener("input", () => {
    d.destinationQuery = destSearchInput.value;
    clearTimeout(suggestTimer);
    const q = destSearchInput.value.trim();
    if (!q) {
      clearNode(suggestionBox);
      return;
    }
    suggestTimer = setTimeout(async () => {
      try {
        const res = await apiGet(`/api/provinces?q=${encodeURIComponent(q)}`);
        clearNode(suggestionBox);
        for (const sug of (res.suggestions || []).slice(0, 6)) {
          suggestionBox.appendChild(
            el(
              "button",
              {
                type: "button",
                className: "ft-chip",
                onClick: () => {
                  d.province = sug.province;
                  d.area = sug.area || "";
                  d.destinationQuery = sug.area ? `${sug.area}, ${sug.province}` : sug.province;
                  provSelect.value = d.province;
                  areaInput.value = d.area;
                  destSearchInput.value = d.destinationQuery;
                  clearNode(suggestionBox);
                },
              },
              icon("mapPin", 16),
              el("span", { text: sug.label })
            )
          );
        }
      } catch {
        clearNode(suggestionBox);
      }
    }, 180);
  });

  provSelect.addEventListener("change", () => {
    d.province = provSelect.value;
  });
  areaInput.addEventListener("input", () => {
    d.area = areaInput.value;
  });

  const dateInput = el("input", {
    type: "date",
    id: "s1-date",
    name: "start_date",
    className: "ft-input tabular-nums",
    value: d.start_date,
    required: true,
    onChange: (e) => {
      d.start_date = e.target.value;
    },
  });
  const daysInput = el("input", {
    type: "number",
    id: "s1-days",
    name: "days",
    inputmode: "numeric",
    autocomplete: "off",
    min: "1",
    max: "10",
    className: "ft-input tabular-nums",
    value: d.days,
    required: true,
    onInput: (e) => {
      d.days = Number(e.target.value) || 1;
    },
  });
  const titleInput = el("input", {
    type: "text",
    id: "s1-title",
    name: "title",
    autocomplete: "off",
    className: "ft-input",
    value: d.title,
    maxLength: 200,
    placeholder: "Tự đặt theo điểm đến nếu để trống…",
    onInput: (e) => {
      d.title = e.target.value;
    },
  });
  const depFromInput = el("input", {
    type: "text",
    id: "s1-from",
    name: "departure_from",
    autocomplete: "off",
    className: "ft-input",
    value: d.departure_from,
    maxLength: 120,
    placeholder: "TP. Hồ Chí Minh, Hà Nội…",
    onInput: (e) => {
      d.departure_from = e.target.value;
    },
  });
  const arrInput = el("input", {
    type: "time",
    id: "s1-arr",
    name: "arrival_time",
    className: "ft-input tabular-nums",
    value: d.arrival_time,
    onChange: (e) => {
      d.arrival_time = e.target.value;
    },
  });
  const depInput = el("input", {
    type: "time",
    id: "s1-dep",
    name: "departure_time",
    className: "ft-input tabular-nums",
    value: d.departure_time,
    onChange: (e) => {
      d.departure_time = e.target.value;
    },
  });
  const transportSelect = el(
    "select",
    {
      id: "s1-trans",
      name: "transport",
      className: "ft-select",
      onChange: (e) => {
        d.transport = e.target.value;
      },
    },
    el("option", { value: "", selected: !d.transport, text: "-- Không chọn --" }),
    Object.entries(TRANSPORT_LABELS).map(([k, v]) =>
      el("option", { value: k, selected: d.transport === k, text: v })
    )
  );

  const hasCustomLogistics =
    d.showMoreStep1 ||
    d.arrival_time !== "09:00" ||
    d.departure_time !== "17:00" ||
    Boolean(d.transport || d.departure_from || d.title);

  const moreLogisticsBox = el(
    "div",
    { className: `${hasCustomLogistics ? "" : "hidden"} space-y-3 pt-3 border-t border-[var(--color-border-subtle)]` },
    el(
      "div",
      { className: "grid grid-cols-2 sm:grid-cols-3 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s1-arr", text: "Giờ đến Ngày 1" }), arrInput),
      el("div", null, el("label", { className: "ft-label", for: "s1-dep", text: "Giờ về Ngày cuối" }), depInput),
      el("div", { className: "col-span-2 sm:col-span-1" }, el("label", { className: "ft-label", for: "s1-trans", text: "Phương tiện" }), transportSelect)
    ),
    el(
      "div",
      { className: "grid grid-cols-1 sm:grid-cols-2 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s1-from", text: "Xuất phát từ" }), depFromInput),
      el("div", null, el("label", { className: "ft-label", for: "s1-title", text: "Tên chuyến đi" }), titleInput)
    )
  );

  const moreToggleLabel = el("span", {
    text: hasCustomLogistics
      ? "Thu gọn giờ đến/về & phương tiện"
      : "Tùy chỉnh giờ đến/về, phương tiện & tên chuyến",
  });
  const moreToggleBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-sm",
      "aria-expanded": hasCustomLogistics ? "true" : "false",
      onClick: () => {
        d.showMoreStep1 = moreLogisticsBox.classList.contains("hidden");
        moreLogisticsBox.classList.toggle("hidden", !d.showMoreStep1);
        moreToggleBtn.setAttribute("aria-expanded", d.showMoreStep1 ? "true" : "false");
        moreToggleLabel.textContent = d.showMoreStep1
          ? "Thu gọn giờ đến/về & phương tiện"
          : "Tùy chỉnh giờ đến/về, phương tiện & tên chuyến";
      },
    },
    icon("chevronDown", 16),
    moreToggleLabel
  );

  return el(
    "form",
    {
      className: "ft-panel p-4 space-y-4",
      onSubmit: (e) => {
        e.preventDefault();
        d.province = provSelect.value;
        d.area = areaInput.value.trim();
        d.start_date = dateInput.value;
        d.days = Number(daysInput.value);
        if (!d.province && !d.destinationQuery.trim()) {
          onError("Vui lòng chọn Tỉnh / Thành phố hoặc gõ điểm đến ở Bước 1.", "s1-dest");
          return;
        }
        if (!d.start_date) {
          onError("Vui lòng chọn ngày khởi hành.", "s1-date");
          return;
        }
        if (!Number.isInteger(d.days) || d.days < 1 || d.days > 10) {
          onError("Số ngày đi phải từ 1 đến 10 ngày.", "s1-days");
          return;
        }
        if (d.days === 1 && d.arrival_time >= d.departure_time) {
          d.showMoreStep1 = true;
          onError("Với chuyến đi 1 ngày, giờ đến phải sớm hơn giờ về.", "s1-arr");
          return;
        }
        onNext();
      },
    },
    el(
      "div",
      null,
      el("label", { className: "ft-label", for: "s1-dest", text: "Tìm nhanh điểm đến (hỗ trợ tên thành phố và tỉnh cũ)" }),
      destSearchInput,
      suggestionBox
    ),
    el(
      "div",
      { className: "grid grid-cols-1 sm:grid-cols-2 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s1-prov", text: "Tỉnh / Thành phố *" }), provSelect),
      el("div", null, el("label", { className: "ft-label", for: "s1-area", text: "Khu vực / Thành phố cụ thể" }), areaInput)
    ),
    el(
      "div",
      { className: "grid grid-cols-2 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s1-date", text: "Ngày khởi hành *" }), dateInput),
      el("div", null, el("label", { className: "ft-label", for: "s1-days", text: "Số ngày (1-10) *" }), daysInput)
    ),
    el("div", null, moreToggleBtn, moreLogisticsBox),
    el(
      "div",
      { className: "pt-2 flex justify-end" },
      el(
        "button",
        { type: "submit", className: "ft-btn ft-btn-primary" },
        el("span", { text: "Tiếp tục: Thành viên" })
      )
    )
  );
}

function buildStep2(d, lastGroupData, onBack, onNext, onRefresh, onError) {
  const agesWrap = el("div", { className: "flex flex-wrap gap-2 mt-2" });

  function syncAgeInputs() {
    clearNode(agesWrap);
    const parsedChildren = d.children === "" ? 0 : Number(d.children) || 0;
    const count = Math.max(0, Math.min(20, parsedChildren));
    while (d.children_ages.length < count) d.children_ages.push("");
    if (d.children_ages.length > count) d.children_ages = d.children_ages.slice(0, count);

    d.children_ages.forEach((ageVal, idx) => {
      agesWrap.appendChild(
        el(
          "label",
          { className: "flex items-center gap-2 text-xs" },
          el("span", { text: `Bé ${idx + 1} (tuổi):` }),
          el("input", {
            type: "number",
            min: "0",
            max: "17",
            inputmode: "numeric",
            autocomplete: "off",
            placeholder: "Tuổi…",
            "aria-label": `Tuổi bé ${idx + 1}`,
            className: "ft-input tabular-nums",
            style: "width: 76px; min-height: 36px; padding: 4px 8px;",
            value: ageVal === null || ageVal === undefined ? "" : ageVal,
            onInput: (e) => {
              const raw = e.target.value.trim();
              d.children_ages[idx] = raw === "" ? "" : Math.max(0, Math.min(17, Number(raw) || 0));
            },
          })
        )
      );
    });
  }

  const adultsInput = el("input", {
    type: "number",
    id: "s2-adults",
    name: "adults",
    inputmode: "numeric",
    autocomplete: "off",
    min: "1",
    max: "30",
    className: "ft-input tabular-nums",
    value: d.adults,
    placeholder: "Mặc định: 2…",
    onInput: (e) => {
      const raw = e.target.value.trim();
      d.adults = raw === "" ? "" : Number(raw);
    },
  });
  const childrenInput = el("input", {
    type: "number",
    id: "s2-children",
    name: "children",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    max: "20",
    className: "ft-input tabular-nums",
    value: d.children,
    placeholder: "Mặc định: 0…",
    onInput: (e) => {
      const raw = e.target.value.trim();
      d.children = raw === "" ? "" : Math.max(0, Math.min(20, Number(raw) || 0));
      syncAgeInputs();
    },
  });
  const elderlyInput = el("input", {
    type: "number",
    id: "s2-elderly",
    name: "elderly",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    max: "20",
    className: "ft-input tabular-nums",
    value: d.elderly,
    placeholder: "Mặc định: 0…",
    onInput: (e) => {
      const raw = e.target.value.trim();
      d.elderly = raw === "" ? "" : Math.max(0, Math.min(20, Number(raw) || 0));
    },
  });

  syncAgeInputs();

  const makeFlagCheck = (id, key, label) =>
    el(
      "label",
      { className: "flex items-center gap-2 text-sm cursor-pointer min-h-[36px]", for: id },
      el("input", {
        type: "checkbox",
        id,
        className: "ft-check",
        checked: Boolean(d[key]),
        onChange: (e) => {
          d[key] = e.target.checked;
        },
      }),
      el("span", { text: label })
    );

  const allergiesInput = el("input", {
    type: "text",
    id: "s2-allergies",
    name: "allergies",
    autocomplete: "off",
    className: "ft-input",
    value: d.allergies,
    maxLength: 300,
    placeholder: "Ví dụ: Dị ứng tôm cua, đậu phộng…",
    onInput: (e) => {
      d.allergies = e.target.value;
    },
  });
  const avoidFoodInput = el("input", {
    type: "text",
    id: "s2-avoid-food",
    name: "food_to_avoid",
    autocomplete: "off",
    className: "ft-input",
    value: d.food_to_avoid,
    maxLength: 300,
    placeholder: "Ví dụ: Không ăn cay, kiêng đồ sống…",
    onInput: (e) => {
      d.food_to_avoid = e.target.value;
    },
  });

  return el(
    "form",
    {
      className: "ft-panel p-4 space-y-4",
      onSubmit: (e) => {
        e.preventDefault();
        const rawAdults = adultsInput.value.trim();
        d.adults = rawAdults === "" ? "" : Number(rawAdults);
        if (d.adults !== "" && (!Number.isInteger(d.adults) || d.adults < 1 || d.adults > 30)) {
          onError("Số người lớn nếu nhập phải từ 1 đến 30 (hoặc để trống).", "s2-adults");
          return;
        }
        onNext();
      },
    },
    lastGroupData
      ? el(
          "div",
          { className: "pb-3 border-b border-[var(--color-border-subtle)] flex items-center justify-between gap-2 flex-wrap" },
          el("span", { className: "ft-muted", text: "Điền nhanh thông tin thành viên và dị ứng từ chuyến gần nhất" }),
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-sm",
              onClick: () => {
                d.adults = lastGroupData.adults ?? 2;
                d.children = lastGroupData.children ?? 0;
                d.children_ages = Array.isArray(lastGroupData.children_ages) ? [...lastGroupData.children_ages] : [];
                d.elderly = lastGroupData.elderly ?? 0;
                d.limited_mobility = Boolean(lastGroupData.limited_mobility);
                d.avoid_climbing = Boolean(lastGroupData.avoid_climbing);
                d.motion_sickness = Boolean(lastGroupData.motion_sickness);
                d.vegetarian = Boolean(lastGroupData.vegetarian);
                d.allergies = lastGroupData.allergies || "";
                d.food_to_avoid = lastGroupData.food_to_avoid || "";
                onRefresh();
              },
            },
            icon("refresh", 16),
            el("span", { text: "Dùng lại đoàn chuyến trước" })
          )
        )
      : null,
    el(
      "div",
      { className: "grid grid-cols-3 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s2-adults", text: "Người lớn" }), adultsInput),
      el("div", null, el("label", { className: "ft-label", for: "s2-children", text: "Trẻ em" }), childrenInput),
      el("div", null, el("label", { className: "ft-label", for: "s2-elderly", text: "Người lớn tuổi" }), elderlyInput)
    ),
    agesWrap,
    el(
      "div",
      { className: "grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1" },
      makeFlagCheck("s2-mob", "limited_mobility", "Hạn chế đi bộ xa"),
      makeFlagCheck("s2-climb", "avoid_climbing", "Tránh leo dốc / bậc thang cao"),
      makeFlagCheck("s2-motion", "motion_sickness", "Có người dễ say xe"),
      makeFlagCheck("s2-veg", "vegetarian", "Ưu tiên / Bắt buộc ăn chay")
    ),
    el("div", null, el("label", { className: "ft-label", for: "s2-allergies", text: "Dị ứng thực phẩm (ràng buộc cứng)" }), allergiesInput),
    el("div", null, el("label", { className: "ft-label", for: "s2-avoid-food", text: "Món ăn / thực phẩm cần kiêng" }), avoidFoodInput),
    el(
      "div",
      { className: "pt-2 flex items-center justify-between gap-2" },
      el(
        "button",
        { type: "button", className: "ft-btn", onClick: onBack },
        icon("chevronLeft", 16),
        el("span", { text: "Quay lại" })
      ),
      el(
        "button",
        { type: "submit", className: "ft-btn ft-btn-primary" },
        el("span", { text: "Tiếp tục: Sở thích" })
      )
    )
  );
}

function buildStep3(d, onBack, onSubmit) {
  const budgetInput = el("input", {
    type: "number",
    id: "s3-budget",
    name: "budget_total",
    inputmode: "numeric",
    autocomplete: "off",
    min: "0",
    step: "100000",
    className: "ft-input tabular-nums",
    value: d.budget_total,
    placeholder: "Ví dụ: 8000000…",
    onInput: (e) => {
      d.budget_total = e.target.value;
    },
  });

  const paceSelect = el(
    "select",
    {
      id: "s3-pace",
      name: "pace",
      className: "ft-select",
      onChange: (e) => {
        d.pace = e.target.value;
      },
    },
    el("option", { value: "", selected: !d.pace, text: "-- Mặc định: Vừa phải --" }),
    Object.entries(PACE_LABELS).map(([k, v]) =>
      el("option", { value: k, selected: d.pace === k, text: v })
    )
  );

  const chipsWrap = el("div", { className: "ft-filter-bar" });
  function renderChips() {
    clearNode(chipsWrap);
    for (const chipLabel of INTEREST_CHIPS) {
      const active = d.interests.includes(chipLabel);
      chipsWrap.appendChild(
        el(
          "button",
          {
            type: "button",
            className: `ft-chip ${active ? "is-active" : ""}`,
            "aria-pressed": active ? "true" : "false",
            onClick: () => {
              if (active) {
                d.interests = d.interests.filter((c) => c !== chipLabel);
              } else {
                d.interests = [...d.interests, chipLabel];
              }
              renderChips();
            },
          },
          el("span", { text: chipLabel })
        )
      );
    }
  }
  renderChips();

  const lodgingInput = el("input", {
    type: "text",
    id: "s3-lodging",
    name: "lodging",
    autocomplete: "off",
    className: "ft-input",
    value: d.lodging,
    maxLength: 300,
    placeholder: "Tên khách sạn hoặc khu vực dự định ở…",
    onInput: (e) => {
      d.lodging = e.target.value;
    },
  });
  const mustInput = el("input", {
    type: "text",
    id: "s3-must",
    name: "must_visit",
    autocomplete: "off",
    className: "ft-input",
    value: d.must_visit,
    maxLength: 500,
    placeholder: "Điểm nhất định muốn ghé…",
    onInput: (e) => {
      d.must_visit = e.target.value;
    },
  });
  const avoidInput = el("input", {
    type: "text",
    id: "s3-avoid",
    name: "avoid_places",
    autocomplete: "off",
    className: "ft-input",
    value: d.avoid_places,
    maxLength: 500,
    placeholder: "Nơi muốn tránh…",
    onInput: (e) => {
      d.avoid_places = e.target.value;
    },
  });
  const notesInput = el("textarea", {
    id: "s3-notes",
    name: "notes",
    autocomplete: "off",
    className: "ft-textarea",
    value: d.notes,
    maxLength: 1000,
    placeholder: "Ghi chú thêm cho chuyến đi…",
    onInput: (e) => {
      d.notes = e.target.value;
    },
  });

  const privacySeen = localStorage.getItem(PRIVACY_ACK_KEY) === "1";
  const privacyNotice = !privacySeen
    ? el(
        "div",
        { className: "ft-alert flex items-center justify-between gap-3" },
        el("p", {
          className: "m-0 text-xs",
          text: "Lưu ý Gemini miễn phí: ứng dụng không gửi tài khoản của bạn, vui lòng không ghi tên riêng hay SĐT vào ghi chú",
        }),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn ft-btn-sm shrink-0 whitespace-nowrap",
            onClick: () => {
              localStorage.setItem(PRIVACY_ACK_KEY, "1");
              privacyNotice.classList.add("hidden");
            },
          },
          el("span", { text: "Đã hiểu" })
        )
      )
    : null;

  const submitBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary" },
    icon("plus", 16),
    el("span", { text: "Tạo lịch trình & danh sách quán" })
  );

  return el(
    "form",
    {
      className: "ft-panel p-4 space-y-4",
      onSubmit: async (e) => {
        e.preventDefault();
        const restoreBtn = setButtonBusy(submitBtn, "Đang khởi tạo…");
        try {
          await onSubmit();
        } finally {
          restoreBtn();
        }
      },
    },
    privacyNotice,
    el(
      "div",
      { className: "grid grid-cols-1 sm:grid-cols-2 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s3-budget", text: "Tổng ngân sách cả đoàn (VNĐ)" }), budgetInput),
      el("div", null, el("label", { className: "ft-label", for: "s3-pace", text: "Nhịp độ di chuyển" }), paceSelect)
    ),
    el("div", null, el("span", { className: "ft-label", text: "Sở thích ưu tiên" }), chipsWrap),
    el("div", null, el("label", { className: "ft-label", for: "s3-lodging", text: "Khách sạn / Chỗ ở đã đặt" }), lodgingInput),
    el(
      "div",
      { className: "grid grid-cols-1 sm:grid-cols-2 gap-3" },
      el("div", null, el("label", { className: "ft-label", for: "s3-must", text: "Nơi nhất định muốn ghé" }), mustInput),
      el("div", null, el("label", { className: "ft-label", for: "s3-avoid", text: "Nơi muốn tránh" }), avoidInput)
    ),
    el("div", null, el("label", { className: "ft-label", for: "s3-notes", text: "Ghi chú thêm" }), notesInput),
    el(
      "div",
      { className: "pt-2 flex items-center justify-between gap-2" },
      el(
        "button",
        { type: "button", className: "ft-btn", onClick: onBack },
        icon("chevronLeft", 16),
        el("span", { text: "Quay lại" })
      ),
      submitBtn
    )
  );
}

async function submitGenerate(d, ctx, onError) {
  const bRaw = String(d.budget_total ?? "").trim();
  const adultsRaw = String(d.adults ?? "").trim();
  const childrenRaw = String(d.children ?? "").trim();
  const elderlyRaw = String(d.elderly ?? "").trim();
  const childrenCount = childrenRaw === "" ? 0 : Number(childrenRaw);
  const cleanAges =
    childrenCount > 0
      ? d.children_ages
          .filter((a) => a !== "" && a !== null && a !== undefined)
          .map((a) => Number(a))
          .filter((a) => Number.isInteger(a) && a >= 0 && a <= 17)
      : [];

  const payload = {
    destination: d.destinationQuery.trim() || null,
    province: d.province || null,
    area: d.area.trim() || null,
    title: d.title.trim() || null,
    start_date: d.start_date,
    days: Number(d.days),
    departure_from: d.departure_from.trim() || null,
    arrival_time: d.arrival_time || "09:00",
    departure_time: d.departure_time || "17:00",
    transport: d.transport || null,
    adults: adultsRaw === "" ? 2 : Number(adultsRaw),
    children: childrenCount,
    children_ages: cleanAges,
    elderly: elderlyRaw === "" ? 0 : Number(elderlyRaw),
    limited_mobility: Boolean(d.limited_mobility),
    avoid_climbing: Boolean(d.avoid_climbing),
    motion_sickness: Boolean(d.motion_sickness),
    vegetarian: Boolean(d.vegetarian),
    allergies: d.allergies.trim() || null,
    food_to_avoid: d.food_to_avoid.trim() || null,
    budget_total: bRaw === "" ? null : Number(bRaw),
    pace: d.pace || "moderate",
    interests: d.interests,
    lodging: d.lodging.trim() || null,
    must_visit: d.must_visit.trim() || null,
    avoid_places: d.avoid_places.trim() || null,
    notes: d.notes.trim() || null,
  };

  try {
    const res = await apiPost("/api/trips/generate", payload);
    localStorage.setItem(PRIVACY_ACK_KEY, "1");
    cachedDraft = defaultDraftState();
    ctx.openTrip(res.trip_id);
  } catch (err) {
    const exId = err instanceof ApiError && err.payload ? err.payload.existing_trip_id : null;
    onError(err.message || "Không thể khởi tạo chuyến đi", exId);
  }
}
