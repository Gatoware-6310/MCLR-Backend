const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const SKIN_RELATIVE_ROOT = 'skins';
const SKINS_DIR = path.resolve(
  process.env.SKINS_DIRECTORY || path.join(process.cwd(), SKIN_RELATIVE_ROOT)
);
const DEFAULT_SKIN_RELATIVE = path.posix.join(SKIN_RELATIVE_ROOT, 'steve.png');
const DEFAULT_SKIN_DISK = path.join(SKINS_DIR, 'steve.png');
const SUPPORTED_DIMENSIONS = new Set(['64x64', '64x32']);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function ensureSkinsDirectory() {
  fs.mkdirSync(SKINS_DIR, { recursive: true });
  if (!fs.existsSync(DEFAULT_SKIN_DISK)) {
    throw new Error(
      `default skin missing at ${DEFAULT_SKIN_DISK}; add skins/steve.png before starting`
    );
  }
}

function userSkinRelative(userId) {
  return path.posix.join(SKIN_RELATIVE_ROOT, `${userId}.png`);
}

function diskPathFromRelative(relative) {
  const basename = path.basename(relative || DEFAULT_SKIN_RELATIVE);
  return path.join(SKINS_DIR, basename);
}

function validateSkinBuffer(buffer, mimetype) {
  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new Error('skin file must be provided');
  }

  if (!['image/png', 'image/x-png'].includes(mimetype)) {
    throw new Error('skin must be a PNG image');
  }

  if (!buffer.slice(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error('skin data is not a valid PNG');
  }

  let png;
  try {
    png = PNG.sync.read(buffer);
  } catch (error) {
    throw new Error('skin PNG could not be decoded');
  }

  const key = `${png.width}x${png.height}`;
  if (!SUPPORTED_DIMENSIONS.has(key)) {
    throw new Error('skin must be 64x64 or 64x32 pixels');
  }

  return png;
}

async function resolveSkinDiskPath(relativePath) {
  const candidate = diskPathFromRelative(relativePath);
  try {
    await fs.promises.access(candidate);
    return candidate;
  } catch (error) {
    return DEFAULT_SKIN_DISK;
  }
}

module.exports = {
  SKINS_DIR,
  DEFAULT_SKIN_RELATIVE,
  DEFAULT_SKIN_DISK,
  ensureSkinsDirectory,
  userSkinRelative,
  diskPathFromRelative,
  validateSkinBuffer,
  resolveSkinDiskPath,
};
