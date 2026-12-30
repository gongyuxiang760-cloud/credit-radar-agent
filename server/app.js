import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.js';
import { attachUser, sameOriginGuard } from './lib/auth.js';
import router from './routes/api.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(attachUser);
  app.use(sameOriginGuard);
  app.use('/api', router);
  app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在' }));

  const publicDir = path.join(config.root, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.use((err, req, res, _next) => {
    const code = err.code || '';
    const status = code === 'LIMIT_FILE_SIZE' ? 413
      : code === 'UNSUPPORTED_FILE' || code === 'OCR_REQUIRED' || code === 'EMPTY_TEXT' ? 422
      : 500;
    if (status >= 500) console.error('[server]', err);
    res.status(status).json({
      error: code === 'LIMIT_FILE_SIZE' ? `文件超过 ${Math.round(config.uploadLimitBytes / 1024 / 1024)}MB 限制` : err.message,
      code: code || undefined,
    });
  });

  return app;
}
