<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import qrcode from 'qrcode-generator';
import api from '../api';

const venues = ref([]);
const loading = ref(false);
const me = ref(null);
const keyword = ref('');
const typeFilter = ref('');
const statusFilter = ref('');
const approvalFilter = ref('');
const page = ref(1);
const pageSize = ref(8);

const showNew = ref(false);
const creating = ref(false);
const newVenue = ref({ code: '', name: '', type: 'seminar_room', location: '', capacity: 1, need_approval: false });

const TYPE_LABEL = { seminar_room: '研讨室', study_seat: '自习位', sport_court: '球场', piano_room: '琴房' };
const isAdmin = computed(() => me.value && me.value.role !== 'student');

async function load() {
  loading.value = true;
  try {
    venues.value = await api.get('/venues');
  } catch (e) { ElMessage.error(e.message || '场地加载失败'); }
  loading.value = false;
}

onMounted(async () => {
  await load();
  try { me.value = await api.get('/auth/me'); } catch (e) { /* 忽略 */ }
});

/** 本地筛选：场地数量级为个位数到几十，前端筛选即可，省一次请求往返。 */
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return venues.value.filter((v) => {
    if (kw && ![v.code, v.name, v.location].some((x) => String(x || '').toLowerCase().includes(kw))) return false;
    if (typeFilter.value && v.type !== typeFilter.value) return false;
    // 三个状态互斥：维护中的场地不再同时出现在「开放中」，「已关闭」也不混入维护中
    if (statusFilter.value === 'maintenance') {
      if (!v.in_maintenance) return false;
    } else if (statusFilter.value === 'open') {
      if (v.status !== 'open' || v.in_maintenance) return false;
    } else if (statusFilter.value === 'closed') {
      if (v.status !== 'closed' || v.in_maintenance) return false;
    }
    if (approvalFilter.value && String(v.need_approval) !== approvalFilter.value) return false;
    return true;
  });
});
const total = computed(() => filtered.value.length);
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
const hasFilter = computed(() => !!(keyword.value || typeFilter.value || statusFilter.value || approvalFilter.value));

function resetFilters() {
  keyword.value = ''; typeFilter.value = ''; statusFilter.value = ''; approvalFilter.value = '';
  page.value = 1;
}

async function toggleStatus(v) {
  const next = v.status === 'open' ? 'closed' : 'open';
  try {
    await api.put(`/admin/venues/${v.id}/status`, { status: next });
    ElMessage.success(next === 'open' ? `「${v.name}」已开放` : `「${v.name}」已关闭，新预约不可选`);
    load();
  } catch (e) { ElMessage.error(e.message || '状态切换失败'); }
}

/* ---------- 维护窗口：用日期选择器取代手填字符串 ---------- */
const pad = (n) => String(n).padStart(2, '0');
const toDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};
/** 状态列副文案：12-20 09:00 起维护 */
const fmtBrief = (v) => {
  const d = toDate(v);
  return d ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
};
const fmtDT = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

const showMaint = ref(false);
const maintVenue = ref(null);
const maintSaving = ref(false);
const maintForm = ref({ start: '', end: '', reason: '' });

function openMaintenance(v) {
  // 默认「现在起 2 小时」：点维护通常是马上要停用场地，确认后立刻变「维护中」，
  // 若默认排到未来，登记完列表看着毫无变化，会以为操作没生效。
  const start = new Date(Date.now() - 30000);
  maintVenue.value = v;
  maintForm.value = {
    start: fmtDT(start),
    end: fmtDT(new Date(start.getTime() + 2 * 3600000)),
    reason: '',
  };
  showMaint.value = true;
}

const maintDuration = computed(() => {
  const a = new Date(String(maintForm.value.start).replace(' ', 'T'));
  const b = new Date(String(maintForm.value.end).replace(' ', 'T'));
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b <= a) return '';
  const h = (b - a) / 3600000;
  return h >= 24 ? `${(h / 24).toFixed(1)} 天` : `${Number(h.toFixed(1))} 小时`;
});

