<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';
import { fmtDT, fmtAgo, fmtRange } from '../fmt';

const rows = ref([]);
const users = ref([]);
const loading = ref(false);
const rules = ref({ autoReleaseMin: 10, noShowLimit: 2, suspendDays: 14 });

const keyword = ref('');
const statusFilter = ref('all');
const page = ref(1);
const pageSize = 8;

async function load() {
  loading.value = true;
  try {
    const [n, u, r] = await Promise.all([
      api.get('/admin/no-shows'),
      api.get('/admin/users'),
      api.get('/admin/rules'),
    ]);
    rows.value = n || [];
    users.value = u || [];
    if (r && r.params) rules.value = r.params;
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

/** 按学号回查用户 id：/admin/no-shows 只带 student_no，解除停权需要用户主键 */
const userByNo = computed(() => {
  const m = {};
  users.value.forEach((u) => { m[u.student_no] = u; });
  return m;
});

/* ---------- 概览（口径：一次爽约 = 一条 NO_SHOW 单） ---------- */
/** 停权必须未过期：suspended_until 是历史时间时用户已恢复正常 */
const isSusp = (t) => !!t && new Date(String(t).replace(' ', 'T')) > new Date();
const suspendedUsers = computed(() => users.value.filter((u) => isSusp(u.suspended_until)));
const involvedUsers = computed(() => new Set(rows.value.map((r) => r.student_no)).size);
const atRisk = computed(() => users.value.filter((u) => (u.no_show_count || 0) >= 1 && !isSusp(u.suspended_until)).length);

const monthCount = computed(() => {
  const n = new Date();
  return rows.value.filter((r) => {
    const d = new Date(String(r.start_at).replace('T', ' ').replace('Z', '').replace(/-/g, '/'));
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth();
  }).length;
});

/* ---------- 筛选 ---------- */
const kw = computed(() => keyword.value.trim().toLowerCase());

const list = computed(() =>
  rows.value
    .filter((r) => {
      if (kw.value && ![r.booking_no, r.student_no, r.name].some((v) => String(v || '').toLowerCase().includes(kw.value))) {
        return false;
      }
      if (statusFilter.value === 'suspended') return isSusp(r.suspended_until);
      if (statusFilter.value === 'normal') return !isSusp(r.suspended_until);
      return true;
    })
    .slice()
    .sort((a, b) => new Date(String(b.start_at).replace(/-/g, '/')) - new Date(String(a.start_at).replace(/-/g, '/')))
);

const paged = computed(() => list.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const hasFilter = computed(() => !!kw.value || statusFilter.value !== 'all');

/* ---------- 解除停权 ---------- */
const unsuspending = ref(false);

async function unsuspend(row) {
  const u = userByNo.value[row.student_no];
  if (!u) {
    ElMessage.error('未找到对应用户，请到「用户与角色」页处理');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认解除 ${row.name}（${row.student_no}）的停权？解除后该用户可立即重新预约，历史爽约记录保留。`,
      '解除停权',
      { type: 'warning', confirmButtonText: '确认解除', cancelButtonText: '取消' }
    );
  } catch { return; }
  unsuspending.value = true;
  try {
    await api.post(`/admin/users/${u.id}/unsuspend`, {});
    ElMessage.success(`已解除 ${row.name} 的停权`);
    await load();
  } catch (e) {
    ElMessage.error(e.message || '操作失败');
  } finally {
    unsuspending.value = false;
  }
}
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin: 0">爽约与停权</h3>
        <p class="page-sub" style="margin: 6px 0 0">
          爽约记录由定时任务在签到截止后自动生成，每次扣信用分 10 分；同一用户累计 {{ rules.noShowLimit }} 次进入停权期（{{ rules.suspendDays }} 天），停权期内不可下单。
        </p>
      </div>
      <el-button :loading="loading" @click="load">↻ 刷新</el-button>
    </div>

    <div class="grid4">
      <div class="stat">
        <div class="num">{{ rows.length }}</div>
        <div class="lbl">爽约单总数</div>
      </div>
      <div class="stat">
        <div class="num">{{ involvedUsers }}</div>
        <div class="lbl">涉及学生</div>
      </div>
      <div class="stat">
        <div class="num" :class="{ warn: suspendedUsers.length > 0 }">{{ suspendedUsers.length }}</div>
        <div class="lbl">当前停权中</div>
      </div>
      <div class="stat">
        <div class="num">{{ monthCount }}</div>
        <div class="lbl">本月爽约</div>
      </div>
    </div>

    <!-- 规则与风险提示 -->
    <div class="claim">
      <div class="claim-item">
        <span class="ic">规则</span>
        <span>爽约判定：预约开始后 {{ rules.autoReleaseMin }} 分钟内未完成签到（现场照片为可选项，不影响判定），系统释放时隙并记一次爽约，信用分 −10。</span>
      </div>
      <div class="claim-item">
        <span class="ic">停权</span>
        <span>累计 {{ rules.noShowLimit }} 次爽约即停权 {{ rules.suspendDays }} 天，期间下单接口直接拒绝；申诉通过则自动回滚一次爽约并解除停权。</span>
      </div>
      <div class="claim-item" v-if="atRisk">
        <span class="ic hot">提示</span>
        <span>{{ atRisk }} 名学生已有 1 次爽约、仍在正常状态，再爽约 1 次将进入停权。</span>
      </div>
    </div>

    <div class="toolbar" style="margin-top: 20px">
      <el-input v-model="keyword" placeholder="搜索学号 / 姓名 / 单号" clearable style="width: 260px" @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <el-radio-group v-model="statusFilter" @change="page = 1">
        <el-radio-button value="all">全部</el-radio-button>
        <el-radio-button value="suspended">停权中</el-radio-button>
        <el-radio-button value="normal">未停权</el-radio-button>
      </el-radio-group>
      <span class="spacer"></span>
      <span class="hint">共 {{ list.length }} 条{{ hasFilter ? '（已筛选）' : '' }}</span>
    </div>

    <el-table v-loading="loading" :data="paged" row-key="id">
      <el-table-column prop="booking_no" label="单号" width="200" />
      <el-table-column label="学生" width="170">
        <template #default="{ row }">
          <div class="u-cell">
            <span class="u-name">{{ row.name }}</span>
            <span class="u-no">{{ row.student_no }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="原预约时段" width="214">
        <template #default="{ row }">
          <span class="mono nowrap">{{ fmtRange(row.start_at, row.end_at) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="距今" width="104">
        <template #default="{ row }"><span class="muted nowrap">{{ fmtAgo(row.start_at) }}</span></template>
      </el-table-column>
      <el-table-column label="累计爽约" width="152">
        <template #default="{ row }">
          <div class="cnt">
            <span class="cnt-num" :class="{ bad: (row.no_show_count || 0) >= 2 }">{{ row.no_show_count || 0 }}</span>
            <span class="cnt-dots">
              <i v-for="i in 4" :key="i"
                 :class="{ on: i <= (row.no_show_count || 0), bad: (row.no_show_count || 0) >= 2 }"></i>
            </span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="信用分" width="100">
        <template #default="{ row }">
          <span class="score" :class="{ low: (userByNo[row.student_no]?.credit_score ?? 100) < 90 }">
            {{ userByNo[row.student_no]?.credit_score ?? '—' }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="停权状态" width="196">
        <template #default="{ row }">
          <el-tag v-if="isSusp(row.suspended_until)" type="danger" size="small" effect="light">
            停权至 {{ fmtDT(row.suspended_until) }}
          </el-tag>
          <el-tag v-else type="success" size="small" effect="plain">正常</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="120">
        <template #default="{ row }">
          <el-button v-if="isSusp(row.suspended_until)" size="small" :loading="unsuspending" @click="unsuspend(row)">
            解除停权
          </el-button>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box">
          <span class="ico">✓</span>
          {{ hasFilter ? '没有符合条件的爽约记录，试试清空筛选' : '暂无爽约记录，签到履约情况良好' }}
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
  </div>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }

.grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 20px 0 0; }
.grid4 .stat .num { font-size: 28px; }
.grid4 .stat .num.warn { color: #D14343; }

.claim { margin-top: 16px; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.claim-item {
  display: flex; gap: 12px; align-items: baseline;
  padding: 11px 16px; font-size: 14px; color: #303849; line-height: 1.7;
  border-bottom: 1px dashed var(--line);
}
.claim-item:last-child { border-bottom: 0; }
.ic {
  flex: none; font-size: 12px; font-weight: 700; letter-spacing: .5px;
  padding: 2px 9px; border-radius: 999px;
  background: #EFF2F8; color: #55617A; border: 1px solid #D5DEF2;
}
.ic.hot { background: #FDECEC; color: #D14343; border-color: #F4CACA; }

.sch { color: #98A1B3; font-size: 15px; }
.mono { font-variant-numeric: tabular-nums; }
.nowrap { white-space: nowrap; }
.to { color: #B9C2D4; margin: 0 6px; }
.muted { color: #8B93A5; font-size: 13px; }

.u-cell { display: flex; flex-direction: column; line-height: 1.35; }
.u-name { font-weight: 600; }
.u-no { font-size: 12px; color: #7E8798; font-variant-numeric: tabular-nums; }

.cnt { display: flex; align-items: center; gap: 10px; }
.cnt-num { font-weight: 700; font-variant-numeric: tabular-nums; }
.cnt-num.bad { color: #D14343; }
.cnt-dots { display: flex; gap: 3px; }
.cnt-dots i { width: 9px; height: 9px; border-radius: 50%; background: #E4E9F2; display: block; }
.cnt-dots i.on { background: var(--gold); }
.cnt-dots i.on.bad { background: #D14343; }

.score { font-weight: 700; font-variant-numeric: tabular-nums; color: var(--brand-2); }
.score.low { color: #D14343; }

.pager { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
