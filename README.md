# FamilyTrip AI — Sổ Tay Lịch Trình & Kho Địa Điểm Du Lịch Gia Đình

Ứng dụng web lập và quản lý lịch trình du lịch cho gia đình Việt Nam, kết hợp **kho địa điểm chung ẩn danh** do các thành viên đóng góp với tìm kiếm web miễn phí (**Tavily REST API** + **Google Gemini Structured Outputs**).

- **Kiến trúc gọn nhẹ, bền vững:** Một ứng dụng **Python 3.11+ / Flask (WSGI)** phục vụ cả REST API lẫn giao diện tĩnh (**HTML5 + Tailwind CSS biên dịch sẵn + Vanilla JS ES Modules**, phông **Google Sans** tự lưu trữ, giao diện nền tối).
- **Cấu trúc chuyến đi 3 phần tách biệt:**
  1. **Lịch trình khung giờ:** Điểm tham quan/lưu trú theo ngày + các **Khung giờ ăn uống / cà phê mở** (không ép cứng tên quán vào giờ cố định).
  2. **Danh sách Ăn uống & Cà phê:** Bảng checklist `☐/☑` riêng kiểu `FOOD TOUR`.
  3. **Địa điểm dự phòng:** Danh sách phương án B kèm nút **Đưa vào lịch** (chèn mới hoặc hoán đổi khi điểm chính gặp mưa/đông khách).
- **An toàn dữ liệu tuyệt đối:** SQLite + SQLModel, khóa lạc quan `version` (`HTTP 409` chống ghi đè âm thầm khi 2 điện thoại cùng sửa), nâng cấp lược đồ chỉ tiến về phía trước qua `PRAGMA user_version`, tự động sao lưu bằng SQLite Backup API ở lượt truy cập đầu tiên mỗi ngày (giữ 7 bản gần nhất).

---

## 1. Giới hạn gói miễn phí PythonAnywhere cần lưu ý

Khi vận hành trên gói **PythonAnywhere Free (Beginner — không cần thẻ tín dụng)**:
1. **1 Web Worker & 100 CPU-giây/ngày:** Tạo lịch trình AI chạy tuần tự từng bước (`search` -> `draft` -> `review`) ngay trong từng request ngắn, không dùng luồng ngầm (background threads).
2. **Bắt buộc `SQLITE_JOURNAL_MODE=DELETE` trên PythonAnywhere:** Ổ đĩa của PythonAnywhere là ổ mạng (NFS), chế độ `WAL` không an toàn trên NFS. Ở máy cá nhân dùng `WAL`, còn trên PythonAnywhere bắt buộc đặt `SQLITE_JOURNAL_MODE=DELETE`.
3. **512 MB dung lượng đĩa & không có Scheduled Tasks:** Hệ thống tự động sao lưu ở request đầu tiên của mỗi ngày mới (múi giờ `Asia/Ho_Chi_Minh`) và tự xóa bản cũ, chỉ giữ tối đa **7 bản sao lưu** gần nhất.
4. **Gia hạn Web App định kỳ (rất quan trọng):** Gói miễn phí PythonAnywhere yêu cầu bấm nút gia hạn trên thẻ **Web** (nút **"Run until 3 months from today"** / gia hạn hàng tháng). Hãy vào mục **Web** bấm gia hạn mỗi tháng 1 lần (và tải về 1 bản sao lưu `.db` từ trang **Quản trị**) để web luôn hoạt động liên tục.

---

## 2. Chạy thử ở máy cá nhân (Local Development)

```powershell
# 1. Tạo môi trường ảo và cài thư viện
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 2. Tạo tệp .env từ .env.example và điền GEMINI_API_KEY, TAVILY_API_KEY
Copy-Item .env.example .env

# 3. Chạy bộ kiểm thử tự động
.\.venv\Scripts\python.exe -m pytest -v

# 4. Khởi động máy chủ cục bộ tại http://127.0.0.1:5000
.\.venv\Scripts\python.exe wsgi.py
```

Nếu chỉnh sửa giao diện CSS trong `familytrip/static/css/input.css`, biên dịch lại `app.css` bằng Tailwind Standalone CLI (không dùng CDN):

