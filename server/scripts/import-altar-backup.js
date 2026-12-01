// Nạp bản sao lưu của web báo giá đồ thờ cũ (.json "gom-vu-gia-bao-gia", thường vài chục MB vì ảnh ban thờ) vào sổ ngay trên máy chủ.
// Thay mẫu, báo giá, ảnh và thiết lập chung (mã báo giá đã dùng…) bằng nội dung file. Bảng giá đồ thờ là Hàng hóa của sổ:
// file chỉ thay phần hiển thị (nhóm, tên gọn, cỡ, ảnh…) của mã đã có, không đổi giá hay thêm mã. Chạy dưới quyền chủ sổ; máy chủ tự sao lưu CSDL trước khi thay.
// Chạy: npm run import-altar -- <tệp.json> [mã sổ, mặc định VG]
import fs from 'node:fs';
import { openDb } from '../src/db/index.js';
import { config } from '../src/config.js';
import { ctx } from '../src/lib/context.js';
import { callRpc } from '../src/domain/rpc.js';

const [file, short = 'VG'] = process.argv.slice(2);
if (!file) { console.error('Cách dùng: npm run import-altar -- <tệp.json> [mã sổ, mặc định VG]'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
if (data?.app !== 'gom-vu-gia-bao-gia' || !Array.isArray(data.products)) { console.error('Tệp không phải bản sao lưu của web báo giá đồ thờ'); process.exit(1); }
openDb(config.dbPath);
const book = ctx.db.prepare(`select b.id, b.name, m.user_id from books b join book_members m on m.book_id = b.id and m.role = 'owner'
  where b.short_name = ? and b.is_demo = 0 order by b.created_at limit 1`).get(short);
if (!book) { console.error(`Không tìm thấy sổ "${short}"`); process.exit(1); }

const put = (store, list) => (list || []).map((obj) => ({ op: 'put', store, obj }));
const ops = [...['kv', 'records', 'images'].map((store) => ({ op: 'clear', store })),
  ...put('kv', data.kv), ...put('products', data.products), ...put('records', data.records), ...put('images', data.images)];
const p = { book_id: book.id, confirm: true, ops };
try {
  callRpc(book.user_id, 'altar_tx', p);
  if (p.backup_file) console.log(`Đã sao lưu CSDL trước khi nạp: ${p.backup_file}`);
  const r = callRpc(book.user_id, 'altar_load', { book_id: book.id });
  const n = (k) => r.records.filter((x) => x.kind === k).length;
  const imgs = ctx.db.prepare(`select count(*) n from altar_images where book_id = ?`).get(book.id).n;
  console.log(`Đã nạp vào sổ "${book.name}": ${r.products.length} sản phẩm (file ${data.products.length}), ${n('template')} mẫu, ${n('quote')} báo giá, ${imgs} ảnh`);
} catch (e) { console.error('Không nạp được:', e.message); process.exit(1); }
