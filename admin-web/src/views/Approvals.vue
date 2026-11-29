<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';

const pending = ref([]);
const appeals = ref([]);

async function load() {
  try {
    pending.value = await api.get('/admin/bookings?status=PENDING');
    appeals.value = await api.get('/admin/appeals');
  } catch (e) { ElMessage.error(e.message); }
}
onMounted(load);

async function decide(b, decision) {
  let reason = '';
  if (decision === 'reject') {
    const { value } = await ElMessageBox.prompt('驳回原因', '驳回预约');
    reason = value;
  }
  try {
    await api.post(`/admin/bookings/${b.id}/approve`, { decision, reason });
    ElMessage.success('已处理');
    load();
  } catch (e) { ElMessage.error(e.message); }
}

async function handleAppeal(a, decision) {
  const { value } = await ElMessageBox.prompt('回复内容（可空）', decision === 'approve' ? '通过申诉' : '驳回申诉');
  try {
    await api.post(`/admin/appeals/${a.id}/handle`, { decision, reply: value || '' });
    ElMessage.success('已处理（通过申诉会自动回滚扣分与爽约计数）');
    load();
  } catch (e) { ElMessage.error(e.message); }
}
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">预约审批（待审单）</h3>
    <el-table :data="pending">
      <el-table-column prop="booking_no" label="单号" width="180" />
      <el-table-column prop="venue_name" label="场地" />
      <el-table-column prop="user_name" label="申请人" width="100" />
      <el-table-column prop="start_at" label="开始" width="170" />
      <el-table-column prop="end_at" label="结束" width="170" />
      <el-table-column label="操作" width="160">
        <template #default="{ row }">
          <el-button size="small" type="primary" @click="decide(row, 'approve')">通过</el-button>
          <el-button size="small" type="danger" @click="decide(row, 'reject')">驳回</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <div class="page-card">
    <h3 class="page-title">爽约申诉处理</h3>
    <el-table :data="appeals">
      <el-table-column prop="booking_no" label="关联单号" width="180" />
      <el-table-column prop="user_name" label="申诉人" width="100" />
      <el-table-column prop="reason" label="理由" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="{ PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger' }[row.status]">
            {{ { PENDING: '待处理', APPROVED: '已通过', REJECTED: '已驳回' }[row.status] }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160">
        <template #default="{ row }">
          <template v-if="row.status === 'PENDING'">
            <el-button size="small" type="primary" @click="handleAppeal(row, 'approve')">通过</el-button>
            <el-button size="small" type="danger" @click="handleAppeal(row, 'reject')">驳回</el-button>
          </template>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>
