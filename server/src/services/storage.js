/**
 * 可插拔对象存储层（作业三任务 6：签到照片、场地图片走对象存储，二进制不进数据库）。
 *
 * 设计：三适配器、配置驱动、零硬依赖——
 *   STORAGE_DRIVER=local  本地磁盘（默认；开发环境，静态由 /uploads 提供）
 *   STORAGE_DRIVER=cos    腾讯云 COS（微信云托管部署时 SDK 环境变量自动注入，同一个适配器）
 *   STORAGE_DRIVER=oss    阿里云 OSS
 * cos/oss 的 SDK 按需 require：不装 SDK、不配密钥也能本地跑通全部功能（PPT：规模收得回来）。
 * 切云存储 = .env 改两行 + npm i 对应 SDK，代码零改动。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const cfg = require('../config');

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** 生成不带二义性的对象键：uploads/<业务前缀>/<日期>/<随机串>.<扩展名> */
function buildKey(prefix, mimetype) {
  const ext = MIME_EXT[mimetype] || 'bin';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(8).toString('hex');
  return `uploads/${prefix}/${day}/${rand}.${ext}`;
}

/** 校验文件头（magic number），防止改后缀名的伪装文件。 */
function sniffMime(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// ---------- local 适配器 ----------
function saveLocal(key, buf) {
  const abs = path.join(__dirname, '../../', key);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf);
  const base = cfg.storage.publicBaseUrl || '';
  return { url: `${base}/${key}`, key };
}

// ---------- cos 适配器（腾讯云 COS / 微信云托管内置对象存储）----------
let cosClient = null;
async function saveCos(key, buf, mimetype) {
  if (!cosClient) {
    const CosSdk = require('cos-nodejs-sdk-v5'); // 按需加载：未安装时选 cos 驱动会得到明确报错
    cosClient = new CosSdk({
      SecretId: cfg.storage.cosSecretId,
      SecretKey: cfg.storage.cosSecretKey,
    });
  }
  await cosClient.putObject({
    Bucket: cfg.storage.cosBucket,
    Region: cfg.storage.cosRegion,
    Key: key,
    Body: buf,
    ContentType: mimetype,
  });
  const base = (cfg.storage.publicBaseUrl || '').replace(/\/$/, '');
  if (base) return { url: `${base}/${key}`, key };
  return { url: `https://${cfg.storage.cosBucket}.cos.${cfg.storage.cosRegion}.myqcloud.com/${key}`, key };
}

// ---------- oss 适配器（阿里云 OSS）----------
let ossClient = null;
async function saveOss(key, buf, mimetype) {
  if (!ossClient) {
    const OSS = require('ali-oss'); // 按需加载
    ossClient = new OSS({
      region: cfg.storage.ossRegion,
      accessKeyId: cfg.storage.ossAccessKeyId,
      accessKeySecret: cfg.storage.ossAccessKeySecret,
      bucket: cfg.storage.ossBucket,
    });
  }
  await ossClient.put(key, buf, { mime: mimetype });
  const base = (cfg.storage.publicBaseUrl || '').replace(/\/$/, '');
  if (base) return { url: `${base}/${key}`, key };
  return { url: `https://${cfg.storage.ossBucket}.${cfg.storage.ossRegion}.aliyuncs.com/${key}`, key };
}

/**
 * 统一入口：保存一张图片，返回可公开访问的 { url, key }。
 * @param {Buffer} buf        文件二进制
 * @param {string} mimetype   客户端声明的 MIME（仍会做 magic number 复核）
 * @param {string} prefix     业务前缀：checkin-photo / venue-image
 */
async function saveImage(buf, mimetype, prefix) {
  const sniffed = sniffMime(buf);
  if (!sniffed) throw Object.assign(new Error('文件内容不是可识别的图片'), { bizCode: 1001 });
  const mime = sniffed; // 以文件头为准，不信任客户端 MIME
  const key = buildKey(prefix, mime);
  switch (cfg.storage.driver) {
    case 'cos': return saveCos(key, buf, mime);
    case 'oss': return saveOss(key, buf, mime);
    case 'local':
    default: return saveLocal(key, buf);
  }
}

module.exports = { saveImage, sniffMime };
