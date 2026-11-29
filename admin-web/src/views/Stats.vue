<script setup>
import { ref, onMounted, computed } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';

const date = ref(new Date().toISOString().slice(0, 10));
const summary = ref({});
const rows = ref([]);

async function load() {
  try {
    summary.value = await api.get('/admin/stats/summary');
    rows.value = await api.get(`/admin/stats/utilization?date=${date.value}`);
  } catch (e) { ElMessage.error(e.message); }
}
onMounted(load);

const maxUsed = computed(() => Math.max(1, ...rows.value.map((r) => r.used_slots || 0)));
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">总体概览</h3>
    <el-row :gutter="16">
      <el-col :span="4"><div class="stat"><div class="num">{{ summary.bookings_today }}</div><div class="lbl">今日新增单</div></div></el-col>
      <el-col :span="4"><div class="stat"><div class="num">{{ summary.active }}</div><div class="lbl">进行中</div></div></el-col>
      <el-col :span="4"><div class="stat"><div class="num">{{ summary.no_shows }}</div><div class="lbl">累计爽约单</div></div></el-col>
      <el-col :span="4"><div class="stat"><div class="num">{{ summary.users }}</div><div class="lbl">注册用户</div></div></el-col>
      <el-col :span="4"><div class="stat"><div class="num">{{ summary.ai_queries }}</div><div class="lbl">AI 助手使用</div></div></el-col>
    </el-row>
  </div>

  <div class="page-card">
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:14px">
      <h3 class="page-title" style="margin:0">场地利用率（按日期）</h3>
      <el-date-picker v-model="date" value-format="YYYY-MM-DD" @change="load" />
    </div>
    <el-table :data="rows">
      <el-table-column prop="name" label="场地" />
      <el-table-column prop="open_slots" label="开放时隙" width="100" />
      <el-table-column prop="used_slots" label="占用时隙" width="100" />
      <el-table-column label="利用率" min-width="240">
        <template #default="{ row }">
          <div class="bar-wrap">
            <div class="bar" :style="{ width: (row.used_slots / maxUsed * 100) + '%' }"></div>
            <span class="rate">{{ row.utilization_rate }}%</span>
          </div>
        </template>
      </el-table-column>
    </el-table>
    <p class="note">口径：利用率 = 活跃/已完结占用时隙数 ÷ 当日开放时隙数（30 分钟一片）。维护窗口不计入开放时隙即被查询排除。</p>
  </div>
</template>

<style scoped>
.stat { text-align: center; background: #FAF7F2; border-radius: 12px; padding: 16px 0; }
.num { font-size: 26px; font-weight: 700; }
.lbl { color: #9A8F80; font-size: 12px; }
.bar-wrap { display: flex; align-items: center; gap: 10px; }
.bar { height: 12px; border-radius: 6px; background: #26221C; min-width: 4px; }
.rate { font-size: 12px; color: #6B5E4E; }
.note { color: #9A8F80; font-size: 12px; margin-top: 10px; }
</style>
