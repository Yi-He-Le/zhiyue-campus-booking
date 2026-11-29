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
      <div class="brand">智约 · 管理后台</div>
      <router-link v-for="m in menus" :key="m.path" :to="m.path" class="menu-it"
                   :class="{ on: route.path === m.path }">{{ m.label }}</router-link>
      <div class="who" v-if="me">
        <div>{{ me.name }}（{{ me.role === 'college_admin' ? '学院管理员' : '场地管理员' }}）</div>
        <el-button size="small" text @click="doLogout">退出登录</el-button>
      </div>
    </aside>
    <main class="main"><router-view /></main>
  </div>
</template>