async function submitMaintenance() {
  const f = maintForm.value;
  if (!f.start || !f.end) { ElMessage.warning('请选择维护起止时间'); return; }
  if (new Date(f.end.replace(' ', 'T')) <= new Date(f.start.replace(' ', 'T'))) {
    ElMessage.warning('结束时间必须晚于开始时间');
    return;
  }
  maintSaving.value = true;
  try {
    const v = maintVenue.value;
    await api.post(`/admin/venues/${v.id}/maintenance`, {
      start_at: f.start, end_at: f.end, reason: f.reason.trim() || '场地维护',
    });
    const started = new Date(f.start.replace(' ', 'T')) <= new Date();
    ElMessage.success(started ? `「${v.name}」已进入维护中，该时段空档自动排除` : `已为「${v.name}」排定维护，到点自动生效`);
    showMaint.value = false;
    load();
  } catch (e) {
    ElMessage.error(e.message || '维护登记失败');
  }
  maintSaving.value = false;
}

async function createVenue() {
  if (!newVenue.value.code || !newVenue.value.name) { ElMessage.warning('编号与名称必填'); return; }
  creating.value = true;
  try {
    await api.post('/admin/venues', { ...newVenue.value, need_approval: newVenue.value.need_approval ? 1 : 0 });
    ElMessage.success('场地已创建');
    showNew.value = false;
    newVenue.value = { code: '', name: '', type: 'seminar_room', location: '', capacity: 1, need_approval: false };
    load();
  } catch (e) { ElMessage.error(e.message || '创建失败'); }
  creating.value = false;
}

/** ---------- 签到码：场地 + 日期 + 密钥日盐哈希，隔日自动失效 ---------- */
const showQr = ref(false);
const qrVenue = ref(null);
const qrCode = ref('');
const qrDate = ref('');
const qrDayOffset = ref(0);   // 0=今天，1=明天（给明天的单提前贴码/演示用）
const qrSvg = ref('');
const qrLoading = ref(false);

/** 本地日期字符串（不能用 toISOString，那是 UTC，东八区早上会差一天）。 */
function dayStr(offset = 0) {
  const d = new Date(Date.now() + offset * 86400000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function openCheckinCode(row, offset = 0) {
  qrVenue.value = row;
  qrDayOffset.value = offset;
  qrCode.value = '';
  qrSvg.value = '';
  showQr.value = true;
  qrLoading.value = true;
  try {
    const d = await api.get(`/venues/${row.id}/checkin-code?date=${dayStr(offset)}`);
    qrCode.value = d.code;
    qrDate.value = d.date;
    // 学生端 wx.scanCode 读到的是二维码里的文本，这里就让二维码内容 = 签到码本身
    const qr = qrcode(0, 'M');
    qr.addData(d.code);
    qr.make();
    qrSvg.value = qr.createSvgTag({ cellSize: 5, margin: 6, scalable: true });
  } catch (e) {
    ElMessage.error(e.message || '签到码获取失败');
    showQr.value = false;
  }
  qrLoading.value = false;
}

/**
 * 下载二维码图片：直接按二维码矩阵画 canvas 导出 PNG。
 * 不走 SVG 转图片：createSvgTag 生成的是无宽高的 viewBox SVG，作为 <img> 加载再 drawImage
 * 体积/尺寸不可控，导出的图容易发虚甚至空白，扫描端识别不了。
 * 矩阵直绘白底黑码 + 4 格静区，整数倍像素放大，任何扫码器/开发者工具都能识别。
 */
async function downloadQr() {
  const code = qrCode.value;
  if (!code) return;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(code);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 4;
    const total = count + quiet * 2;
    const scale = Math.max(4, Math.floor(640 / total));
    const size = total * scale;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) throw new Error('toBlob failed');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(pngBlob);
    a.download = `签到码-${qrVenue.value?.code || 'venue'}-${qrDate.value}-${code}.png`;
    a.click();
    URL.revokeObjectURL(a.href);
    ElMessage.success('已下载 PNG，可在开发者工具「选择二维码图片」中直接选中');
  } catch (e) {
    ElMessage.error('二维码图片导出失败，请改用「复制签到码」或手动输入 8 位码');
  }
}

/**
 * 复制签到码：线上是 http://IP 部署，不是 HTTPS 安全上下文，
 * Chrome 会禁用 navigator.clipboard（报"当前浏览器不允许自动复制"），
 * 这里降级到隐藏 textarea + execCommand('copy')，http 下也能复制。
 */
