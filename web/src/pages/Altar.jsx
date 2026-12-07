// Đồ thờ (Tạo bộ ban thờ, Mẫu ban thờ; báo giá ban thờ hiện trong Đơn hàng → Báo giá): trang do-tho.html chạy trong khung cùng tên miền,
// dùng chung đăng nhập và dữ liệu của sổ đang mở. Khung tách riêng giao diện và sự kiện của hai phần.
// Trao đổi với khung: khung báo {type:'altar-view'} khi đổi mục, {type:'altar-menu'} để mở menu sổ (điện thoại);
// trang sổ gửi {type:'altar-show'} khi chọn mục trên menu của sổ, {type:'altar-open', id} để mở một báo giá (mục 'q-<id>' từ trang Báo giá).
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/store.jsx';

export const ALTAR_VIEWS = ['builder', 'templates'];
const openId = (sub) => (/^q-/.test(sub || '') ? sub.slice(2) : '');

export function AltarPage({ sub, onSub }) {
  const { book } = useApp();
  const frame = useRef(null);
  const shown = useRef(sub || 'builder');
  // Chỉ nạp khung một lần cho mỗi sổ; đổi mục sau đó gửi tin nhắn, không tải lại
  const [src] = useState(() => `./do-tho.html?book=${encodeURIComponent(book.id)}#${openId(sub) ? 'open=' + encodeURIComponent(openId(sub)) : ALTAR_VIEWS.includes(sub) ? sub : 'builder'}`);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'altar-view' && ALTAR_VIEWS.includes(e.data.view)) { shown.current = e.data.view; onSub(e.data.view); }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onSub]);

  useEffect(() => {
    if (openId(sub)) {
      shown.current = 'builder';
      frame.current?.contentWindow?.postMessage({ type: 'altar-open', id: openId(sub) }, location.origin);
    } else if (sub && sub !== shown.current && ALTAR_VIEWS.includes(sub)) {
      shown.current = sub;
      frame.current?.contentWindow?.postMessage({ type: 'altar-show', view: sub }, location.origin);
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
