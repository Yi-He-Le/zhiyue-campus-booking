<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../api';

const route = useRoute();
const router = useRouter();
const me = ref(null);
const isLogged = computed(() => !!localStorage.getItem('zhiyue_token'));

onMounted(async () => {
  if (isLogged.value) {
    try { me.value = await api.get('/auth/me'); } catch (e) { /* 拦截器已处理 */ }
  } else {
    router.push('/login');
  }
});

const menus = [
  { path: '/venues', label: '场地与时段' },
  { path: '/approvals', label: '预约与申诉审批' },
  { path: '/users', label: '用户与角色' },
  { path: '/noshows', label: '爽约名单' },
  { path: '/stats', label: '利用率统计' },
  { path: '/logs', label: '操作日志' },
];

function doLogout() {
  localStorage.removeItem('zhiyue_token');
  router.push('/login');
}
</script>

<template>
  <div class="layout" v-if="isLogged">
    <aside class="side">
      <div class="brand">
        <span class="logo">智约</span>
        <span class="sub">校园共享空间 · 管理后台</span>
      </div>
      <nav class="nav">
        <router-link v-for="m in menus" :key="m.path" :to="m.path" class="menu-it"
                     :class="{ on: route.path === m.path }">{{ m.label }}</router-link>
      </nav>
      <div class="who" v-if="me">
        <div class="who-name">{{ me.name }}</div>
        <div class="who-role">{{ me.role === 'college_admin' ? '学院管理员' : '场地管理员' }}</div>
        <button class="logout" @click="doLogout">退出登录</button>
      </div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="crumb">智约 / {{ menus.find((m) => m.path === route.path)?.label || '概览' }}</div>
        <div class="env">环境：生产（阿里云 ECS · 杭州）</div>
      </header>
      <div class="body"><router-view /></div>
    </main>
  </div>
</template>

<style scoped>
.layout { display: flex; min-height: 100vh; background: #FAF7F2; }

/* 左侧导航 */
.side {
  width: 232px; flex: 0 0 232px;
  background: linear-gradient(180deg, #1F3A34 0%, #172C28 100%);
  color: #E8E2D6;
  padding: 22px 16px 18px;
  display: flex; flex-direction: column;
  position: sticky; top: 0; height: 100vh;
}
.brand { padding: 0 6px 20px; border-bottom: 1px solid rgba(232, 226, 214, .14); }
.brand .logo {
  display: block; font-size: 21px; font-weight: 700; letter-spacing: 2px; color: #F3EDE1;
}
.brand .sub { display: block; font-size: 11px; color: #9DB2AA; margin-top: 6px; letter-spacing: .6px; }

.nav { margin-top: 16px; display: flex; flex-direction: column; gap: 2px; }
.menu-it {
  display: block; padding: 10px 12px; border-radius: 9px;
  color: #C9D6D0; text-decoration: none; font-size: 14px;
  border-left: 3px solid transparent; transition: all .16s ease;
}
.menu-it:hover { background: rgba(255, 255, 255, .07); color: #FFF; }
.menu-it.on {
  background: rgba(192, 138, 46, .16);
  border-left-color: #C08A2E;
  color: #F5E9CF; font-weight: 600;
}

.who {
  margin-top: auto; padding: 14px 12px 2px;
  border-top: 1px solid rgba(232, 226, 214, .14);
}
.who-name { font-size: 14px; color: #F3EDE1; }
.who-role { font-size: 11px; color: #9DB2AA; margin-top: 4px; }
.logout {
  margin-top: 10px; width: 100%; cursor: pointer;
  padding: 8px 10px; font-size: 12px; border-radius: 8px;
  background: transparent; color: #C9D6D0;
  border: 1px solid rgba(232, 226, 214, .22);
}
.logout:hover { background: rgba(255, 255, 255, .08); color: #FFF; }

/* 右侧主区 */
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.topbar {
  height: 58px; flex: 0 0 58px;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0 26px; background: #FFFDF9;
  border-bottom: 1px solid #E7E0D5;
}
.crumb { font-size: 14px; color: #6B6357; }
.env { font-size: 12px; color: #2E5B4F; background: #EDF3F0; border: 1px solid #D8E5DF;
       padding: 4px 10px; border-radius: 999px; }
.body { padding: 22px 26px 40px; }
</style>
