<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';

const users = ref([]);

const ROLE_LABEL = { student: '学生', venue_admin: '场地管理员', college_admin: '学院管理员' };

async function load() {
  try { users.value = await api.get('/admin/users'); } catch (e) { ElMessage.error(e.message); }
}
onMounted(load);

async function changeRole(u, role) {
  try {
    await api.post(`/admin/users/${u.id}/role`, { role });
    ElMessage.success('角色已更新');
    load();
  } catch (e) { ElMessage.error(e.message); }
}

async function unsuspend(u) {
  try {
    await api.post(`/admin/users/${u.id}/unsuspend`, {});
    ElMessage.success('已解除停权');
    load();
  } catch (e) { ElMessage.error(e.message); }
}
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">用户与角色</h3>
    <el-table :data="users">
      <el-table-column prop="student_no" label="学号" width="140" />
      <el-table-column prop="name" label="姓名" width="110" />
      <el-table-column label="角色" width="180">
        <template #default="{ row }">
          <el-select :model-value="row.role" size="small" @change="(v) => changeRole(row, v)">
            <el-option v-for="(l, k) in ROLE_LABEL" :key="k" :value="k" :label="l" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column prop="credit_score" label="信用分" width="90" />
      <el-table-column prop="no_show_count" label="爽约" width="70" />
      <el-table-column label="停权" width="200">
        <template #default="{ row }">
          <template v-if="row.suspended_until">
            <el-tag type="danger" size="small">至 {{ row.suspended_until }}</el-tag>
            <el-button size="small" style="margin-left:8px" @click="unsuspend(row)">解除</el-button>
          </template>
          <el-tag v-else type="success" size="small">正常</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="created_at" label="注册时间" width="170" />
    </el-table>
  </div>
</template>
