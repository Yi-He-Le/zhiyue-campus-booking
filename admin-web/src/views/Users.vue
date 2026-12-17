<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';
import { fmtDay, ROLE_LABEL } from '../fmt';

const users = ref([]);
const me = ref(null);
const loading = ref(false);

const keyword = ref('');
const roleFilter = ref('all');
const page = ref(1);
const pageSize = 8;

const ROLE_DESC = {
  student: '仅可预约、签到、申诉',
  venue_admin: '可审批本场地预约、维护时段',
  college_admin: '全部管理权限，含用户与角色',
};

async function load() {
  loading.value = true;
  try {
    const [u, m] = await Promise.all([api.get('/admin/users'), api.get('/auth/me')]);
    users.value = u || [];
    me.value = m || null;
  } catch (e) {
    ElMessage.error(e.message || '加载失败');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

/* ---------- 概览 ---------- */
const countByRole = (r) => users.value.filter((u) => u.role === r).length;
/** 停权必须看时间是否还没过期：suspended_until 是历史时间时用户已恢复下单资格 */
const activeSusp = (u) => !!u.suspended_until && new Date(String(u.suspended_until).replace(' ', 'T')) > new Date();
const suspended = computed(() => users.value.filter(activeSusp));
const lowCredit = computed(() => users.value.filter((u) => (u.credit_score ?? 100) < 90));

/* ---------- 筛选 ---------- */
const kw = computed(() => keyword.value.trim().toLowerCase());

const list = computed(() =>
  users.value.filter((u) => {
    if (kw.value && ![u.student_no, u.name].some((v) => String(v || '').toLowerCase().includes(kw.value))) return false;
    if (roleFilter.value !== 'all' && u.role !== roleFilter.value) return false;
    return true;
  })
);

const paged = computed(() => list.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const hasFilter = computed(() => !!kw.value || roleFilter.value !== 'all');

/* ---------- 角色变更 ---------- */
async function changeRole(u, role) {
  if (role === u.role) return;
  if (me.value && me.value.id === u.id) {
    ElMessage.warning('不能修改自己的角色，请用其他管理员账号操作');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将 ${u.name}（${u.student_no}）的角色由「${ROLE_LABEL[u.role]}」变更为「${ROLE_LABEL[role]}」？\n变更后其下一次请求即按新角色鉴权，后端有强制校验。`,
      '变更角色',
      { type: 'warning', confirmButtonText: '确认变更', cancelButtonText: '取消' }
    );
  } catch { return; }
  try {
    await api.post(`/admin/users/${u.id}/role`, { role });
    ElMessage.success(`${u.name} 已设为${ROLE_LABEL[role]}`);
    await load();
  } catch (e) {
    ElMessage.error(e.message || '变更失败');
    await load();
  }
}

async function unsuspend(u) {
  try {
    await ElMessageBox.confirm(
      `确认解除 ${u.name}（${u.student_no}）的停权？爽约记录与扣分保留，仅恢复下单资格。`,
      '解除停权',
      { type: 'warning', confirmButtonText: '确认解除', cancelButtonText: '取消' }
    );
  } catch { return; }
  try {
    await api.post(`/admin/users/${u.id}/unsuspend`, {});
    ElMessage.success('已解除停权');
    await load();
  } catch (e) {
    ElMessage.error(e.message || '操作失败');
  }
}
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin: 0">用户与角色</h3>
        <p class="page-sub" style="margin: 6px 0 0">
          三类角色对应不同权限边界，页面隐藏只是体验优化，真正拦截在后端 ①鉴权中间件 ②数据行归属校验。
        </p>
      </div>
      <el-button :loading="loading" @click="load">↻ 刷新</el-button>
    </div>

    <div class="grid4">
      <div class="stat">
        <div class="num">{{ users.length }}</div>
        <div class="lbl">注册用户</div>
      </div>
      <div class="stat">
        <div class="num">{{ countByRole('student') }}</div>
        <div class="lbl">学生</div>
      </div>
      <div class="stat">
        <div class="num">{{ countByRole('venue_admin') + countByRole('college_admin') }}</div>
        <div class="lbl">管理员</div>
      </div>
      <div class="stat">
        <div class="num" :class="{ warn: suspended.length > 0 }">{{ suspended.length }}</div>
        <div class="lbl">停权中</div>
      </div>
    </div>

    <!-- 角色权限矩阵 -->
    <div class="matrix">
      <div class="mx-row mx-head">
        <div>角色</div><div>权限范围</div><div>人数</div>
      </div>
      <div v-for="(label, key) in ROLE_LABEL" :key="key" class="mx-row">
        <div class="mx-role"><span class="dot" :class="key"></span>{{ label }}</div>
        <div class="mx-desc">{{ ROLE_DESC[key] }}</div>
        <div class="mx-num">{{ countByRole(key) }} 人</div>
      </div>
    </div>

    <div class="toolbar" style="margin-top: 20px">
      <el-input v-model="keyword" placeholder="搜索学号 / 姓名" clearable style="width: 240px" @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <el-select v-model="roleFilter" style="width: 160px" @change="page = 1">
        <el-option value="all" label="全部角色" />
        <el-option v-for="(l, k) in ROLE_LABEL" :key="k" :value="k" :label="l" />
      </el-select>
      <span class="spacer"></span>
      <span class="hint">共 {{ list.length }} 人{{ hasFilter ? '（已筛选）' : '' }}</span>
    </div>

    <el-table v-loading="loading" :data="paged" row-key="id">
      <el-table-column label="学号" width="186">
        <template #default="{ row }">
          <span class="mono nowrap">{{ row.student_no }}</span>
          <el-tag v-if="me && me.id === row.id" size="small" effect="plain" class="me-tag">我</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="name" label="姓名" width="120">
        <template #default="{ row }"><span class="nm">{{ row.name }}</span></template>
      </el-table-column>
      <el-table-column label="角色" width="186">
        <template #default="{ row }">
          <el-select
            :model-value="row.role"
            size="small"
            :disabled="!!(me && me.id === row.id)"
            @change="(v) => changeRole(row, v)"
          >
            <el-option v-for="(l, k) in ROLE_LABEL" :key="k" :value="k" :label="l" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="信用分" width="120">
        <template #default="{ row }">
          <span class="score" :class="{ low: (row.credit_score ?? 100) < 90 }">{{ row.credit_score ?? 100 }}</span>
          <span class="of">/100</span>
        </template>
      </el-table-column>
      <el-table-column label="爽约" width="80">
        <template #default="{ row }">
          <span :class="{ bad: (row.no_show_count || 0) >= 2 }">{{ row.no_show_count || 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column label="停权" width="190">
        <template #default="{ row }">
          <template v-if="activeSusp(row)">
            <el-tag type="danger" size="small" effect="light">至 {{ fmtDay(row.suspended_until) }}</el-tag>
          </template>
          <el-tag v-else type="success" size="small" effect="plain">正常</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="注册时间" width="120">
        <template #default="{ row }"><span class="muted">{{ fmtDay(row.created_at) }}</span></template>
      </el-table-column>
      <el-table-column label="操作" width="116">
        <template #default="{ row }">
          <el-button v-if="activeSusp(row)" size="small" @click="unsuspend(row)">解除停权</el-button>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <template #empty>
        <div class="empty-box">
          <span class="ico">⌕</span>
          {{ hasFilter ? '没有符合条件的用户，试试清空搜索或切换角色' : '暂无用户数据' }}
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
      注：信用分满分 100，爽约一次 −10，申诉通过 +10 回滚；低于 90 分在表格中标红提示。
      <span v-if="lowCredit.length">当前有 {{ lowCredit.length }} 人低于 90 分。</span>
    </p>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }

.grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 20px 0 0; }
.grid4 .stat .num { font-size: 28px; }
.grid4 .stat .num.warn { color: #D14343; }

.matrix { margin-top: 16px; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.mx-row {
  display: grid; grid-template-columns: 190px 1fr 90px; gap: 16px;
  padding: 11px 18px; font-size: 14px; align-items: center;
  border-bottom: 1px dashed var(--line);
}
.mx-row:last-child { border-bottom: 0; }
.mx-head {
  background: #F7F9FD; font-weight: 700; color: #46506A; font-size: 13px;
  border-bottom: 1px solid var(--line); letter-spacing: .3px;
}
.mx-role { display: flex; align-items: center; gap: 9px; font-weight: 600; }
.dot { width: 8px; height: 8px; border-radius: 50%; display: block; }
.dot.student { background: #7F9BD6; }
.dot.venue_admin { background: var(--gold); }
.dot.college_admin { background: var(--brand-2); }
.mx-desc { color: var(--ink-2); }
.mx-num { text-align: right; color: var(--ink-2); font-variant-numeric: tabular-nums; }

.sch { color: #98A1B3; font-size: 15px; }
.mono { font-variant-numeric: tabular-nums; }
.nowrap { white-space: nowrap; }
.me-tag { margin-left: 8px; }
.nm { font-weight: 600; }
.muted { color: #8B93A5; font-size: 13px; }

.score { font-weight: 700; font-variant-numeric: tabular-nums; color: var(--brand-2); }
.score.low { color: #D14343; }
.of { color: #98A1B3; font-size: 12px; margin-left: 1px; }
.bad { color: #D14343; font-weight: 700; }

.pager { display: flex; justify-content: flex-end; margin-top: 16px; }
.foot-note { color: #7E8798; font-size: 13px; margin: 14px 0 0; line-height: 1.7; }
</style>
