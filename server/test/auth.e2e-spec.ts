import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './create-app';

/**
 * Full auth lifecycle against real Postgres:
 * register → me → refresh (rotation) → old-token reuse rejected → logout →
 * refresh after logout rejected.
 */
describe('Auth flow (e2e)', () => {
  let app: INestApplication;
  let http: any;

  const email = `e2e-auth-${Date.now()}@learnloop.dev`;
  const password = 'sup3r-secure-pw';
  let accessToken: string;
  let refreshToken: string;

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers a new learner and returns user + token pair in the envelope', async () => {
    const res = await request(http)
      .post('/auth/register')
      .send({ email, name: 'E2E Tester', password })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({ email, name: 'E2E Tester', role: 'LEARNER' });
    expect(res.body.data.tokens.accessToken).toBeDefined();
    expect(res.body.data.tokens.refreshToken).toBeDefined();

    accessToken = res.body.data.tokens.accessToken;
    refreshToken = res.body.data.tokens.refreshToken;
  });

  it('rejects registering the same email twice', async () => {
    const res = await request(http)
      .post('/auth/register')
      .send({ email, name: 'Dup', password })
      .expect(409);

    expect(res.body.success).toBe(false);
    expect(res.body.error.statusCode).toBe(409);
  });

  it('rejects a bad password on login with 401', async () => {
    await request(http).post('/auth/login').send({ email, password: 'wrong-pass' }).expect(401);
  });

  it('logs in and serves /auth/me with the access token', async () => {
    const login = await request(http).post('/auth/login').send({ email, password }).expect(200);
    accessToken = login.body.data.tokens.accessToken;
    refreshToken = login.body.data.tokens.refreshToken;

    const me = await request(http)
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(me.body.data.email).toBe(email);
  });

  it('rejects /auth/me without a token', async () => {
    await request(http).get('/auth/me').expect(401);
  });

  it('rotates the refresh token: new pair works, the OLD refresh token is dead', async () => {
    const oldRefreshToken = refreshToken;

    const res = await request(http)
      .post('/auth/refresh')
      .send({ refreshToken: oldRefreshToken })
      .expect(200);

    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.refreshToken).toBeDefined();
    expect(res.body.data.refreshToken).not.toBe(oldRefreshToken);
    accessToken = res.body.data.accessToken;
    refreshToken = res.body.data.refreshToken;

    // Reusing the rotated-out token must fail (reuse detection)...
    await request(http).post('/auth/refresh').send({ refreshToken: oldRefreshToken }).expect(403);

    // ...and reuse detection revokes the whole session, so even the NEW
    // refresh token is now dead until the user logs in again.
    await request(http).post('/auth/refresh').send({ refreshToken }).expect(403);
  });

  it('logout revokes the refresh token', async () => {
    const login = await request(http).post('/auth/login').send({ email, password }).expect(200);
    accessToken = login.body.data.tokens.accessToken;
    refreshToken = login.body.data.tokens.refreshToken;

    await request(http)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    await request(http).post('/auth/refresh').send({ refreshToken }).expect(403);
  });
});
