# Hồ sơ xin quyền Meta — ứng dụng "Gốm Vũ Gia Trợ lý" (ID 1947009763144992)

Trạng thái 08/12/2026: cài đặt cơ bản đã đủ (biểu tượng, URL chính sách, URL xóa dữ liệu, hạng mục "Bot Messenger dành cho doanh nghiệp"). Còn chờ: gắn ứng dụng vào Business portfolio sở hữu Page và xác minh doanh nghiệp (cần giấy phép kinh doanh), quay video, rồi gửi xét duyệt.

## Đã có

| Mục | Giá trị |
|---|---|
| URL chính sách quyền riêng tư | https://kiot.gomsuxaydung.vn/vu-gia/chinh-sach-rieng-tu |
| URL hướng dẫn xóa dữ liệu | https://kiot.gomsuxaydung.vn/vu-gia/xoa-du-lieu |
| Webhook | https://kiot.gomsuxaydung.vn/hooks/vu-gia/messenger |
| Page | Gốm Vũ Gia - Bát Tràng (331384057623901) |
| Đơn vị ghi trong chính sách | Hộ kinh doanh Gốm sứ Mai Hiếu, 18 Thôn 2 Giang Cao, Bát Tràng · 0966.55.8808 · vtmai88@gmail.com |

## Việc còn lại (theo thứ tự)

1. **Gắn ứng dụng vào Business portfolio sở hữu Page** — Page thuộc portfolio "Gốm Vũ Gia - Bát Tràng" (ID 3195610690649610, tra qua Graph `me/accounts?fields=business` ngày 08/12/2026); tài khoản Minh Long chưa là thành viên portfolio này và đã hết lượt tạo portfolio mới, nên quản trị viên portfolio đó phải thêm Minh Long làm quản trị viên trước. Không dùng portfolio "Gutkowski 969 Gorczany Lights" (xác minh dưới tên LEO'S AUTO INSURANCE, Mỹ; chỉ có quyền một phần). Cài đặt ứng dụng → Thông tin cơ bản → "Business portfolio" (hoặc trong business.facebook.com → Cài đặt → Ứng dụng → Thêm → Kết nối ID ứng dụng 1947009763144992). Người làm phải là quản trị viên portfolio đó.
2. **Xác minh doanh nghiệp** — business.facebook.com → Cài đặt → Trung tâm bảo mật → Xác minh. Tên pháp lý, địa chỉ, số điện thoại phải khớp giấy phép kinh doanh (Hộ kinh doanh Gốm sứ Mai Hiếu nếu đúng là đơn vị đứng tên). 1–5 ngày.
3. **Tạo một kịch bản thật** trong sổ (Khách hàng → Kịch bản quảng cáo) cho một quảng cáo đang chạy, có ảnh, giá, 2–3 nút câu hỏi. Ghi lại mã quảng cáo để điền vào phần hướng dẫn cho người duyệt bên dưới (`<AD_ID>`).
4. **Thêm vào yêu cầu xét duyệt**: `pages_messaging` và `pages_manage_metadata` (Trường hợp sử dụng → Messenger → Quyền và tính năng → Hành động → Thêm vào yêu cầu Xét duyệt ứng dụng). Khi ứng dụng đã thuộc portfolio của Page, Meta không còn bắt chọn "Nhà cung cấp công nghệ"; nếu vẫn hỏi thì dừng lại.
5. **Quay video** theo kịch bản bên dưới, dán nội dung mô tả, gửi.

## Nội dung điền vào biểu mẫu (tiếng Anh — người duyệt đọc tiếng Anh)

### pages_messaging — How will your app use this permission?

> Gốm Vũ Gia is a ceramics shop in Bat Trang, Vietnam that runs click-to-Messenger ads on its own Facebook Page "Gốm Vũ Gia - Bát Tràng". "Gốm Vũ Gia Trợ lý" is the shop's internal sales software. When a person taps "Send message" on one of our ads and writes to the Page, our webhook receives the message with the ad referral, and the app replies once, inside the 24-hour standard messaging window, with the script the shop prepared for that ad: a polite greeting, photos of the advertised products, their size, glaze and price, and quick-reply buttons for common questions (price, delivery, warranty). When the person taps a quick reply, the app sends the matching answer. The app never sends promotional messages outside the 24-hour window and never messages people who did not write to the Page first. All other conversation is handled by our staff in the Meta Business Suite inbox. pages_messaging is required to send these replies.

### pages_manage_metadata — How will your app use this permission?

> We use pages_manage_metadata only to subscribe our app's webhook to our own Page "Gốm Vũ Gia - Bát Tràng" (fields: messages, message_echoes, messaging_postbacks, messaging_referrals). This lets the app receive incoming messages and ad referrals to send the per-ad product reply, receive echoes so staff replies mark a lead as "consulted" in our sales book, and receive postbacks from quick-reply buttons. We do not change any other Page settings.

### Hướng dẫn cho người duyệt (Reviewer instructions)

> 1. Open https://m.me/331384057623901 (Page "Gốm Vũ Gia - Bát Tràng") with the reviewer's Facebook account.
> 2. Because reviewers cannot tap our live ad, send the text `#thu <AD_ID>`. This simulates arriving from ad `<AD_ID>` and triggers exactly the same reply as a real ad click.
> 3. The Page replies with: a greeting, product photo(s), product details (name, size, glaze, price) and quick-reply buttons.
> 4. Tap any quick-reply button: the Page answers that question.
> 5. Any other message is answered by our staff in the Business Suite inbox, not by the app.
> The screencast also shows the internal side: the conversation appears in our sales software as a lead with the ad it came from, status "Chưa tư vấn" (not yet consulted), and changes to "Đã tư vấn" when a staff member replies.

## Kịch bản quay video (2–3 phút, quay màn hình điện thoại + máy tính)

Quay bằng một tài khoản có vai trò trong ứng dụng (sổ đang ở chế độ Thử hoặc Bật). Nói hoặc chèn chữ tiếng Anh ngắn ở mỗi bước.

1. **Quảng cáo** (5–10 giây): mở quảng cáo nhắn tin của Gốm Vũ Gia trên Facebook (hoặc bản xem trước quảng cáo trong Trình quản lý quảng cáo), bấm "Gửi tin nhắn". Nếu không quay được quảng cáo thật: mở Messenger tới Page và gõ `#thu <AD_ID>`, chú thích "simulating an ad click".
2. **Khách nhận kịch bản** (20–30 giây): cho thấy lần lượt lời chào, ảnh sản phẩm, dòng thông tin (kích thước, men, giá), các nút câu hỏi.
3. **Bấm một nút câu hỏi** (10 giây): Page trả lời đúng câu đó.
4. **Phía cửa hàng — sổ bán hàng** (30–40 giây): đăng nhập sổ → Khách hàng → Khách Messenger: khách vừa nhắn hiện ở "Chưa tư vấn", cột quảng cáo đúng tên quảng cáo. Mở khách: xem lại tin nhắn.
5. **Nhân viên trả lời** (20 giây): mở hộp thư Meta Business Suite, gõ trả lời khách; quay lại sổ, khách chuyển sang "Đã tư vấn".
6. **Cài đặt kịch bản** (20 giây): Khách hàng → Kịch bản quảng cáo → mở kịch bản: mã quảng cáo, lời chào, hàng hóa, nút câu hỏi.
7. **Xóa dữ liệu** (10 giây): trong khách Messenger bấm "Xóa dữ liệu khách" để cho thấy cửa hàng xử lý được yêu cầu xóa.

Không quay mã truy cập Page, khóa bí mật hay mật khẩu.
