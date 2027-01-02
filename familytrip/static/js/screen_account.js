// Screens: Account (Tài khoản) & Admin (Quản trị tài khoản + Sao lưu cơ sở dữ liệu)

import { apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import { clearNode, el, icon, setButtonBusy } from "./dom.js";

export function renderAccountScreen(container, ctx) {
  clearNode(container);
  const user = ctx.user;

  const currPw = el("input", {
    type: "password",
    id: "acc-curr-pw",
    name: "current_password",
    className: "ft-input",
    required: true,
    autocomplete: "current-password",
    placeholder: "Nhập mật khẩu hiện tại…",
  });
  const newPw = el("input", {
    type: "password",
    id: "acc-new-pw",
    name: "new_password",
    className: "ft-input",
    required: true,
    minLength: 8,
    autocomplete: "new-password",
    placeholder: "Tối thiểu 8 ký tự…",
  });
  const feedback = el("div", { className: "ft-alert hidden", role: "status", "aria-live": "polite" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary" },
    icon("check", 16),
    el("span", { text: "Cập nhật mật khẩu" })
  );

  const pwForm = el(
    "form",
    {
      className: "p-4 space-y-3",
      onSubmit: async (e) => {
        e.preventDefault();
        feedback.classList.add("hidden");
        const restoreBtn = setButtonBusy(saveBtn, "Đang cập nhật…");
        try {
          const res = await apiPost("/api/auth/change-password", {
            current_password: currPw.value,
            new_password: newPw.value,
          });
          currPw.value = "";
          newPw.value = "";
          feedback.className = "ft-alert ft-alert-ok";
          feedback.textContent = res.message || "Đã đổi mật khẩu thành công.";
          feedback.classList.remove("hidden");
        } catch (err) {
          feedback.className = "ft-alert ft-alert-error";
          feedback.textContent = err.message || "Không thể đổi mật khẩu.";
          feedback.classList.remove("hidden");
          currPw.focus();
        } finally {
          restoreBtn();
        }
      },
    },
    feedback,
    el("div", null, el("label", { className: "ft-label", for: "acc-curr-pw", text: "Mật khẩu hiện tại" }), currPw),
    el("div", null, el("label", { className: "ft-label", for: "acc-new-pw", text: "Mật khẩu mới (>= 8 ký tự)" }), newPw),
    saveBtn
  );

  container.appendChild(
    el(
      "div",
      { className: "max-w-xl mx-auto space-y-4" },
      el("h1", { className: "ft-page-title", text: "Tài khoản cá nhân" }),
      el(
        "section",
        { className: "ft-panel p-4 flex items-center justify-between gap-3 flex-wrap" },
        el(
          "div",
          null,
          el("div", {
            className: "font-medium",
            translate:
              user.display_name && user.display_name.toLowerCase() !== user.username.toLowerCase()
                ? null
                : "no",
            text:
              user.display_name && user.display_name.toLowerCase() !== user.username.toLowerCase()
                ? user.display_name
                : `@${user.username}`,
          }),
          el("p", {
            className: "ft-muted m-0 mt-0.5",
            text: `Tên đăng nhập: ${user.username} · Vai trò: ${user.role === "admin" ? "Quản trị viên" : "Thành viên"}`,
          })
        ),
        el(
          "button",
          {
            type: "button",
            className: "ft-btn",
            onClick: async () => {
              await apiPost("/api/auth/logout", {});
              ctx.onLoggedOut();
            },
          },
          icon("logOut", 16),
          el("span", { text: "Đăng xuất" })
        )
      ),
      user.role === "admin"
        ? el(
            "section",
            { className: "ft-panel p-4 flex items-center justify-between gap-3 flex-wrap" },
            el(
              "div",
              null,
              el("h2", { className: "ft-h3", text: "Quản trị gia đình & Sao lưu" }),
              el("p", {
                className: "ft-muted m-0 mt-0.5",
                text: "Quản lý tài khoản thành viên và tải bản sao lưu cơ sở dữ liệu (.db)",
              })
            ),
            el(
              "a",
              {
                href: "#admin",
                className: "ft-btn ft-btn-subtle",
              },
              icon("shield", 16),
              el("span", { text: "Mở trang Quản trị" })
            )
          )
        : null,
      el(
        "section",
        { className: "ft-panel" },
        el("div", { className: "ft-panel-header" }, el("h2", { className: "ft-h3", text: "Đổi mật khẩu" })),
        pwForm
      )
    )
  );
}

export async function renderAdminScreen(container, ctx) {
  clearNode(container);
  container.appendChild(
    el(
      "div",
      { className: "space-y-3" },
      el("h1", { className: "ft-page-title mb-2", text: "Quản trị gia đình & Sao lưu" }),
      el("div", { className: "ft-skeleton" })
    )
  );

  let users = [];
  try {
    const res = await apiGet("/api/admin/users");
    users = res.users || [];
  } catch (err) {
    clearNode(container);
    container.appendChild(
      el(
        "div",
        { className: "ft-alert ft-alert-error space-y-2", role: "alert" },
        el("p", { className: "m-0", text: err.message || "Không thể tải trang quản trị." }),
        el(
          "button",
          { type: "button", className: "ft-btn", onClick: () => renderAdminScreen(container, ctx) },
          icon("refresh", 14),
          el("span", { text: "Thử lại" })
        )
      )
    );
    return;
  }

  clearNode(container);

  const backupPanel = el(
    "section",
    { className: "ft-panel p-4 space-y-2.5" },
    el("h2", { className: "ft-h3", text: "Sao lưu cơ sở dữ liệu an toàn" }),
    el("p", {
      className: "ft-muted m-0",
      text: "Hệ thống tự động tạo bản sao lưu ở lượt truy cập đầu tiên mỗi ngày và giữ 7 bản gần nhất. Bạn nên tải thêm 1 bản về máy tính mỗi tháng.",
    }),
    el(
      "a",
      {
        href: `${window.location.origin}/api/admin/backup`,
        className: "ft-btn ft-btn-primary",
      },
      icon("download", 15),
      el("span", { text: "Tải bản sao lưu SQLite (.db)" })
    )
  );

  // Create user form
  const unameInput = el("input", { type: "text", id: "adm-uname", name: "new_username", autocomplete: "off", spellcheck: "false", autocapitalize: "off", className: "ft-input", required: true, placeholder: "Ví dụ: anhtuan…" });
  const pwInput = el("input", { type: "password", id: "adm-pw", name: "new_password", autocomplete: "new-password", className: "ft-input", required: true, minLength: 8, placeholder: "Ít nhất 8 ký tự…" });
  const roleSelect = el(
    "select",
    { id: "adm-role", name: "role", className: "ft-select" },
    el("option", { value: "member", text: "Thành viên" }),
    el("option", { value: "admin", text: "Quản trị viên" })
  );
  const createErr = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const createBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("plus", 16),
    el("span", { text: "Tạo tài khoản mới" })
  );

  const createPanel = el(
    "section",
    { className: "ft-panel" },
    el("div", { className: "ft-panel-header" }, el("h2", { className: "ft-h3", text: "Thêm tài khoản thành viên" })),
    el(
      "form",
      {
        className: "p-4 space-y-3",
        onSubmit: async (e) => {
          e.preventDefault();
          createErr.classList.add("hidden");
          const restoreBtn = setButtonBusy(createBtn, "Đang tạo tài khoản…");
          try {
            await apiPost("/api/admin/users", {
              username: unameInput.value.trim(),
              password: pwInput.value,
              role: roleSelect.value,
            });
            renderAdminScreen(container, ctx);
          } catch (err) {
            createErr.textContent = err.message || "Không thể tạo tài khoản.";
            createErr.classList.remove("hidden");
            unameInput.focus();
          } finally {
            restoreBtn();
          }
        },
      },
      createErr,
      el("div", null, el("label", { className: "ft-label", for: "adm-uname", text: "Tên đăng nhập" }), unameInput),
      el("div", null, el("label", { className: "ft-label", for: "adm-pw", text: "Mật khẩu ban đầu" }), pwInput),
      el("div", null, el("label", { className: "ft-label", for: "adm-role", text: "Vai trò" }), roleSelect),
      createBtn
    )
  );

  const usersList = el("ul", { className: "ft-list" });
  for (const u of users) {
    const isSelf = ctx.user && ctx.user.id === u.id;
    usersList.appendChild(
      el(
        "li",
        { className: "ft-row flex items-center justify-between gap-2 flex-wrap" },
        el(
          "div",
          null,
          el(
            "div",
            { className: "flex items-center gap-1.5 flex-wrap" },
            el("span", { className: "font-medium", text: u.display_name }),
            el("span", { className: "ft-badge", translate: "no", text: `@${u.username}` }),
            el("span", {
              className: u.role === "admin" ? "ft-badge ft-badge-ok" : "ft-badge",
              text: u.role === "admin" ? "Quản trị" : "Thành viên",
            }),
            !u.is_active ? el("span", { className: "ft-badge ft-badge-error", text: "Đang khóa" }) : null
          )
        ),
        el(
          "div",
          { className: "flex flex-wrap gap-1.5" },
          el(
            "button",
            {
              type: "button",
              className: "ft-btn ft-btn-sm",
              onClick: (e) =>
                openResetUserSheet(u, isSelf, ctx, () => renderAdminScreen(container, ctx), e.currentTarget),
            },
            icon("edit", 16),
            el("span", { text: "Sửa / Đặt lại mật khẩu" })
          ),
          !isSelf
            ? el(
                "button",
                {
                  type: "button",
                  className: "ft-btn ft-btn-sm ft-btn-danger",
                  onClick: (e) => openDeleteUserSheet(u, ctx, () => renderAdminScreen(container, ctx), e.currentTarget),
                },
                icon("trash", 16),
                el("span", { text: "Xóa" })
              )
            : null
        )
      )
    );
  }

  const usersPanel = el(
    "section",
    { className: "ft-panel" },
    el(
      "div",
      { className: "ft-panel-header" },
      el("h2", { className: "ft-h3", text: "Danh sách tài khoản gia đình" }),
      el("span", { className: "ft-muted", text: `${users.length} tài khoản` })
    ),
    usersList
  );

  container.appendChild(
    el(
      "div",
      { className: "space-y-4" },
      el("h1", { className: "ft-page-title", text: "Quản trị gia đình & Sao lưu" }),
      el(
        "div",
        { className: "ft-two-col ft-two-col-library" },
        el("div", { className: "space-y-4" }, backupPanel, createPanel),
        usersPanel
      )
    )
  );
}

function openResetUserSheet(targetUser, isSelf, ctx, onSaved, triggerEl = null) {
  const dnameInput = el("input", {
    type: "text",
    name: "display_name",
    autocomplete: "off",
    className: "ft-input",
    value: targetUser.display_name,
    maxLength: 120,
    placeholder: "Tên hiển thị…",
  });
  const roleSelect = el(
    "select",
    { name: "role", className: "ft-select", disabled: isSelf },
    el("option", { value: "member", selected: targetUser.role === "member", text: "Thành viên" }),
    el("option", { value: "admin", selected: targetUser.role === "admin", text: "Quản trị viên" })
  );
  const activeCheck = el("input", {
    type: "checkbox",
    id: "eu-active",
    name: "is_active",
    className: "ft-check",
    checked: targetUser.is_active,
    disabled: isSelf,
  });
  const newPwInput = el("input", {
    type: "password",
    name: "new_password",
    autocomplete: "new-password",
    className: "ft-input",
    minLength: 8,
    placeholder: "Để trống nếu không đổi mật khẩu…",
  });
  const errBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const saveBtn = el(
    "button",
    { type: "submit", className: "ft-btn ft-btn-primary w-full" },
    icon("check", 16),
    el("span", { text: "Lưu thay đổi tài khoản" })
  );

  ctx.openSheet(
    `Cập nhật @${targetUser.username}`,
    el(
      "form",
      {
        className: "p-4 space-y-3",
        onSubmit: async (e) => {
          e.preventDefault();
          errBox.classList.add("hidden");
          const restoreBtn = setButtonBusy(saveBtn, "Đang lưu…");
          try {
            const payload = { display_name: dnameInput.value.trim() };
            if (!isSelf) {
              payload.role = roleSelect.value;
              payload.is_active = activeCheck.checked;
            }
            if (newPwInput.value) {
              payload.password = newPwInput.value;
            }
            await apiPatch(`/api/admin/users/${targetUser.id}`, payload);
            ctx.closeSheet();
            onSaved();
          } catch (err) {
            errBox.textContent = err.message || "Không thể cập nhật tài khoản.";
            errBox.classList.remove("hidden");
          } finally {
            restoreBtn();
          }
        },
      },
      errBox,
      el("div", null, el("label", { className: "ft-label", for: "eu-dname", text: "Tên hiển thị" }), Object.assign(dnameInput, { id: "eu-dname" })),
      el("div", null, el("label", { className: "ft-label", for: "eu-role", text: "Vai trò" }), Object.assign(roleSelect, { id: "eu-role" })),
      el("label", { className: "flex items-center gap-2 text-sm cursor-pointer", for: "eu-active" }, activeCheck, el("span", { text: "Tài khoản đang hoạt động" })),
      el("div", null, el("label", { className: "ft-label", for: "eu-pw", text: "Đặt lại mật khẩu mới" }), Object.assign(newPwInput, { id: "eu-pw" })),
      saveBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Đóng" }))
    ),
    triggerEl
  );
}

function openDeleteUserSheet(targetUser, ctx, onDeleted, triggerEl = null) {
  const errBox = el("div", { className: "ft-alert ft-alert-error hidden", role: "alert" });
  const delBtn = el(
    "button",
    {
      type: "button",
      className: "ft-btn ft-btn-danger w-full",
      onClick: async () => {
        const restoreBtn = setButtonBusy(delBtn, "Đang xóa…");
        try {
          await apiDelete(`/api/admin/users/${targetUser.id}`);
          ctx.closeSheet();
          onDeleted();
        } catch (err) {
          errBox.textContent = err.message || "Không thể xóa tài khoản.";
          errBox.classList.remove("hidden");
          restoreBtn();
        }
      },
    },
    icon("trash", 16),
    el("span", { text: `Xác nhận xóa @${targetUser.username}` })
  );

  ctx.openSheet(
    "Xóa tài khoản thành viên",
    el(
      "div",
      { className: "p-4 space-y-3" },
      errBox,
      el("p", {
        className: "m-0 text-sm",
        text: `Xóa tài khoản "${targetUser.display_name}" (@${targetUser.username})? Toàn bộ các chuyến đi và địa điểm người này từng tạo vẫn được giữ nguyên an toàn cho gia đình.`,
      }),
      delBtn,
      el("button", { type: "button", className: "ft-btn w-full", onClick: () => ctx.closeSheet() }, el("span", { text: "Hủy" }))
    ),
    triggerEl
  );
}
