<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../api';
import { badge, refreshBadge } from '../store';

const route = useRoute();
const router = useRouter();
const me = ref(null);
const isLogged = computed(() => !!localStorage.getItem('zhiyue_token'));

const ROLE_LABEL = { student: '学生', venue_admin: '场地管理员', college_admin: '学院管理员' };

/** 菜单按「运营 → 预约 → 用户 → 数据 → 系统」分组，条目与需求说明书 C-08 权限矩阵一一对应。 */
const adminGroups = [
  {
    title: '总览',
    items: [{ path: '/dashboard', label: '数据概览', icon: '◧' }],
  },
  {
    title: '空间运营',
    items: [
      { path: '/venues', label: '场地与时段', icon: '▤' },
      { path: '/rules', label: '时段规则', icon: '◷' },
    ],
  },
  {
    title: '预约治理',
    items: [
      { path: '/approvals', label: '审批与申诉', icon: '✓', badge: 'approval' },
      { path: '/noshows', label: '爽约与停权', icon: '⚠' },
    ],
  },
  {
    title: '用户与信用',
    items: [
      { path: '/users', label: '用户与角色', icon: '☰' },
      { path: '/credit', label: '信用流水', icon: '◈' },
    ],
  },
  {
    title: '数据与审计',
    items: [
      { path: '/stats', label: '利用率统计', icon: '◔' },
      { path: '/logs', label: '操作日志', icon: '☰' },
    ],
  },
  {
    title: '系统',
    items: [{ path: '/settings', label: '系统设置', icon: '⚙' }],
  },
];

const studentGroups = [
  {
    title: '我的',
    items: [
      { path: '/my', label: '我的预约', icon: '☑' },
      { path: '/venues', label: '场地浏览', icon: '▤' },
    ],
  },
];

const groups = computed(() => (me.value && me.value.role === 'student' ? studentGroups : adminGroups));
const flat = computed(() => groups.value.flatMap((g) => g.items));
const currentLabel = computed(() => flat.value.find((m) => m.path === route.path)?.label || '数据概览');
const isStudent = computed(() => me.value && me.value.role === 'student');

const badgeTotal = computed(() => badge.pending + badge.appeal);

onMounted(async () => {
  if (!isLogged.value) { router.push('/login'); return; }
  try {
    me.value = await api.get('/auth/me');
    if (me.value.role === 'student' && route.path === '/dashboard') router.replace('/my');
    if (me.value.role !== 'student') refreshBadge();
  } catch (e) { /* 拦截器已处理 1002 */ }
});

/** 切换页面时顺手刷新角标：在审批页处置完再返回，数字要立刻跟着变。 */
watch(() => route.path, () => {
  if (me.value && me.value.role !== 'student') refreshBadge();
});

function doLogout() {
  localStorage.removeItem('zhiyue_token');
  router.push('/login');
}
</script>

<template>
  <div class="layout" v-if="isLogged">
    <aside class="side">
      <div class="brand">
        <div class="logo-row">
          <span class="logo">智约</span>
          <span class="ver">v1.0</span>
        </div>
        <span class="sub">校园共享空间 · 管理后台</span>
      </div>

      <nav class="nav">
        <div class="grp" v-for="g in groups" :key="g.title">
          <div class="grp-title">{{ g.title }}</div>
          <router-link v-for="m in g.items" :key="m.path" :to="m.path" class="menu-it"
                       :class="{ on: route.path === m.path }">
            <span class="ico">{{ m.icon }}</span>
            <span class="txt">{{ m.label }}</span>
            <span class="dot" v-if="m.badge === 'approval' && badgeTotal > 0">{{ badgeTotal }}</span>
          </router-link>
        </div>
      </nav>

      <div class="who" v-if="me">
        <div class="who-row">
          <div class="avatar">{{ me.name ? me.name.slice(0, 1) : '管' }}</div>
          <div class="who-info">
            <div class="who-name">{{ me.name || '管理员' }}</div>
            <div class="who-role">{{ ROLE_LABEL[me.role] || me.role }} · {{ me.student_no }}</div>
          </div>
        </div>
        <button class="logout" @click="doLogout">退出登录</button>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="crumb">
          <span class="crumb-root">智约</span>
          <span class="sep">/</span>
          <span class="crumb-cur">{{ currentLabel }}</span>
        </div>
        <div class="right">
          <span class="env">生产环境 · 阿里云 ECS 杭州</span>
          <span class="who-mini">{{ me ? me.name : '' }}</span>
        </div>
      </header>
      <div class="body">
        <div class="student-tip" v-if="isStudent">
          当前为学生视角：仅可查看本人预约与场地信息。管理功能需使用管理员账号登录。
        </div>
        <router-view />
      </div>
    </main>
  </div>
