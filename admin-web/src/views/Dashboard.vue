<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import api from '../api';

const router = useRouter();
const loading = ref(true);
const data = ref({ kpi: {}, trend: [], utilization: [], recent: [], today_list: [] });

const today = new Date();
const dateText = `${today.getFullYear()} 年 ${today.getMonth() + 1} 月 ${today.getDate()} 日`;
const weekday = '日一二三四五六'[today.getDay()];

const STATUS = {
  PENDING: { label: '待审批', type: 'warning' },
  CONFIRMED: { label: '已确认', type: 'primary' },
  CHECKED_IN: { label: '使用中', type: 'success' },
  COMPLETED: { label: '已完成', type: 'info' },
  CANCELLED: { label: '已取消', type: 'info' },
  NO_SHOW: { label: '爽约', type: 'danger' },
  REJECTED: { label: '已驳回', type: 'danger' },
};

async function load() {
  loading.value = true;
  try {
    data.value = await api.get('/admin/dashboard');
  } catch (e) { ElMessage.error(e.message || '概览加载失败'); }
  loading.value = false;
}
onMounted(load);

const kpiCards = computed(() => {
  const k = data.value.kpi || {};
  return [
    { key: 'today', label: '今日预约', value: k.today || 0, unit: '单', tone: 'brand' },
    { key: 'pending', label: '待审批', value: k.pending || 0, unit: '单', tone: 'warn', to: '/approvals' },
    { key: 'active', label: '进行中', value: k.active || 0, unit: '单', tone: 'brand' },
    { key: 'completed', label: '已完成', value: k.completed || 0, unit: '单', tone: 'calm' },
    { key: 'no_show', label: '累计爽约', value: k.no_show || 0, unit: '单', tone: 'danger', to: '/noshows' },
    { key: 'users', label: '注册用户', value: k.users || 0, unit: '人', tone: 'calm', to: '/users' },
  ];
});

/** 7 日趋势折线：纯 SVG 手绘，避免为一个折线图引入图表库。 */
const chart = computed(() => {
  const t = data.value.trend || [];
  const W = 720, H = 200, PAD_L = 34, PAD_R = 16, PAD_T = 18, PAD_B = 34;
  const max = Math.max(1, ...t.map((x) => x.count));
  const step = t.length > 1 ? (W - PAD_L - PAD_R) / (t.length - 1) : 0;
  const pts = t.map((x, i) => ({
    ...x,
    x: PAD_L + i * step,
    y: H - PAD_B - (x.count / max) * (H - PAD_T - PAD_B),
  }));
  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = pts.length
    ? `M ${pts[0].x.toFixed(1)},${H - PAD_B} L ` + pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')
      + ` L ${pts[pts.length - 1].x.toFixed(1)},${H - PAD_B} Z`
    : '';
  const ticks = [0, 0.5, 1].map((r) => ({ y: H - PAD_B - r * (H - PAD_T - PAD_B), label: Math.round(max * r) }));
  return { W, H, PAD_L, PAD_B, pts, line, area, ticks, max };
});

const utilMax = computed(() => Math.max(1, ...(data.value.utilization || []).map((r) => r.rate || 0)));
/** 切片粒度随规则参数扰动同步展示，避免页面写死 30 分钟与后台实际参数不一致 */
const granularity = computed(() => (data.value.params && data.value.params.granularityMin) || 30);

function go(path) { if (path) router.push(path); }
</script>

