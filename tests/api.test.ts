import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import health from '../api/health';
import analytics from '../api/ai/analytics';

const app = express();
app.use(express.json());
app.all('/api/health', (req, res) => health(req, res));
app.all('/api/ai/analytics', (req, res) => analytics(req, res));

describe('API integration', () => {
  it('GET /api/health is ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
  it('rejects GET on the analytics endpoint', async () => {
    const res = await request(app).get('/api/ai/analytics');
    expect(res.status).toBe(405);
  });
});
