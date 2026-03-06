# MCLR-Backend

This service exposes a tiny authentication API backed by PostgreSQL. It currently supports signing up with `username`, `email`, and `password`, then logging in to receive the confirmed `username` in response.

## Getting started

1. Copy `.env.example` to `.env` and customize the values. You must point `DATABASE_URL` at a PostgreSQL instance (the default connects to `postgres` on `localhost:5432`).
2. Install dependencies if you haven’t already:
   ```bash
   npm install
   ```
3. Create the `users` table (run these statements through `psql` or your preferred client):
   ```sql
   CREATE TABLE IF NOT EXISTS users (
     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     username TEXT NOT NULL UNIQUE,
     email TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
   );
   ```
   > `gen_random_uuid()` requires the `pgcrypto` extension; enable it with `CREATE EXTENSION IF NOT EXISTS pgcrypto;`.
4. Start the server:
   ```bash
   npm run dev
   ```

## API

| Endpoint | Method | Description |
| --- | --- | --- |
| `GET /` | `GET` | Simple health check returning `{"status":"healthy"}` |
| `POST /signup` | `POST` | Creates a new user. Body must include `username`, `email`, and `password`. Returns `{ "username": "..." }` on success. |
| `POST /login` | `POST` | Authenticates using `email` and `password`. Returns `{ "username": "..." }` if the credentials are valid. |
| `GET /admin/users` | `GET` | Returns every user record (id, username, email, created_at). Requires the `X-Admin-Secret` header to match `ADMIN_SECRET`. |

### Validation notes

- `email` must follow a basic format (`something@domain.tld`).
- Passwords must be at least 6 characters.
- Duplicate usernames or emails produce a `409 Conflict`.

## Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. |
| `DATABASE_SSL` | Set to `1` to enable SSL (adds `ssl: { rejectUnauthorized: false }`). |
| `PORT` | HTTP port used by the Express server (defaults to `4000`). |
| `ADMIN_SECRET` | Secret required to call `/admin/users`. Keep it private and never commit it. |

## Python helper

`scripts/client.py` demonstrates calling the API from Python. It can:

- register a user via `signup`.
- log in using `email` and `password`, printing the returned `username`.
- hit `/admin/users` when you supply `--admin-secret` (or set `ADMIN_SECRET` in your environment) to retrieve the full list of users.

Install dependencies with `pip install requests` and run `python scripts/client.py --help` to see usage notes.
