<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';

const loading = ref(true);
const venues = ref([]);
const maintenances = ref([]);
const params = ref({});
const editing = ref(null);
const editForm = ref({ open_from: '', open_to: '' });
const saving = ref(false);

async function load() {
  loading.value = true;
  try {
    const d = await api.get('/admin/rules');
    venues.value = d.venues || [];
    maintenances.value = d.maintenances || [];
    params.value = d.params || {};
  } catch (e) { ElMessage.error(e.message || '规则加载失败'); }
  loading.value = false;
}
onMounted(load);

/** 规则卡六参数：与作业一《业务规则卡确认单》158 组取值一一对应，改一处即全站生效。 */
const ruleCards = computed(() => {
  const p = params.value;
  return [
    { code: 'C-01', name: '最小预约粒度', value: `${p.granularityMin || 30} 分钟`, note: '时隙切片单位，不足一片不可下单' },
    { code: 'C-02', name: '单次最长时长', value: `${p.maxHours || 2.5} 小时`, note: '超出即返回 3003 时段不合规' },
    { code: 'C-03', name: '相邻时段', value: p.adjacentAllowed ? '允许紧邻' : '禁止紧邻', note: '半开区间 [start, end)，首尾相接不算冲突' },
    { code: 'C-04', name: '提前预约窗口', value: `${p.advanceDays || 5} 天（含当天）`, note: '超出窗口返回 3002' },
    { code: 'C-05', name: '未签到释放', value: `${p.autoReleaseMin || 10} 分钟`, note: '定时任务扫描，置 NO_SHOW 并回池' },
    { code: 'C-06', name: '爽约停权', value: `${p.noShowLimit || 2} 次 / 停 ${p.suspendDays || 14} 天`, note: '停权期间下单返回 2002' },
  ];
});

function startEdit(v) {
  editing.value = v.id;
  editForm.value = {
    open_from: String(v.open_from || '08:00').slice(0, 5),
    open_to: String(v.open_to || '22:00').slice(0, 5),
  };
}

async function saveEdit(v) {
  saving.value = true;
  try {
    await api.put(`/admin/rules/venue/${v.id}`, editForm.value);
    ElMessage.success(`「${v.name}」开放时段已更新，已存在预约不受影响`);
    editing.value = null;
    load();
  } catch (e) { ElMessage.error(e.message || '保存失败'); }
  saving.value = false;
}

async function removeMaintenance(m) {
  try {
    await ElMessageBox.confirm(
      `确认取消「${m.venue_name}」在 ${String(m.start_at).slice(0, 16)} 起的维护窗口？取消后该时段恢复可预约。`,
      '取消维护窗口', { type: 'warning', confirmButtonText: '确认取消', cancelButtonText: '保留' }
    );
    await api.delete(`/admin/rules/maintenance/${m.id}`);
    ElMessage.success('维护窗口已取消');
    load();
  } catch (e) {
    if (e && e.message && e.message !== 'cancel') ElMessage.error(e.message);
  }
}

function isFuture(t) { return new Date(String(t).replace(' ', 'T')) >= new Date(); }
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">业务规则卡六参数</h3>
    <p class="page-sub">本组取值来自作业一《业务规则卡确认单》第 158 组，学期内不得更换。全部参数只在 <code>server/src/config.js</code> 一处定义，改这里需要同步改需求说明书。</p>
    <div class="rule-grid" v-loading="loading">
      <div class="rule" v-for="r in ruleCards" :key="r.code">
        <div class="rule-head">
          <span class="rule-code">{{ r.code }}</span>
          <span class="rule-name">{{ r.name }}</span>
        </div>
        <div class="rule-val">{{ r.value }}</div>
        <div class="rule-note">{{ r.note }}</div>
      </div>
    </div>
  </div>

  <div class="page-card">
    <h3 class="page-title">场地开放时段</h3>
    <p class="page-sub">每个场地可单独设定每日开放区间；时隙切片在区间内按 {{ params.granularityMin || 30 }} 分钟生成，落在维护窗口内的片会被自动排除。</p>
    <el-table :data="venues" v-loading="loading">
      <el-table-column prop="code" label="编号" width="110" />
      <el-table-column prop="name" label="场地" min-width="180" />
      <el-table-column label="开放时段" width="260">
        <template #default="{ row }">
          <template v-if="editing === row.id">
            <div class="edit-row">
              <el-input v-model="editForm.open_from" placeholder="08:00" style="width:86px" />
              <span class="dash">–</span>
              <el-input v-model="editForm.open_to" placeholder="22:00" style="width:86px" />
            </div>
          </template>
          <span v-else class="slot-txt">
            {{ String(row.open_from || '08:00').slice(0, 5) }} – {{ String(row.open_to || '22:00').slice(0, 5) }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="row.status === 'open' ? 'success' : 'info'" effect="light">
            {{ row.status === 'open' ? '开放' : '关闭' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150">
        <template #default="{ row }">
          <template v-if="editing === row.id">
            <el-button size="small" type="primary" :loading="saving" @click="saveEdit(row)">保存</el-button>
            <el-button size="small" @click="editing = null">取消</el-button>
          </template>
          <el-button v-else size="small" @click="startEdit(row)">修改时段</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <div class="page-card">
    <h3 class="page-title">维护窗口</h3>
    <p class="page-sub">维护窗口内的时隙不参与空档计算，学生查不到也下不了单；结束后自动恢复。</p>
    <el-table :data="maintenances" v-loading="loading" empty-text="当前没有维护窗口">
      <el-table-column prop="venue_name" label="场地" min-width="160" />
      <el-table-column label="起止时间" min-width="280">
        <template #default="{ row }">
          <span class="slot-txt">{{ String(row.start_at).slice(0, 16) }} ~ {{ String(row.end_at).slice(0, 16) }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="reason" label="原因" min-width="140" />
      <el-table-column label="时效" width="110">
        <template #default="{ row }">
          <el-tag :type="isFuture(row.start_at) ? 'warning' : 'info'" effect="light">
            {{ isFuture(row.start_at) ? '未开始' : '已结束' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="120">
        <template #default="{ row }">
          <el-button size="small" @click="removeMaintenance(row)">取消维护</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<style scoped>
.rule-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.rule {
  background: linear-gradient(180deg, #FFFFFF, #F1F5FE);
  border: 1px solid #E4E9F2; border-radius: 12px; padding: 16px 18px;
  border-left: 3px solid #4F74E8;
}
.rule-head { display: flex; align-items: center; gap: 8px; }
.rule-code {
  font-size: 11.5px; color: #3056D3; background: #E4EBFB;
  border-radius: 4px; padding: 1px 6px; letter-spacing: .5px;
}
.rule-name { font-size: 13px; color: #5A6377; }
.rule-val { font-size: 19px; font-weight: 800; color: #3056D3; margin-top: 10px; letter-spacing: -.3px; }
.rule-note { font-size: 12.5px; color: #7E8798; margin-top: 7px; line-height: 1.6; }
.slot-txt { font-variant-numeric: tabular-nums; font-size: 14px; color: #2A3245; }
.edit-row { display: flex; align-items: center; gap: 6px; }
.dash { color: #8B93A5; }
code { background: #F1F4FC; padding: 1px 5px; border-radius: 4px; font-size: 12.5px; color: #3056D3; }
@media (max-width: 1300px) { .rule-grid { grid-template-columns: repeat(2, 1fr); } }
</style>
