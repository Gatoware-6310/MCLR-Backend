const request = require('supertest');

jest.mock('../lib/auth-tokens', () => ({
  issueSessionToken: jest.fn(),
  issueJoinTicket: jest.fn(),
  findUserBySessionToken: jest.fn(),
  lookupUserIdByUsername: jest.fn(),
  hashToken: jest.fn(),
}));

const { findUserBySessionToken } = require('../lib/auth-tokens');
const app = require('../index');

describe('GET /me', () => {
  afterEach(() => {
    findUserBySessionToken.mockReset();
  });

  it('returns the account info when the session token is valid', async () => {
    findUserBySessionToken.mockResolvedValue({
      user_id: 'user-123',
      username: 'tester',
    });

    const res = await request(app)
      .get('/me')
      .set('Authorization', 'Bearer good-token');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      uuid: 'user-123',
      username: 'tester',
      skin: '/skin/tester',
    });
  });

  it('rejects missing tokens', async () => {
    const res = await request(app).get('/me');
    expect(res.status).toBe(403);
  });

  it('rejects invalid or expired tokens', async () => {
    findUserBySessionToken.mockResolvedValue(null);

    const res = await request(app)
      .get('/me')
      .set('Authorization', 'Bearer invalid');

    expect(res.status).toBe(403);
  });
});
