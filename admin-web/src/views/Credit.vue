<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';

const loading = ref(true);
const logs = ref([]);
const keyword = ref('');
const kind = ref('');
const page = ref(1);
const pageSize = ref(12);

async function load() {
  loading.value = true;
  try { logs.value = await api.get('/admin/credit/logs'); }
  catch (e) { ElMessage.error(e.message || '信用流水加载失败'); }
  loading.value = false;
}
onMounted(load);

const filtered = computed(() => logs.value.filter((l) => {
  const kw = keyword.value.trim().toLowerCase();
  if (kw && ![l.user_name, l.student_no, l.reason].some((x) => String(x || '').toLowerCase().includes(kw))) return false;
  if (kind.value === 'plus' && l.delta <= 0) return false;
  if (kind.value === 'minus' && l.delta >= 0) return false;
  return true;
}));
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));

const stats = computed(() => {
  const plus = logs.value.filter((l) => l.delta > 0).length;
  const minus = logs.value.filter((l) => l.delta < 0).length;
  const people = new Set(logs.value.map((l) => l.student_no)).size;
  return { plus, minus, people, total: logs.value.length };
});

function reset() { keyword.value = ''; kind.value = ''; page.value = 1; }
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">信用与处罚流水</h3>
    <p class="page-sub">每条加减分都能追到具体预约与原因（签到加分、爽约扣分、申诉回滚），对应需求说明书 C-06 / C-07 与闭环第 5 步「信用结算」。</p>
    <div class="mini-row">
      <div class="mini-stat"><span class="n">{{ stats.total }}</span><span class="l">流水条数</span></div>
      <div class="mini-stat up"><span class="n">+{{ stats.plus }}</span><span class="l">加分记录</span></div>
      <div class="mini-stat down"><span class="n">-{{ stats.minus }}</span><span class="l">扣分记录</span></div>
      <div class="mini-stat"><span class="n">{{ stats.people }}</span><span class="l">涉及用户</span></div>
    </div>
  </div>

  <div class="page-card">
    <div class="toolbar">
      <el-input v-model="keyword" placeholder="搜索姓名 / 学号 / 原因" clearable style="width:280px" @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <el-select v-model="kind" placeholder="全部变动" clearable style="width:140px" @change="page = 1">
        <el-option value="plus" label="加分" />
        <el-option value="minus" label="扣分" />
      </el-select>
      <el-button v-if="keyword || kind" text @click="reset">清空筛选</el-button>
      <span class="spacer"></span>
      <span class="hint">共 {{ filtered.length }} 条</span>
    </div>

    <el-table :data="paged" v-loading="loading" empty-text="暂无信用变动记录">
      <el-table-column label="时间" width="170">
        <template #default="{ row }"><span class="mono">{{ String(row.created_at).slice(0, 16) }}</span></template>
      </el-table-column>
      <el-table-column label="用户" min-width="150">
        <template #default="{ row }">
          <div class="u-name">{{ row.user_name }}</div>
          <div class="u-no">{{ row.student_no }}</div>
        </template>
      </el-table-column>
      <el-table-column label="变动" width="100" align="center">
        <template #default="{ row }">
          <span class="delta" :class="row.delta > 0 ? 'up' : 'down'">
            {{ row.delta > 0 ? '+' : '' }}{{ row.delta }}
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="reason" label="原因" min-width="240" />
      <el-table-column label="当前信用分" width="120" align="center">
        <template #default="{ row }">
          <span class="score" :class="{ low: row.credit_score < 60 }">{{ row.credit_score }}</span>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager" v-if="filtered.length > pageSize">
      <el-pagination background layout="prev, pager, next" :total="filtered.length"
                     :page-size="pageSize" v-model:current-page="page" />
    </div>
  </div>
</template>

<style scoped>
.mini-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
.mini-stat {
  background: #F7F9FC; border: 1px solid #E4E9F2; border-radius: 12px;
  padding: 14px 18px; border-left: 3px solid #8C99B0;
}
.mini-stat.up { border-left-color: #3056D3; }
.mini-stat.down { border-left-color: #D14343; }
.mini-stat .n { display: block; font-size: 24px; font-weight: 800; color: #1B2130; line-height: 1; }
.mini-stat .l { display: block; font-size: 12.5px; color: #7E8798; margin-top: 7px; }
.sch { color: #8B93A5; }
.u-name { font-size: 14px; color: #1B2130; font-weight: 600; }
.u-no { font-size: 12px; color: #8B93A5; margin-top: 2px; }
.delta { font-size: 16px; font-weight: 800; font-variant-numeric: tabular-nums; }
.delta.up { color: #17A673; }
.delta.down { color: #D14343; }
.score { font-size: 15px; font-weight: 700; color: #3056D3; }
.score.low { color: #D14343; }
.mono { font-variant-numeric: tabular-nums; font-size: 13px; color: #4E5A73; }
.pager { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
