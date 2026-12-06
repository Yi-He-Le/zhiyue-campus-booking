const express = require('express');
const { errorHandler } = require('./db');
const { authRequired } = require('./middleware/auth');

const app = express();
app.use(express.json());

// 健康检查（部署探活用）
app.get('/api/health', (req, res) => res.json({ code: 0, message: 'ok', data: { ts: Date.now() } }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/venues'));
app.use('/api', require('./routes/bookings'));
app.use('/api', require('./routes/ai'));
app.use('/api', require('./routes/admin'));
app.use('/api', require('./routes/uploads'));

// local 存储适配器：本地磁盘对象的静态访问（cos/oss 驱动时对象直接走云厂商域名）
app.use('/uploads', express.static(require('path').join(__dirname, '../uploads')));

// 兜底 404
app.use((req, res) => res.status(404).json({ code: 404, message: '接口不存在', data: null }));

app.use(errorHandler);

module.exports = app;
