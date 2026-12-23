import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { sqliteClient } from '../db/index.js';

export const healthRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (_request, reply) => {
    let dbStatus = 'connected';
    try {
      await sqliteClient.execute('SELECT 1');
    } catch {
      dbStatus = 'disconnected';
    }

    return reply.send({
      status: 'healthy',
      version: '1.0.0',
      uptime: process.uptime(),
      database: dbStatus,
      timestamp: new Date().toISOString(),
    });
  });
};
