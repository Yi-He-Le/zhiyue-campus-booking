<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';

const venues = ref([]);
const loading = ref(false);
const me = ref(null);
const keyword = ref('');
const typeFilter = ref('');
const statusFilter = ref('');
const approvalFilter = ref('');
const page = ref(1);
const pageSize = ref(8);

const showNew = ref(false);
const creating = ref(false);
const newVenue = ref({ code: '', name: '', type: 'seminar_room', location: '', capacity: 1, need_approval: false });

const TYPE_LABEL = { seminar_room: '研讨室', study_seat: '自习位', sport_court: '球场', piano_room: '琴房' };
const isAdmin = computed(() => me.value && me.value.role !== 'student');

async function load() {
  loading.value = true;
  try {
    venues.value = await api.get('/venues');
  } catch (e) { ElMessage.error(e.message || '场地加载失败'); }
  loading.value = false;
}

onMounted(async () => {
  await load();
  try { me.value = await api.get('/auth/me'); } catch (e) { /* 忽略 */ }
});

/** 本地筛选：场地数量级为个位数到几十，前端筛选即可，省一次请求往返。 */
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return venues.value.filter((v) => {
    if (kw && ![v.code, v.name, v.location].some((x) => String(x || '').toLowerCase().includes(kw))) return false;
    if (typeFilter.value && v.type !== typeFilter.value) return false;
    if (statusFilter.value && v.status !== statusFilter.value) return false;
    if (approvalFilter.value && String(v.need_approval) !== approvalFilter.value) return false;
    return true;
  });
});
const total = computed(() => filtered.value.length);
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
const hasFilter = computed(() => !!(keyword.value || typeFilter.value || statusFilter.value || approvalFilter.value));

function resetFilters() {
  keyword.value = ''; typeFilter.value = ''; statusFilter.value = ''; approvalFilter.value = '';
  page.value = 1;
}

async function toggleStatus(v) {
  const next = v.status === 'open' ? 'closed' : 'open';
  try {
    await api.put(`/admin/venues/${v.id}/status`, { status: next });
    ElMessage.success(next === 'open' ? `「${v.name}」已开放` : `「${v.name}」已关闭，新预约不可选`);
    load();
  } catch (e) { ElMessage.error(e.message || '状态切换失败'); }
}

async function addMaintenance(v) {
  try {
    const { value } = await ElMessageBox.prompt(
      '按「开始时间 , 结束时间 , 原因」填写，例如：2026-12-20 09:00 , 2026-12-20 12:00 , 投影仪检修',
      `为「${v.name}」登记维护窗口`,
      { inputPlaceholder: '2026-12-20 09:00 , 2026-12-20 12:00 , 原因', confirmButtonText: '登记', cancelButtonText: '取消' }
    );
    const [s, e2, reason] = String(value || '').split(',').map((x) => x.trim());
    if (!s || !e2) { ElMessage.warning('起止时间不能为空'); return; }
    await api.post(`/admin/venues/${v.id}/maintenance`, { start_at: s, end_at: e2, reason: reason || '维护' });
    ElMessage.success('维护窗口已登记，该时段空档查询会自动排除');
  } catch (e) {
    if (e && e.message && e.message !== 'cancel') ElMessage.error(e.message);
  }
}

async function createVenue() {
  if (!newVenue.value.code || !newVenue.value.name) { ElMessage.warning('编号与名称必填'); return; }
  creating.value = true;
  try {
    await api.post('/admin/venues', { ...newVenue.value, need_approval: newVenue.value.need_approval ? 1 : 0 });
    ElMessage.success('场地已创建');
    showNew.value = false;
    newVenue.value = { code: '', name: '', type: 'seminar_room', location: '', capacity: 1, need_approval: false };
    load();
  } catch (e) { ElMessage.error(e.message || '创建失败'); }
  creating.value = false;
}

