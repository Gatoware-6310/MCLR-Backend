require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { MIN_PASSWORD_LENGTH, validateEmail } = require('./lib/utils');

const app = express();
app.use(express.json());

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
    const result = await pool.query(
      `
      INSERT INTO users (username, email, password_hash, created_at)
      VALUES ($1, $2, $3, NOW())
      RETURNING username
    `,
      [username.trim(), email.toLowerCase().trim(), passwordHash]
    );

    res.status(201).json({ username: result.rows[0].username });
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
      'SELECT username, password_hash FROM users WHERE email = $1',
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

    res.json({ username: user.username });
  } catch (error) {
    console.error('login error', error);
    return errorResponse(res, 500, 'unable to log in');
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

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
  console.log(`auth service listening on port ${PORT}`);
  // console.log('ADMIN_SECRET', ADMIN_SECRET);
});
