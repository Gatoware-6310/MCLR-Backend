require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { MIN_PASSWORD_LENGTH, validateEmail } = require('./lib/utils');
const {
  issueSessionToken,
  issueJoinTicket,
  findUserBySessionToken,
  lookupUserIdByUsername,
  hashToken,
} = require('./lib/auth-tokens');
const {
  ensureSkinsDirectory,
  DEFAULT_SKIN_RELATIVE,
  resolveSkinDiskPath,
} = require('./lib/skins');
const { changeUserSkin } = require('./lib/skin-service');

ensureSkinsDirectory();

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/x-png'];
    cb(null, allowed.includes(file.mimetype));
  },
});

const poolConfig = {
  connectionString: process.env.DATABASE_URL,
};

if (process.env.DATABASE_SSL === '1') {
  poolConfig.ssl = { rejectUnauthorized: false };
}

const pool = new Pool(poolConfig);
const ADMIN_SECRET = process.env.ADMIN_SECRET;

function errorResponse(res, status, message) {
  return res.status(status).json({ error: message });
}

app.get('/', (req, res) => {
  res.json({ status: 'healthy' });
});

app.post('/signup', async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return errorResponse(res, 400, 'username, email, and password are required');
  }

  if (!validateEmail(email)) {
    return errorResponse(res, 400, 'email must be valid');
  }

  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return errorResponse(
      res,
      400,
      `password must be at least ${MIN_PASSWORD_LENGTH} characters`
    );
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const insertUser = await pool.query(
      `
      INSERT INTO users (username, email, password_hash, created_at)
      VALUES ($1, $2, $3, NOW())
      RETURNING id, username
      `,
      [username.trim(), email.toLowerCase().trim(), passwordHash]
    );

    const user = insertUser.rows[0];
    const session = await issueSessionToken(pool, user.id);

    res.status(201).json({
      username: user.username,
      token: session.token,
      token_expires_at: session.expires_at,
    });
  } catch (error) {
    if (error.code === '23505') {
      return errorResponse(res, 409, 'a user with that email or username already exists');
    }
    console.error('signup error', error);
    return errorResponse(res, 500, 'unable to create user');
  }
});

app.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return errorResponse(res, 400, 'email and password are required');
  }

  try {
    const result = await pool.query(
      'SELECT id, username, password_hash FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );

    if (result.rowCount === 0) {
      return errorResponse(res, 401, 'invalid credentials');
    }

    const user = result.rows[0];
    const passwordMatches = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatches) {
      return errorResponse(res, 401, 'invalid credentials');
    }

    const session = await issueSessionToken(pool, user.id);

    res.json({
      username: user.username,
      token: session.token,
      token_expires_at: session.expires_at,
    });
  } catch (error) {
    console.error('login error', error);
    return errorResponse(res, 500, 'unable to log in');
  }
});

app.post('/request_join_ticket', async (req, res) => {
  const { token, server_id } = req.body;
  const normalizedServerId = typeof server_id === 'string' ? server_id.trim() : '';

  if (!token || !normalizedServerId) {
    return errorResponse(res, 400, 'token and server_id are required');
  }

  try {
    const sessionUser = await findUserBySessionToken(pool, token);
    if (!sessionUser) {
      return errorResponse(res, 401, 'invalid session token');
    }

    const joinTicket = await issueJoinTicket(pool, sessionUser.user_id, normalizedServerId);

    res.json({
      username: sessionUser.username,
      user_id: sessionUser.user_id,
      server_id: normalizedServerId,
      ticket: joinTicket.ticket,
      ticket_expires_at: joinTicket.expires_at,
    });
  } catch (error) {
    console.error('request join ticket error', error);
    return errorResponse(res, 500, 'unable to create join ticket');
  }
});

app.post('/verify_join_ticket', async (req, res) => {
  const { ticket, server_id, username, user_id } = req.body;
  const normalizedServerId = typeof server_id === 'string' ? server_id.trim() : '';

  if (!ticket || !normalizedServerId) {
    return errorResponse(res, 400, 'ticket and server_id are required');
  }

  if (!username && !user_id) {
    return errorResponse(res, 400, 'username or user_id is required');
  }

  try {
    let targetUserId = user_id;
    if (!targetUserId) {
      targetUserId = await lookupUserIdByUsername(pool, username);
      if (!targetUserId) {
        return errorResponse(res, 404, 'unknown username');
      }
    }

    const ticketHash = hashToken(ticket);
    const result = await pool.query(
      `
      SELECT id
      FROM auth_tokens
      WHERE token_hash = $1
        AND token_type = 'join'
        AND user_id = $2
        AND server_id = $3
        AND revoked = false
        AND used = false
        AND expires_at > NOW()
      `,
      [ticketHash, targetUserId, normalizedServerId]
    );

    if (result.rowCount === 0) {
      return errorResponse(res, 401, 'invalid join ticket');
    }

    await pool.query(
      `
      UPDATE auth_tokens
      SET used = true
      WHERE id = $1
      `,
      [result.rows[0].id]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('verify join ticket error', error);
    return errorResponse(res, 500, 'unable to verify join ticket');
  }
});

app.post('/change_skin', upload.single('skin'), async (req, res) => {
  try {
    const relativePath = await changeUserSkin(pool, req.body.token, req.file);
    res.json({
      success: true,
      skin_path: relativePath,
    });
  } catch (error) {
    const status = error.message === 'invalid session token' ? 401 : 400;
    return errorResponse(res, status, error.message);
  }
});

function extractSessionToken(req) {
  const header = req.header('authorization');
  if (header && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7);
  }
  if (req.query && typeof req.query.token === 'string') {
    return req.query.token;
  }
  return null;
}