async function copyCode() {
  const text = qrCode.value;
  if (!text) return;
  // 首选：安全上下文下的 Clipboard API（https 或 localhost）
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      ElMessage.success('签到码已复制');
      return;
    } catch (e) { /* 继续走降级方案 */ }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) {
      ElMessage.success('签到码已复制');
      return;
    }
  } catch (e) { /* 落到手动选中提示 */ }
  ElMessage.warning(`浏览器限制，请手动选中上方 ${text} 后按 Ctrl+C`);
}

async function uploadImage({ file, row }) {  const fd = new FormData();
  fd.append('image', file);
  fd.append('venue_id', row.id);
  const hide = ElMessage({ message: '正在上传…', duration: 0 });
  try {
    const d = await api.post('/uploads/venue-image', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    hide.close();
    ElMessage.success('图片已更新，数据库只保存 URL');
    load();
    return d;
  } catch (e) {
    hide.close();
    ElMessage.error(e.message || '上传失败');
  }
}
</script>

<template>
  <div class="page-card">
    <div class="head">
      <div>
        <h3 class="page-title" style="margin:0">场地与时段</h3>
        <p class="page-sub" style="margin:6px 0 0">共 {{ venues.length }} 个场地，当前筛选出 {{ total }} 个。场地关闭后新预约不可选，已存在的预约不受影响。</p>
      </div>
      <el-button v-if="isAdmin" type="primary" @click="showNew = true">＋ 新增场地</el-button>
    </div>

    <!-- 搜索 + 筛选 -->
    <div class="toolbar">
      <el-input v-model="keyword" placeholder="搜索编号 / 名称 / 位置" clearable style="width:260px"
                @input="page = 1">
        <template #prefix><span class="sch">⌕</span></template>
      </el-input>
      <el-select v-model="typeFilter" placeholder="全部类型" clearable style="width:140px" @change="page = 1">
        <el-option v-for="(l, k) in TYPE_LABEL" :key="k" :value="k" :label="l" />
      </el-select>
      <el-select v-model="statusFilter" placeholder="全部状态" clearable style="width:130px" @change="page = 1">
        <el-option value="open" label="开放中" />
        <el-option value="maintenance" label="维护中" />
        <el-option value="closed" label="已关闭" />
      </el-select>
      <el-select v-model="approvalFilter" placeholder="全部审批方式" clearable style="width:150px" @change="page = 1">
        <el-option value="0" label="即约即用" />
        <el-option value="1" label="需审批" />
      </el-select>
      <el-button v-if="hasFilter" text @click="resetFilters">清空筛选</el-button>
      <span class="spacer"></span>
      <span class="hint">结果 {{ total }} / {{ venues.length }}</span>
    </div>

    <el-table :data="paged" v-loading="loading" row-key="id" empty-text="没有符合条件的场地">
      <el-table-column label="场地" min-width="210">
        <template #default="{ row }">
          <div class="v-cell">
            <el-image v-if="row.image_url" :src="row.image_url" :preview-src-list="[row.image_url]"
                      fit="cover" class="thumb" preview-teleported />
            <div v-else class="thumb ph">无图</div>
            <div class="v-meta">
              <div class="v-name">{{ row.name }}</div>
              <div class="v-code">{{ row.code }}</div>
            </div>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="类型" width="100">
        <template #default="{ row }">
          <span class="type-pill">{{ TYPE_LABEL[row.type] || row.type }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="location" label="位置" min-width="140" />
      <el-table-column prop="capacity" label="容量" width="80" align="center" />
      <el-table-column label="审批" width="100">
        <template #default="{ row }">
          <el-tag :type="row.need_approval ? 'warning' : 'success'" effect="light">
            {{ row.need_approval ? '需审批' : '即约' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="开放时段" width="130">
        <template #default="{ row }">
          <span class="time-txt">{{ String(row.open_from || '08:00').slice(0, 5) }}–{{ String(row.open_to || '22:00').slice(0, 5) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="152">
        <template #default="{ row }">
          <el-tag v-if="row.in_maintenance" type="warning" effect="dark">维护中</el-tag>
          <el-tag v-else-if="row.status === 'open'" type="success" effect="dark">开放</el-tag>
          <el-tag v-else type="info" effect="dark">关闭</el-tag>
          <div v-if="!row.in_maintenance && row.next_maintenance" class="next-m">
            {{ fmtBrief(row.next_maintenance) }} 起维护
          </div>
        </template>
      </el-table-column>
      <!-- 不要 fixed="right"：Element Plus 的固定列在宽屏也会画出右侧分隔阴影线，
           看起来像状态列与操作列之间多了一根无关竖线；去掉后按表格宽度正常横向滚动即可。 -->
      <el-table-column v-if="isAdmin" label="操作" width="306">
        <template #default="{ row }">
          <el-button size="small" @click="toggleStatus(row)">{{ row.status === 'open' ? '关闭' : '开放' }}</el-button>
          <el-button size="small" @click="openMaintenance(row)">维护</el-button>
          <el-button size="small" type="success" plain @click="openCheckinCode(row)">签到码</el-button>
          <el-upload :show-file-list="false" accept="image/jpeg,image/png,image/webp"
                     :http-request="(opt) => uploadImage({ file: opt.file, row })" style="display:inline-block">
            <el-button size="small" type="primary" plain>{{ row.image_url ? '换图' : '上传图' }}</el-button>
          </el-upload>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager" v-if="total > pageSize">
      <el-pagination background layout="prev, pager, next, total" :total="total"
                     :page-size="pageSize" v-model:current-page="page" />
    </div>
    <div class="empty-box" v-if="!loading && !total">
      <span class="ico">▤</span>
      {{ hasFilter ? '没有符合条件的场地，试试清空筛选条件' : '还没有场地，点击右上角新增' }}
    </div>
  </div>

  <el-dialog v-model="showNew" title="新增场地" width="480">
    <el-form label-width="92px">
      <el-form-item label="场地编号"><el-input v-model="newVenue.code" placeholder="如 SEM-102" /></el-form-item>
      <el-form-item label="场地名称"><el-input v-model="newVenue.name" placeholder="如 明理楼 102 研讨室" /></el-form-item>
      <el-form-item label="类型">
        <el-select v-model="newVenue.type" style="width:100%">
          <el-option v-for="(l, k) in TYPE_LABEL" :key="k" :value="k" :label="l" />
        </el-select>
      </el-form-item>
      <el-form-item label="位置"><el-input v-model="newVenue.location" placeholder="如 明理楼 1 层" /></el-form-item>
      <el-form-item label="容纳人数"><el-input-number v-model="newVenue.capacity" :min="1" :max="200" /></el-form-item>
      <el-form-item label="预约需审批"><el-switch v-model="newVenue.need_approval" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="showNew = false">取消</el-button>
      <el-button type="primary" :loading="creating" @click="createVenue">创建场地</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="showMaint" :title="`为「${maintVenue?.name || ''}」登记维护窗口`" width="540">
    <el-form label-width="92px">
      <el-form-item label="开始时间">
        <el-date-picker v-model="maintForm.start" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                        format="YYYY-MM-DD HH:mm" :clearable="false" style="width:100%" />
      </el-form-item>
      <el-form-item label="结束时间">
        <el-date-picker v-model="maintForm.end" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                        format="YYYY-MM-DD HH:mm" :clearable="false" style="width:100%" />
      </el-form-item>
      <el-form-item label="维护原因">
        <el-input v-model="maintForm.reason" maxlength="60" placeholder="如 投影仪检修 / 社团活动占用" />
      </el-form-item>
    </el-form>
    <div class="maint-tip">
      <p>维护时段不会出现在小程序的可选空档里，已产生的预约不受影响。</p>
      <p>开始时间早于当前时刻则立即生效，列表状态列会变成「维护中」。</p>
      <p v-if="maintDuration">本次维护时长 <b>{{ maintDuration }}</b>。</p>
    </div>
    <template #footer>
      <el-button @click="showMaint = false">取消</el-button>
      <el-button type="primary" :loading="maintSaving" @click="submitMaintenance">确认登记</el-button>
    </template>
  </el-dialog>

  <!-- 签到码：管理员在场地现场张贴，学生用小程序「我的预约 → 场馆签到」核销 -->
  <el-dialog v-model="showQr" :title="`「${qrVenue?.name || ''}」签到码`" width="480" align-center>
    <div class="qr-wrap" v-loading="qrLoading">
      <div class="qr-days">
        <el-button size="small" :type="qrDayOffset === 0 ? 'primary' : 'default'"
                   @click="openCheckinCode(qrVenue, 0)">今天</el-button>
        <el-button size="small" :type="qrDayOffset === 1 ? 'primary' : 'default'"
                   @click="openCheckinCode(qrVenue, 1)">明天</el-button>
      </div>
      <div class="qr-box" v-html="qrSvg"></div>
      <div class="qr-code-text">{{ qrCode }}</div>
      <div class="qr-meta">{{ qrVenue?.code }} · {{ qrDate }} · 隔日自动失效</div>
      <p class="qr-tip">
        这张码是系统按「场地 + 日期 + 密钥」自动算出来的，不需要另外做图，也不用手工登记。<br />
        <b>模拟器扫码</b>：点「扫码」→ 选中本弹窗下载的 PNG 文件即可；<br />
        <b>真机扫码</b>：手机直接对着本弹窗里的二维码扫（需先在小程序右上角 ··· 打开调试）；<br />
        扫不了就点「复制签到码」，在小程序里点「粘贴」或手输 8 位码，效果完全一致。
      </p>
      <div class="qr-ops">
        <el-button size="small" @click="copyCode">复制签到码</el-button>
        <el-button size="small" type="primary" plain @click="downloadQr">下载二维码(PNG)</el-button>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 18px; }
.sch { color: #8B93A5; font-size: 16px; }
.v-cell { display: flex; align-items: center; gap: 12px; }
.thumb { width: 96px; height: 66px; border-radius: 8px; flex: 0 0 96px; border: 1px solid #E9EDF5; }
.thumb.ph {
  display: flex; align-items: center; justify-content: center;
  background: #F2F5FB; color: #AAB2C2; font-size: 11px;
}
.v-name { font-size: 14.5px; font-weight: 600; color: #1B2130; line-height: 1.4; }
.v-code { font-size: 12.5px; color: #8B93A5; margin-top: 3px; letter-spacing: .3px; }
.type-pill {
  background: #EFF4FB; color: #3056D3; border: 1px solid #DCE4F5;
  border-radius: 6px; padding: 2px 8px; font-size: 12.5px;
}
.time-txt { font-size: 13px; color: #4E5A73; font-variant-numeric: tabular-nums; }
.next-m { font-size: 12px; color: #B77A12; margin-top: 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.maint-tip {
  background: #FFF9EC; border: 1px solid #F5E4C3; border-radius: 8px;
  padding: 10px 14px; font-size: 13px; color: #5A6377; line-height: 1.9;
}
.maint-tip p { margin: 0; }
.maint-tip b { color: #2442A8; }
.pager { display: flex; justify-content: flex-end; margin-top: 16px; }

/* 签到码弹窗 */
.qr-wrap { text-align: center; padding: 4px 0 2px; }
.qr-days { display: flex; justify-content: center; gap: 8px; margin-bottom: 12px; }
.qr-ops { display: flex; justify-content: center; gap: 8px; }
.qr-box {
  width: 208px; height: 208px; margin: 0 auto 14px;
  border: 1px solid #E4E9F2; border-radius: 10px; padding: 8px; background: #FFF;
}
.qr-box :deep(svg) { width: 100%; height: 100%; display: block; }
.qr-code-text {
  font-size: 22px; font-weight: 800; letter-spacing: 3px; color: #1B2130;
  font-variant-numeric: tabular-nums;
  user-select: text; -webkit-user-select: text; cursor: text;
}
.qr-meta { font-size: 12.5px; color: #8B93A5; margin-top: 6px; }
.qr-tip {
  font-size: 12.5px; color: #5A6377; line-height: 1.8; text-align: left;
  background: #F5F8FE; border: 1px solid #E1E9F8; border-radius: 8px;
  padding: 10px 12px; margin: 14px 0 12px;
}
</style>
