/**
 * 真机图片兜底：微信基础库 3.8.7+ 在开发版/预览版会拦截 <image> 和页面里的 http 图片，
 * 但 wx.request 在「打开调试」后可以正常拿到同域后端资源。
 * 这里把后端返回的 http 图片先下载成 ArrayBuffer，写入小程序本地用户目录，
 * 页面用本地临时文件路径当背景图显示——不再受 http/HTTPS 限制，也自带本地缓存。
 */
const DIR = `${wx.env.USER_DATA_PATH}/img-cache`;

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 确保缓存目录存在（不同基础库 mkdirSync 参数支持略有差异，失败不抛出）。 */
function ensureDir(fs) {
  try {
    fs.accessSync(DIR);
  } catch (e) {
    try { fs.mkdirSync(DIR, true); } catch (_e) { /* 目录已存在或已创建 */ }
  }
}

const memo = {};

/**
 * 把远程图片转成本地文件路径；失败返回 ''（页面保留占位色块，不影响其余内容）。
 * @param {string} url 后端返回的图片地址
 * @returns {Promise<string>}
 */
function resolve(url) {
  if (!url) return Promise.resolve('');
  if (!/^https?:\/\//i.test(url)) return Promise.resolve(url);
  if (memo[url]) return Promise.resolve(memo[url]);
  const fs = wx.getFileSystemManager();
  const clean = url.split('?')[0];
  const extMatch = clean.match(/\.(jpe?g|png|webp|gif)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  const file = `${DIR}/${hash(url)}.${ext}`;
  try {
    fs.accessSync(file);
    memo[url] = file;
    return Promise.resolve(file);
  } catch (e) { /* 未缓存，下面下载 */ }

  return new Promise((resolvePath) => {
    wx.request({
      url,
      method: 'GET',
      responseType: 'arraybuffer',
      success(res) {
        if (res.statusCode !== 200 || !res.data || !res.data.byteLength) {
          resolvePath('');
          return;
        }
        try {
          ensureDir(fs);
          fs.writeFileSync(file, res.data);
          memo[url] = file;
          resolvePath(file);
        } catch (e) {
          // 写本地文件失败时退回 data URL：同样不经过网络图片请求，<image> 可直接渲染
          try {
            resolvePath(`data:image/${ext};base64,${wx.arrayBufferToBase64(res.data)}`);
          } catch (err) {
            resolvePath('');
          }
        }
      },
      fail() { resolvePath(''); },
    });
  });
}

module.exports = { resolve };
