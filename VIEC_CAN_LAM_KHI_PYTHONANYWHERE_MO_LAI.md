# Việc Cần Làm Khi Tuyến Mạng PythonAnywhere (`einz.pythonanywhere.com`) Mở Lại

> Ghi chú ngày `2027-01-01`: Ứng dụng **FamilyTrip AI** đã được triển khai thành công và xác nhận hoạt động `200 OK` tại `https://einz.pythonanywhere.com` (`journal_mode=DELETE`, `schema_version=2`, `Force HTTPS`, ánh xạ `/static/`). Hai mục ngắn dưới đây chỉ chờ tuyến mạng từ Việt Nam tới cụm máy chủ Mỹ `www.pythonanywhere.com` thông suốt trở lại.

## 1. Kéo bản cập nhật mới nhất từ GitHub lên PythonAnywhere (30 giây)
Bản cập nhật xóa khóa tạm 15 phút khi nhập sai mật khẩu đã được đẩy sẵn lên `https://github.com/eineineinz/familytrip-ai`. Khi vào lại được trang quản trị `www.pythonanywhere.com`:

1. Mở **Consoles -> Bash** và chạy 1 dòng lệnh:
   ```bash
   cd ~/familytrip-ai && git pull --ff-only && touch /var/www/einz_pythonanywhere_com_wsgi.py
   ```
2. *(Tùy chọn)* Mở thẻ **Web** và bấm nút xanh **Reload `einz.pythonanywhere.com`** để áp dụng tức thì (nhân tiện kiểm tra nút gia hạn **"Run until 3 months from today"**).

## 2. Kiểm tra lần cuối trên điện thoại thật (1 phút)
1. Mở **`https://einz.pythonanywhere.com`** trên trình duyệt điện thoại.
2. Đăng nhập (hoặc dùng tab **Đăng ký** chỉ cần `user` + `pass`).
3. Thử thêm nhanh 1 quán ăn vào **Kho địa điểm** (hoặc tạo thử 1 chuyến đi), sau đó tải lại trang (`Reload`) để xác nhận dữ liệu vẫn được lưu bền vững.
4. *(Tùy chọn)* Bấm menu trình duyệt trên điện thoại -> chọn **Thêm vào màn hình chính (Add to Home Screen)** để dùng nhanh như ứng dụng riêng.

---

## Ghi chú khi chỉnh sửa tiếp trên VS Code (`d:\travel`)
- Mở thư mục `d:\travel` trong **VS Code** và bấm **`F5`** để chạy thử cục bộ ngay tại `http://127.0.0.1:5000`.
- Nếu chỉnh sửa giao diện CSS (`familytrip/static/css/input.css`), vào **Terminal -> Run Task -> Biên dịch lại Tailwind CSS (app.css)**.
- Khi muốn đưa thay đổi mới lên mạng: `git add -A`, `git commit -m "..."`, `git push`, rồi chạy lại lệnh ở **Mục 1** trên PythonAnywhere (dữ liệu SQLite trong `~/familytrip-data/travel.db` nằm tách riêng nên không bao giờ bị ghi đè khi `git pull`).
