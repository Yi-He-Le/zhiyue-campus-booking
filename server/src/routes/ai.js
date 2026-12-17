const express = require('express');
const { pool, ok, BizError } = require('../db');
const { authRequired } = require('../middleware/auth');
const config = require('../config');
const { ensureSlots } = require('../services/slots');

const router = express.Router();
router.use(authRequired);

/** 本地日期（东八区）。extractByRule / LLM 提示词都要用本地日期，toISOString 在 0-8 点会差一天。 */
function localDateStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(d, n) {
  return localDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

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
    const avail = await queryAvailable(parsed, req.user.id);
    const candidates = avail.candidates || [];
    // -- 第 4 步：给候选，各配一句理由 --
    const withReason = candidates.map((c, i) => ({
      ...c,
      reason: c.reason || (i === 0 ? '与你要求的时间完全匹配' : '同场地相邻可约时段'),
    }));
    await logQuery(req, text, parsed, withReason, engine);
    if (!candidates.length) {
      return ok(res, {
        engine,
        need_ask: [avail.past ? '这个时间已经过去了，请说一个更晚的时间' : '该时段没有可约场地，请换个时间或日期试试'],
        missing_fields: missing,
        candidates: [],
      });
    }
    ok(res, { engine, need_ask: [], missing_fields: missing, candidates: withReason });
  } catch (e) { next(e); }
});

/** LLM 结构化抽取：固定 JSON schema，两次容错解析，失败返回 null 交降级。 */
async function extractByLLM(text) {
  const today = localDateStr();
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
  // 日期一律按本地日历算，不用 toISOString（UTC 会让 00:00-08:00 整体错一天）
  if (/大后天/.test(norm)) out.date = addDays(now, 3);
  else if (/后天/.test(norm)) out.date = addDays(now, 2);
  else if (/明天|明儿/.test(norm)) out.date = addDays(now, 1);
  else if (/今天|今晚|现在/.test(norm)) out.date = localDateStr(now);
  else {
    const md = norm.match(/(\d{1,2})月(\d{1,2})日?/);
    if (md) {
      const d = new Date(now.getFullYear(), Number(md[1]) - 1, Number(md[2]));
      if (!Number.isNaN(d.getTime())) out.date = localDateStr(d);
    }
  }

  // 时间解析：下午/晚上/今晚 的 1-11 点要 +12；起点与终点都要换算，分钟支持 "半"
  const PM = /下午|晚上|今晚|傍晚|夜里/.test(text);
  const to24 = (h) => { const x = Number(h); return PM && x < 12 ? x + 12 : x; };
  const parseMin = (m) => (m === '半' ? 30 : Number(m || 0));
  const pad2 = (n) => String(n).padStart(2, '0');
  const tm = norm.match(/(\d{1,2})[点:：](\d{1,2}|半)?分?\s*(?:到|至|-|—|~)\s*(\d{1,2})[点:：](\d{1,2}|半)?分?/);
  if (tm) {
    const sh = to24(tm[1]); const eh = to24(tm[3]);
    const sm = parseMin(tm[2]); const em = parseMin(tm[4]);
    if (sh <= 23 && eh <= 23 && sm < 60 && em < 60 && eh * 60 + em > sh * 60 + sm) {
      out.time = `${pad2(sh)}:${pad2(sm)}-${pad2(eh)}:${pad2(em)}`;
    }
  } else {
    // 只给了起点时间时，默认 1 小时（封顶 22:00）
    const startOnly = norm.match(/(\d{1,2})[点:：](\d{1,2}|半)?/);
    if (startOnly) {
      const sh = to24(startOnly[1]); const sm = parseMin(startOnly[2]);
      if (sh <= 23 && sm < 60) {
        const endMins = Math.min(sh * 60 + sm + 60, 22 * 60);
        if (endMins > sh * 60 + sm) {
          out.time = `${pad2(sh)}:${pad2(sm)}-${pad2(Math.floor(endMins / 60))}:${pad2(endMins % 60)}`;
        }
      }
    }
  }
  const ps = norm.match(/(\d+)\s*(?:个|名)?人/);
  if (ps) out.party_size = Number(ps[1]);
  const prefs = [['安静', '安静'], ['琴', '琴房'], ['球', '球场'], ['自习', '自习'], ['研讨', '研讨'], ['大', '大']];
  for (const [kw, label] of prefs) if (text.includes(kw)) out.preference = label;
  out.keywords = ['研讨', '自习', '球', '琴'].filter((k) => text.includes(k));
  return out;
}