```powershell
.\.tools\tailwindcss.exe --input familytrip/static/css/input.css --output familytrip/static/css/app.css --minify
```

---

## 3. Triển khai lần đầu lên PythonAnywhere (`einz.pythonanywhere.com`)

### Bước 3.1. Tải mã nguồn về máy chủ PythonAnywhere
Mở **Consoles -> Bash** trên PythonAnywhere. Nếu thư mục `~/familytrip-ai` cũ từ Giai đoạn 0 đang tồn tại, xóa hoặc đổi tên rồi `git clone` kho mã nguồn mới:

```bash
rm -rf ~/familytrip-ai
git clone https://github.com/eineineinz/familytrip-ai.git ~/familytrip-ai
```

### Bước 3.2. Kiểm tra tệp biến môi trường `~/.familytrip.env` (ngoài thư mục mã nguồn)
Tệp bí mật **luôn đặt tại `/home/<username>/.familytrip.env`** (nằm ngoài `~/familytrip-ai` để không bao giờ lộ qua thư mục tĩnh hoặc Git):

```bash
nano ~/.familytrip.env
```

Đảm bảo có ít nhất 2 khóa API thật (các biến còn lại kịch bản triển khai sẽ tự điền chuẩn nếu thiếu):

```ini
APP_ENV=production
FLASK_SECRET_KEY=chuoi-bi-mat-ngau-nhien-64-ky-tu-hex
DB_PATH=/home/einz/familytrip-data/travel.db
BACKUP_DIR=/home/einz/familytrip-backups
SQLITE_JOURNAL_MODE=DELETE
GEMINI_API_KEY=dien-gemini-api-key-cua-ban
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_THINKING_LEVEL=low
TAVILY_API_KEY=tvly-dien-tavily-api-key-cua-ban
```

Khóa quyền đọc chỉ cho chủ tài khoản:

```bash
chmod 600 ~/.familytrip.env
```

### Bước 3.3. Chạy kịch bản cài đặt tự động
Trong Bash console của PythonAnywhere, chạy một lệnh duy nhất:

```bash
bash ~/familytrip-ai/deploy/deploy_pythonanywhere.sh
```

Kịch bản này sẽ tự động:
- Tạo thư mục dữ liệu riêng `~/familytrip-data` và `~/familytrip-backups` (tách khỏi thư mục code);
- Tạo/cập nhật `.venv` Python 3.12 và cài đặt `requirements.txt`;
- Khởi tạo/nâng cấp cơ sở dữ liệu SQLite với `SQLITE_JOURNAL_MODE=DELETE`;
- Cài đặt tệp WSGI chính thức vào `/var/www/<username>_pythonanywhere_com_wsgi.py`.

*(Tùy chọn)* Tạo sẵn tài khoản quản trị từ dòng lệnh — hoặc bạn có thể mở thẳng trang web và dùng tab **Đăng ký** (tài khoản đầu tiên đăng ký khi hệ thống chưa có admin sẽ tự động được cấp quyền **Quản trị viên**):

```bash
cd ~/familytrip-ai
~/familytrip-ai/.venv/bin/python -m familytrip.seed_admin --username admin --password "MatKhauManhCuaBan123"
```

### Bước 3.4. Cấu hình thẻ Web trên PythonAnywhere (Static Mapping & HTTPS)
Mở thẻ **Web** trên bảng điều khiển PythonAnywhere cho `einz.pythonanywhere.com`:
1. **Source code:** `/home/einz/familytrip-ai`
2. **Virtualenv:** `/home/einz/familytrip-ai/.venv`
3. **WSGI configuration file:** `/var/www/einz_pythonanywhere_com_wsgi.py` (đã được kịch bản ở Bước 3.3 chép sẵn từ `deploy/pythonanywhere_wsgi.py`).
4. **Static files (Ánh xạ tệp tĩnh):** Thêm 1 dòng:
   - **URL:** `/static/`
   - **Directory:** `/home/einz/familytrip-ai/familytrip/static`
5. **Security — Force HTTPS:** Bật công tắc **Force HTTPS** sang **Enabled**.
6. Bấm nút màu xanh lá **Reload `einz.pythonanywhere.com`** ở đầu trang.

