const api = require('../../utils/request');

const TYPE_LABEL = {
  seminar_room: '研讨室', study_seat: '自习位', sport_court: '球场', piano_room: '琴房',
};

Page({
  data: {
    venueId: 0,
    venueName: '',
    date: '',
    capacity: 1,
    approval: 0,
    slots: [],        // 后端返回的 30 分钟时隙
    selected: {},     // slotId -> true
    maintenance: [],
    firstSelected: null,
    lastSelected: null,
    spanLabel: '',
    canSubmit: false,
    submitting: false,
    rules: { granularityMin: 30, maxHours: 2.5, advanceDays: 5 },
  },

  onLoad(q) {
    this.setData({
      venueId: Number(q.venueId),
      venueName: decodeURIComponent(q.venueName || ''),
      date: q.date,
      capacity: Number(q.capacity || 1),
      approval: Number(q.approval || 0),
    });
    this.loadRules();
    this.loadSlots();
  },

  /** 展示用的规则参数从后端取，参数扰动后页面文案同步变化（不写死）。 */
  async loadRules() {
    try {
      const r = await getApp().getRules();
      if (r) this.setData({ rules: r });
    } catch (e) { /* 取不到就用默认值 */ }
  },

  async loadSlots() {
    try {
      const r = await api.get(`/api/venues/${this.data.venueId}/slots?date=${this.data.date}`);
      this.setData({
        slots: r.slots.map((s) => ({
          ...s,
          label: s.start_at.slice(11, 16),
        })),
        maintenance: r.maintenance,
        selected: {},
        firstSelected: null,
        lastSelected: null,
        spanLabel: '',
        canSubmit: false,
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  /**
   * 点选时隙：只允许连续区间（从第一个点到最后一个点整段选中）。
   * 连续判断按「当天时隙数组下标」而不是时隙 id 大小：
   * 管理员改过开放时段/粒度后，新补生成的时隙 id 可能比旧时隙大但时间更早，
   * 用 id 比较会把中间时段错算进区间甚至漏检不可选格。
   */
  toggleSlot(e) {
    const id = Number(e.currentTarget.dataset.id);
    const slots = this.data.slots;
    const idx = slots.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const s = slots[idx];
    if (!s.open) {
      const tip = s.mine ? '这是你自己的预约' : s.past ? '该时段已过期，请选之后的时段' : '该时段不可选';
      wx.showToast({ title: tip, icon: 'none' });
      return;
    }
    const firstIdx = this.data.firstSelected === null
      ? -1
      : slots.findIndex((x) => x.id === this.data.firstSelected);
    if (firstIdx < 0) {
      // 第一次选择
      this.setData({
        selected: { [id]: true },
        firstSelected: id,
        lastSelected: id,
        spanLabel: `${s.start_at.slice(11, 16)} ~ ${s.end_at.slice(11, 16)}`,
        canSubmit: true,
      });
      return;
    }
    if (this.data.selected[id]) {
      // 取消整段（简化：点已选的任何一段 = 清空重选）
      this.setData({ selected: {}, firstSelected: null, lastSelected: null, spanLabel: '', canSubmit: false });
      return;
    }
    // 按时间顺序取首尾之间的连续一段
    const lo = Math.min(firstIdx, idx);
    const hi = Math.max(firstIdx, idx);
    const range = slots.slice(lo, hi + 1);
    // 区间内若有不可选时隙则拒绝
    if (range.some((x) => !x.open)) {
      wx.showToast({ title: '区间中有不可选时段', icon: 'none' });
      return;
    }
    const ns = {};
    range.forEach((x) => { ns[x.id] = true; });
    const span = `${range[0].start_at.slice(11, 16)} ~ ${range[range.length - 1].end_at.slice(11, 16)}`;
    // 保留原起点：如果用户往前扩选，后续仍以最早选的那格为锚点，便于继续微调
    const anchorId = firstIdx <= idx ? this.data.firstSelected : id;
    this.setData({
      selected: ns,
      firstSelected: anchorId,
      lastSelected: slots[hi].id,
      spanLabel: span,
      canSubmit: true,
    });
  },

  async submit() {
    if (!this.data.canSubmit || this.data.submitting) return;
    const chosen = this.data.slots.filter((x) => this.data.selected[x.id]);
    const start = chosen[0].start_at;
    const end = chosen[chosen.length - 1].end_at;
    this.setData({ submitting: true });
    try {
      await api.post('/api/bookings', { venue_id: this.data.venueId, start_at: start, end_at: end });
      wx.showToast({ title: '预约成功', icon: 'success' });
      setTimeout(() => wx.switchTab({ url: '/pages/my-bookings/index' }), 800);
    } catch (e) {
      let content = e.message || '预约失败';
      if (e.code === 3004 && e.data && e.data.suggestions && e.data.suggestions.length) {
        // 差异化：冲突时给出最近可约时段，把拒绝变成引导
        const sug = e.data.suggestions.map((s) => `${s.start_at.slice(5, 16)}~${s.end_at.slice(11, 16)}`).join('、');
        content += `\n最近可约：${sug}`;
      }
      wx.showModal({ title: e.code === 3004 ? '手慢了' : '预约失败', content, showCancel: false });
      this.loadSlots();
    } finally {
      this.setData({ submitting: false });
    }
  },
});
