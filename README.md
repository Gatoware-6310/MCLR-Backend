# MCLR-Backend

Minimal authentication service for Minecraft: Legacy Reborn with PostgreSQL-backed sessions and short-lived join tickets.

## Getting started

1. Copy `.env.example` to `.env` and point `DATABASE_URL` at your PostgreSQL instance (default: `postgres` on `localhost:5432`). Adjust `DATABASE_SSL` if needed.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the required SQL through `psql` to enable `pgcrypto`, ensure the `users` table exists, and create the `auth_tokens` table with its indexes:
   ```sql
   -- make gen_random_uuid() available
   CREATE EXTENSION IF NOT EXISTS pgcrypto;

   -- existing users table (keep definition exactly as shown)
   CREATE TABLE IF NOT EXISTS users (
     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     username TEXT NOT NULL UNIQUE,
     email TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
   );

   -- token store that powers both the main session and join ticket flows
   CREATE TABLE auth_tokens (
       id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       token_hash text NOT NULL,
       token_type text NOT NULL CHECK (token_type IN ('session', 'join')),
       server_id text,
       expires_at timestamptz NOT NULL,
       used boolean NOT NULL DEFAULT false,
       revoked boolean NOT NULL DEFAULT false,
       created_at timestamptz NOT NULL DEFAULT now()
   );

   CREATE INDEX idx_auth_tokens_user_id ON auth_tokens(user_id);
   CREATE INDEX idx_auth_tokens_token_type ON auth_tokens(token_type);
   CREATE INDEX idx_auth_tokens_expires_at ON auth_tokens(expires_at);
   CREATE INDEX idx_auth_tokens_server_id ON auth_tokens(server_id);

   CREATE UNIQUE INDEX uq_auth_tokens_one_active_session_per_user
   ON auth_tokens(user_id, token_type)
   WHERE token_type = 'session' AND revoked = false;

   ALTER TABLE users
   ADD COLUMN skin_path text NOT NULL DEFAULT 'skins/steve.png';
   ```
4. Ensure the `skins/` directory lives in the project root and contains `skins/steve.png`; the service will create the directory automatically but fails fast if the default skin is missing.
   ```bash
   ls skins/steve.png
   ```
5. Start the server:
   ```bash
   npm run dev
   ```

## Auth overview

- **Main session tokens** are cryptographically random, hashed in the database, expire after **7 days**, and are stored in `auth_tokens` with `token_type = 'session'`. Only one non-revoked session token exists per user thanks to the partial unique index.
- **Join tickets** are ultra-short-lived (≈30 seconds), include the intended `server_id`, and also live in `auth_tokens` with `token_type = 'join'`. They are hashed before storage and marked `used` as soon as a server verifies them.
- **Game servers never see** the long-lived session token; clients exchange it for a one-time join ticket before every server join. That design keeps the reuse-sensitive session token off third-party services and limits the window of abuse to tens of seconds.
- `auth_tokens.used`/`revoked` columns prevent replay, and `expires_at` enforces TTLs without manual cleanup.

## API

| Endpoint | Method | Description |
| --- | --- | --- |
| `GET /` | `GET` | Health check, returns `{"status":"healthy"}`. |
| `POST /signup` | `POST` | Create a new user. Body: `username`, `email`, `password`. Returns `{ "username", "token", "token_expires_at" }` with the hashed session token lifetime. |
| `POST /login` | `POST` | Authenticate with `email` and `password`. Invalidates any prior session token and returns `{ "username", "token", "token_expires_at" }`. |
| `POST /request_join_ticket` | `POST` | Call this before joining a game server. Body: `token` (main session token) and `server_id`. Returns a time-limited join ticket in `{ "ticket", "ticket_expires_at", "server_id", "username", "user_id" }`. |
| `POST /verify_join_ticket` | `POST` | Game servers call this to redeem a join ticket. Body: `ticket`, `server_id`, and either `username` or `user_id`. Marks the ticket as used and replies `{ "success": true }` on success. |
| `GET /uuid_to_user` | `GET` | Query param `uuid`. Returns `{ "username" }`. |
| `GET /user_to_uuid` | `GET` | Query param `username`. Returns `{ "user_id" }`. |
| `GET /admin/users` | `GET` | Protected by `X-Admin-Secret`. Returns `users` list (id, username, email, created_at). |
| `POST /change_skin` | `POST` | Authenticated via the main session token; send multipart form (`token` + `skin` PNG). Saves `skins/<user_id>.png` and returns `{ "success": true, "skin_path": "skins/<user_id>.png" }`. |
| `GET /users/:username/skin` | `GET` | Returns the username's skin PNG (`skins/<uuid>.png` or the default). |
| `GET /skin/:username` | `GET` | Alias for `/users/:username/skin`. |
| `GET /users/id/:uuid/skin` | `GET` | Same as above but looks up the skin by UUID. |
| `GET /me` | `GET` | Authenticated (Bearer token or `token` query) returns `{ "uuid", "username", "skin" }`. |

