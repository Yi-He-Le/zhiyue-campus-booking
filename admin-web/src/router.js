import { createRouter, createWebHashHistory } from 'vue-router';
import { getToken } from './auth';

const routes = [
  { path: '/login', component: () => import('./views/Login.vue') },
  {
    path: '/',
    component: () => import('./views/Layout.vue'),
    redirect: '/dashboard',
    children: [
      { path: 'dashboard', component: () => import('./views/Dashboard.vue'), meta: { title: '数据概览' } },
      { path: 'venues', component: () => import('./views/Venues.vue'), meta: { title: '场地与时段' } },
      { path: 'rules', component: () => import('./views/Rules.vue'), meta: { title: '时段规则' } },
      { path: 'approvals', component: () => import('./views/Approvals.vue'), meta: { title: '预约与申诉审批' } },
      { path: 'users', component: () => import('./views/Users.vue'), meta: { title: '用户与角色' } },
      { path: 'noshows', component: () => import('./views/NoShows.vue'), meta: { title: '爽约与停权' } },
      { path: 'credit', component: () => import('./views/Credit.vue'), meta: { title: '信用流水' } },
      { path: 'stats', component: () => import('./views/Stats.vue'), meta: { title: '利用率统计' } },
      { path: 'logs', component: () => import('./views/Logs.vue'), meta: { title: '操作日志' } },
      { path: 'settings', component: () => import('./views/Settings.vue'), meta: { title: '系统设置' } },
      { path: 'my', component: () => import('./views/MyPanel.vue'), meta: { title: '我的预约' } },
    ],
  },
];

const router = createRouter({ history: createWebHashHistory(), routes });

/**
 * 全局登录拦截。
 * 原先没有守卫：直接访问 "/" 会先把 Layout（后台框架）挂载出来，
 * 再等 /auth/me 返回 1002 才被"踢"走，所以会先闪一下后台页面再跳转。
 * 现在进入任何非登录页之前先查 token，未登录一律落在登录页。
 */
router.beforeEach((to) => {
  const token = getToken();
  if (!token && to.path !== '/login') return { path: '/login', replace: true };
  return true;
});

export default router;
