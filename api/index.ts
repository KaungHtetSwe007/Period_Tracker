import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';

let appPromise: Promise<FastifyInstance> | null = null;

async function getApp(): Promise<FastifyInstance> {
  if (!appPromise) {
    const config = loadConfig({
      ...process.env,
      // Vercel runs behind its own edge reverse proxy (1 hop)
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

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const app = await getApp();
  app.server.emit('request', req, res);
}