<template>
  <div class="page-card hero">
    <div class="hero-left">
      <h2 class="hero-title">数据概览</h2>
      <p class="hero-sub">今天是 {{ dateText }}（周{{ weekday }}），以下为实时数据，刷新页面即可重新统计。</p>
    </div>
    <div class="hero-right">
      <div class="mini">
        <span class="mini-num">{{ (data.kpi.venues || 0) }}</span>
        <span class="mini-lbl">在管场地</span>
      </div>
      <div class="mini">
        <span class="mini-num">{{ (data.kpi.ai || 0) }}</span>
        <span class="mini-lbl">AI 助手调用</span>
      </div>
      <el-button @click="load" :loading="loading">刷新数据</el-button>
    </div>
  </div>

  <!-- KPI 卡片 -->
  <div class="kpi-row" v-loading="loading">
    <div class="kpi" v-for="c in kpiCards" :key="c.key" :class="[c.tone, { click: !!c.to }]" @click="go(c.to)">
      <div class="kpi-num">{{ c.value }}<span class="kpi-unit">{{ c.unit }}</span></div>
      <div class="kpi-lbl">{{ c.label }}</div>
      <div class="kpi-go" v-if="c.to">查看 ›</div>
    </div>
  </div>

  <div class="grid-2">
    <!-- 趋势 -->
    <div class="page-card">
      <h3 class="page-title">近 7 日预约趋势</h3>
      <p class="page-sub" style="margin-top:-12px">按下单时间统计，含全部状态；曲线用于观察需求波峰，不用于考核。</p>
      <svg :viewBox="`0 0 ${chart.W} ${chart.H}`" class="chart" v-if="chart.pts.length">
        <g>
          <line v-for="(t, i) in chart.ticks" :key="i" :x1="chart.PAD_L" :x2="chart.W - 16"
                :y1="t.y" :y2="t.y" class="grid-line" />
          <text v-for="(t, i) in chart.ticks" :key="'l' + i" :x="chart.PAD_L - 9" :y="t.y + 4"
                class="axis-txt" text-anchor="end">{{ t.label }}</text>
        </g>
        <path :d="chart.area" class="area" />
        <polyline :points="chart.line" class="line" />
        <g v-for="(p, i) in chart.pts" :key="i">
          <circle :cx="p.x" :cy="p.y" r="4.5" class="dot" />
          <text :x="p.x" :y="p.y - 12" class="val-txt" text-anchor="middle">{{ p.count }}</text>
          <text :x="p.x" :y="chart.H - 10" class="axis-txt" text-anchor="middle">{{ p.date }}</text>
        </g>
      </svg>
      <div class="empty-box" v-else><span class="ico">◔</span>暂无趋势数据</div>
    </div>

    <!-- 利用率 -->
    <div class="page-card">
      <h3 class="page-title">今日场地利用率</h3>
      <p class="page-sub" style="margin-top:-12px">利用率 = 已占用时隙 ÷ 当日开放时隙（{{ granularity }} 分钟一片，维护窗口已排除）。</p>
      <div class="util" v-if="(data.utilization || []).length">
        <div class="util-row" v-for="u in data.utilization" :key="u.name">
          <div class="util-top">
            <span class="util-name">{{ u.name }}</span>
            <span class="util-rate">{{ u.rate }}<i>%</i></span>
          </div>
          <div class="util-bar">
            <div class="util-fill" :style="{ width: Math.max(2, Math.min(100, u.rate)) + '%' }"
                 :class="{ low: u.rate < 10 }"></div>
          </div>
          <div class="util-meta">占用 {{ u.used_slots || 0 }} / 开放 {{ u.open_slots || 0 }} 片</div>
        </div>
      </div>
      <div class="empty-box" v-else><span class="ico">▤</span>今日暂无开放时隙</div>
    </div>
  </div>

  <div class="grid-2">
    <!-- 今日预约明细 -->
    <div class="page-card">
      <div class="card-head">
        <h3 class="page-title" style="margin:0">今日预约明细</h3>
        <el-button text type="primary" @click="router.push('/approvals')">查看全部 ›</el-button>
      </div>
      <el-table :data="data.today_list" size="default" v-if="(data.today_list || []).length">
        <el-table-column prop="venue_name" label="场地" min-width="130" />
        <el-table-column prop="user_name" label="预约人" width="90" />
        <el-table-column label="时段" width="130">
          <template #default="{ row }">
            {{ String(row.start_at).slice(11, 16) }}–{{ String(row.end_at).slice(11, 16) }}
          </template>
        </el-table-column>
        <el-table-column label="状态" width="96">
          <template #default="{ row }">
            <el-tag :type="STATUS[row.status]?.type || 'info'" effect="light">
              {{ STATUS[row.status]?.label || row.status }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
      <div class="empty-box" v-else><span class="ico">☐</span>今天还没有预约</div>
    </div>

    <!-- 待办 + 动态 -->
    <div class="page-card">
      <h3 class="page-title">待办与最近动态</h3>
      <div class="todo-row">
        <div class="todo" :class="{ zero: !data.kpi.pending }" @click="router.push('/approvals')">
          <span class="todo-num">{{ data.kpi.pending || 0 }}</span>
          <span class="todo-lbl">待审批预约</span>
        </div>
        <div class="todo" :class="{ zero: !data.kpi.appeal_pending }" @click="router.push('/approvals')">
          <span class="todo-num">{{ data.kpi.appeal_pending || 0 }}</span>
          <span class="todo-lbl">待处理申诉</span>
        </div>
      </div>
      <div class="timeline" v-if="(data.recent || []).length">
        <div class="tl-item" v-for="(r, i) in data.recent" :key="i">
          <span class="tl-dot"></span>
          <div class="tl-body">
            <div class="tl-txt"><b>{{ r.actor_name || '系统' }}</b> {{ r.detail }}</div>
            <div class="tl-time">{{ String(r.created_at).slice(5, 16) }}</div>
          </div>
        </div>
      </div>
      <div class="empty-box" v-else><span class="ico">☰</span>暂无操作记录</div>
    </div>
  </div>
</template>

<style scoped>
.hero { display: flex; justify-content: space-between; align-items: center; gap: 20px; flex-wrap: wrap; }
.hero-title { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: .5px; }
.hero-sub { margin: 8px 0 0; color: #5A6377; font-size: 14px; }
.hero-right { display: flex; align-items: center; gap: 22px; }
.mini { text-align: center; }
.mini-num { display: block; font-size: 24px; font-weight: 800; color: #3056D3; line-height: 1; }
.mini-lbl { display: block; font-size: 12px; color: #7E8798; margin-top: 5px; }

/* KPI */
.kpi-row { display: grid; grid-template-columns: repeat(6, 1fr); gap: 14px; margin: 18px 0; }
.kpi {
  position: relative; background: #FFF; border: 1px solid #E4E9F2; border-radius: 14px;
  padding: 18px 18px 16px; transition: all .16s ease;
  border-top: 3px solid #3056D3;
}
.kpi.click { cursor: pointer; }
.kpi.click:hover { transform: translateY(-2px); box-shadow: 0 10px 24px -18px rgba(21, 27, 45, .5); }
.kpi.warn { border-top-color: #4F74E8; }
.kpi.danger { border-top-color: #D14343; }
.kpi.calm { border-top-color: #8C99B0; }
.kpi-num { font-size: 30px; font-weight: 800; color: #1B2130; line-height: 1; letter-spacing: -1px; }
.kpi-unit { font-size: 13px; font-weight: 500; color: #7E8798; margin-left: 3px; letter-spacing: 0; }
.kpi-lbl { font-size: 13px; color: #5A6377; margin-top: 9px; }
.kpi-go { font-size: 12px; color: #AAB2C2; margin-top: 6px; }

.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.grid-2 > .page-card + .page-card { margin-top: 0; }

/* 折线图 */
.chart { width: 100%; height: auto; display: block; }
.grid-line { stroke: #E9EDF5; stroke-width: 1; stroke-dasharray: 3 4; }
.axis-txt { fill: #8B93A5; font-size: 11px; }
.val-txt { fill: #3056D3; font-size: 11.5px; font-weight: 700; }
.area { fill: url(#none); fill: rgba(48, 86, 211, .10); }
.line { fill: none; stroke: #3056D3; stroke-width: 2.4; stroke-linejoin: round; stroke-linecap: round; }
.dot { fill: #FFF; stroke: #3056D3; stroke-width: 2.2; }

/* 利用率 */
.util { display: flex; flex-direction: column; gap: 18px; margin-top: 4px; }
.util-top { display: flex; justify-content: space-between; align-items: baseline; }
.util-name { font-size: 14.5px; font-weight: 600; color: #2A3245; }
.util-rate { font-size: 20px; font-weight: 800; color: #3056D3; }
.util-rate i { font-size: 12px; font-weight: 500; color: #7E8798; font-style: normal; margin-left: 1px; }
.util-bar { height: 10px; background: #EDF1F9; border-radius: 6px; overflow: hidden; margin-top: 7px; }
.util-fill {
  height: 100%; border-radius: 6px;
  background: linear-gradient(90deg, #3056D3, #6E8CE3); transition: width .4s ease;
}
.util-fill.low { background: linear-gradient(90deg, #4F74E8, #E0A030); }
.util-meta { font-size: 12.5px; color: #8B93A5; margin-top: 6px; }

.card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }

/* 待办 */
.todo-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px; }
.todo {
  background: linear-gradient(180deg, #FFFFFF 0%, #F1F5FE 100%);
  border: 1px solid #DCE4F5; border-left: 3px solid #3056D3;
  border-radius: 12px;
  padding: 14px 16px; cursor: pointer; transition: all .15s;
}
.todo:hover { border-color: #4F74E8; border-left-color: #2442A8; }
.todo.zero { background: #F5F7FC; border-color: #E4E9F2; border-left-color: #D5DEF2; }
.todo-num { display: block; font-size: 26px; font-weight: 800; color: #3056D3; line-height: 1; }
.todo.zero .todo-num { color: #AAB2C2; }
.todo.zero .todo-num { color: #AAB2C2; }
.todo-lbl { display: block; font-size: 13px; color: #5A6377; margin-top: 7px; }

/* 时间线 */
.timeline { display: flex; flex-direction: column; }
.tl-item { display: flex; gap: 10px; padding: 7px 0; }
.tl-dot {
  width: 7px; height: 7px; border-radius: 50%; background: #C8D0E0;
  margin-top: 8px; flex: 0 0 7px;
}
.tl-txt { font-size: 13.5px; color: #303849; line-height: 1.6; }
.tl-txt b { color: #3056D3; font-weight: 600; }
.tl-time { font-size: 12px; color: #AAB2C2; margin-top: 2px; }

@media (max-width: 1400px) {
  .kpi-row { grid-template-columns: repeat(3, 1fr); }
  .grid-2 { grid-template-columns: 1fr; }
}
</style>
