<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';

const loading = ref(true);
const me = ref(null);
const credit = ref({ credit_score: 100, no_show_count: 0, suspended_until: null, logs: [] });
const bookings = ref([]);
const statusFilter = ref('');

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
    me.value = await api.get('/auth/me');
    credit.value = await api.get('/credit/me');
    bookings.value = await api.get('/bookings/mine');
  } catch (e) { ElMessage.error(e.message || '数据加载失败'); }
  loading.value = false;
}
onMounted(load);

const filtered = computed(() => (statusFilter.value
  ? bookings.value.filter((b) => b.status === statusFilter.value)
  : bookings.value));

const stats = computed(() => {
  const c = (s) => bookings.value.filter((b) => b.status === s).length;
  return {
    total: bookings.value.length,
    done: c('COMPLETED'),
    active: c('CONFIRMED') + c('CHECKED_IN') + c('PENDING'),
    noshow: c('NO_SHOW'),
  };
});

const suspended = computed(() => {
  const t = credit.value.suspended_until;
  return t && new Date(String(t).replace(' ', 'T')) > new Date();
});

async function cancel(b) {
  try {
    await ElMessageBox.confirm(
      `确认取消「${b.venue_name}」${String(b.start_at).slice(0, 16)} 的预约？取消后名额立即释放。`,
      '取消预约', { type: 'warning', confirmButtonText: '确认取消', cancelButtonText: '再想想' }
    );
    await api.post(`/bookings/${b.id}/cancel`, { reason: '本人在后台取消' });
    ElMessage.success('已取消，名额已释放');
    load();
  } catch (e) {
    if (e && e.message && e.message !== 'cancel') ElMessage.error(e.message);
  }
}

function canCancel(b) {
  return ['PENDING', 'CONFIRMED'].includes(b.status)
    && new Date(String(b.start_at).replace(' ', 'T')) > new Date();
}
</script>

