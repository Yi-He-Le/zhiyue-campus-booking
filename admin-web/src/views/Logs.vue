<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';
import { fmtDT, fmtShort, fmtAgo } from '../fmt';

const rows = ref([]);
const loading = ref(false);

const keyword = ref('');
const actionFilter = ref('all');
const actorFilter = ref('all');
const page = ref(1);
const pageSize = 12;

/** 动作字典：后端 9 类 action 的中文化 + 分类，未知动作原样展示，不会吞掉数据 */
const ACTION_MAP = {
  approve_booking: { text: '审批预约', kind: '人工', tone: 'brand' },
  handle_appeal: { text: '处理申诉', kind: '人工', tone: 'brand' },
  unsuspend: { text: '解除停权', kind: '人工', tone: 'brand' },
  update_rule: { text: '修改时段规则', kind: '人工', tone: 'brand' },
  add_maintenance: { text: '新增维护窗口', kind: '人工', tone: 'brand' },
  del_maintenance: { text: '删除维护窗口', kind: '人工', tone: 'brand' },
  auto_release: { text: '超时未签到释放', kind: '定时任务', tone: 'auto' },
  auto_complete: { text: '到期自动完结', kind: '定时任务', tone: 'auto' },
  auto_cancel_pending: { text: '待审超时自动取消', kind: '定时任务', tone: 'auto' },
};
const act = (a) => ACTION_MAP[a] || { text: a || '—', kind: '其他', tone: 'other' };

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/admin/logs')) || [];
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

/* ---------- 概览 ---------- */
function sameDay(v) {
  const d = new Date(String(v).replace('T', ' ').replace('Z', '').replace(/-/g, '/'));
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}
const todayCount = computed(() => rows.value.filter((r) => sameDay(r.created_at)).length);
const autoCount = computed(() => rows.value.filter((r) => act(r.action).kind === '定时任务').length);
const actors = computed(() => [...new Set(rows.value.map((r) => r.actor_name || '系统定时任务'))]);

/* ---------- 筛选 ---------- */
const kw = computed(() => keyword.value.trim().toLowerCase());

const list = computed(() =>
  rows.value.filter((r) => {
    if (actionFilter.value !== 'all' && r.action !== actionFilter.value) return false;
    if (actorFilter.value !== 'all' && (r.actor_name || '系统定时任务') !== actorFilter.value) return false;
    if (kw.value && ![r.detail, r.action, r.actor_name].some((v) => String(v || '').toLowerCase().includes(kw.value))) {
      return false;
    }
    return true;
  })
);

const paged = computed(() => list.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const hasFilter = computed(() => !!kw.value || actionFilter.value !== 'all' || actorFilter.value !== 'all');

function reset() {
  keyword.value = '';
  actionFilter.value = 'all';
  actorFilter.value = 'all';
  page.value = 1;
}
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin: 0">操作日志</h3>
        <p class="page-sub" style="margin: 6px 0 0">
          人工操作与定时任务全部入库，可追溯到操作人、动作与对象。日志只增不改，用于事后复盘与责任界定。
        </p>
      </div>
      <el-button :loading="loading" @click="load">↻ 刷新</el-button>
    </div>

    <div class="grid4">
      <div class="stat">
        <div class="num">{{ rows.length }}</div>
        <div class="lbl">日志总条数</div>
      </div>
      <div class="stat">
        <div class="num">{{ todayCount }}</div>
        <div class="lbl">今日产生</div>
      </div>
      <div class="stat">
        <div class="num">{{ autoCount }}</div>
        <div class="lbl">定时任务写入</div>
      </div>
      <div class="stat">
        <div class="num">{{ actors.length }}</div>
        <div class="lbl">涉及操作主体</div>
      </div>
    </div>

    <div class="toolbar" style="margin-top: 20px">
      <el-input v-model="keyword" placeholder="搜索详情 / 动作 / 操作人" clearable style="width: 280px" @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <el-select v-model="actionFilter" style="width: 190px" @change="page = 1">
        <el-option value="all" label="全部动作" />
        <el-option v-for="(v, k) in ACTION_MAP" :key="k" :value="k" :label="v.text" />
      </el-select>
      <el-select v-model="actorFilter" style="width: 170px" @change="page = 1">
        <el-option value="all" label="全部操作人" />
        <el-option v-for="a in actors" :key="a" :value="a" :label="a" />
      </el-select>
      <el-button v-if="hasFilter" text @click="reset">清空筛选</el-button>
      <span class="spacer"></span>
      <span class="hint">显示 {{ list.length }} / {{ rows.length }} 条</span>
    </div>

    <el-table v-loading="loading" :data="paged" row-key="id">
      <el-table-column label="时间" width="172">
        <template #default="{ row }">
          <div class="t-cell">
            <span class="mono">{{ fmtShort(row.created_at) }}</span>
            <span class="ago">{{ fmtAgo(row.created_at) }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="操作人" width="140">
        <template #default="{ row }">
          <span v-if="row.actor_name" class="actor">{{ row.actor_name }}</span>
          <span v-else class="sys">系统定时任务</span>
        </template>
      </el-table-column>
      <el-table-column label="动作" width="180">
        <template #default="{ row }">
          <div class="act-cell">
            <span class="act" :class="act(row.action).tone">{{ act(row.action).text }}</span>
            <span class="kind">{{ act(row.action).kind }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="详情" min-width="320">
        <template #default="{ row }">
          <span class="detail-text">{{ row.detail }}</span>
        </template>
      </el-table-column>
      <el-table-column label="编号" width="80">
        <template #default="{ row }"><span class="muted mono">#{{ row.id }}</span></template>
      </el-table-column>
      <template #empty>
        <div class="empty-box">
          <span class="ico">⌕</span>
          {{ hasFilter ? '没有符合条件的日志，试试清空筛选' : '暂无操作日志' }}
        </div>
      </template>
    </el-table>

    <div class="pager">
      <el-pagination
        v-model:current-page="page"
        :page-size="pageSize"
        :total="list.length"
        layout="prev, pager, next, total"
        background
        hide-on-single-page
      />
    </div>

    <p class="foot-note">
      日志保留最近 200 条（接口 LIMIT 200）。定时任务的写入无需人工触发，服务器上由 node-cron 每分钟扫描一次：
      释放超时未签到 → 完结到期单 → 取消超时未审批单，每次动作都落到本页。
    </p>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }

.grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 20px 0 0; }
.grid4 .stat .num { font-size: 28px; }

.sch { color: #98A1B3; font-size: 15px; }
.mono { font-variant-numeric: tabular-nums; }
.muted { color: #8B93A5; font-size: 13px; }

.t-cell { display: flex; flex-direction: column; line-height: 1.35; }
.ago { font-size: 12px; color: #8B93A5; }

.actor { font-weight: 600; }
.sys { color: #7D8A6F; font-size: 13px; }

.act-cell { display: flex; flex-direction: column; gap: 3px; line-height: 1.35; }
.act { font-weight: 600; }
.act.brand { color: var(--brand-2); }
.act.auto { color: #2442A8; }
.act.other { color: #5A6377; }
.kind { font-size: 11px; color: #98A1B3; letter-spacing: .3px; }

.detail-text { color: #303849; }

.pager { display: flex; justify-content: flex-end; margin-top: 16px; }
.foot-note { color: #7E8798; font-size: 13px; margin: 14px 0 0; line-height: 1.8; }
</style>
