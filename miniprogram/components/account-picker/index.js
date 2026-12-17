const api = require('../../utils/request');
const accounts = require('../../utils/accounts');

/**
 * 账号切换底部弹层（模仿主流 App 的"切换账号"半屏面板）：
 * 当前账号打勾，点其他账号即登录切换；整个流程只在这里实现，各页面复用。
 * 事件：close（关闭面板）、switched（已切换到新账号，携带 user）。
 */
Component({
  properties: {
    visible: { type: Boolean, value: false },
  },
  data: {
    accounts: [],
    busyNo: '',
  },
  observers: {
    visible(v) {
      if (v) this.setData({ accounts: accounts.list(), busyNo: '' });
    },
  },
  methods: {
    close() {
      if (this.data.busyNo) return;
      this.triggerEvent('close');
    },
    noop() {},
    async onPick(e) {
      if (this.data.busyNo) return;
      const idx = e.currentTarget.dataset.index;
      const a = this.data.accounts[idx];
      if (!a) return;
      if (a.active) {
        this.triggerEvent('close');
        return;
      }
      this.setData({ busyNo: a.student_no });
      wx.showLoading({ title: '登录中', mask: true });
      try {
        const res = await api.post('/api/auth/login', { student_no: a.student_no, password: a.password });
        getApp().setLogin(res.token, res.user);
        accounts.setCurrent(a.student_no);
        wx.hideLoading();
        wx.showToast({ title: `已切换为${res.user.name}`, icon: 'success' });
        this.triggerEvent('switched', { user: res.user });
        this.triggerEvent('close');
      } catch (err) {
        wx.hideLoading();
        wx.showModal({ title: '切换失败', content: err.message || '请稍后重试', showCancel: false });
      }
      this.setData({ busyNo: '' });
    },
  },
});
