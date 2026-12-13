<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';

const me = ref(null);
const params = ref({});
const health = ref(null);
const checking = ref(false);
const loading = ref(true);
const ROLE_LABEL = { student: '学生', venue_admin: '场地管理员', college_admin: '学院管理员' };

async function load() {
  loading.value = true;
  try {
    me.value = await api.get('/auth/me');
    const r = await api.get('/admin/rules');
    params.value = r.params || {};
  } catch (e) { ElMessage.error(e.message || '设置加载失败'); }
  loading.value = false;
}

async function checkHealth() {
  checking.value = true;
  const t0 = performance.now();
  try {
    health.value = await api.get('/health');
    health.value = { ...health.value, ms: Math.round(performance.now() - t0) };
    ElMessage.success('后端健康检查通过');
  } catch (e) {
    health.value = { error: e.message || '不可达' };
    ElMessage.error('健康检查失败');
  }
  checking.value = false;
}
onMounted(load);

const deployRows = [
  ['部署形态', '云服务器（阿里云 ECS 经济型 e，2 核 2G，Ubuntu 22.04，华东 1 杭州）'],
  ['公网入口', 'http://116.62.46.241（Nginx 静态托管 + /api 反向代理 127.0.0.1:3000）'],
  ['进程管理', 'PM2 fork 单实例，异常退出自动拉起，已配置开机自启'],
  ['数据库', 'MySQL 8.0.46，仅监听 127.0.0.1:3306，安全组未放行 3306'],
  ['数据备份', '/etc/cron.daily/zhiyue-backup，每日 03:17 执行，保留 7 天，凭据 600 权限'],
  ['对象存储', 'local 驱动（服务器 uploads/ + Nginx 直出）；可切阿里云 OSS / 腾讯 COS，改 .env 两行即可'],
  ['代码版本', '仓库 tag a3-online，提交记录完整可追溯'],
];
</script>

<template>
  <div class="page-card">
    <h3 class="page-title">部署与运行环境</h3>
    <p class="page-sub">本页回答评审最常问的一句话：这套东西现在跑在哪、怎么跑起来的。信息与 <code>deploy/DEPLOY.md</code> 保持一致。</p>
    <div class="kv">
      <div class="kv-row" v-for="(r, i) in deployRows" :key="i">
        <div class="kv-k">{{ r[0] }}</div>
        <div class="kv-v">{{ r[1] }}</div>
      </div>
    </div>
  </div>

  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin:0">健康检查</h3>
        <p class="page-sub" style="margin:6px 0 0">点击后实时请求 <code>/api/health</code>，返回耗时与业务码，用于确认前后端与数据库链路通畅。</p>
      </div>
      <el-button type="primary" :loading="checking" @click="checkHealth">立即检查</el-button>
    </div>
    <div class="health" v-if="health">
      <template v-if="health.error">
        <span class="bad">✕ 不可达：{{ health.error }}</span>
      </template>
      <template v-else>
        <span class="ok">✓ 正常</span>
        <span class="meta">业务码 <b>{{ health.code }}</b> · 耗时 <b>{{ health.ms }}</b> ms · 服务端时间戳 <b>{{ health.ts }}</b></span>
      </template>
    </div>
    <div class="health muted" v-else>尚未检查，点击右上角「立即检查」。</div>
  </div>

  <div class="page-card">
    <h3 class="page-title">当前生效规则</h3>
    <p class="page-sub">只读展示，修改请到「时段规则」页；参数定义在 <code>server/src/config.js</code>。</p>
    <div class="pills" v-loading="loading">
      <span class="pill">粒度 <b>{{ params.granularityMin }} 分钟</b></span>
      <span class="pill">最长 <b>{{ params.maxHours }} 小时</b></span>
      <span class="pill">相邻 <b>{{ params.adjacentAllowed ? '允许紧邻' : '禁止紧邻' }}</b></span>
      <span class="pill">窗口 <b>{{ params.advanceDays }} 天</b></span>
      <span class="pill">释放 <b>{{ params.autoReleaseMin }} 分钟</b></span>
      <span class="pill">停权 <b>{{ params.noShowLimit }} 次 / {{ params.suspendDays }} 天</b></span>
      <span class="pill">信用门槛 <b>{{ params.creditFloor }} 分</b></span>
    </div>
  </div>

  <div class="page-card">
    <h3 class="page-title">账号与安全</h3>
    <div class="kv">
      <div class="kv-row">
        <div class="kv-k">当前登录</div>
        <div class="kv-v">{{ me ? `${me.name}（${me.student_no}）· ${ROLE_LABEL[me.role] || me.role}` : '—' }}</div>
      </div>
      <div class="kv-row">
        <div class="kv-k">密码策略</div>
        <div class="kv-v">演示账号统一口令，仅供验收期使用；真实环境应改为强口令并定期更换</div>
      </div>
      <div class="kv-row">
        <div class="kv-k">密钥管理</div>
        <div class="kv-v">仓库内 .env 已 gitignore，配置文件只留占位符；服务器真实口令存于 600 权限文件</div>
      </div>
      <div class="kv-row">
        <div class="kv-k">越权防护</div>
        <div class="kv-v">学生 token 调管理接口一律返回 1003；管理接口强制校验角色，前端隐藏不等于后端放行</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.kv { display: flex; flex-direction: column; }
.kv-row { display: flex; gap: 18px; padding: 12px 0; border-bottom: 1px dashed #EFE9DE; }
.kv-row:last-child { border-bottom: none; }
.kv-k { width: 110px; flex: 0 0 110px; color: #7A7264; font-size: 14px; }
.kv-v { flex: 1; color: #2C2721; font-size: 14px; line-height: 1.7; }
.health {
  background: #F6F9F7; border: 1px solid #DCE8E2; border-radius: 10px;
  padding: 14px 18px; display: flex; align-items: center; gap: 18px; flex-wrap: wrap;
}
.health.muted { background: #FAF7F2; border-color: #E7E0D5; color: #9A8F80; font-size: 13.5px; }
.ok { color: #2E7D5B; font-weight: 700; font-size: 15px; }
.bad { color: #B4483C; font-weight: 700; }
.meta { color: #5B5548; font-size: 13.5px; }
.meta b { color: #2E5B4F; }
.pills { display: flex; flex-wrap: wrap; gap: 10px; }
.pill {
  background: #F1F5F2; border: 1px solid #DCE8E2; color: #4A5C54;
  border-radius: 999px; padding: 7px 15px; font-size: 13.5px;
}
.pill b { color: #2E5B4F; }
code { background: #F3EFE6; padding: 1px 5px; border-radius: 4px; font-size: 12.5px; color: #7A5B18; }
</style>
