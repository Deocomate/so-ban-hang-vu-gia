// Đồ thờ (Tạo bộ ban thờ, Mẫu ban thờ; báo giá ban thờ hiện trong Đơn hàng → Báo giá): trang do-tho.html chạy trong khung cùng tên miền,
// dùng chung đăng nhập và dữ liệu của sổ đang mở. Khung tách riêng giao diện và sự kiện của hai phần.
// Trao đổi với khung: khung báo {type:'altar-view'} khi đổi mục, {type:'altar-menu'} để mở menu sổ (điện thoại);
// trang sổ gửi {type:'altar-show'} khi chọn mục trên menu của sổ, {type:'altar-open', id} để mở một báo giá (mục 'q-<id>' từ trang Báo giá).
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/store.jsx';

export const ALTAR_VIEWS = ['builder', 'templates', 'pricelist'];
// Mẫu ban thờ lọc theo loại: mục 'tpl-<loại>' (lam, lam-vang, hoang-tho…)
const isView = (v) => ALTAR_VIEWS.includes(v) || /^tpl-/.test(v || '');
const openId = (sub) => (/^q-/.test(sub || '') ? sub.slice(2) : '');

export function AltarPage({ sub, onSub, go }) {
  const { book } = useApp();
  const frame = useRef(null);
  const shown = useRef(sub || 'builder');
  // Chỉ nạp khung một lần cho mỗi sổ; đổi mục sau đó gửi tin nhắn, không tải lại
  const [src] = useState(() => `./do-tho.html?book=${encodeURIComponent(book.id)}#${openId(sub) ? 'open=' + encodeURIComponent(openId(sub)) : isView(sub) ? sub : 'builder'}`);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'altar-view' && isView(e.data.view)) { shown.current = e.data.view; onSub(e.data.view); }
      if (e.data?.type === 'altar-go' && e.data.page === 'bao-gia') go('bao-gia');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onSub, go]);

  useEffect(() => {
    if (openId(sub)) {
      shown.current = 'builder';
      frame.current?.contentWindow?.postMessage({ type: 'altar-open', id: openId(sub) }, location.origin);
    } else if (sub && sub !== shown.current && isView(sub)) {
      shown.current = sub;
      const tpl = sub === 'templates' || sub.startsWith('tpl-');
      frame.current?.contentWindow?.postMessage({ type: 'altar-show', view: tpl ? 'templates' : sub, ...(tpl && { cat: sub.startsWith('tpl-') ? sub.slice(4) : '' }) }, location.origin);
    }
  }, [sub]);

  // Khung cao vừa phần màn hình còn lại dưới thanh trên của sổ
  useEffect(() => {
    const fit = () => { const el = frame.current; if (el) el.style.height = `${Math.max(320, window.innerHeight - el.getBoundingClientRect().top - window.scrollY)}px`; };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  return <iframe ref={frame} className="altar-frame" src={src} title="Báo giá đồ thờ" allow="web-share; clipboard-write" />;
}
