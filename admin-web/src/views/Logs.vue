<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';

const rows = ref([]);

async function load() {
  try { rows.value = await api.get('/admin/logs'); } catch (e) { ElMessage.error(e.message); }
}
onMounted(load);
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">操作日志（人工操作 + 定时任务，全部可追溯）</h3>
    <el-table :data="rows">
      <el-table-column prop="created_at" label="时间" width="170" />
      <el-table-column label="操作人" width="120">
        <template #default="{ row }">{{ row.actor_name || '系统定时任务' }}</template>
      </el-table-column>
      <el-table-column prop="action" label="动作" width="180" />
      <el-table-column prop="detail" label="详情" />
    </el-table>
  </div>
</template>
