<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';
import { refreshBadge } from '../store';
import { fmtShort, fmtDT, fmtHM, fmtAgo, fmtRange, durationHour, isPast } from '../fmt';

const tab = ref('booking');
const pending = ref([]);
const appeals = ref([]);
const logs = ref([]);
const loading = ref(false);
const rules = ref({ noShowLimit: 2, suspendDays: 14 });

const keyword = ref('');
const page = ref(1);
const pageSize = 8;

async function load() {
  loading.value = true;
  try {
    const [p, a, l, r] = await Promise.all([
      api.get('/admin/bookings?status=PENDING'),
      api.get('/admin/appeals'),
      api.get('/admin/logs'),
      api.get('/admin/rules'),
    ]);
    pending.value = p || [];
    appeals.value = a || [];
    logs.value = l || [];
    if (r && r.params) rules.value = r.params;
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

/* ---------- 顶部四个数字：全部取自接口，不写死 ---------- */
const pendingAppeals = computed(() => appeals.value.filter((a) => a.status === 'PENDING').length);

function sameDay(v) {
  const d = new Date(String(v).replace('T', ' ').replace('Z', '').replace(/-/g, '/'));
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

const todayHandled = computed(() =>
  logs.value.filter((o) => ['approve_booking', 'handle_appeal', 'unsuspend'].includes(o.action) && sameDay(o.created_at))
);

const passRate = computed(() => {
  const acts = todayHandled.value;
  if (!acts.length) return '—';
  const pass = acts.filter((o) => String(o.detail || '').startsWith('通过')).length;
  return `${Math.round((pass / acts.length) * 100)}%`;
});

/* ---------- 搜索 ---------- */
const kw = computed(() => keyword.value.trim().toLowerCase());
const hasFilter = computed(() => !!kw.value);

const bookingList = computed(() =>
  pending.value.filter((b) =>
    !kw.value || [b.booking_no, b.venue_name, b.user_name, b.student_no].some((v) => String(v || '').toLowerCase().includes(kw.value))
  )
);

const appealList = computed(() =>
  appeals.value
    .filter((a) => !kw.value || [a.booking_no, a.user_name, a.reason].some((v) => String(v || '').toLowerCase().includes(kw.value)))
    .slice()
    .sort((x, y) => Number(y.status === 'PENDING') - Number(x.status === 'PENDING'))
);

const currentList = computed(() => (tab.value === 'booking' ? bookingList.value : appealList.value));
const paged = computed(() => currentList.value.slice((page.value - 1) * pageSize, page.value * pageSize));

function switchTab(t) {
  tab.value = t;
  page.value = 1;
}

/* ---------- 审批弹窗 ---------- */
const BOOKING_REASONS = [
  '申请时段与教学安排冲突',
  '申请用途与场地定位不符',
  '信息填写不完整，无法核验',
  '同一时段已有更高优先级申请',
];
const APPEAL_REASONS = [
  '未在爽约后 24 小时内提交申诉',
  '申诉理由与签到／门禁记录不符',
  '记录有误，已核实无需回滚',
];

const dialog = ref({ visible: false, kind: 'booking', row: null, decision: 'reject', preset: '', reason: '' });
const submitting = ref(false);

const presetList = computed(() => (dialog.value.kind === 'booking' ? BOOKING_REASONS : APPEAL_REASONS));

const dialogTitle = computed(() => {
  const d = dialog.value;
  if (d.kind === 'booking') return d.decision === 'approve' ? '通过预约审批' : '驳回预约申请';
  return d.decision === 'approve' ? '通过爽约申诉' : '驳回爽约申诉';
});

const dialogTip = computed(() => {
  const d = dialog.value;
  if (d.kind === 'booking') {
    return d.decision === 'approve'
      ? '通过后该单转为「已确认」，申请人可按时签到；该场地时段将标记为已占用。'
      : '驳回后该单转为「已驳回」，释放占用的时隙，申请人可重新预约其他时段。';
  }
  return d.decision === 'approve'
    ? `通过后系统会回滚该单造成的一次爽约：信用分 +10、爽约计数 -1、信用记录同步留痕${rules.value.noShowLimit ? `（累计 ${rules.value.noShowLimit} 次停权 ${rules.value.suspendDays} 天）` : ''}，已停权的自动解除。`
    : '驳回后维持原爽约记录与扣分，申诉状态转为「已驳回」并通知申诉人。';
});

function open(row, kind, decision) {
  const preset = decision === 'reject' ? (kind === 'booking' ? BOOKING_REASONS[0] : APPEAL_REASONS[0]) : '';
  dialog.value = { visible: true, kind, row, decision, preset, reason: '' };
}

async function confirm() {
  const d = dialog.value;
  const text = (d.decision === 'reject' ? d.reason || d.preset : d.reason || '').trim();
  if (d.decision === 'reject' && !text) {
    ElMessage.warning('请选择或填写驳回原因');
    return;
  }
  submitting.value = true;
  try {
    if (d.kind === 'booking') {
      await api.post(`/admin/bookings/${d.row.id}/approve`, { decision: d.decision, reason: text });
      ElMessage.success(d.decision === 'approve' ? `已通过 ${d.row.booking_no}` : `已驳回 ${d.row.booking_no}`);
    } else {
      await api.post(`/admin/appeals/${d.row.id}/handle`, { decision: d.decision, reply: text });
      ElMessage.success(d.decision === 'approve' ? '申诉已通过，信用分与爽约计数已回滚' : '申诉已驳回');
    }
    dialog.value.visible = false;
    page.value = 1;
    await load();
    refreshBadge();
  } catch (e) {
    ElMessage.error(e.message || '处理失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin: 0">审批与申诉</h3>
        <p class="page-sub" style="margin: 6px 0 0">
          待审预约 {{ pending.length }} 条、待处理申诉 {{ pendingAppeals }} 条。审批结果写入操作日志；申诉通过会自动回滚信用分与爽约计数。
        </p>
      </div>
      <div class="head-act">
        <el-button :loading="loading" @click="load">↻ 刷新</el-button>
      </div>
    </div>

    <div class="grid4">
      <div class="stat">
        <div class="num">{{ pending.length }}</div>
        <div class="lbl">待审批预约</div>
      </div>
      <div class="stat">
        <div class="num" :class="{ warn: pendingAppeals > 0 }">{{ pendingAppeals }}</div>
        <div class="lbl">待处理申诉</div>
      </div>
      <div class="stat">
        <div class="num">{{ todayHandled.length }}</div>
        <div class="lbl">今日已处理</div>
      </div>
      <div class="stat">
        <div class="num">{{ passRate }}</div>
        <div class="lbl">今日通过率</div>
      </div>
    </div>

    <div class="tabs">
      <button class="tab" :class="{ on: tab === 'booking' }" @click="switchTab('booking')">
        待审预约<span class="badge">{{ pending.length }}</span>
      </button>
      <button class="tab" :class="{ on: tab === 'appeal' }" @click="switchTab('appeal')">
        爽约申诉<span class="badge">{{ pendingAppeals }}</span>
      </button>
    </div>

    <div class="toolbar" style="margin-top: 16px">
      <el-input v-model="keyword" placeholder="搜索单号 / 申请人 / 场地 / 申诉理由" clearable style="width: 320px" @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <span class="hint">当前 {{ currentList.length }} 条{{ hasFilter ? '（已筛选）' : '' }}</span>
      <span class="spacer"></span>
      <span class="hint">展开行首箭头可看完整信息</span>
    </div>

    <el-table v-if="tab === 'booking'" v-loading="loading" :data="paged" row-key="id">
      <el-table-column type="expand">
        <template #default="{ row }">
          <div class="detail">
            <div><b>单号</b>{{ row.booking_no }}</div>
            <div><b>申请人</b>{{ row.user_name }}（{{ row.student_no }}）</div>
            <div><b>场地</b>{{ row.venue_name }}</div>
            <div><b>时段</b>{{ fmtDT(row.start_at) }} → {{ fmtHM(row.end_at) }}</div>
            <div><b>时长</b>{{ durationHour(row.start_at, row.end_at) }}</div>
            <div><b>下单来源</b>{{ row.source === 'ai' ? 'AI 找位助手' : '手动预约' }}</div>
            <div><b>提交于</b>{{ fmtAgo(row.created_at) }}</div>
            <div><b>审批方式</b>{{ row.need_approval ? '该场地需人工审批' : '规则内自动通过（异常才拦截）' }}</div>
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="booking_no" label="单号" width="196" />
      <el-table-column prop="venue_name" label="场地" min-width="130" />
      <el-table-column label="申请人" width="146">
        <template #default="{ row }">
          <div class="u-cell">
            <span class="u-name">{{ row.user_name }}</span>
            <span class="u-no">{{ row.student_no }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="申请时段" width="176">
        <template #default="{ row }">
          <span class="mono nowrap">{{ fmtRange(row.start_at, row.end_at) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="时长" width="80">
        <template #default="{ row }">{{ durationHour(row.start_at, row.end_at) }}</template>
      </el-table-column>
      <el-table-column label="提交于" width="110">
        <template #default="{ row }">
          <span class="wait nowrap" :class="{ hot: isPast(row.start_at) }">{{ fmtAgo(row.created_at) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="来源" width="76">
        <template #default="{ row }">
          <el-tag v-if="row.source === 'ai'" size="small" type="warning" effect="plain">AI</el-tag>
          <span v-else class="muted">手动</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="158">
        <template #default="{ row }">
          <el-button size="small" type="primary" @click="open(row, 'booking', 'approve')">通过</el-button>
          <el-button size="small" @click="open(row, 'booking', 'reject')">驳回</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box">
          <span class="ico">✓</span>
          {{ hasFilter ? '没有匹配的待审单，试试清空搜索' : '待审队列已清空，暂无需要处理的预约' }}
        </div>
      </template>
    </el-table>

    <el-table v-else v-loading="loading" :data="paged" row-key="id">
      <el-table-column prop="booking_no" label="关联单号" width="196" />
      <el-table-column label="申诉人" width="120">
        <template #default="{ row }">{{ row.user_name }}</template>
      </el-table-column>
      <el-table-column prop="reason" label="申诉理由" min-width="230" show-overflow-tooltip />
      <el-table-column label="提交时间" width="140">
        <template #default="{ row }"><span class="mono">{{ fmtShort(row.created_at) }}</span></template>
      </el-table-column>
      <el-table-column label="状态" width="98">
        <template #default="{ row }">
          <el-tag size="small" effect="light" :type="{ PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger' }[row.status]">
            {{ { PENDING: '待处理', APPROVED: '已通过', REJECTED: '已驳回' }[row.status] }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="处理回复" min-width="170">
        <template #default="{ row }">
          <span v-if="row.reply">{{ row.reply }}</span>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="158">
        <template #default="{ row }">
          <template v-if="row.status === 'PENDING'">
            <el-button size="small" type="primary" @click="open(row, 'appeal', 'approve')">通过</el-button>
            <el-button size="small" @click="open(row, 'appeal', 'reject')">驳回</el-button>
          </template>
          <span v-else class="muted">已处理</span>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box">
          <span class="ico">✓</span>
          {{ hasFilter ? '没有匹配的申诉记录' : '暂无申诉，爽约扣分未被质疑' }}
        </div>
      </template>
    </el-table>

    <div class="pager">
      <el-pagination
        v-model:current-page="page"
        :page-size="pageSize"
        :total="currentList.length"
        layout="prev, pager, next, total"
        background
        hide-on-single-page
      />
    </div>

    <div class="rules">
      <div class="rules-title">本站审批口径</div>
      <ul>
        <li><b>何时进入待审</b>　场地标记「需人工审批」（<code>need_approval = 1</code>），或规则外的申请被异常拦截；其余申请按规则内自动通过。</li>
        <li><b>超时兜底</b>　待审单在预约开场时仍未处理，由定时任务自动取消并写入操作日志（<code>auto_cancel_pending</code>），避免占用时隙悬空；已开场的单不可再审批。</li>
        <li><b>驳回留痕</b>　驳回必须填写原因，原因同时写入预约单的取消原因与操作日志；申请人可在小程序「我的预约」看到该原因。</li>
        <li><b>申诉回滚</b>　申诉通过会对该单做一次反向记账：信用分 +10、爽约计数 −1，若已停权则立即解除，全过程可在「信用流水」页追溯。</li>
      </ul>
    </div>
  </div>

  <el-dialog v-model="dialog.visible" :title="dialogTitle" width="520px" destroy-on-close>
    <div v-if="dialog.row" class="dlg">
      <div class="dlg-meta">
        <span v-if="dialog.kind === 'booking'">{{ dialog.row.booking_no }} · {{ dialog.row.venue_name }} · {{ dialog.row.user_name }}</span>
        <span v-else>申诉 #{{ dialog.row.id }} · 关联单 {{ dialog.row.booking_no }} · {{ dialog.row.user_name }}</span>
      </div>
      <p class="dlg-tip">{{ dialogTip }}</p>

      <template v-if="dialog.decision === 'reject'">
        <div class="reason-label">驳回原因（选择一项或自行填写）</div>
        <el-radio-group v-model="dialog.preset" class="reasons">
          <el-radio v-for="r in presetList" :key="r" :value="r" :label="r">{{ r }}</el-radio>
        </el-radio-group>
        <el-input
          v-model="dialog.reason"
          type="textarea"
          :rows="2"
          maxlength="200"
          show-word-limit
          placeholder="补充说明（选填，会一并写入驳回原因与操作日志）"
        />
      </template>
      <el-input
        v-else
        v-model="dialog.reason"
        type="textarea"
        :rows="2"
        maxlength="200"
        placeholder="给申请人的备注（选填）"
      />
    </div>
    <template #footer>
      <el-button @click="dialog.visible = false">取消</el-button>
      <el-button :type="dialog.decision === 'approve' ? 'primary' : 'danger'" :loading="submitting" @click="confirm">
        {{ dialog.decision === 'approve' ? '确认通过' : '确认驳回' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.head-act { padding-top: 4px; }

.grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 20px 0 4px; }
.grid4 .stat .num { font-size: 28px; }
.grid4 .stat .num.warn { color: #D14343; }

.tabs { display: flex; gap: 8px; margin: 22px 0 0; border-bottom: 1px solid var(--line); }
.tab {
  appearance: none; border: 0; background: none; cursor: pointer;
  padding: 10px 4px 12px; margin-bottom: -1px;
  font-size: 15px; font-weight: 600; color: var(--ink-2);
  border-bottom: 2px solid transparent; transition: all .18s;
  display: flex; align-items: center; gap: 8px;
}
.tab:hover { color: var(--ink); }
.tab.on { color: var(--brand-2); border-bottom-color: var(--gold); }
.badge {
  background: #EFF2F8; color: #55617A; border-radius: 999px;
  font-size: 12px; font-weight: 700; padding: 1px 7px; line-height: 1.5;
}
.tab.on .badge { background: rgba(79, 116, 232, .14); color: #2442A8; }

.sch { color: #98A1B3; font-size: 15px; }
.mono { font-variant-numeric: tabular-nums; }
.nowrap { white-space: nowrap; }
.to { color: #B9C2D4; margin: 0 6px; }
.muted { color: #8B93A5; font-size: 13px; }

.u-cell { display: flex; flex-direction: column; line-height: 1.35; }
.u-name { font-weight: 600; }
.u-no { font-size: 12px; color: #7E8798; font-variant-numeric: tabular-nums; }

.wait { font-size: 13px; color: #5A6377; }
.wait.hot { color: #D14343; font-weight: 600; }

.detail { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 28px; padding: 14px 18px 16px 46px; font-size: 14px; color: #303849; }
.detail b { display: inline-block; min-width: 76px; color: #7C8698; font-weight: 600; margin-right: 10px; }

.pager { display: flex; justify-content: flex-end; margin-top: 16px; }

.rules { margin-top: 20px; border-top: 1px dashed var(--line); padding-top: 16px; }
.rules-title { font-size: 13px; font-weight: 700; color: #7C8698; letter-spacing: .4px; margin-bottom: 10px; }
.rules ul { margin: 0; padding-left: 18px; }
.rules li { font-size: 13.5px; color: #5A6377; line-height: 1.9; }
.rules li b { color: #303849; font-weight: 700; margin-right: 4px; }
.rules code {
  background: #F1F4FC; border: 1px solid #E4E9F2; border-radius: 4px;
  padding: 1px 5px; font-size: 12.5px; color: #3056D3;
  font-family: ui-monospace, Consolas, monospace;
}

.dlg-meta { font-weight: 700; font-size: 15px; margin-bottom: 6px; }
.dlg-tip { color: var(--ink-2); font-size: 14px; margin: 0 0 16px; line-height: 1.7; }
.reason-label { font-size: 14px; font-weight: 600; margin-bottom: 10px; color: #46506A; }
.reasons { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin-bottom: 14px; }
.reasons :deep(.el-radio) { margin-right: 0; height: auto; }
</style>
