const crypto = require('crypto');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const JOIN_TTL_MS = 30 * 1000;

function generateToken() {
  const buf = crypto.randomBytes(32);
  buf.writeUInt16BE(6310, 30);
  return buf.toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function revokeActiveSessionTokens(pool, userId) {
  await pool.query(
    `
    UPDATE auth_tokens
    SET revoked = true
    WHERE user_id = $1 AND token_type = 'session' AND revoked = false
    `,
    [userId]
  );
}

async function issueSessionToken(pool, userId) {
  await revokeActiveSessionTokens(pool, userId);
  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await pool.query(
    `
    INSERT INTO auth_tokens (user_id, token_hash, token_type, expires_at)
    VALUES ($1, $2, 'session', $3)
    `,
    [userId, tokenHash, expiresAt.toISOString()]
  );
  return { token, expires_at: expiresAt.toISOString() };
}

async function issueJoinTicket(pool, userId, serverId) {
  const ticket = generateToken();
  const ticketHash = hashToken(ticket);
  const expiresAt = new Date(Date.now() + JOIN_TTL_MS);
  await pool.query(
    `
    INSERT INTO auth_tokens (user_id, token_hash, token_type, server_id, expires_at)
    VALUES ($1, $2, 'join', $3, $4)
    `,
    [userId, ticketHash, serverId, expiresAt.toISOString()]
  );
  return { ticket, expires_at: expiresAt.toISOString() };
}

async function findUserBySessionToken(pool, token) {
  if (!token) {
    return null;
  }
  const tokenHash = hashToken(token);
  const result = await pool.query(
    `
    SELECT users.id AS user_id, users.username
    FROM auth_tokens
    JOIN users ON users.id = auth_tokens.user_id
    WHERE auth_tokens.token_hash = $1
      AND auth_tokens.token_type = 'session'
      AND auth_tokens.revoked = false
      AND auth_tokens.expires_at > NOW()
    `,
    [tokenHash]
  );

  if (result.rowCount === 0) {
    return null;
  }

  return result.rows[0];
}

async function lookupUserIdByUsername(pool, username) {
  if (!username) {
    return null;
  }
  const normalizedUsername = username.trim();
  if (!normalizedUsername) {
    return null;
  }
  const result = await pool.query(
    'SELECT id FROM users WHERE username = $1',
    [normalizedUsername]
  );
  return result.rowCount === 0 ? null : result.rows[0].id;
}

module.exports = {
  generateToken,
  hashToken,
  issueSessionToken,
  issueJoinTicket,
  findUserBySessionToken,
  lookupUserIdByUsername,
};
