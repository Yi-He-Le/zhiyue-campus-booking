<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';

const venues = ref([]);
const loading = ref(false);
const showNew = ref(false);
const newVenue = ref({ code: '', name: '', type: 'seminar_room', location: '', capacity: 1, need_approval: false });

const TYPE_LABEL = { seminar_room: '研讨室', study_seat: '自习位', sport_court: '球场', piano_room: '琴房' };

async function load() {
  loading.value = true;
  try { venues.value = await api.get('/venues'); } catch (e) { ElMessage.error(e.message); }
  loading.value = false;
}
onMounted(load);

async function toggleStatus(v) {
  try {
    await api.put(`/admin/venues/${v.id}/status`, { status: v.status === 'open' ? 'closed' : 'open' });
    ElMessage.success('已切换状态');
    load();
  } catch (e) { ElMessage.error(e.message); }
}

async function addMaintenance(v) {
  try {
    const { value } = await ElMessageBox.prompt(
      '格式：2026-12-01 09:00 , 2026-12-01 12:00 , 维护原因',
      `为 ${v.name} 登记维护窗口`
    );
    const [s, e2, reason] = value.split(',').map((x) => x.trim());
    await api.post(`/admin/venues/${v.id}/maintenance`, { start_at: s, end_at: e2, reason: reason || '维护' });
    ElMessage.success('维护窗口已登记（空档查询自动排除）');
  } catch (e) {
    if (e && e.message) ElMessage.error(e.message);
  }
}

async function createVenue() {
  try {
    await api.post('/admin/venues', { ...newVenue.value, need_approval: newVenue.value.need_approval ? 1 : 0 });
    ElMessage.success('已创建');
    showNew.value = false;
    load();
  } catch (e) { ElMessage.error(e.message); }
}

/** 上传/更换场地图片：走对象存储（local/cos/oss 由后端 .env 决定），库里只存 URL。 */
async function uploadImage({ file, row }) {
  const fd = new FormData();
  fd.append('image', file);
  fd.append('venue_id', row.id);
  try {
    const d = await api.post('/uploads/venue-image', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    ElMessage.success(`已上传：${d.image_url}`);
    load();
  } catch (e) { ElMessage.error(e.message || '上传失败'); }
}

</script>

<template>
  <div class="page-card">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <h3 class="page-title">场地与时段</h3>
      <el-button type="primary" @click="showNew = true">新增场地</el-button>
    </div>
    <el-table :data="venues" v-loading="loading">
      <el-table-column prop="code" label="编号" width="100" />
      <el-table-column prop="name" label="名称" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">{{ TYPE_LABEL[row.type] }}</template>
      </el-table-column>
      <el-table-column prop="location" label="位置" />
      <el-table-column prop="capacity" label="容量" width="70" />
      <el-table-column label="审批" width="90">
        <template #default="{ row }">
          <el-tag :type="row.need_approval ? 'warning' : 'success'" size="small">{{ row.need_approval ? '需审批' : '即约' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="图片" width="120">
        <template #default="{ row }">
          <el-image v-if="row.image_url" :src="row.image_url" :preview-src-list="[row.image_url]"
                    fit="cover" style="width:64px;height:44px;border-radius:6px" preview-teleported />
          <el-upload :show-file-list="false" accept="image/jpeg,image/png,image/webp"
                     :http-request="(opt) => uploadImage({ file: opt.file, row })">
            <el-button size="small" type="primary" plain style="margin-top:4px">
              {{ row.image_url ? '更换图片' : '上传图片' }}
            </el-button>
          </el-upload>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.status === 'open' ? 'success' : 'info'" size="small">{{ row.status === 'open' ? '开放' : '关闭' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="200">
        <template #default="{ row }">
          <el-button size="small" @click="toggleStatus(row)">{{ row.status === 'open' ? '关闭' : '开放' }}</el-button>
          <el-button size="small" @click="addMaintenance(row)">登记维护</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="showNew" title="新增场地" width="440">
      <el-form label-width="80">
        <el-form-item label="编号"><el-input v-model="newVenue.code" /></el-form-item>
        <el-form-item label="名称"><el-input v-model="newVenue.name" /></el-form-item>
        <el-form-item label="类型">
          <el-select v-model="newVenue.type">
            <el-option v-for="(l, k) in TYPE_LABEL" :key="k" :value="k" :label="l" />
          </el-select>
        </el-form-item>
        <el-form-item label="位置"><el-input v-model="newVenue.location" /></el-form-item>
        <el-form-item label="容量"><el-input-number v-model="newVenue.capacity" :min="1" /></el-form-item>
        <el-form-item label="需审批"><el-switch v-model="newVenue.need_approval" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showNew = false">取消</el-button>
        <el-button type="primary" @click="createVenue">创建</el-button>
      </template>
    </el-dialog>
  </div>
</template>
