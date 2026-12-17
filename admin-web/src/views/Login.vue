<script setup>
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import api from '../api';
import { setToken } from '../auth';
import { useRouter } from 'vue-router';

const router = useRouter();
const no = ref('2024030202034');
const pwd = ref('demo123');
const loading = ref(false);

/** 三个演示角色均可在此登录；学生登录后进入「我的预约」视角，管理员进入数据概览。 */
const demoAccounts = [
  { no: '2024030202034', role: '学院管理员（本人）', pwd: 'demo123' },
  { no: '2024000000011', role: '场地管理员', pwd: 'demo123' },
  { no: '2024000000022', role: '学生（小程序端）', pwd: 'demo123' },
];

function fill(acc) {
  no.value = acc.no;
  pwd.value = acc.pwd;
}

async function login() {
  if (!no.value || !pwd.value) { ElMessage.warning('请输入学号与密码'); return; }
  loading.value = true;
  try {
    const r = await api.post('/auth/login', { student_no: no.value, password: pwd.value });
    setToken(r.token);
    ElMessage.success(`欢迎回来，${r.user.name}`);
    router.push(r.user.role === 'student' ? '/my' : '/dashboard');
  } catch (e) {
    ElMessage.error(e.message || '登录失败');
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
      <div class="stats">
        <div class="st"><b>7</b><span>在管场地</span></div>
        <div class="st"><b>30</b><span>分钟切片</span></div>
        <div class="st"><b>5</b><span>天预约窗口</span></div>
      </div>
      <div class="meta">生产环境 · 阿里云 ECS（杭州） · Nginx + Node.js + MySQL</div>
    </section>

    <section class="form-side">
      <div class="login-card">
        <h2>登录管理后台</h2>
        <p class="muted">学生账号进入「我的预约」视角，管理员账号进入数据概览</p>

        <label class="lb">学号 / 工号</label>
        <el-input v-model="no" placeholder="请输入学号或工号" size="large"
                  style="margin-bottom:14px" @keyup.enter="login" />

        <label class="lb">密码</label>
        <el-input v-model="pwd" type="password" placeholder="请输入密码" size="large" show-password
                  @keyup.enter="login" />

        <el-button type="primary" size="large" style="width:100%;margin-top:22px"
                   :loading="loading" @click="login">登 录</el-button>

        <div class="quick">
          <div class="quick-title">一键填充演示账号</div>
          <div class="quick-btns">
            <button v-for="a in demoAccounts" :key="a.no" class="qb" @click="fill(a)">
              <span class="qb-role">{{ a.role }}</span>
              <span class="qb-no">{{ a.no }}</span>
            </button>
          </div>
          <p class="quick-note">演示口令统一为 demo123，评审期间不改动。</p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.login-wrap { min-height: 100vh; display: flex; }

.pitch {
  flex: 1; min-width: 0; padding: 72px 64px 130px;
  background: linear-gradient(155deg, #0F1726 0%, #1A2542 58%, #0C1421 100%);
  color: #D3DAE9; display: flex; flex-direction: column;
  justify-content: center; position: relative;
}
.logo { font-size: 16px; letter-spacing: 9px; color: #4F74E8; }
.pitch h1 { margin: 26px 0 0; font-size: 40px; line-height: 1.4; font-weight: 800; letter-spacing: 1px; }
.points { margin: 32px 0 0; padding: 0; list-style: none; }
.points li {
  position: relative; padding-left: 19px; margin-bottom: 15px;
  font-size: 15px; line-height: 1.75; color: #A9B5CC;
}
.points li::before {
  content: ""; position: absolute; left: 0; top: 11px;
  width: 6px; height: 6px; border-radius: 50%; background: #4F74E8;
}
.stats { display: flex; gap: 38px; margin-top: 30px; }
.st { display: flex; flex-direction: column; }
.st b { font-size: 30px; font-weight: 800; color: #FFFFFF; line-height: 1; }
.st span { font-size: 12.5px; color: #8C99B0; margin-top: 7px; }
.meta { position: absolute; left: 64px; bottom: 56px; font-size: 12.5px; color: #7C8AA4; letter-spacing: .5px; }

.form-side { width: 620px; flex: 0 0 620px; display: flex; align-items: center; justify-content: center; }
.login-card {
  width: 396px; background: #FFF; padding: 38px 34px 28px; border-radius: 18px;
  border: 1px solid #E4E9F2; box-shadow: 0 24px 56px -30px rgba(21, 27, 45, .42);
}
.login-card h2 { margin: 0 0 8px; font-size: 23px; letter-spacing: .4px; font-weight: 800; }
.muted { color: #7E8798; font-size: 13px; margin: 0 0 24px; line-height: 1.6; }
.lb { display: block; font-size: 13px; color: #5A6377; margin-bottom: 7px; }

.quick { margin-top: 24px; padding-top: 18px; border-top: 1px dashed #E4E9F2; }
.quick-title { font-size: 12.5px; color: #8B93A5; margin-bottom: 10px; }
.quick-btns { display: flex; flex-direction: column; gap: 7px; }
.qb {
  display: flex; justify-content: space-between; align-items: center;
  background: #F7F9FC; border: 1px solid #E4E9F2; border-radius: 9px;
  padding: 9px 13px; cursor: pointer; transition: all .15s; text-align: left;
}
.qb:hover { border-color: #4F74E8; background: #EEF3FF; }
.qb-role { font-size: 13px; color: #303849; }
.qb-no { font-size: 12.5px; color: #8B93A5; font-variant-numeric: tabular-nums; }
.quick-note { font-size: 11.5px; color: #AAB2C2; margin: 10px 0 0; text-align: center; }
</style>
