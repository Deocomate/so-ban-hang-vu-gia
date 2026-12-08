# Deploy lên máy chủ (không dùng Docker)

Bản chạy thật của sổ Gốm Vũ Gia: https://kiot-gvg.thceramics.admirable.site

Sổ Vũ Gia tách khỏi bộ mã chung (Thanh Hải + Anamtile, kho `Deocomate/so-ban-hang-gvg`) ngày 01/12/2026. Hai ứng dụng chạy trên cùng máy chủ nhưng mã, dịch vụ, cổng và CSDL riêng; sửa bên này không ảnh hưởng bên kia.

## Máy chủ

- CentOS 7, SSH cổng và tài khoản trong `.env` ở thư mục dự án (`SSH_IP`, `SSH_PORT`, `SSH_USER`, `SSH_PASSWORD`; không đưa lên git). Cùng máy chủ với sổ Thanh Hải.
- Node 22 có sẵn ở `/opt/node22/bin/node`. CSDL dùng `node:sqlite` có sẵn trong Node.
- Máy chủ còn chạy nhiều site khác. Không chạy `yum update` hay nâng cấp glibc.

| Thành phần | Vị trí |
|---|---|
| Mã nguồn API | `/opt/so-ban-hang-vu-gia/server` |
| Giao diện đã build | `/opt/so-ban-hang-vu-gia/web/dist` |
| CSDL + sao lưu hằng đêm (03:00, do ứng dụng tự làm) | `/var/lib/so-ban-hang-vu-gia/` (`gomsu.db`, `backups/`) |
| Biến môi trường | `/etc/so-ban-hang-vu-gia/app.env` (chép từ bản Thanh Hải, đổi `PORT=3011`, `DATA_DIR`, `WEB_DIR`, `APP_URL`, `JWT_SECRET` riêng) |
| Dịch vụ | systemd `so-ban-hang-vu-gia` (user `sobanhang`, cổng nội bộ 3011) |
| Nginx | `/etc/nginx/conf.d/kiot-gvg.thceramics.admirable.site.conf` |
| Chứng chỉ SSL | `/etc/nginx/ssl/kiot-gvg.thceramics.admirable.site.{crt,key}`, acme.sh tự gia hạn (`/root/.acme.sh`, webroot `/var/www/acme`) |
| DNS | Wildcard `*.thceramics.admirable.site` đã trỏ về máy chủ nên không cần thêm bản ghi (còn `*.admirable.site` trỏ sang máy khác) |

Bật HTTPS lần đầu (đã chạy ngày 01/12/2026; chạy lại khi đổi tên miền): `bash scripts/enable-https.sh`. Script kiểm tra DNS, xin chứng chỉ bằng acme.sh rồi thay cấu hình nginx tạm (trả 503) bằng cấu hình HTTPS proxy về cổng 3011.

## Cập nhật bản mới

Commit xong rồi chạy `npm run deploy` (tức `bash scripts/deploy.sh`) trong Git Bash ở thư mục dự án. Script đẩy HEAD lên GitHub, đóng gói từ một worktree sạch của HEAD, chép lên máy chủ qua `ssh.exe`, sao lưu `gomsu.db` (+ `-wal`, `-shm`) vào `backups/truoc-deploy-<thời điểm>/` (giữ 3 bản gần nhất, dừng nếu ổ còn dưới 1,5 GB), giữ mã cũ ở `/opt/so-ban-hang-vu-gia/.prev`, khởi động và chờ `/api/health`; không lên thì tự quay về mã cũ và in nhật ký.

Dùng `ssh.exe` của Windows (`C:\Windows\System32\OpenSSH\`), không dùng `ssh` của Git Bash: từ 24/11/2026 kết nối từ Git Bash tới cổng SSH của máy chủ bị treo. Mật khẩu đưa qua `SSH_ASKPASS` (tệp `.cmd`), không hiện trên màn hình.

Kiểm tra: `curl https://kiot-gvg.thceramics.admirable.site/api/health` phải trả `{"ok":true}`.

Đổi biến môi trường: sửa `/etc/so-ban-hang-vu-gia/app.env` rồi `systemctl restart so-ban-hang-vu-gia`.

## Tra số liệu thật

- `bash scripts/prod-query.sh <tệp.mjs>`: chạy một tệp JS chỉ đọc trên máy chủ (mở `/var/lib/so-ban-hang-vu-gia/gomsu.db` với `readOnly: true`).
- `bash scripts/prod-snapshot.sh <thư-mục>`: tải bản chụp CSDL về máy (`live.db`), rồi `node scripts/audit-docs.mjs <thư-mục>/live.db` để rà số tiền chứng từ.

## Tài khoản

- Hai tài khoản chủ sổ được chuyển sang từ ứng dụng chung (giữ nguyên email và mật khẩu lúc tách).
- `npm run reset-password -- <email> <mật-khẩu-tạm>` (trong `/opt/so-ban-hang-vu-gia/server`, chạy bằng user `sobanhang` với biến môi trường của dịch vụ) là lối khẩn cấp đặt lại mật khẩu.

## Webhook Messenger (tạm qua kiot.gomsuxaydung.vn)

Meta chặn mọi địa chỉ `*.thceramics.admirable.site` (trình gỡ lỗi chia sẻ của Meta trả 403 mà yêu cầu không tới máy chủ; kiểm ngày 08/12/2026). Vì vậy địa chỉ webhook khai với Meta là `https://kiot.gomsuxaydung.vn/hooks/vu-gia/messenger`:

- `/etc/nginx/conf.d/kiot.gomsuxaydung.vn.conf` (tên miền của sổ Thanh Hải, qua Cloudflare) có `location = /hooks/vu-gia/messenger` chuyển về `127.0.0.1:3011/api/hooks/messenger`. Bản sao lưu trước khi sửa nằm ở `/root/kiot.gomsuxaydung.vn.conf.bak-*`.
- Cùng tệp đó có `location ~ ^/vu-gia/(chinh-sach-rieng-tu|xoa-du-lieu)$` chuyển về hai trang tĩnh của sổ (`web/public/chinh-sach-rieng-tu.html`, `xoa-du-lieu.html`); đây là URL chính sách quyền riêng tư và URL hướng dẫn xóa dữ liệu khai trong Cài đặt cơ bản của ứng dụng Meta.
- Trang Thiết lập → Messenger hiện địa chỉ này (hằng `hook` trong `web/src/pages/SettingsExtra.jsx`).
- Khi có tên miền riêng được Meta chấp nhận: trỏ tên miền về máy chủ, bật HTTPS, đổi `hook` về `${location.origin}/api/hooks/messenger`, khai lại URL gọi lại trên ứng dụng Meta, đổi hai URL chính sách / xóa dữ liệu trên Meta sang tên miền mới, rồi xóa các khối `location` tạm ở trên.

## Xem log

```bash
journalctl -u so-ban-hang-vu-gia -n 100 --no-pager
```
