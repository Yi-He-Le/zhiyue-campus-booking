<template>
  <router-view />
</template>

<style>
:root {
  --ink: #1B2130;
  --ink-2: #5A6377;
  --ink-3: #8B93A5;
  --line: #E4E9F2;
  --paper: #F5F7FB;
  --card: #FFFFFF;
  --brand: #131B2E;
  --brand-2: #3056D3;
  --gold: #4F74E8;

  /* Element Plus 主色阶梯：按钮 / 分页 / 标签统一走靛蓝，不再只改单个组件变量 */
  --el-color-primary: #3056D3;
  --el-color-primary-light-3: #6E8CE3;
  --el-color-primary-light-5: #97AEEB;
  --el-color-primary-light-7: #C1CEF4;
  --el-color-primary-light-8: #D6DFF8;
  --el-color-primary-light-9: #EBEFFC;
  --el-color-primary-dark-2: #2645AB;
  --el-border-radius-base: 8px;
  --el-font-size-base: 15px;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  font-size: 15px;
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}

/* ---------- 内容页通用容器 ---------- */
.page-card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 24px 26px;
  box-shadow: 0 1px 2px rgba(21, 27, 45, .05), 0 12px 32px -24px rgba(21, 27, 45, .45);
}

.page-card + .page-card { margin-top: 18px; }

.page-title {
  margin: 0 0 18px;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: .2px;
  color: var(--ink);
  padding-left: 12px;
  border-left: 3px solid var(--gold);
  line-height: 1.3;
}
.page-sub { color: var(--ink-2); font-size: 14px; margin: -10px 0 18px 15px; line-height: 1.7; }

/* ---------- 顶部工具条 ---------- */
.toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
.toolbar .spacer { margin-left: auto; }
.toolbar .hint { font-size: 13px; color: #7E8798; }

/* 卡片内的统计数字块 */
.stat {
  background: linear-gradient(180deg, #FFFFFF 0%, #F1F5FE 100%);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 16px 18px;
}
.stat .num { font-size: 30px; font-weight: 800; color: var(--brand-2); line-height: 1.1; letter-spacing: -.5px; }
.stat .lbl { font-size: 13px; color: var(--ink-2); margin-top: 8px; }

/* ---------- Element Plus 细节统一（字号整体上调）---------- */
.el-table {
  --el-table-border-color: var(--line);
  --el-table-header-bg-color: #F7F9FD;
  font-size: 14.5px;
}
.el-table th.el-table__cell {
  font-weight: 700; color: #46506A; font-size: 14.5px;
  padding: 12px 0;
}
.el-table td.el-table__cell { padding: 12px 0; }
.el-table .cell { line-height: 1.6; }

.el-button { font-size: 14px; }
.el-button--small { font-size: 13px; }
.el-input__inner, .el-select__placeholder { font-size: 15px; }
.el-tag { border-radius: 999px; font-size: 13px; }
.el-form-item__label { font-size: 14px; }
.el-message-box__message { font-size: 15px; }

.el-button--primary {
  --el-button-bg-color: var(--brand-2);
  --el-button-border-color: var(--brand-2);
  --el-button-hover-bg-color: #4F74E8;
  --el-button-hover-border-color: #4F74E8;
}

/* 空态与加载态的通用样式 */
.empty-box { padding: 42px 0; text-align: center; color: #8B93A5; font-size: 14px; }
.empty-box .ico { font-size: 30px; display: block; margin-bottom: 8px; opacity: .5; }
</style>
