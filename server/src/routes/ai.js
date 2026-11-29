const express = require('express');
const { pool, ok, BizError } = require('../db');
const { authRequired } = require('../middleware/auth');
const config = require('../config');
const { ensureSlots } = require('../services/slots');

const router = express.Router();
router.use(authRequired);

/**
 * AI 找位助手（PPT 第 18 页：模型永远不"看"数据库，可用性一律由 SQL 算出）。
 *
 * 五步闭环：抽槽位 → 缺就追问 → 查可用(后端 SQL) → 给候选(3个+理由) → 确认下单(走同一套校验)
 * 三条铁律：
 *   1. LLM 只翻译（自然语言 → JSON 槽位），不判断可用性；
 *   2. 输出固定 JSON 字段，解析失败退回规则解析（再不行返回追问引导，不让用户卡住）；
 *   3. LLM 超时/未配置 → 本地规则解析降级，核心功能不依赖模型存活。
 */
router.post('/ai/assist', async (req, res, next) => {
  try {
    const text = String((req.body && req.body.text) || '').trim().slice(0, 300);
    if (!text) throw new BizError(1001, '请描述你的需求，例如：明天下午三点两个人，安静点的地方');
    await ensureSlots();

    // -- 第 1 步：抽槽位（LLM 优先，降级规则解析）--
    let parsed = null;
    let engine = 'rule';
    if (config.ai.apiKey && config.ai.apiUrl) {
      const llm = await extractByLLM(text);
      if (llm) { parsed = llm; engine = 'llm'; }
    }
    if (!parsed) parsed = extractByRule(text);

    // -- 第 2 步：缺就追问，不猜 --
    const missing = [];
    if (!parsed.date) missing.push('日期（今天/明天/具体几号？）');
    if (!parsed.time) missing.push('时段（几点到几点？）');
    if (missing.length) {
      await logQuery(req, text, parsed, [], engine);
      return ok(res, { engine, need_ask: missing, candidates: [] });
    }

    // -- 第 3 步：确定性查询（SQL 算可用性，模型不参与）--
    const candidates = await queryAvailable(parsed, req.user.id);
    // -- 第 4 步：给候选，各配一句理由 --
    const withReason = candidates.map((c, i) => ({
      ...c,
      reason: c.reason || (i === 0 ? '与你要求的时间完全匹配' : '同场地相邻可约时段'),
    }));
    await logQuery(req, text, parsed, withReason, engine);
    ok(res, { engine, need_ask: [], missing_fields: missing, candidates: withReason });
  } catch (e) { next(e); }
});

