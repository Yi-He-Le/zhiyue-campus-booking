// PM2 常驻配置：npm install -g pm2 && pm2 start deploy/ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'zhiyue-api',
      cwd: './server',
      script: 'src/server.js',
      instances: 1,          // 定时任务在进程内，保持单实例避免重复扫描
      exec_mode: 'fork',
      max_memory_restart: '300M',
      env: { NODE_ENV: 'production' },
      error_file: './logs/zhiyue-error.log',
      out_file: './logs/zhiyue-out.log',
      time: true,
    },
  ],
};
