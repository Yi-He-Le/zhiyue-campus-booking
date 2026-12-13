import { reactive } from 'vue';
import api from './api';

/**
 * 侧栏待办角标：待审批预约 + 待处理申诉。
 * 原来角标只在 Layout 挂载时取一次，通过一条审批后仍显示旧数字，
 * 看起来像「操作没生效」。改为共享响应式状态，任何处置动作后主动刷新。
 */
export const badge = reactive({ pending: 0, appeal: 0 });

let inflight = null;

export async function refreshBadge() {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const d = await api.get('/admin/dashboard');
      badge.pending = Number(d.kpi.pending) || 0;
      badge.appeal = Number(d.kpi.appeal_pending) || 0;
    } catch (e) {
      /* 角标失败不影响主流程 */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
