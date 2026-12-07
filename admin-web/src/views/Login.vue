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
    <section class="pitch">
      <div class="logo">智约</div>
      <h1>校园共享空间<br>预约与治理平台</h1>
      <ul class="points">
        <li>查空档 · 下单 · 签到 · 释放 · 信用结算，五步闭环</li>
        <li>维护窗口、并发抢位、超时爽约全部由服务端规则兜底</li>
        <li>AI 找位助手只做语言翻译，可用性一律走确定性 SQL</li>
      </ul>
      <div class="meta">生产环境 · 阿里云 ECS（杭州） · Nginx + Node.js + MySQL</div>
    </section>

    <section class="form-side">
      <div class="login-card">
        <h2>管理员登录</h2>
        <p class="muted">学院管理员：2024000000022 / demo123</p>
        <el-input v-model="no" placeholder="学号/工号" size="large" style="margin-bottom:12px" />
        <el-input v-model="pwd" type="password" placeholder="密码" size="large" show-password
                  @keyup.enter="login" />
        <el-button type="primary" size="large" style="width:100%;margin-top:18px"
                   :loading="loading" @click="login">登录</el-button>
        <p class="hint">场地管理员账号：2024000000011 / demo123</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.login-wrap { min-height: 100vh; display: flex; }

.pitch {
  flex: 1; min-width: 0; padding: 76px 64px;
  background: linear-gradient(155deg, #1F3A34 0%, #172C28 60%, #122320 100%);
  color: #EFE9DC; display: flex; flex-direction: column;
}
.logo { font-size: 15px; letter-spacing: 8px; color: #C08A2E; }
.pitch h1 { margin: 26px 0 0; font-size: 38px; line-height: 1.42; font-weight: 700; letter-spacing: 1px; }
.points { margin: 34px 0 0; padding: 0; list-style: none; }
.points li {
  position: relative; padding-left: 18px; margin-bottom: 14px;
  font-size: 14px; line-height: 1.75; color: #B9C8C1;
}
.points li::before {
  content: ""; position: absolute; left: 0; top: 10px;
  width: 6px; height: 6px; border-radius: 50%; background: #C08A2E;
}
.meta { margin-top: auto; font-size: 12px; color: #7E948C; letter-spacing: .5px; }

.form-side { width: 520px; flex: 0 0 520px; display: flex; align-items: center; justify-content: center; }
.login-card {
  width: 360px; background: #FFF; padding: 34px 32px 30px; border-radius: 16px;
  border: 1px solid #E7E0D5; box-shadow: 0 20px 48px -28px rgba(35, 32, 27, .38);
}
.login-card h2 { margin: 0 0 8px; font-size: 21px; letter-spacing: .5px; }
.muted { color: #9A8F80; font-size: 12px; margin: 0 0 20px; }
.hint { color: #A99E8E; font-size: 12px; margin: 16px 0 0; text-align: center; }
</style>