Truy cập `https://einz.pythonanywhere.com` để kiểm tra (và kiểm tra trạng thái hệ thống tại `https://einz.pythonanywhere.com/api/health`).

---

## 4. Cập nhật phiên bản mới (Update không mất dữ liệu)

Nhờ cơ sở dữ liệu `~/familytrip-data/travel.db` nằm ngoài thư mục mã nguồn và cơ chế migration `PRAGMA user_version` không bao giờ xóa bảng/dữ liệu cũ, mỗi khi cập nhật code mới trên GitHub bạn chỉ cần mở **Bash console** trên PythonAnywhere và chạy:

```bash
cd ~/familytrip-ai
git pull --ff-only
bash ~/familytrip-ai/deploy/deploy_pythonanywhere.sh
```

Sau đó vào thẻ **Web** bấm **Reload** (hoặc lệnh `touch /var/www/${USER}_pythonanywhere_com_wsgi.py` trong kịch bản đã tự báo nạp lại ứng dụng). Toàn bộ tài khoản, kho địa điểm và lịch trình cũ được giữ nguyên 100%.

---

## 5. Sao lưu & Khôi phục dữ liệu (Backup & Restore)

### 5.1. Cơ chế sao lưu
- **Tự động hàng ngày:** Ở lượt truy cập đầu tiên mỗi ngày (theo giờ Việt Nam), ứng dụng dùng **SQLite Backup API** (`sqlite3.Connection.backup`) chụp bản sao an toàn vào `~/familytrip-backups/` và giữ lại **7 bản mới nhất**.
- **Tải về máy tính thủ công:** Đăng nhập tài khoản **Quản trị**, vào mục **Quản trị -> Tải bản sao lưu SQLite (.db)** (gọi `GET /api/admin/backup`). Nên tải về lưu trữ riêng mỗi tháng 1 lần.

### 5.2. Khôi phục từ một bản sao lưu (Restore)
Khi cần khôi phục dữ liệu từ một tệp `.db` trong `~/familytrip-backups/` (hoặc tệp `.db` bạn tải từ máy tính lên):

1. Mở **Bash console** trên PythonAnywhere và liệt kê các bản sao lưu hiện có:
   ```bash
   ls -lh ~/familytrip-backups/
   ```
2. Chạy công cụ khôi phục tích hợp sẵn:
   ```bash
   cd ~/familytrip-ai
   ~/familytrip-ai/.venv/bin/python -m familytrip.restore_backup ~/familytrip-backups/<ten-file-backup>.db
   ```
   *Công cụ sẽ tự động:*
   - Kiểm tra tính toàn vẹn (`PRAGMA integrity_check`) và cấu trúc bảng của tệp sao lưu trước khi chạm vào dữ liệu thật;
   - Tự chụp thêm 1 bản phòng hộ `pre-restore` của tệp DB hiện tại;
   - Khôi phục an toàn thông qua SQLite Backup API.
3. Vào thẻ **Web** bấm **Reload** để worker kết nối lại cơ sở dữ liệu vừa khôi phục.

---

## 6. Đổi mô hình AI (`GEMINI_MODEL`) không cần sửa code

Khi muốn đổi sang mô hình Gemini mới hơn hoặc chuyển sang mô hình nhẹ hơn khi máy chủ Google quá tải, bạn **không cần sửa bất kỳ dòng code nào**:

1. Mở tệp cấu hình môi trường (`~/.familytrip.env` trên PythonAnywhere, hoặc `.env` ở máy cục bộ):
   ```bash
   nano ~/.familytrip.env
   ```
2. Đổi dòng `GEMINI_MODEL` sang tên mô hình Gemini 3+ mong muốn, ví dụ:
   ```ini
   GEMINI_MODEL=gemini-3.5-flash-lite
   # hoặc:
   # GEMINI_MODEL=gemini-3.8-flash
   ```
3. Lưu tệp (`Ctrl + O`, `Enter`, `Ctrl + X`) rồi bấm nút **Reload** trên thẻ **Web** của PythonAnywhere (hoặc chạy `touch /var/www/${USER}_pythonanywhere_com_wsgi.py`).
