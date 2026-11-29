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
  },

  onLoad(q) {
    this.setData({
      venueId: Number(q.venueId),
      venueName: decodeURIComponent(q.venueName || ''),
      date: q.date,
      capacity: Number(q.capacity || 1),
      approval: Number(q.approval || 0),
    });
    this.loadSlots();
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

  /** 点选时隙：只允许连续区间（从第一个点到最后一个点整段选中）。 */
  toggleSlot(e) {
    const id = e.currentTarget.dataset.id;
    const s = this.data.slots.find((x) => x.id === id);
    if (!s.open) {
      wx.showToast({ title: s.mine ? '这是你自己的预约' : '该时段不可选', icon: 'none' });
      return;
    }
    const { selected, firstSelected, lastSelected } = this.data;
    if (firstSelected === null) {
      // 第一次选择
      selected[id] = true;
      this.setData({ selected, firstSelected: id, lastSelected: id });
    } else if (selected[id]) {
      // 取消整段（简化：点已选的任何一段 = 清空重选）
      this.setData({ selected: {}, firstSelected: null, lastSelected: null, spanLabel: '', canSubmit: false });
      return;
    } else {
      // 扩展区间：允许向前后连续扩展
      const slotIds = this.data.slots.filter((x) => x.open).map((x) => x.id);
      const minId = Math.min(firstSelected, id);
      const maxId = Math.max(lastSelected, id);
      const inRange = slotIds.filter((i) => i >= minId && i <= maxId);
      // 区间内若有不可选时隙则拒绝
      const blocked = this.data.slots.some((x) => x.id >= minId && x.id <= maxId && !x.open);
      if (blocked) {
        wx.showToast({ title: '区间中有不可选时段', icon: 'none' });
        return;
      }
      const ns = {};
      inRange.forEach((i) => { ns[i] = true; });
      const all = this.data.slots.filter((x) => ns[x.id]);
      const span = `${all[0].start_at.slice(11, 16)} ~ ${all[all.length - 1].end_at.slice(11, 16)}`;
      this.setData({ selected: ns, firstSelected: minId, lastSelected: maxId, spanLabel: span, canSubmit: true });
    }
    const all = this.data.slots.filter((x) => this.data.selected[x.id]);
    if (all.length) {
      const span = `${all[0].start_at.slice(11, 16)} ~ ${all[all.length - 1].end_at.slice(11, 16)}`;
      this.setData({ spanLabel: span, canSubmit: true });
    }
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
      setTimeout(() => wx.redirectTo({ url: '/pages/my-bookings/index' }), 800);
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
