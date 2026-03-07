const fs = require('fs');
const { PNG } = require('pngjs');
const { changeUserSkin } = require('../lib/skin-service');
const { userSkinRelative } = require('../lib/skins');

jest.mock('../lib/auth-tokens', () => ({
  findUserBySessionToken: jest.fn(),
}));

const { findUserBySessionToken } = require('../lib/auth-tokens');

function createPngBuffer(width, height) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 100;
    png.data[i + 1] = 150;
    png.data[i + 2] = 200;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

describe('changeUserSkin', () => {
  const pool = { query: jest.fn().mockResolvedValue({}) };
  let originalWriteFile;

  beforeEach(() => {
    findUserBySessionToken.mockReset();
    pool.query.mockClear();
    originalWriteFile = fs.promises.writeFile;
    fs.promises.writeFile = jest.fn().mockResolvedValue();
  });

  afterEach(() => {
    fs.promises.writeFile = originalWriteFile;
  });

  it('saves a valid skin when the session token is valid', async () => {
    findUserBySessionToken.mockResolvedValue({ user_id: 'user-abc', username: 'tester' });

    const file = {
      buffer: createPngBuffer(64, 64),
      mimetype: 'image/png',
    };

    const relativePath = await changeUserSkin(pool, 'session-token', file);
    expect(relativePath).toBe(userSkinRelative('user-abc'));
    expect(pool.query).toHaveBeenCalledWith(
      'UPDATE users SET skin_path = $1 WHERE id = $2',
      [relativePath, 'user-abc']
    );
    expect(fs.promises.writeFile).toHaveBeenCalled();
  });

  it('rejects when the session token is missing or invalid', async () => {
    findUserBySessionToken.mockResolvedValue(null);
    await expect(
      changeUserSkin(pool, 'bad-token', {
        buffer: createPngBuffer(64, 64),
        mimetype: 'image/png',
      })
    ).rejects.toThrow('invalid session token');
  });

  it('rejects when the skin is not provided', async () => {
    findUserBySessionToken.mockResolvedValue({ user_id: 'user-abc', username: 'tester' });
    await expect(changeUserSkin(pool, 'token', null)).rejects.toThrow('skin file is required');
  });

  it('rejects invalid dimensions', async () => {
    findUserBySessionToken.mockResolvedValue({ user_id: 'user-abc', username: 'tester' });
    const file = {
      buffer: createPngBuffer(32, 32),
      mimetype: 'image/png',
    };
    await expect(changeUserSkin(pool, 'token', file)).rejects.toThrow(
      'skin must be 64x64 or 64x32 pixels'
    );
  });
});
