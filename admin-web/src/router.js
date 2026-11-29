import { createRouter, createWebHashHistory } from 'vue-router';

const routes = [
  { path: '/login', component: () => import('./views/Login.vue') },
  {
    path: '/',
    component: () => import('./views/Layout.vue'),
    redirect: '/venues',
    children: [
      { path: 'venues', component: () => import('./views/Venues.vue') },
      { path: 'approvals', component: () => import('./views/Approvals.vue') },
      { path: 'users', component: () => import('./views/Users.vue') },
      { path: 'noshows', component: () => import('./views/NoShows.vue') },
      { path: 'stats', component: () => import('./views/Stats.vue') },
      { path: 'logs', component: () => import('./views/Logs.vue') },
    ],
  },
];

export default createRouter({ history: createWebHashHistory(), routes });
