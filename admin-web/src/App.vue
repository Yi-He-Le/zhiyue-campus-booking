<template>
  <router-view />
</template>

<style>
:root {
  --ink: #23201B;
  --ink-2: #6B6357;
  --line: #E7E0D5;
  --paper: #FAF7F2;
  --card: #FFFFFF;
  --brand: #1F3A34;
  --brand-2: #2E5B4F;
  --gold: #C08A2E;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
}

/* ---------- 内容页通用容器 ---------- */
.page-card {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 22px 24px;
  box-shadow: 0 1px 2px rgba(35, 32, 27, .04), 0 8px 24px -18px rgba(35, 32, 27, .28);
}
.page-card + .page-card { margin-top: 18px; }

.page-title {
  margin: 0 0 16px;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: .2px;
  color: var(--ink);
  padding-left: 11px;
  border-left: 3px solid var(--gold);
  line-height: 1.2;
}
.page-sub { color: var(--ink-2); font-size: 13px; margin: -8px 0 16px 14px; }

/* ---------- 顶部工具条 ---------- */
.toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.toolbar .spacer { margin-left: auto; }

/* 卡片内的统计数字块 */
.stat {
  background: linear-gradient(180deg, #FCFAF6 0%, #F6F1E8 100%);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 14px 16px;
}
.stat .num { font-size: 26px; font-weight: 700; color: var(--brand-2); line-height: 1.1; }
.stat .lbl { font-size: 12px; color: var(--ink-2); margin-top: 6px; }

/* ---------- Element Plus 细节统一 ---------- */
.el-table { --el-table-border-color: var(--line); --el-table-header-bg-color: #FBF8F3; }
.el-table th.el-table__cell { font-weight: 600; color: var(--ink-2); }
.el-table .cell { line-height: 1.5; }
.el-button--primary {
  --el-button-bg-color: var(--brand-2);
  --el-button-border-color: var(--brand-2);
  --el-button-hover-bg-color: #386C5E;
  --el-button-hover-border-color: #386C5E;
}
.el-tag { border-radius: 999px; }
</style>