</template>

<style scoped>
.layout { display: flex; min-height: 100vh; background: #F7F9FC; }

/* 左侧导航 */
.side {
  width: 252px; flex: 0 0 252px;
  background: linear-gradient(180deg, #0F1726 0%, #16203A 55%, #0B1220 100%);
  color: #C7D0E2;
  display: flex; flex-direction: column;
  position: sticky; top: 0; height: 100vh;
  overflow-y: auto;
}
.brand { padding: 24px 20px 18px; border-bottom: 1px solid rgba(199, 208, 226, .14); }
.logo-row { display: flex; align-items: baseline; gap: 8px; }
.brand .logo { font-size: 24px; font-weight: 800; letter-spacing: 3px; color: #F4F6FC; }
.brand .ver {
  font-size: 11px; color: #4F74E8; border: 1px solid rgba(79, 116, 232, .5);
  border-radius: 4px; padding: 1px 5px; letter-spacing: .5px;
}
.brand .sub { display: block; font-size: 12px; color: #8592AD; margin-top: 8px; letter-spacing: .5px; }

.nav { padding: 12px 12px 8px; flex: 1; }
.grp + .grp { margin-top: 4px; }
.grp-title {
  font-size: 11.5px; color: #6C7A99; letter-spacing: 1.6px;
  padding: 12px 12px 7px; font-weight: 600;
}
.menu-it {
  display: flex; align-items: center; gap: 10px;
  padding: 11px 12px; border-radius: 9px;
  color: #B6C0D4; text-decoration: none; font-size: 15px;
  border-left: 3px solid transparent; transition: all .16s ease;
  margin-bottom: 1px;
}
.menu-it .ico { width: 18px; text-align: center; font-size: 14px; opacity: .75; }
.menu-it .txt { flex: 1; }
.menu-it .dot {
  min-width: 20px; height: 20px; line-height: 20px; text-align: center;
  background: #4F74E8; color: #FFFFFF; border-radius: 999px;
  font-size: 11.5px; font-weight: 700; padding: 0 6px;
}
.menu-it:hover { background: rgba(255, 255, 255, .07); color: #FFF; }
.menu-it.on {
  background: rgba(79, 116, 232, .18);
  border-left-color: #4F74E8;
  color: #FFFFFF; font-weight: 700;
}
.menu-it.on .ico { opacity: 1; }

.who {
  padding: 15px 16px 16px;
  border-top: 1px solid rgba(199, 208, 226, .14);
  background: rgba(0, 0, 0, .16);
}
.who-row { display: flex; align-items: center; gap: 11px; }
.avatar {
  width: 38px; height: 38px; border-radius: 50%; flex: 0 0 38px;
  background: linear-gradient(145deg, #4F74E8, #2442A8);
  color: #FFFFFF; font-weight: 800; font-size: 16px;
  display: flex; align-items: center; justify-content: center;
}
.who-name { font-size: 15px; color: #F4F6FC; font-weight: 600; }
.who-role { font-size: 12px; color: #8592AD; margin-top: 3px; }
.logout {
  margin-top: 13px; width: 100%; cursor: pointer;
  padding: 9px 10px; font-size: 13px; border-radius: 8px;
  background: transparent; color: #B6C0D4;
  border: 1px solid rgba(199, 208, 226, .24); transition: all .15s;
}
.logout:hover { background: rgba(255, 255, 255, .09); color: #FFF; }

/* 右侧主区 */
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.topbar {
  height: 62px; flex: 0 0 62px;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0 28px; background: #FFFFFF;
  border-bottom: 1px solid #E4E9F2;
  position: sticky; top: 0; z-index: 10;
}
.crumb { font-size: 15px; color: #7C8698; display: flex; align-items: center; gap: 7px; }
.crumb-root { color: #8B93A5; }
.sep { color: #C0C8D8; }
.crumb-cur { color: #3056D3; font-weight: 700; }
.right { display: flex; align-items: center; gap: 14px; }
.env {
  font-size: 12.5px; color: #3056D3; background: #EEF3FD;
  border: 1px solid #D5DEF2; padding: 5px 12px; border-radius: 999px;
}
.who-mini { font-size: 13.5px; color: #5A6377; }
.body { padding: 24px 28px 44px; }
.student-tip {
  background: #EEF3FF; border: 1px solid #D5DEF2; color: #3056D3;
  padding: 11px 16px; border-radius: 10px; font-size: 13.5px; margin-bottom: 16px;
}
</style>
