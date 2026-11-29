<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';

const rows = ref([]);

async function load() {
  try { rows.value = await api.get('/admin/no-shows'); } catch (e) { ElMessage.error(e.message); }
}
onMounted(load);
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">爽约名单（定时任务自动生成，可追溯）</h3>
    <el-table :data="rows">
      <el-table-column prop="booking_no" label="单号" width="180" />
      <el-table-column prop="student_no" label="学号" width="140" />
      <el-table-column prop="name" label="姓名" width="110" />
      <el-table-column prop="start_at" label="原预约开始" width="170" />
      <el-table-column prop="no_show_count" label="累计爽约" width="90" />
      <el-table-column label="停权状态" width="200">
        <template #default="{ row }">
          <el-tag v-if="row.suspended_until" type="danger" size="small">停权至 {{ row.suspended_until }}</el-tag>
          <el-tag v-else type="info" size="small">未停权</el-tag>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>
