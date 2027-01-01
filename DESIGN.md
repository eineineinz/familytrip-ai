---
name: FamilyTrip AI
description: Giao diện tối (Dark Mode) giản dị, gọn gàng kiểu sổ tay danh sách cho người trẻ lập lịch trình du lịch, tách riêng khung giờ ăn uống/cà phê và danh sách dự phòng.
colors:
  neutral-bg: "#111315"
  neutral-subtle: "#16191D"
  surface: "#1B1F24"
  surface-hover: "#232830"
  slot-bg: "#151A1C"
  border-subtle: "#2A3038"
  border-strong: "#3B434F"
  ink-primary: "#F1F3F5"
  ink-secondary: "#C2C8D0"
  ink-muted: "#8E96A0"
  accent: "#2DD4BF"
  accent-hover: "#5EEAD4"
  accent-soft: "#132A28"
  accent-on-solid: "#091413"
  status-ok-bg: "#11261B"
  status-ok-border: "#23533A"
  status-ok-ink: "#6EE7B7"
  status-warn-bg: "#271E11"
  status-warn-border: "#5C4318"
  status-warn-ink: "#FCD34D"
  status-error-bg: "#2A1416"
  status-error-border: "#69262B"
  status-error-ink: "#FCA5A5"
  danger-solid: "#B91C1C"
  danger-hover: "#DC2626"
  danger-on-solid: "#FEF2F2"
  modal-scrim: "#05070AB8"
  print-paper: "#FFFFFF"
  print-slot-bg: "#FAFAFA"
  print-border: "#D4D4D8"
  print-rule: "#A1A1AA"
  print-ink-secondary: "#3F3F46"
  print-ink-muted: "#52525B"
  print-accent: "#0F766E"
typography:
  page-title:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "0em"
  input-mobile:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  section:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  body:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  caption:
    fontFamily: "'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  sm: "4px"
  md: "8px"
  lg: "12px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-on-solid}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.accent-on-solid}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "38px"
  button-danger:
    backgroundColor: "{colors.danger-solid}"
    textColor: "{colors.danger-on-solid}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "38px"
  row-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
  chip-filter:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "6px 12px"
    height: "32px"
  chip-filter-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-hover}"
  input-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "40px"
---

# Design System: FamilyTrip AI (Dark Theme)

## Overview

**Creative North Star: "Sổ Checklist Hành Trình Nền Tối Gọn Nhẹ" (The Dark-Slate Lean Travel Checklist)**

Giao diện sử dụng **tông màu tối chủ đạo (than chì ánh lam trầm `#111315` – `#1B1F24`)**, dịu mắt khi người trẻ tra cứu lịch trình buổi tối hoặc ngoài đường, giữ trọn tinh thần **giản dị, thực dụng, mật độ thông tin vừa vặn** lấy cảm hứng từ Google Sheet (`CHECK IN` + `FOOD TOUR`). Không dùng các khối thẻ quá khổ, không đổ bóng phát sáng (neon glow), không chuyển màu (gradients) và không trang trí rườm rà.

Điểm cốt lõi về kiến trúc thông tin trên màn hình **Chi tiết chuyến đi** là sự phân tách rạch ròi thành **3 khu vực độc lập**:
1. **Lịch trình (Timeline theo ngày):** Chỉ hiển thị các điểm tham quan/di chuyển/lưu trú và các **Khung giờ Ăn uống / Cà phê** dạng dòng nhắc mở (`11:30 – 13:00 · Khung giờ ăn trưa`), tuyệt đối không gán cứng quán ăn/cà phê vào timeline.
2. **Ăn uống & Cà phê (Food Tour riêng):** Danh sách dạng dòng checklist (`[☐] Tên quán · Địa chỉ · Giá/Ghi chú · Chỉ đường`) cô lập hoàn toàn khỏi lịch trình giờ giấc.
3. **Dự phòng (Backup Spots):** Danh sách các địa điểm tham quan dự phòng kèm tình huống thay thế và nút **`Đưa vào lịch`** khi điểm chính gặp sự cố.

**Key Characteristics:**
- **Nền tối phân tầng bằng sắc độ & viền mảnh:** Nền chính `#111315`, thanh bên `#16191D`, bề mặt bảng/dòng `#1B1F24`, bước hover `#232830`, viền mảnh `1px solid #2A3038` — hoàn toàn không dùng bóng đổ hay hiệu ứng phát sáng.
- **Cỡ chữ gọn gàng, tương phản cao không chói:** Chữ nội dung `15px` (`0.9375rem`) màu trắng dịu `#F1F3F5` (`14.1:1`), nhãn phụ `12px–13px` (`#C2C8D0` và `#8E96A0` đạt `>= 5.3:1` WCAG AA).
- **Một màu nhấn ngọc sáng dịu trên nền tối:** Xanh ngọc `#2DD4BF` kết hợp chữ tối đậm `#091413` trên nút chính (`10.4:1`), đảm bảo nổi bật tức thì mà không lòe loẹt.

