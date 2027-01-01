# Hướng dẫn kiểm chứng Giai đoạn 0 (Risk Spike — Gemini + Tavily)

Mục tiêu Giai đoạn 0:
1. Triển khai trang Flask WSGI tối giản lên **PythonAnywhere (gói Free, không dùng thẻ)**.
2. Từ máy chủ đó gọi **Tavily REST API** (`api.tavily.com`, độ sâu `basic`) 1 lần và gọi **Gemini API** (`google-genai`, mặc định `gemini-3.8-flash`, Structured Outputs JSON Schema, không bật Google Search grounding) 1 lần.
3. Xác nhận cả `api.tavily.com` lẫn máy chủ Gemini (`*.googleapis.com`) đều đi qua được proxy gói miễn phí của PythonAnywhere, khóa Gemini có hạn mức miễn phí cho mô hình, và **ghi lại thời gian phản hồi** của từng cuộc gọi.

---

## Bước A — Chạy thử trên máy cục bộ (`d:\travel`)

1. Mở tệp `d:\travel\.env` (đã được chặn bởi `.gitignore`, không bao giờ commit) và cập nhật theo mẫu `.env.example`:
   ```ini
   GEMINI_API_KEY=DIEN_GEMINI_API_KEY_MIEN_PHI_CUA_BAN
   GEMINI_MODEL=gemini-3.8-flash
   TAVILY_API_KEY=tvly-DIEN_TAVILY_API_KEY_CUA_BAN
   FLASK_SECRET_KEY=replace-with-a-random-32-byte-hex-secret
   APP_ENV=development
   DB_PATH=./data/travel.db
   SQLITE_JOURNAL_MODE=WAL
   ```
2. Sau khi lưu `d:\travel\.env`, nhắn lại cho tôi để tôi chạy trực tiếp lệnh kiểm chứng và ghi nhận thời gian phản hồi:
   ```powershell
   d:\travel\.venv\Scripts\python.exe d:\travel\spike\run_cli_spike.py
   ```
   Hoặc mở giao diện web cục bộ tại `http://127.0.0.1:5000`:
   ```powershell
   d:\travel\.venv\Scripts\python.exe -m spike.app
   ```

---

## Bước B — Triển khai trang Flask tối giản lên PythonAnywhere (Free Plan)

1. Đăng nhập **PythonAnywhere** (gói Beginner miễn phí, chọn Python **3.12** hoặc **3.11**).
2. Mở **Bash Console** trên PythonAnywhere và chạy:
   ```bash
   mkdir -p ~/familytrip-ai/spike/templates
   python3.12 -m venv ~/familytrip-ai/.venv
   source ~/familytrip-ai/.venv/bin/activate
   pip install "flask>=3.1,<4.0" "google-genai>=3.8.0,<4.0" "requests>=2.31,<3.0" "pydantic>=2.12.5,<3.0" "python-dotenv>=1.0,<2.0" "tzdata>=2024.1"
   ```
3. Tạo tệp biến môi trường **nằm ngoài thư mục dự án công khai** (`~/.familytrip.env`):
   ```bash
   cat > ~/.familytrip.env << 'EOF'
   GEMINI_API_KEY=DIEN_GEMINI_API_KEY_THUC_TE
   GEMINI_MODEL=gemini-3.8-flash
   TAVILY_API_KEY=tvly-DIEN_TAVILY_API_KEY_THUC_TE
   APP_ENV=production
   SQLITE_JOURNAL_MODE=DELETE
   EOF
   chmod 600 ~/.familytrip.env
   ```
4. Trong tab **Files** của PythonAnywhere, tải 4 tệp sau lên đúng đường dẫn:
   - `d:\travel\spike\__init__.py` -> `/home/<username>/familytrip-ai/spike/__init__.py`
   - `d:\travel\spike\providers.py` -> `/home/<username>/familytrip-ai/spike/providers.py`
   - `d:\travel\spike\app.py` -> `/home/<username>/familytrip-ai/spike/app.py`
   - `d:\travel\spike\templates\index.html` -> `/home/<username>/familytrip-ai/spike/templates/index.html`
5. Mở tab **Web** -> **Add a new web app** -> **Manual configuration** -> **Python 3.12**:
   - **Virtualenv:** `/home/<username>/familytrip-ai/.venv`
   - **WSGI configuration file:** mở `/var/www/<username>_pythonanywhere_com_wsgi.py`, dán nội dung từ `spike/wsgi_pythonanywhere_example.py` (thay `<username>` bằng tên tài khoản PythonAnywhere của bạn).
   - Bật **Force HTTPS** và bấm nút **Reload `<username>.pythonanywhere.com`**.
6. Truy cập `https://<username>.pythonanywhere.com`, bấm nút **"Chạy kiểm chứng Tavily + Gemini ngay"** để xác nhận kết nối qua proxy và ghi lại thời gian gọi Tavily + Gemini thực tế trên máy chủ PythonAnywhere.
