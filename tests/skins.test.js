const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const {
  SKINS_DIR,
  DEFAULT_SKIN_DISK,
  validateSkinBuffer,
  resolveSkinDiskPath,
} = require('../lib/skins');

function createPngBuffer(width, height) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 80;
    png.data[i + 1] = 90;
    png.data[i + 2] = 100;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

describe('skins helpers', () => {
  it('validates accepted dimensions', () => {
    const buffer = createPngBuffer(64, 32);
    expect(() => validateSkinBuffer(buffer, 'image/png')).not.toThrow();
  });

  it('rejects unsupported dimensions', () => {
    const buffer = createPngBuffer(32, 32);
    expect(() => validateSkinBuffer(buffer, 'image/png')).toThrow(
      'skin must be 64x64 or 64x32 pixels'
    );
  });

  it('falls back to the default skin when custom file is gone', async () => {
    const missing = await resolveSkinDiskPath('skins/nonexistent.png');
    expect(missing).toBe(DEFAULT_SKIN_DISK);
  });

  it('resolves an existing custom skin', async () => {
    const customPath = path.join(SKINS_DIR, 'test-skin.png');
    await fs.promises.writeFile(customPath, createPngBuffer(64, 64));
    const resolved = await resolveSkinDiskPath('skins/test-skin.png');
    expect(resolved).toBe(customPath);
    await fs.promises.unlink(customPath);
  });
});
