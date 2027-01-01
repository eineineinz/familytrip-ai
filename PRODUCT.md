# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Người trẻ trong gia đình trực tiếp lập và đọc lịch trình (nhóm người dùng chính):** Lên kế hoạch, gom địa điểm đi chơi và quán ăn/cà phê cả nhà gợi ý, theo dõi lịch trình gọn nhẹ trên điện thoại trong suốt chuyến đi, tích chọn những nơi đã ghé, linh hoạt chọn quán ăn/cà phê theo khung giờ và xoay sang địa điểm dự phòng ngay khi điểm chính gặp sự cố (mưa, quá đông, đóng cửa đột xuất).
- **Các thành viên khác trong nhà (đóng góp địa điểm):** Góp nhanh tên quán ăn, quán cà phê hoặc điểm tham quan vào kho chung ẩn danh để người lập kế hoạch đưa vào chuyến đi.

## Product Purpose

**FamilyTrip AI** là ứng dụng web thực tế phục vụ một gia đình Việt Nam lưu giữ kho địa điểm chung và lập kế hoạch du lịch gọn gàng, linh hoạt, sát với thói quen đi thực tế (kế thừa cách tổ chức tách bạch giữa danh sách điểm đi chơi và `FOOD TOUR` trên Google Sheet trước đây của gia đình).

Thứ tự ưu tiên của sản phẩm:
1. **Không bao giờ mất dữ liệu** (sao lưu tự động hằng ngày, khôi phục an toàn, chống ghi đè âm thầm khi hai thiết bị cùng sửa).
2. **Bố cục giản dị, gọn mắt, quét thông tin nhanh** (tối ưu cỡ chữ vừa vặn cho người trẻ đọc trên điện thoại và máy tính, không phô trương màu mè).
3. **Lịch trình linh hoạt & đáng tin cậy** (cô lập ăn uống/cà phê khỏi lịch cứng thành các khung giờ mở + danh sách quán riêng; có sẵn danh sách địa điểm dự phòng khi gặp sự cố; tuân thủ nghiêm ngặt ràng buộc dị ứng và sức khỏe của cả đoàn).
4. **Nhiều tính năng hơn** (luôn xếp cuối cùng).

## Positioning

Thay vì ép cứng *"12:00 bắt buộc ăn quán A, 15:00 bắt buộc uống cà phê B"* dễ vỡ kế hoạch ngoài thực tế, FamilyTrip AI tổ chức mỗi chuyến đi thành **3 phần tách biệt rõ ràng**:
1. **Lịch trình chính theo ngày:** Chỉ xếp các điểm tham quan/di chuyển/lưu trú và đặt sẵn **các khung giờ dành cho Ăn uống / Cà phê** (không khóa cứng tên quán vào khung giờ).
2. **Danh sách Ăn uống & Cà phê riêng (Food & Cafe List):** Cô lập toàn bộ quán ăn sáng, ăn chính, ăn vặt và quán cà phê phù hợp với đoàn (đã lọc theo dị ứng/ăn chay) thành một danh sách độc lập có ô tích đã ghé, địa chỉ, giá tham khảo, ghi chú và nút mở Google Maps.
3. **Danh sách Địa điểm dự phòng (Backup Places):** Tập hợp sẵn các điểm tham quan thay thế (kèm ghi chú tình huống sử dụng như khi trời mưa hoặc điểm chính quá tải) để đổi lịch tức thì khi có sự cố.

## Operating Context

- **Trước chuyến đi:** Lưu nhanh các điểm check-in và quán ăn/cà phê vào Kho địa điểm (34 tỉnh/thành từ 01/07/2025 kèm gợi ý địa danh quen thuộc như Đà Lạt, Bảo Lộc, Vũng Tàu, Hội An, Phú Quốc). Điền biểu mẫu 3 bước để AI dựng bộ 3 danh sách (Lịch trình khung giờ + Danh sách Ăn uống/Cà phê + Địa điểm dự phòng), sau đó chỉnh sửa nhanh từng dòng.
- **Trong chuyến đi:** Mở trên điện thoại để xem lịch trình ngày hôm đó; tới khung giờ ăn hoặc uống cà phê thì chuyển qua mục **Ăn uống & Cà phê** chọn quán tiện đường và tích ô đã đi; nếu một điểm tham quan đóng cửa hoặc mưa thì mở mục **Dự phòng** bấm đưa điểm thay thế vào lịch.
- **Vận hành định kỳ:** Quản trị viên gia hạn web app miễn phí trên PythonAnywhere mỗi tháng, tải bản sao lưu `.db` và duyệt các địa điểm `Chưa kiểm chứng` tìm từ web.

## Capabilities and Constraints