/**
 * 确定性可用性查询：排除维护窗口、占用时隙、停权场地、过去时间；
 * 必须真的存在覆盖整段且开放的时隙才算候选（否则用户点了确认也一定下单失败）。
 */
async function queryAvailable(parsed, userId) {
  const { date, time, party_size: size, preference } = parsed;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { candidates: [] };
  const parts = String(time || '').split('-');
  const normHM = (s) => {
    const m = String(s || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
  };
  const sh = normHM(parts[0]); const eh = normHM(parts[1]);
  if (!sh || !eh) return { candidates: [] };
  if (Number(sh.slice(0, 2)) > 23 || Number(eh.slice(0, 2)) > 23) return { candidates: [] };
  const startStr = `${date} ${sh}:00`;
  const endStr = `${date} ${eh}:00`;
  const startMs = new Date(startStr).getTime();
  const endMs = new Date(endStr).getTime();
  const rules = config.rules;
  const nowMs = Date.now();
  if (!(endMs > startMs)) return { candidates: [] };
  if (startMs <= nowMs) return { candidates: [], past: true };
  const durMin = (endMs - startMs) / 60000;
  if (durMin > rules.maxHours * 60 || durMin % rules.granularityMin !== 0) return { candidates: [] };
  const lastDay = new Date(nowMs);
  lastDay.setDate(lastDay.getDate() + rules.advanceDays - 1);
  if (new Date(`${localDateStr(lastDay)} 23:59:59`).getTime() < startMs) return { candidates: [] };

  // 类型偏好映射（只影响筛选，不影响可用性判定——判定只属于 SQL）
  const typeMap = { 安静: ['seminar_room', 'study_seat'], 琴房: ['piano_room'], 球场: ['sport_court'], 自习: ['study_seat'], 研讨: ['seminar_room'], 大: ['seminar_room'] };
  const types = preference && typeMap[preference] ? typeMap[preference] : null;

  const [venues] = await pool.query(
    `SELECT id, name, type, location, capacity FROM venues WHERE status = 'open' ${types ? `AND type IN (${types.map(() => '?').join(',')})` : ''}`,
    types || []
  );
  const fit = venues.filter((v) => (size ? v.capacity >= size : true));
  if (!fit.length) return { candidates: [] };

  const ids = fit.map((v) => v.id);
  // 覆盖判定不能只看 MIN(start)=请求起点且 MAX(end)=请求终点：
  // 如果中间某个时隙被占用，剩余时隙的 MIN/MAX 仍然首尾对齐，会误判为整段可约、用户点确认一定失败。
  // 这里同时要求「可用时隙总时长 = 请求时长」，配合首尾对齐与全部落在请求区间内，才真正覆盖整段。
  const [okSlots] = await pool.query(
    `SELECT s.venue_id, MIN(s.start_at) AS mn, MAX(s.end_at) AS mx,
            SUM(TIMESTAMPDIFF(MINUTE, s.start_at, s.end_at)) AS mins
     FROM slots s
     JOIN venues v ON v.id = s.venue_id
       AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
       AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
     WHERE s.venue_id IN (?) AND s.status = 'open'
       AND s.start_at >= ? AND s.end_at <= ?
       AND NOT EXISTS (SELECT 1 FROM booking_slots bs JOIN bookings b ON b.id = bs.booking_id
                        WHERE bs.slot_id = s.id AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN'))
       AND NOT EXISTS (SELECT 1 FROM venue_maintenance m
                        WHERE m.venue_id = s.venue_id AND s.start_at < m.end_at AND s.end_at > m.start_at)
     GROUP BY s.venue_id
     HAVING mn = ? AND mx = ? AND mins = ?`,
    [ids, startStr, endStr, startStr, endStr, durMin]
  );
  const okSet = new Set(okSlots.map((r) => r.venue_id));

  return {
    candidates: fit
      .filter((v) => okSet.has(v.id))
      .sort((a, b) => (a.capacity - (size || 0)) - (b.capacity - (size || 0)))
      .slice(0, 3)
      .map((v) => ({
        venue_id: v.id,
        venue_name: v.name,
        location: v.location,
        start_at: startStr,
        end_at: endStr,
        match_note: preference ? `符合“${preference}”偏好` : '类型匹配',
      })),
  };
}

async function logQuery(req, raw, parsed, result, engine) {
  await pool.query(
    'INSERT INTO ai_queries (user_id, raw_input, parsed_json, result_json, engine) VALUES (?,?,?,?,?)',
    [req.user.id, raw, JSON.stringify(parsed), JSON.stringify(result), engine]
  );
}

module.exports = router;
