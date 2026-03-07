const fs = require('fs');
const path = require('path');
const {
  userSkinRelative,
  diskPathFromRelative,
  validateSkinBuffer,
  ensureSkinsDirectory,
} = require('./skins');
const { findUserBySessionToken } = require('./auth-tokens');

async function changeUserSkin(pool, token, file) {
  if (!token) {
    throw new Error('session token is required');
  }

  const sessionUser = await findUserBySessionToken(pool, token);
  if (!sessionUser) {
    throw new Error('invalid session token');
  }

  if (!file || !file.buffer) {
    throw new Error('skin file is required');
  }

  validateSkinBuffer(file.buffer, file.mimetype);

  const relativePath = userSkinRelative(sessionUser.user_id);
  const destination = diskPathFromRelative(relativePath);
  await fs.promises.writeFile(destination, file.buffer);
  await pool.query(
    'UPDATE users SET skin_path = $1 WHERE id = $2',
    [relativePath, sessionUser.user_id]
  );

  return relativePath;
}

module.exports = {
  changeUserSkin,
};