## Colors

### Primary
- **Xanh Ngọc Sáng — Accent** (`#2DD4BF`): Màu nhấn duy nhất cho nút chính, khung giờ trên dòng lịch trình, viền tab đang chọn, vòng tiêu điểm bàn phím `:focus-visible` và ô tích `☑` (tương phản `8.9:1` trên nền `#1B1F24`, và `10.4:1` với chữ `#091413` trên nút chính).
- **Ngọc Sáng Hover — Accent Hover** (`#5EEAD4`): Trạng thái hover của nút chính và màu chữ trên nền chip/tab đang kích hoạt `#132A28` (`10.7:1`).
- **Nền Ngọc Trầm — Accent Soft** (`#132A28`): Nền cho mục điều hướng và chip lọc đang chọn.
- **Mực Trên Nút Chính — Accent On Solid** (`#091413`): Chữ đậm sắc nét trên nút chính `#2DD4BF`.

### Neutral (Dark Graphite Ramp)
- **Nền Trang — Neutral Background** (`#111315`): Nền tổng thể màu tối than chì dịu mắt (không dùng đen tuyệt đối `#000000`).
- **Nền Phụ — Neutral Subtle** (`#16191D`): Nền thanh bên (`>= 900px`), hộp tóm tắt phụ và nền huy hiệu mặc định.
- **Nền Khung Giờ Ăn/Cafe — Slot Background** (`#151A1C`): Nền tối ánh ngọc rất nhẹ kèm viền đứt nét `1px dashed #3B434F` để tách biệt các *Khung giờ ăn uống/cà phê mở* với điểm tham quan cố định.
- **Bề Mặt Khối & Dòng — Surface** (`#1B1F24`) & **Surface Hover** (`#232830`): Bề mặt bảng danh sách, hộp thoại chỉnh sửa và ô nhập liệu.
- **Viền Mảnh — Border Subtle** (`#2A3038`) & **Viền Ô Nhập — Border Strong** (`#3B434F`): Đường phân cách `1px` tinh gọn.
- **Mực Chính** (`#F1F3F5`), **Mực Phụ** (`#C2C8D0`), **Mực Ghi Chú** (`#8E96A0` — tương phản `5.3:1` trên `#1B1F24`, đạt chuẩn WCAG AA): Khi tích `☑` hoàn thành, tên mục chuyển về `#8E96A0` gạch ngang nhẹ.

### Semantic Status (Dark-Tuned)
- **Đã Kiểm Chứng / Hoàn Thành** (`#11261B` nền · `#23533A` viền · `#6EE7B7` chữ).
- **Chưa Kiểm Chứng / Cảnh Báo Ngân Sách** (`#271E11` nền · `#5C4318` viền · `#FCD34D` chữ).
- **Lỗi / Xung Đột / Đã Ẩn** (`#2A1416` nền · `#69262B` viền · `#FCA5A5` chữ; nút xóa `#B91C1C` với chữ `#FEF2F2`).

## Typography

**Font Family:** **Google Sans** (`'Google Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`) tự lưu trữ cục bộ (`.woff2` đầy đủ bộ ký tự tiếng Việt). Phân cấp bằng kích thước và sắc độ màu thay vì lạm dụng chữ in đậm (chỉ dùng `400` cho văn bản/nhãn/huy hiệu/nút phụ và `500` nhẹ nhàng cho tiêu đề, tên điểm chính và nút hành động chính; tuyệt đối không dùng `600` hay `700`).

- **Headline:** `500`, `1.25rem` (`20px`), line-height `1.3`.
- **Title:** `500`, `1.0625rem` (`17px`), line-height `1.35`.
- **Section & Body:** `500` / `400`, `0.9375rem` (`15px`), line-height `1.5`.
- **Label:** `400`, `0.8125rem` (`13px`), line-height `1.4`, `tabular-nums` cho giờ và tiền tệ.
- **Caption:** `400`, `0.75rem` (`12px`), line-height `1.4`.

## Layout, Elevation & Components

- **`color-scheme: dark` toàn cục:** Mọi điều khiển gốc của trình duyệt (thanh cuộn, lịch chọn ngày `<input type="date">`, chọn giờ `<input type="time">`, menu `<select>`) đều đồng bộ giao diện tối.
- **Không bóng đổ, không phát sáng, không gradient:** Độ sâu giữa nền `#111315`, bảng `#1B1F24` và thanh hoàn tác `#252B33` đến hoàn toàn từ bước chuyển sắc độ và đường viền `1px`.
- **Đáp ứng mượt ở `375px` và `1280px`:** Dưới `900px` dùng thanh điều hướng đáy `56px` và thanh chuyển 3 tab (`Lịch trình · Ăn uống & Cà phê · Dự phòng`); từ `900px` trở lên dùng thanh bên trái `216px` và bố cục 2 cột song song, không cuộn ngang.
