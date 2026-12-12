# Bot tư vấn ban thờ qua Messenger (Jev + RAG + Agent)

Trạng thái: đang làm · Ngày: 12/12/2026

## Kết quả mong muốn
Khách nhắn Page → bot chào, hỏi kích thước ban thờ (nút bấm), dòng men (suy từ quảng cáo khách bấm, hoặc hỏi bằng nút) →
chọn mẫu trong **Mẫu ban thờ** → gửi ảnh toàn ban + ảnh từng vật phẩm → xin SĐT để gửi giá qua Zalo → báo nhân viên.

## Thiết kế
- **Nút bấm / câu trả lời ngắn rõ ràng** (kích thước "1m53", "men lam vẽ vàng", SĐT): xử lý bằng luật, không gọi model.
- **Jev** (model rẻ, trả JSON): chỉ gọi khi khách gõ tự do mà luật không hiểu hết. Rút kích thước / dòng men / SĐT và chọn đường:
  `flow` (tiếp luồng), `agent` (cần trả lời tự nhiên), `human` (chuyển nhân viên), `none` (không cần trả lời).
- **Agent** (model viết hay): trả lời giọng người thật, dựa trên phần kiến thức lấy bằng **RAG** (tìm theo từ khóa, bỏ dấu, BM25 trên
  thông tin cửa hàng + mẫu ban thờ + dòng sản phẩm), rồi kéo khách về bước còn thiếu bằng nút.
- **Ngân sách** (USD theo chi phí OpenRouter báo về): mỗi cuộc trò chuyện, ngày, tuần, tháng. Vượt → chỉ dùng luật + nút, báo nhân viên.
- Nhân viên trả lời tay → bot tạm dừng với khách đó N giờ. Kịch bản quảng cáo đang bật vẫn ưu tiên (đổi được trong cài đặt).

## Phần việc
1. Bảng `ai_settings`, `ai_convos`, `ai_calls`, `ai_jobs` (schema.sql, không đổi bảng cũ).
2. `server/src/domain/ai-consult.js`: cài đặt, luồng, luật, RAG, dựng lời nhắc, ngân sách, chọn mẫu.
3. `server/src/services/ai-consult.js`: hàng đợi, gọi OpenRouter, gửi tin qua Graph API (dùng chung hàm gửi của Messenger).
4. Nối vào `messengerIngest` và `staffReplied`.
5. Giao diện: Thiết lập → Messenger → Bot tư vấn AI; trạng thái bot trong hộp thư khách.
6. Kiểm thử `server/test/ai-consult.test.js`.

## Tiêu chí xong
- Bấm nút không gọi model; gõ "1m53 lam vẽ vàng" không gọi model; câu hỏi tự do gọi Jev rồi (nếu cần) Agent.
- Gửi đúng mẫu theo kích thước gần nhất + dòng men, kèm ảnh, rồi xin SĐT; SĐT ghi vào khách và báo nhân viên.
- Vượt ngân sách không gọi model nữa. Nhân viên trả lời → bot dừng với khách đó.