/** LLM 结构化抽取：固定 JSON schema，两次容错解析，失败返回 null 交降级。 */
async function extractByLLM(text) {
  const today = new Date().toISOString().slice(0, 10);
  const sys = `你是校园场地预约助手的槽位抽取器。只输出 JSON，不输出任何其他文字。
schema: {"date":"YYYY-MM-DD 或 null","time":"HH:MM-HH:MM 或 null","party_size":数字或null,"preference":"安静/近/大/球场/琴房/自习/研讨 或 null","keywords":["类型关键词"]}
今天日期是 ${today}。"明天"=今天+1天，"后天"=今天+2天。用户没说的字段填 null，不要编造。`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), config.ai.timeoutMs);
    const r = await fetch(config.ai.apiUrl, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.ai.apiKey}` },
      body: JSON.stringify({
        model: config.ai.model,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: text }],
        temperature: 0,
        max_tokens: 200,
      }),
    });
    clearTimeout(timer);
    const body = await r.json();
    const raw = (body.choices && body.choices[0] && body.choices[0].message.content) || '';
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const obj = JSON.parse(m[0]);
    if (!obj.date || !/^\d{4}-\d{2}-\d{2}$/.test(obj.date)) obj.date = null;
    if (!obj.time || !/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(obj.time)) obj.time = null;
    return obj;
  } catch (e) {
    return null; // 超时/格式错 → 降级规则解析
  }
}

/** 规则解析降级：覆盖常见中文表达（今天/明天/后天/周X、下午三点、两个人）。 */
function extractByRule(text) {
  // 中文数字归一化：三点→3点、两个人→2个人（不做此步，正则全漏）
  const cnMap = { 十二: 12, 十一: 11, 十: 10, 九: 9, 八: 8, 七: 7, 六: 6, 五: 5, 四: 4, 三: 3, 两: 2, 二: 2, 一: 1 };
  const norm = text.replace(/十二|十一|十|[一二两三四五六七八九]/g, (m) => cnMap[m]);
  const out = { date: null, time: null, party_size: null, preference: null, keywords: [] };
  const now = new Date();
  if (/大后天/.test(norm)) out.date = new Date(now.getTime() + 3 * 86400000).toISOString().slice(0, 10);
  else if (/后天/.test(norm)) out.date = new Date(now.getTime() + 2 * 86400000).toISOString().slice(0, 10);
  else if (/明天|明儿/.test(norm)) out.date = new Date(now.getTime() + 86400000).toISOString().slice(0, 10);
  else if (/今天|今晚|现在/.test(norm)) out.date = now.toISOString().slice(0, 10);
  else {
    const md = norm.match(/(\d{1,2})月(\d{1,2})日/);
    if (md) {
      const d = new Date(now.getFullYear(), Number(md[1]) - 1, Number(md[2]));
      out.date = d.toISOString().slice(0, 10);
    }
  }
  // 只给了起点时间时，默认 1 小时（封顶 22:00），用户可在确认页调整
  const cap = (h, m) => {
    const mins = h * 60 + m + 60;
    return `${String(Math.floor(Math.min(mins, 22 * 60) / 60)).padStart(2, '0')}:${String(Math.min(mins, 22 * 60) % 60).padStart(2, '0')}`;
  };
  const tm = norm.match(/(\d{1,2})[点:：](\d{0,2})分?\s*(?:到|至|-|—)\s*(\d{1,2})[点:：](\d{0,2})?分?/);
  if (tm) {
    const pad = (n) => String(Number(n) || 0).padStart(2, '0');
    out.time = `${pad(tm[1])}:${pad(tm[2])}-${pad(tm[3])}:${pad(tm[4])}`;
  } else {
    const startOnly = norm.match(/(\d{1,2})[点:：]/);
    if (startOnly) {
      const sh = Number(startOnly[1]);
      const realSh = /下午|晚上/.test(norm) && sh < 12 ? sh + 12 : sh;
      out.time = `${String(realSh).padStart(2, '0')}:00-${cap(realSh, 0)}`;
    }
  }
  const ps = norm.match(/(\d+)\s*(?:个|名)?人/);
  if (ps) out.party_size = Number(ps[1]);
  const prefs = [['安静', '安静'], ['琴', '琴房'], ['球', '球场'], ['自习', '自习'], ['研讨', '研讨'], ['大', '大']];
  for (const [kw, label] of prefs) if (text.includes(kw)) out.preference = label;
  out.keywords = ['研讨', '自习', '球', '琴'].filter((k) => text.includes(k));
  return out;
}

/** 确定性可用性查询：排除维护窗口、占用时隙、停权场地；人数适配容量。 */
async function queryAvailable(parsed, userId) {
  const { date, time, party_size: size, preference } = parsed;
  const [sh, eh] = (time || '08:00-22:00').split('-');
  const startStr = `${date} ${sh}:00`;
  const endStr = `${date} ${eh}:00`;
  if (new Date(endStr) <= new Date(startStr)) return [];

  // 类型偏好映射（只影响筛选顺序，不影响可用性判定——判定只属于 SQL）
  const typeMap = { 安静: ['seminar_room', 'study_seat'], 琴房: ['piano_room'], 球场: ['sport_court'], 自习: ['study_seat'], 研讨: ['seminar_room'], 大: ['seminar_room'] };
  const types = preference && typeMap[preference] ? typeMap[preference] : null;

  const [venues] = await pool.query(
    `SELECT id, name, type, location, capacity FROM venues WHERE status = 'open' ${types ? `AND type IN (${types.map(() => '?').join(',')})` : ''}`,
    types || []
  );
  const fit = venues.filter((v) => (size ? v.capacity >= size : true));

  const [busy] = await pool.query(
    `SELECT bs.slot_id, s.venue_id FROM booking_slots bs
     JOIN bookings b ON b.id = bs.booking_id JOIN slots s ON s.id = bs.slot_id
     WHERE b.status IN ('PENDING','CONFIRMED','CHECKED_IN')
       AND s.start_at < ? AND s.end_at > ?`,
    [endStr, startStr]
  );
  const [maint] = await pool.query(
    'SELECT venue_id FROM venue_maintenance WHERE start_at < ? AND end_at > ?', [endStr, startStr]
  );
  const busyVenues = new Set([...busy.map((b) => b.venue_id), ...maint.map((m) => m.venue_id)]);

  const prefOrder = { 安静: 0, 大: 1 };
  return fit
    .filter((v) => !busyVenues.has(v.id))
    .sort((a, b) => {
      const pa = preference in prefOrder ? prefOrder[preference] : 2;
      const pb = preference in prefOrder ? prefOrder[preference] : 2;
      if (pa !== pb) return pa - pb;
      return (a.capacity - (size || 0)) - (b.capacity - (size || 0)); // 够用且不浪费
    })
    .slice(0, 3)
    .map((v) => ({
      venue_id: v.id,
      venue_name: v.name,
      location: v.location,
      start_at: startStr,
      end_at: endStr,
      match_note: preference ? `符合“${preference}”偏好` : '类型匹配',
    }));
}

async function logQuery(req, raw, parsed, result, engine) {
  await pool.query(
    'INSERT INTO ai_queries (user_id, raw_input, parsed_json, result_json, engine) VALUES (?,?,?,?,?)',
    [req.user.id, raw, JSON.stringify(parsed), JSON.stringify(result), engine]
  );
}

module.exports = router;
