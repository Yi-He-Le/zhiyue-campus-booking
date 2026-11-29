<script setup>
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';
import { useRouter } from 'vue-router';

const router = useRouter();
const no = ref('2024000000022');
const pwd = ref('demo123');
const loading = ref(false);

async function login() {
  loading.value = true;
  try {
    const r = await api.post('/auth/login', { student_no: no.value, password: pwd.value });
    if (!['venue_admin', 'college_admin'].includes(r.user.role)) {
      ElMessage.error('请使用管理员账号登录');
      return;
    }
    localStorage.setItem('zhiyue_token', r.token);
    router.push('/venues');
  } catch (e) {
    alert(e.message || '登录失败');
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="login-wrap">
    <div class="login-card">
      <h2>智约 · 管理后台</h2>
      <p class="muted">演示账号：2024000000022 / demo123（学院管理员）</p>
      <el-input v-model="no" placeholder="学号/工号" style="margin-bottom:12px" />
      <el-input v-model="pwd" type="password" placeholder="密码" show-password @keyup.enter="login" />
      <el-button type="primary" style="width:100%;margin-top:16px" :loading="loading" @click="login">登录</el-button>
    </div>
  </div>
</template>

<style scoped>
.login-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; }
.login-card {
  width: 360px; background: #FFF; padding: 32px; border-radius: 16px;
  box-shadow: 0 4px 24px rgba(38,34,28,.08);
}
.muted { color: #9A8F80; font-size: 12px; }
</style>