async function uploadImage({ file, row }) {
  const fd = new FormData();
  fd.append('image', file);
  fd.append('venue_id', row.id);
  const hide = ElMessage({ message: '正在上传…', duration: 0 });
  try {
    const d = await api.post('/uploads/venue-image', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    hide.close();
    ElMessage.success('图片已更新，数据库只保存 URL');
    load();
    return d;
  } catch (e) {
    hide.close();
    ElMessage.error(e.message || '上传失败');
  }
}
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin:0">场地与时段</h3>
        <p class="page-sub" style="margin:6px 0 0">共 {{ venues.length }} 个场地，当前筛选出 {{ total }} 个。场地关闭后新预约不可选，已存在的预约不受影响。</p>
      </div>
      <el-button v-if="isAdmin" type="primary" @click="showNew = true">＋ 新增场地</el-button>
    </div>

    <!-- 搜索 + 筛选 -->
    <div class="toolbar">
      <el-input v-model="keyword" placeholder="搜索编号 / 名称 / 位置" clearable style="width:260px"
                @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <el-select v-model="typeFilter" placeholder="全部类型" clearable style="width:140px" @change="page = 1">
        <el-option v-for="(l, k) in TYPE_LABEL" :key="k" :value="k" :label="l" />
      </el-select>
      <el-select v-model="statusFilter" placeholder="全部状态" clearable style="width:130px" @change="page = 1">
        <el-option value="open" label="开放中" />
        <el-option value="closed" label="已关闭" />
      </el-select>
      <el-select v-model="approvalFilter" placeholder="全部审批方式" clearable style="width:150px" @change="page = 1">
        <el-option value="0" label="即约即用" />
        <el-option value="1" label="需审批" />
      </el-select>
      <el-button v-if="hasFilter" text @click="resetFilters">清空筛选</el-button>
      <span class="spacer"></span>
      <span class="hint">结果 {{ total }} / {{ venues.length }}</span>
    </div>

    <el-table :data="paged" v-loading="loading" row-key="id" empty-text="没有符合条件的场地">
      <el-table-column label="场地" min-width="210">
        <template #default="{ row }">
          <div class="v-cell">
            <el-image v-if="row.image_url" :src="row.image_url" :preview-src-list="[row.image_url]"
                      fit="cover" class="thumb" preview-teleported />
            <div v-else class="thumb ph">无图</div>
            <div class="v-meta">
              <div class="v-name">{{ row.name }}</div>
              <div class="v-code">{{ row.code }}</div>
            </div>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="类型" width="100">
        <template #default="{ row }">
          <span class="type-pill">{{ TYPE_LABEL[row.type] || row.type }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="location" label="位置" min-width="140" />
      <el-table-column prop="capacity" label="容量" width="80" align="center" />
      <el-table-column label="审批" width="100">
        <template #default="{ row }">
          <el-tag :type="row.need_approval ? 'warning' : 'success'" effect="light">
            {{ row.need_approval ? '需审批' : '即约' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="开放时段" width="130">
        <template #default="{ row }">
          <span class="time-txt">{{ String(row.open_from || '08:00').slice(0, 5) }}–{{ String(row.open_to || '22:00').slice(0, 5) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="96">
        <template #default="{ row }">
          <el-tag :type="row.status === 'open' ? 'success' : 'info'" effect="dark">
            {{ row.status === 'open' ? '开放' : '关闭' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="isAdmin" label="操作" width="230" fixed="right">
        <template #default="{ row }">
          <el-button size="small" @click="toggleStatus(row)">{{ row.status === 'open' ? '关闭' : '开放' }}</el-button>
          <el-button size="small" @click="addMaintenance(row)">维护</el-button>
          <el-upload :show-file-list="false" accept="image/jpeg,image/png,image/webp"
                     :http-request="(opt) => uploadImage({ file: opt.file, row })" style="display:inline-block">
            <el-button size="small" type="primary" plain>{{ row.image_url ? '换图' : '上传图' }}</el-button>
          </el-upload>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager" v-if="total > pageSize">
      <el-pagination background layout="prev, pager, next, total" :total="total"
                     :page-size="pageSize" v-model:current-page="page" />
    </div>
    <div class="empty-box" v-if="!loading && !total">
      <span class="ico">▤</span>
      {{ hasFilter ? '没有符合条件的场地，试试清空筛选条件' : '还没有场地，点击右上角新增' }}
    </div>
  </div>

  <el-dialog v-model="showNew" title="新增场地" width="480">
    <el-form label-width="92px">
      <el-form-item label="场地编号"><el-input v-model="newVenue.code" placeholder="如 SEM-102" /></el-form-item>
      <el-form-item label="场地名称"><el-input v-model="newVenue.name" placeholder="如 明理楼 102 研讨室" /></el-form-item>
      <el-form-item label="类型">
        <el-select v-model="newVenue.type" style="width:100%">
          <el-option v-for="(l, k) in TYPE_LABEL" :key="k" :value="k" :label="l" />
        </el-select>
      </el-form-item>
      <el-form-item label="位置"><el-input v-model="newVenue.location" placeholder="如 明理楼 1 层" /></el-form-item>
      <el-form-item label="容纳人数"><el-input-number v-model="newVenue.capacity" :min="1" :max="200" /></el-form-item>
      <el-form-item label="预约需审批"><el-switch v-model="newVenue.need_approval" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="showNew = false">取消</el-button>
      <el-button type="primary" :loading="creating" @click="createVenue">创建场地</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 18px; }
.sch { color: #A99E8E; font-size: 16px; }
.v-cell { display: flex; align-items: center; gap: 12px; }
.thumb { width: 96px; height: 66px; border-radius: 8px; flex: 0 0 96px; border: 1px solid #EFE9DE; }
.thumb.ph {
  display: flex; align-items: center; justify-content: center;
  background: #F6F1E8; color: #B3A897; font-size: 11px;
}
.v-name { font-size: 14.5px; font-weight: 600; color: #2C2721; line-height: 1.4; }
.v-code { font-size: 12.5px; color: #A99E8E; margin-top: 3px; letter-spacing: .3px; }
.type-pill {
  background: #F1F5F2; color: #2E5B4F; border: 1px solid #DCE8E2;
  border-radius: 6px; padding: 2px 8px; font-size: 12.5px;
}
.time-txt { font-size: 13px; color: #5B5548; font-variant-numeric: tabular-nums; }
.pager { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
