// Chạy việc của bot tư vấn AI (domain/ai-consult.js): lấy việc trong ai_jobs, gom tin khách gửi liên tiếp, gọi model qua OpenRouter khi
// domain cần (Jev rồi có thể Agent), ghi chi phí từng lần gọi, rồi gửi tin qua Graph API bằng hàm gửi chung của Messenger.
// Việc của cùng một khách chạy nối đuôi với việc gửi kịch bản (chainFor) để tin không xen nhau.
import { callService } from '../domain/rpc.js';
import { aiTake, aiStep, aiCall, aiDone } from '../domain/ai-consult.js';
import { deliverSteps, chainFor } from './messenger.js';

const API = 'https://openrouter.ai/api/v1';
const MAX_CALLS = 3;   // mỗi việc gọi model tối đa 3 lần (Jev + Agent, dư một lần phòng hờ)

// Bảng giá model (USD / token) để ước chi phí khi OpenRouter không trả usage.cost; tải lại mỗi 6 giờ
let prices = null; let pricesAt = 0;
async function priceOf(model) {
  if (!prices || Date.now() - pricesAt > 6 * 3600e3) {
    try {
      const b = await (await fetch(`${API}/models`, { signal: AbortSignal.timeout(15000) })).json();
      prices = new Map((b.data || []).map((m) => [m.id, { in: Number(m.pricing?.prompt) || 0, out: Number(m.pricing?.completion) || 0 }]));
      pricesAt = Date.now();
    } catch { prices ??= new Map(); }
  }
  return prices.get(model) || { in: 0, out: 0 };
}

// Một lần gọi chat completions. Trả {ok, data (JSON model trả về), tin, tout, cost, ms, note}
export async function callModel(key, req) {
  const t0 = Date.now();
  const body = { model: req.model, messages: req.messages, max_tokens: req.max_tokens, temperature: req.temperature, usage: { include: true },
    ...(req.json ? { response_format: { type: 'json_object' } } : {}) };
  const post = (b) => fetch(`${API}/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'So ban hang' },
    body: JSON.stringify(b), signal: AbortSignal.timeout(45000),
  });
  try {
    let res = await post(body);
    // Model không hỗ trợ response_format: gọi lại không có (lời nhắc đã dặn chỉ trả JSON)
    if (res.status === 400 && req.json) { const { response_format, ...rest } = body; res = await post(rest); }
    const b = await res.json().catch(() => ({}));
    const ms = Date.now() - t0;
    if (!res.ok || b.error) return { ok: false, ms, note: `OpenRouter ${b.error?.code ?? res.status}: ${b.error?.message || 'lỗi'}`.slice(0, 300) };
    const u = b.usage || {};
    const tin = u.prompt_tokens || 0; const tout = u.completion_tokens || 0;
    let cost = Number(u.cost);
    if (!Number.isFinite(cost)) { const p = await priceOf(req.model); cost = tin * p.in + tout * p.out; }
    const text = String(b.choices?.[0]?.message?.content ?? '');
    let data = null;
    try { data = JSON.parse(text); } catch { const m = /\{[\s\S]*\}/.exec(text); try { data = m ? JSON.parse(m[0]) : null; } catch { data = null; } }
    return { ok: !!data, data, tin, tout, cost, ms, note: data ? null : `Model không trả JSON: ${text.slice(0, 120)}` };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, note: e.name === 'TimeoutError' ? 'OpenRouter quá 45 giây không trả lời' : e.message };
  }
}

async function runAiJob(j) {
  try {
    if (j.gather) await new Promise((r) => setTimeout(r, j.gather * 1000));   // gom các tin khách gõ liên tiếp thành một lượt
    const results = {};
    let r = callService(aiStep, { id: j.id, results });
    for (let n = 0; r.need && n < MAX_CALLS; n++) {
      results.upto = r.upto;
      const out = await callModel(j.api_key, r.request);
      callService(aiCall, { book_id: j.book_id, lead_id: j.lead_id, role: r.need, model: r.request.model, tokens_in: out.tin, tokens_out: out.tout, cost: out.cost, ok: out.ok, note: out.note, ms: out.ms });
      results[r.need] = out.ok ? out.data : null;
      r = callService(aiStep, { id: j.id, results });
    }
    if (r.need) throw new Error('Bot gọi model quá nhiều lần trong một lượt');
    if (!r.steps.length) { callService(aiDone, { id: j.id, ok: true, note: r.note }); return; }
    if (!j.token) throw new Error('Chưa có mã truy cập Page');
    const { attachments } = await deliverSteps(j, r.steps);
    callService(aiDone, { id: j.id, ok: true, note: r.note, attachments });
  } catch (e) {
    callService(aiDone, { id: j.id, ok: false, note: e.message, attachments: e.attachments || [] });
  }
}

let flushing = null; let again = false; const running = new Set();
export function flushAiSoon() {
  if (flushing) { again = true; return flushing; }
  flushing = (async () => {
    await null;
    try {
      do {
        again = false;
        for (;;) {
          const jobs = callService(aiTake, { limit: 10 });
          if (!jobs.length) break;
          for (const j of jobs) { const p = chainFor(j.psid, () => runAiJob(j)); running.add(p); p.finally(() => running.delete(p)); }
        }
      } while (again);
    } catch (e) { console.error(new Date().toISOString(), 'ai consult', e); }
    finally { flushing = null; }
  })();
  return flushing;
}
// Kiểm thử chờ bot xong mọi việc
export async function aiSettled() { while (flushing || running.size) await Promise.all([flushing, ...running]); }