<template>
  <div class="page-card top" v-loading="loading">
    <div class="me">
      <div class="avatar">{{ me?.name?.slice(0, 1) || '我' }}</div>
      <div class="me-info">
        <div class="me-name">{{ me?.name || '—' }}</div>
        <div class="me-no">{{ me?.student_no }} · 学生</div>
      </div>
    </div>
    <div class="score-box" :class="{ low: (credit.credit_score ?? 100) < 60, warn: suspended }">
      <div class="score-num">{{ credit.credit_score ?? '—' }}</div>
      <div class="score-lbl">当前信用分</div>
      <div class="score-tip" v-if="suspended">停权至 {{ String(credit.suspended_until).slice(0, 10) }}</div>
      <div class="score-tip" v-else-if="(credit.credit_score ?? 100) < 60">低于 60 分不可下单</div>
      <div class="score-tip" v-else>状态正常</div>
    </div>
    <div class="mini-row">
      <div class="mini"><span class="n">{{ stats.total }}</span><span class="l">累计预约</span></div>
      <div class="mini"><span class="n">{{ stats.done }}</span><span class="l">已完成</span></div>
      <div class="mini"><span class="n">{{ stats.active }}</span><span class="l">进行中</span></div>
      <div class="mini"><span class="n red">{{ stats.noshow }}</span><span class="l">爽约</span></div>
    </div>
  </div>

  <div class="page-card">
    <div class="toolbar">
      <h3 class="page-title" style="margin:0">我的预约</h3>
      <el-select v-model="statusFilter" placeholder="全部状态" clearable style="width:150px;margin-left:12px">
        <el-option v-for="(s, k) in STATUS" :key="k" :value="k" :label="s.label" />
      </el-select>
      <span class="spacer"></span>
      <el-button @click="load" :loading="loading">刷新</el-button>
    </div>

    <el-table :data="filtered" empty-text="还没有预约记录，去小程序端挑个空档吧">
      <el-table-column label="场地" min-width="190">
        <template #default="{ row }">
          <div class="v-name">{{ row.venue_name }}</div>
          <div class="v-code">{{ row.venue_code }} · {{ row.location }}</div>
        </template>
      </el-table-column>
      <el-table-column label="时段" min-width="200">
        <template #default="{ row }">
          <span class="mono">{{ String(row.start_at).slice(0, 16) }}</span>
          <span class="to">→</span>
          <span class="mono">{{ String(row.end_at).slice(11, 16) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="110">
        <template #default="{ row }">
          <el-tag :type="STATUS[row.status]?.type || 'info'" effect="light">
            {{ STATUS[row.status]?.label || row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="booking_no" label="单号" min-width="170">
        <template #default="{ row }"><span class="mono small">{{ row.booking_no }}</span></template>
      </el-table-column>
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canCancel(row)" size="small" @click="cancel(row)">取消</el-button>
          <span v-else class="none">—</span>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <div class="page-card">
    <h3 class="page-title">信用变动记录</h3>
    <p class="page-sub">签到加分、爽约扣分、申诉回滚都会在这里留痕；对结果有异议可在小程序端发起申诉。</p>
    <div class="credit-list" v-if="(credit.logs || []).length">
      <div class="cl-item" v-for="(l, i) in credit.logs" :key="i">
        <span class="cl-delta" :class="l.delta > 0 ? 'up' : 'down'">{{ l.delta > 0 ? '+' : '' }}{{ l.delta }}</span>
        <span class="cl-reason">{{ l.reason }}</span>
        <span class="cl-time">{{ String(l.created_at).slice(5, 16) }}</span>
      </div>
    </div>
    <div class="empty-box" v-else><span class="ico">◈</span>暂无信用变动</div>
  </div>
</template>

<style scoped>
.top { display: flex; align-items: center; gap: 34px; flex-wrap: wrap; }
.me { display: flex; align-items: center; gap: 14px; }
.avatar {
  width: 52px; height: 52px; border-radius: 50%;
  background: linear-gradient(145deg, #C08A2E, #8C6320);
  color: #1B1205; font-weight: 800; font-size: 21px;
  display: flex; align-items: center; justify-content: center;
}
.me-name { font-size: 19px; font-weight: 700; color: #23201B; }
.me-no { font-size: 13px; color: #9A8F80; margin-top: 4px; }
.score-box {
  background: #F1F5F2; border: 1px solid #DCE8E2; border-radius: 12px;
  padding: 14px 24px; text-align: center; min-width: 132px;
}
.score-box.warn { background: #FDF3F1; border-color: #F0CBC4; }
.score-box.low { background: #FDF7EA; border-color: #EBD9AE; }
.score-num { font-size: 30px; font-weight: 800; color: #2E5B4F; line-height: 1; }
.score-box.warn .score-num { color: #B4483C; }
.score-box.low .score-num { color: #A8751F; }
.score-lbl { font-size: 12.5px; color: #7A7264; margin-top: 6px; }
.score-tip { font-size: 11.5px; color: #A99E8E; margin-top: 4px; }
.mini-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; flex: 1; min-width: 320px; }
.mini { background: #FAF7F2; border: 1px solid #E7E0D5; border-radius: 12px; padding: 12px 16px; text-align: center; }
.mini .n { display: block; font-size: 22px; font-weight: 800; color: #23201B; line-height: 1; }
.mini .n.red { color: #B4483C; }
.mini .l { display: block; font-size: 12px; color: #9A8F80; margin-top: 6px; }
.v-name { font-size: 14.5px; font-weight: 600; color: #2C2721; }
.v-code { font-size: 12px; color: #A99E8E; margin-top: 3px; }
.mono { font-variant-numeric: tabular-nums; font-size: 13.5px; color: #3A342A; }
.mono.small { font-size: 12.5px; color: #7A7264; }
.to { color: #C9BFAE; margin: 0 6px; }
.none { color: #C9BFAE; }
.credit-list { display: flex; flex-direction: column; }
.cl-item { display: flex; align-items: center; gap: 14px; padding: 11px 0; border-bottom: 1px dashed #EFE9DE; }
.cl-item:last-child { border-bottom: none; }
.cl-delta { width: 52px; flex: 0 0 52px; font-size: 16px; font-weight: 800; font-variant-numeric: tabular-nums; }
.cl-delta.up { color: #2E7D5B; }
.cl-delta.down { color: #B4483C; }
.cl-reason { flex: 1; font-size: 14px; color: #3A342A; }
.cl-time { font-size: 12.5px; color: #B3A897; font-variant-numeric: tabular-nums; }
</style>