### Join ticket flow

1. Client holds the main session token returned by `/signup` or `/login` but never shares it with game servers.
2. Before each game join, client calls `/request_join_ticket` with the session token and the target `server_id`. Backend validates the session token and issues a hashed join ticket that expires in ~30 seconds.
3. Game server receives the join ticket from the client and calls `/verify_join_ticket`, supplying the ticket, the server identifier, and who the user claims to be (UUID or username). On success, the ticket is marked `used` so it cannot be replayed.

## Skin management

- Skins live on disk inside the project-root `skins/` directory. Uploaded PNGs (64×64 or 64×32) are saved as `skins/<uuid>.png`, and that relative path is persisted in `users.skin_path`.
- `skins/steve.png` must exist before the service starts. The backend creates the `skins/` directory automatically but fails fast with a clear error if the default skin is missing. Keep `skins/steve.png` in place and never remove it from the repo.
- `POST /change_skin` accepts the authenticated user's main session token plus a multipart `skin` PNG file. The endpoint writes `skins/<user_id>.png`, updates the `users.skin_path` column, and returns the stored path. Only the session token (not username or password) authorizes this update.
- `GET /users/:username/skin` and `GET /users/id/:uuid/skin` resolve `skin_path` inside the `skins/` directory, serve the PNG, and fall back to `skins/steve.png` when a custom file is missing.
- Uploads depend on the new `multer` (multipart parsing) and `pngjs` (image validation) packages that `npm install` already pulls.

### Self profile

Authenticated clients call `GET /me` with a Bearer session token (or `token` query) to learn their UUID, username, and the public skin URL. Example:

```
GET /me
Authorization: Bearer <session-token>
```

```json
{
  "uuid": "c0ffee-1234-5678-dead-beef",
  "username": "player",
  "skin": "/skin/player"
}
```

The `skin` value points at `/skin/<username>`, which mirrors `/users/<username>/skin` and serves the stored PNG (defaulting to `skins/steve.png` when necessary).

## Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. |
| `DATABASE_SSL` | Set to `1` to enable SSL (`ssl: { rejectUnauthorized: false }`). |
| `PORT` | HTTP port (defaults to `4000`). |
| `ADMIN_SECRET` | Secret required for `/admin/users`. |

## Testing

- `npm test` runs Jest and now covers the token helpers plus the skin helpers/service and `/me` behavior so you can verify both upload validation and session resolution.

## Python helper (`scripts/client.py`)

Install dependencies with `pip install requests`. The script expects `requests` and uses `AUTH_API_URL` if set (default `http://localhost:4000`).

Commands:

- `signup` – create a user and print the session token/expiration.
- `login` – authenticate and print the fresh session token/expiration.
- `uuid_to_user` – look up a username from a UUID.
- `user_to_uuid` – look up a UUID from a username.
- `request_join_ticket` – exchange a session token plus `server_id` for a short-lived join ticket. Prints the ticket and expiry.
- `verify_join_ticket` – simulate a server verifying a join ticket by providing the ticket, `server_id`, and either the username or UUID that owns the ticket.
- `change_skin` – upload a PNG skin from `--file` while authenticating with `--token`; prints the `skin_path`.
- `me` – call `/me` with your session token to show UUID, username, and the `/skin/<username>` URL.
- `admin` – unchanged, fetches every user (requires admin secret via `--admin-secret` or `ADMIN_SECRET` env).

Example: `python scripts/client.py request_join_ticket --token <session-token> --server-id my-server` prints the join ticket that `verify_join_ticket` expects shortly thereafter.