async function sendSkinFile(res, skinPath) {
  const diskPath = await resolveSkinDiskPath(skinPath || DEFAULT_SKIN_RELATIVE);
  res.type('image/png');
  res.sendFile(diskPath, (err) => {
    if (err && !res.headersSent) {
      console.error('skin send error', err);
      errorResponse(res, 500, 'unable to send skin');
    }
  });
}

async function sendSkinForUser(res, column, value) {
  if (!value) {
    return errorResponse(res, 400, `${column} is required`);
  }

  try {
    const result = await pool.query(
      `SELECT skin_path FROM users WHERE ${column} = $1`,
      [value]
    );

    if (result.rowCount === 0) {
      return errorResponse(res, 404, 'user not found');
    }

    await sendSkinFile(res, result.rows[0].skin_path);
  } catch (error) {
    console.error('skin lookup error', error);
    return errorResponse(res, 500, 'unable to retrieve skin');
  }
}

app.get('/users/:username/skin', async (req, res) =>
  sendSkinForUser(res, 'username', req.params.username)
);

app.get('/skin/:username', async (req, res) =>
  sendSkinForUser(res, 'username', req.params.username)
);

app.get('/users/id/:uuid/skin', async (req, res) =>
  sendSkinForUser(res, 'id', req.params.uuid)
);

app.get('/me', async (req, res) => {
  const token = extractSessionToken(req);
  if (!token) {
    return errorResponse(res, 403, 'invalid session token');
  }

  try {
    const sessionUser = await findUserBySessionToken(pool, token);
    if (!sessionUser) {
      return errorResponse(res, 403, 'invalid session token');
    }

    res.json({
      uuid: sessionUser.user_id,
      username: sessionUser.username,
      skin: `/skin/${sessionUser.username}`,
    });
  } catch (error) {
    console.error('me endpoint error', error);
    return errorResponse(res, 500, 'unable to resolve user');
  }
});

app.get('/uuid_to_user', async (req, res) => {
  const { uuid } = req.query;
  if (!uuid) {
    return errorResponse(res, 400, 'uuid query parameter is required');
  }

  try {
    const result = await pool.query(
      'SELECT username FROM users WHERE id = $1',
      [uuid]
    );

    if (result.rowCount === 0) {
      return errorResponse(res, 404, 'user not found');
    }

    res.json({ username: result.rows[0].username });
  } catch (error) {
    console.error('uuid_to_user error', error);
    return errorResponse(res, 500, 'unable to look up username');
  }
});

app.get('/user_to_uuid', async (req, res) => {
  const { username } = req.query;
  if (!username) {
    return errorResponse(res, 400, 'username query parameter is required');
  }
  const normalizedUsername = username.trim();
  if (!normalizedUsername) {
    return errorResponse(res, 400, 'username query parameter is required');
  }

  try {
    const result = await pool.query(
      'SELECT id FROM users WHERE username = $1',
      [normalizedUsername]
    );

    if (result.rowCount === 0) {
      return errorResponse(res, 404, 'user not found');
    }

    res.json({ user_id: result.rows[0].id });
  } catch (error) {
    console.error('user_to_uuid error', error);
    return errorResponse(res, 500, 'unable to look up uuid');
  }
});

app.get('/admin/users', async (req, res) => {
  if (!ADMIN_SECRET) {
    return errorResponse(res, 503, 'admin endpoint is disabled');
  }

  const providedSecret = req.header('x-admin-secret');
  if (!providedSecret || providedSecret !== ADMIN_SECRET) {
    return errorResponse(res, 403, 'invalid admin credentials');
  }

  try {
    const result = await pool.query(
      'SELECT id, username, email, created_at FROM users ORDER BY created_at DESC'
    );
    res.json({ users: result.rows });
  } catch (error) {
    console.error('admin fetch error', error);
    return errorResponse(res, 500, 'unable to fetch users');
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return errorResponse(res, 413, 'skin file is too large');
    }
    return errorResponse(res, 400, 'skin upload failed');
  }
  next(err);
});

const PORT = process.env.PORT || 4000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`auth service listening on port ${PORT}`);
  });
}

module.exports = app;