- **Ngăn xếp kỹ thuật cố định:** Python 3.11+ & Flask (WSGI); SQLite + SQLModel (`WAL` cục bộ, `DELETE` trên PythonAnywhere); HTML5 + Tailwind CSS (build tĩnh bằng Tailwind standalone CLI, không CDN ở bản chạy thật) + Vanilla JS (ES modules). Không dùng React, Vite, FastAPI hay luồng chạy ngầm.
- **AI & Tìm kiếm miễn phí:** `google-genai` SDK (Structured Outputs JSON Schema, mặc định `gemini-3.8-flash`, đổi được qua `.env`, không bật Google Search grounding trả phí) và Tavily REST API (tối đa 6 truy vấn/chuyến, không gửi dữ liệu sức khỏe/dị ứng/tên người vào câu tìm kiếm).
- **Quyền riêng tư gói miễn phí:** Hiển thị thông báo ngắn gọn một lần rằng gói Gemini miễn phí có thể dùng nội dung gửi lên để cải thiện sản phẩm của Google và hệ thống không gửi họ tên hay thông tin định danh cá nhân.
- **Tiền tệ & Thời gian:** Tiền tệ là số nguyên VNĐ (`120.000 đ` / `1.500.000 đ`). Múi giờ `Asia/Ho_Chi_Minh`, định dạng 24 giờ (`HH:MM`).
- **Phân quyền & Cộng tác:** Kho địa điểm ẩn danh. Mọi thành viên xem/sửa được chuyến đi và thêm/sửa địa điểm. Chỉ người tạo hoặc Admin xóa được chuyến đi; chỉ Admin xóa địa điểm, quản lý tài khoản và tải backup. Sửa mục kiểm tra `version` (`409` khi xung đột); xóa mục có **Hoàn tác 5 giây**.

## Brand Commitments

- **Tên sản phẩm:** FamilyTrip AI.
- **Ngôn ngữ giao diện:** **100% Tiếng Việt** ngắn gọn, tự nhiên, không rườm rà.
- **Bảo mật hiển thị:** Chỉ render dữ liệu động qua `textContent` / thuộc tính DOM an toàn (cấm `innerHTML`); chỉ chấp nhận liên kết `http://` và `https://`.

## Evidence on Hand

- Tham chiếu thực tế từ Google Sheet lịch trình Đà Lạt/Bảo Lộc của người dùng (`CHECK IN 2024`, `CHECK IN 2025`, `FOOD TOUR`): cấu trúc bảng/danh sách tối giản có ô tích (`CHECK BOX`), tên điểm, địa chỉ/chỉ dẫn đường đi ngắn, giá vé/chi phí tham khảo, ghi chú thực tế và tách hẳn tab `FOOD TOUR` khỏi danh sách điểm check-in.
- Hệ thống Backend Giai đoạn 0–3 đã chạy ổn định tại `familytrip/` (sẽ bổ sung cột phân nhóm mục `timeline | food_list | backup` và trạng thái ô tích `is_checked` bằng migration không mất dữ liệu `PRAGMA user_version = 2`).

## Product Principles

1. **Giản dị như sổ ghi chép thực tế:** Hiển thị nhiều thông tin hữu ích trên một màn hình một cách thoáng sạch, không làm thẻ quá khổ hay nhồi nhét trang trí.
2. **Tách rời khung giờ với quán ăn/cà phê cụ thể:** Lịch trình giữ nhịp giờ giấc của cả đoàn, còn ăn gì/uống ở đâu được tự do quyết định tại thời điểm đó từ danh sách đã tuyển chọn.
3. **Luôn có phương án B (Dự phòng):** Mọi chuyến đi đều chuẩn bị sẵn các điểm dự phòng cùng khu vực để không bị động khi gặp sự cố thời tiết hay quá tải.
4. **An toàn dữ liệu & ràng buộc đoàn:** Dù người đọc lịch là người trẻ, lịch trình và danh sách quán ăn vẫn bảo vệ chặt các ràng buộc của cả đoàn (trẻ nhỏ, người lớn tuổi đi cùng, dị ứng món ăn) và không bao giờ ghi đè nhầm dữ liệu.

## Accessibility & Inclusion

- Tương phản văn bản và viền đạt chuẩn **WCAG AA** để xem rõ trên điện thoại khi di chuyển ngoài trời.
- Cỡ chữ tối ưu cho người trẻ đọc nhanh (`15px` nội dung chính, `13px–14px` thông tin phụ/nhãn), vùng bấm gọn nhưng vẫn dễ chạm trên điện thoại (`38px–42px`).
- Mọi biểu tượng đều đi kèm nhãn chữ Tiếng Việt rõ nghĩa; hỗ trợ bàn phím (`:focus-visible`) và không cuộn ngang ở cả `375px` lẫn `1280px`.
