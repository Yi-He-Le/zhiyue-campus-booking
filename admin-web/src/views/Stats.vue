<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';
import { fmtDay, typeLabel } from '../fmt';

const date = ref(fmtDay(new Date()));
const summary = ref({});
const rows = ref([]);
const trend = ref([]);
const loading = ref(false);
const params = ref({ granularityMin: 30, maxHours: 2.5 });

function dayOffset(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return fmtDay(d);
}

const shortcuts = [
  { text: '今天', value: new Date() },
  { text: '昨天', value: (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d; })() },
  { text: '一周前', value: (() => { const d = new Date(); d.setDate(d.getDate() - 7); return d; })() },
];

async function load() {
  loading.value = true;
  try {
    summary.value = (await api.get('/admin/stats/summary')) || {};
    rows.value = (await api.get(`/admin/stats/utilization?date=${date.value}`)) || [];
    try {
      const rule = await api.get('/admin/rules');
      if (rule && rule.params) params.value = rule.params;
    } catch (e) { /* 规则参数只用于文案展示，失败用默认值 */ }

    // 近 7 天趋势：并行取 7 个日期，口算合计（接口很轻，7 个请求可接受）
    const days = Array.from({ length: 7 }, (_, i) => dayOffset(6 - i));
    const results = await Promise.all(days.map((d) => api.get(`/admin/stats/utilization?date=${d}`)));
    trend.value = days.map((d, i) => {
      const list = results[i] || [];
      const open = list.reduce((s, r) => s + num(r.open_slots), 0);
      const used = list.reduce((s, r) => s + num(r.used_slots), 0);
      return { day: d, open, used, rate: open ? Math.round((used / open) * 1000) / 10 : 0 };
    });
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

/* ---------- 当日合计 ---------- */
/** 注意：MySQL 的 SUM() 经 mysql2 序列化后可能是字符串（"4"），必须先转数字，否则 reduce 会做字符串拼接 */
const num = (v) => Number(v) || 0;
const totalOpen = computed(() => rows.value.reduce((s, r) => s + num(r.open_slots), 0));
const totalUsed = computed(() => rows.value.reduce((s, r) => s + num(r.used_slots), 0));
const totalRate = computed(() =>
  totalOpen.value ? Math.round((totalUsed.value / totalOpen.value) * 1000) / 10 : 0
);

/** 条形宽度直接用真实百分比，不做归一化，避免 13% 画成满格 */
const barWidth = (r) => `${Math.max(2, Math.min(100, Number(r) || 0))}%`;

const busiest = computed(() => {
  if (!rows.value.length) return null;
  return rows.value.slice().sort((a, b) => (b.utilization_rate || 0) - (a.utilization_rate || 0))[0];
});

/* ---------- 趋势图：手绘 SVG 折线 ---------- */
const chart = computed(() => {
  const W = 720, H = 190, PL = 44, PR = 16, PT = 22, PB = 34;
  const data = trend.value;
  if (!data.length) return null;
  const iw = W - PL - PR, ih = H - PT - PB;
  // 刻度步长从 5 起跳，使格数控制在 5 格以内；避免出现 3% / 14.8% 这类零碎刻度
  const rawMax = Math.max(10, ...data.map((d) => d.rate));
  let step = 5;
  for (const s of [5, 10, 20, 25, 50, 100]) {
    step = s;
    if (rawMax / s <= 5) break;
  }
  const max = Math.ceil(rawMax / step) * step;
  const x = (i) => PL + (data.length === 1 ? iw / 2 : (iw * i) / (data.length - 1));
  const y = (v) => PT + ih - (v / max) * ih;
  const pts = data.map((d, i) => {
    const py = y(d.rate);
    // 点太靠顶时标签下移，否则会被画布上边缘裁掉
    const above = py - 12 > PT - 6;
    return { x: x(i), y: py, ly: above ? py - 12 : py + 18, ...d };
  });
  const line = pts.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${PL},${PT + ih} ${line} ${PL + iw},${PT + ih}`;
  const grid = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => {
    const v = step * i;
    return { v: Math.round(v * 10) / 10, y: y(v) };
  });
  return { W, H, PL, PR, PT, PB, iw, ih, max, pts, line, area, grid };
});
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin: 0">利用率统计</h3>
        <p class="page-sub" style="margin: 6px 0 0">
          口径：利用率 = 活跃／已完结占用时隙数 ÷ 当日开放时隙数（{{ params.granularityMin || 30 }} 分钟一片）；维护窗口不计入开放时隙。
        </p>
      </div>
      <div class="head-act">
        <el-button :loading="loading" @click="load">↻ 刷新</el-button>
      </div>
    </div>

    <!-- 总体数字 -->
    <div class="grid5">
      <div class="stat">
        <div class="num">{{ summary.bookings_today ?? 0 }}</div>
        <div class="lbl">今日新增单</div>
      </div>
      <div class="stat">
        <div class="num">{{ summary.active ?? 0 }}</div>
        <div class="lbl">进行中预约</div>
      </div>
      <div class="stat">
        <div class="num">{{ summary.no_shows ?? 0 }}</div>
        <div class="lbl">累计爽约</div>
      </div>
      <div class="stat">
        <div class="num">{{ summary.users ?? 0 }}</div>
        <div class="lbl">注册用户</div>
      </div>
      <div class="stat">
        <div class="num">{{ summary.ai_queries ?? 0 }}</div>
        <div class="lbl">AI 助手使用</div>
      </div>
    </div>

    <!-- 近 7 天趋势 -->
    <div class="block">
      <div class="block-head">
        <h4>近 7 天整体利用率</h4>
        <span class="hint">峰值 {{ Math.max(0, ...trend.map((t) => t.rate)) }}%</span>
      </div>
      <div v-if="chart" class="chart-wrap">
        <svg :viewBox="`0 0 ${chart.W} ${chart.H}`" class="chart" preserveAspectRatio="none">
          <g>
            <line v-for="g in chart.grid" :key="'g' + g.v" :x1="chart.PL" :x2="chart.PL + chart.iw" :y1="g.y" :y2="g.y" class="grid-line" />
            <text v-for="g in chart.grid" :key="'t' + g.v" :x="chart.PL - 10" :y="g.y + 4"
                  class="axis-t" text-anchor="end" v-show="g.v > 0">{{ g.v }}%</text>
          </g>
          <polygon :points="chart.area" class="area" />
          <polyline :points="chart.line" class="line" />
          <g v-for="(p, i) in chart.pts" :key="i">
            <circle :cx="p.x" :cy="p.y" r="4.5" class="dot" />
            <text :x="p.x" :y="chart.H - 12" class="axis-x" text-anchor="middle">{{ p.day.slice(5) }}</text>
            <text
              :x="i === chart.pts.length - 1 ? p.x + 2 : p.x"
              :y="p.ly"
              class="val"
              :text-anchor="i === chart.pts.length - 1 ? 'end' : 'middle'"
            >{{ p.rate }}%</text>
          </g>
        </svg>
      </div>
      <div v-else class="empty-box">暂无趋势数据</div>
    </div>

    <!-- 单日明细 -->
    <div class="block">
      <div class="block-head">
        <h4>{{ date }} 各场地利用情况</h4>
        <div class="head-tools">
          <el-date-picker
            v-model="date"
            type="date"
            value-format="YYYY-MM-DD"
            :shortcuts="shortcuts"
            :clearable="false"
            style="width: 158px"
            @change="load"
          />
        </div>
      </div>

      <table class="util">
        <thead>
          <tr>
            <th class="c-name">场地</th>
            <th class="c-type">类型</th>
            <th class="c-num">开放时隙</th>
            <th class="c-num">占用时隙</th>
            <th class="c-bar">利用率</th>
            <th class="c-note">状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id">
            <td class="c-name">{{ r.name }}</td>
            <td class="c-type"><span class="type-pill">{{ typeLabel(r.type) }}</span></td>
            <td class="c-num mono">{{ r.open_slots }}</td>
            <td class="c-num mono">{{ num(r.used_slots) }}</td>
            <td class="c-bar">
              <div class="bar-wrap">
                <div class="bar-track">
                  <div class="bar" :class="{ high: r.utilization_rate >= 60, mid: r.utilization_rate >= 30 && r.utilization_rate < 60 }"
                       :style="{ width: barWidth(r.utilization_rate) }"></div>
                </div>
                <span class="rate mono">{{ r.utilization_rate }}%</span>
              </div>
            </td>
            <td class="c-note">
              <span v-if="r.utilization_rate >= 80" class="tag hot">接近满负荷</span>
              <span v-else-if="r.utilization_rate >= 40" class="tag ok">运转良好</span>
              <span v-else-if="num(r.used_slots) === 0" class="tag idle">空闲</span>
              <span v-else class="tag low">偏低</span>
            </td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="6">
              <div class="empty-box">该日期没有可统计的场地</div>
            </td>
          </tr>
        </tbody>
        <tfoot v-if="rows.length">
          <tr>
            <td class="c-name">合计</td>
            <td class="c-type">—</td>
            <td class="c-num mono">{{ totalOpen }}</td>
            <td class="c-num mono">{{ totalUsed }}</td>
            <td class="c-bar"><b class="mono">{{ totalRate }}%</b></td>
            <td class="c-note muted">—</td>
          </tr>
        </tfoot>
      </table>

      <p class="foot-note" v-if="busiest">
        当日最繁忙场地：<b>{{ busiest.name }}</b>（{{ busiest.utilization_rate }}%）。
        时隙按 {{ params.granularityMin || 30 }} 分钟切片，单次最长 {{ params.maxHours || 2.5 }} 小时即 {{ Math.round(((params.maxHours || 2.5) * 60) / (params.granularityMin || 30)) }} 片；两单允许紧邻（前单 end 等于后单 start 不算冲突）。
      </p>
    </div>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }

.grid5 { display: grid; grid-template-columns: repeat(5, 1fr); gap: 14px; margin: 20px 0 0; }
.grid5 .stat .num { font-size: 27px; }

.block { margin-top: 22px; }
.block-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.block-head h4 { margin: 0; font-size: 15px; font-weight: 700; color: #46506A; }

.chart-wrap { border: 1px solid var(--line); border-radius: 12px; padding: 8px 6px 2px; background: #FDFCF9; }
.chart { width: 100%; height: 190px; display: block; }
.grid-line { stroke: #E4E9F2; stroke-width: 1; stroke-dasharray: 3 4; }
.axis-t { font-size: 10px; fill: #98A1B3; }
.axis-x { font-size: 10px; fill: #7E8798; }
.val { font-size: 10px; fill: #55617A; font-weight: 600; }
.area { fill: rgba(48, 86, 211, .10); }
.line { fill: none; stroke: var(--brand-2); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.dot { fill: #FFFFFF; stroke: var(--brand-2); stroke-width: 2; }

.util { width: 100%; border-collapse: collapse; font-size: 14.5px; }
.util th {
  text-align: left; font-weight: 700; color: #46506A; font-size: 13px;
  background: #F7F9FD; padding: 10px 12px; border-bottom: 1px solid var(--line);
}
.util td { padding: 12px; border-bottom: 1px solid #EFF2F8; }
.util tfoot td { background: #F7F9FD; border-top: 1px solid var(--line); font-weight: 700; }
.c-name { width: 22%; font-weight: 600; }
.c-type { width: 12%; }
.c-num { width: 12%; text-align: right; }
.c-bar { width: 34%; }
.c-note { width: 14%; }
.mono { font-variant-numeric: tabular-nums; }

.type-pill {
  display: inline-block; font-size: 12px; padding: 2px 9px; border-radius: 999px;
  background: #EFF2F8; color: #55617A;
}

.bar-wrap { display: flex; align-items: center; gap: 10px; }
.bar-track { flex: 1; height: 10px; border-radius: 999px; background: #F1ECE3; overflow: hidden; }
.bar { height: 100%; border-radius: 999px; background: #7F9BD6; transition: width .35s ease; }
.bar.mid { background: var(--gold); }
.bar.high { background: #D14343; }
.rate { width: 48px; text-align: right; color: #303849; font-weight: 600; }

.tag { font-size: 12px; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.tag.hot { background: #FDECEC; color: #D14343; }
.tag.ok { background: #EEF3EA; color: #4E6B45; }
.tag.low { background: #F2F5FB; color: #2442A8; }
.tag.idle { background: #F3F0EA; color: #7E8798; }

.foot-note { color: #7E8798; font-size: 13px; margin: 14px 0 0; line-height: 1.8; }
.muted { color: #8B93A5; }
.hint { font-size: 13px; color: #7E8798; }
</style>
