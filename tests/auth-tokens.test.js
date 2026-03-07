const {
  generateToken,
  hashToken,
  issueSessionToken,
  issueJoinTicket,
  findUserBySessionToken,
  lookupUserIdByUsername,
} = require('../lib/auth-tokens');

describe('token helpers', () => {
  it('produces hex tokens of the expected length', () => {
    const token = generateToken();
    expect(token).toMatch(/^[0-9a-f]+$/);
    expect(token).toHaveLength(64);
  });

  it('hashes tokens with a consistent SHA-256 digest', () => {
    const sample = 'abc';
    const digest = hashToken(sample);
    expect(digest).toHaveLength(64);
    expect(hashToken(sample)).toBe(digest);
  });
});

describe('issueSessionToken', () => {
  const pool = { query: jest.fn() };

  beforeEach(() => {
    pool.query.mockReset();
    pool.query.mockResolvedValue({ rowCount: 1, rows: [] });
  });

  it('revokes old sessions and inserts a new token', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    pool.query.mockResolvedValueOnce({ rowCount: 1 });

    const result = await issueSessionToken(pool, 'user-abc');

    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(pool.query.mock.calls[0][0]).toContain('UPDATE auth_tokens');
    const insertCall = pool.query.mock.calls[1];
    expect(insertCall[0]).toContain('INSERT INTO auth_tokens');
    expect(insertCall[1][0]).toBe('user-abc');
    expect(insertCall[1][1]).toBe(hashToken(result.token));
    expect(result).toHaveProperty('token');
    expect(result).toHaveProperty('expires_at');
  });
});

describe('issueJoinTicket', () => {
  const pool = { query: jest.fn() };

  beforeEach(() => {
    pool.query.mockReset();
  });

  it('stores join tickets bound to a server_id', async () => {
    const ticketData = await issueJoinTicket(pool, 'user-1', 'server-x');
    expect(pool.query).toHaveBeenCalledTimes(1);
    const insertArgs = pool.query.mock.calls[0];
    expect(insertArgs[0]).toContain('INSERT INTO auth_tokens');
    expect(insertArgs[1][0]).toBe('user-1');
    expect(insertArgs[1][2]).toBe('server-x');
    expect(ticketData).toHaveProperty('ticket');
    expect(ticketData).toHaveProperty('expires_at');
  });
});

describe('findUserBySessionToken', () => {
  it('returns null when no matching token exists', async () => {
    const pool = { query: jest.fn().mockResolvedValue({ rowCount: 0 }) };
    const result = await findUserBySessionToken(pool, 'missing');
    expect(result).toBeNull();
  });

  it('returns the associated username and user_id for a valid token', async () => {
    const pool = {
      query: jest.fn().mockResolvedValue({
        rowCount: 1,
        rows: [{ user_id: 'user-3', username: 'tester' }],
      }),
    };
    const result = await findUserBySessionToken(pool, 'token-value');
    expect(result).toEqual({ user_id: 'user-3', username: 'tester' });
  });
});

describe('lookupUserIdByUsername', () => {
  it('returns null when the username is blank or missing', async () => {
    const pool = { query: jest.fn() };
    expect(await lookupUserIdByUsername(pool, '')).toBeNull();
    expect(await lookupUserIdByUsername(pool, null)).toBeNull();
  });

  it('looks up the uuid when the user exists', async () => {
    const pool = {
      query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ id: 'uuid-123' }] }),
    };
    expect(await lookupUserIdByUsername(pool, 'user1')).toBe('uuid-123');
    expect(pool.query).toHaveBeenCalledWith('SELECT id FROM users WHERE username = $1', [
      'user1',
    ]);
  });

  it('returns null if the username is unknown', async () => {
    const pool = { query: jest.fn().mockResolvedValue({ rowCount: 0 }) };
    expect(await lookupUserIdByUsername(pool, 'missing')).toBeNull();
  });
});
