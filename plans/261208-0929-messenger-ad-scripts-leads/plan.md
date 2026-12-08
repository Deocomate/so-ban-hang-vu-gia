# Kịch bản trả lời theo quảng cáo + danh sách khách Messenger trong sổ

Trạng thái: mã đã deploy (0020a88) · còn: nối Page + webhook trên Meta, xin duyệt pages_messaging

## Hợp đồng
- **Kết quả:** khách bấm "Gửi tin nhắn" trên quảng cáo → sổ nhận tin kèm mã quảng cáo, tự gửi kịch bản riêng của quảng cáo đó (lời chào, ảnh + thông tin + giá từ Hàng hóa, câu hỏi gợi ý tự trả lời). Mọi người nhắn vào Page thành "khách Messenger" trong sổ: lọc theo trạng thái (chưa tư vấn / đã tư vấn / tiềm năng / đã chốt / không phù hợp), theo quảng cáo, tìm theo tên / SĐT / nội dung; xem lại tin nhắn; ghi chú; tạo khách hàng trong sổ.
- **Ràng buộc:** giá, ảnh lấy từ Hàng hóa; nhân viên trả lời trong hộp thư Meta → tự chuyển "đã tư vấn"; tin của kịch bản không tính là tư vấn; mã truy cập không ra trình duyệt; chế độ Tắt / Thử / Bật cho cả Page.
- **Không làm:** AI trả lời câu gõ tự do, trả lời tin trong sổ (vẫn trả lời ở hộp thư Meta), Instagram.
- **Nghiệm thu:** kiểm thử tự động cho webhook có mã quảng cáo → gửi đủ chuỗi tin (ảnh tải lên một lần rồi dùng lại), câu hỏi gợi ý → trả lời, nhân viên trả lời → đã tư vấn, SĐT trong tin → điền vào khách; trang Khách Messenger và Kịch bản chạy trên bản thật.
- **Phụ thuộc ngoài:** Page phải nối với ứng dụng Meta; khách thật chỉ nhận tin khi Meta cấp quyền pages_messaging nâng cao.

## Các phần
1. CSDL: `fb_ad_scripts`, `fb_leads`, `fb_outbox`, `fb_attachments`; `messenger_pages.mode` thêm `bat`.
2. Webhook: đọc `referral.ad_id`, cập nhật khách, xếp việc gửi vào hàng đợi; tin echo của nhân viên → đã tư vấn (tin của sổ gắn metadata riêng).
3. Gửi: hàng đợi `fb_outbox`, tải ảnh lên Meta (message_attachments) và nhớ attachment_id, gửi lời chào → ảnh + thông tin → lời kết kèm câu hỏi gợi ý.
4. RPC: danh sách / chi tiết / cập nhật khách, tạo khách hàng, kịch bản (chủ sổ), gửi lại kịch bản.
5. Giao diện: trang "Khách Messenger" (menu Khách hàng) có tab Kịch bản quảng cáo; Thiết lập → Messenger thêm chế độ Bật.
6. Kiểm thử `server/test/messenger.test.js`, build, deploy.
