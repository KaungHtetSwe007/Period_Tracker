import { buildApp } from '../dist/app.js';
import { loadConfig } from '../dist/config/env.js';

let appPromise = null;

async function getApp() {
  if (!appPromise) {
    const config = loadConfig({
      ...process.env,
      TRUST_PROXY: process.env.TRUST_PROXY ?? '1',
      CORS_ORIGINS: process.env.CORS_ORIGINS ?? '*',
    });
    appPromise = buildApp({ config }).then(async (app) => {
      await app.ready();
      return app;
    });
  }
  return appPromise;
}

export default async function handler(req, res) {
  const app = await getApp();
  app.server.emit('request', req, res);
}
