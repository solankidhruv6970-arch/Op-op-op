const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const MIPMAP_SIZES = {
  'mipmap-mdpi': 48,
  'mipmap-hdpi': 72,
  'mipmap-xhdpi': 96,
  'mipmap-xxhdpi': 144,
  'mipmap-xxxhdpi': 192,
};

const FOREGROUND_SIZES = {
  'mipmap-mdpi': 108,
  'mipmap-hdpi': 162,
  'mipmap-xhdpi': 216,
  'mipmap-xxhdpi': 324,
  'mipmap-xxxhdpi': 432,
};

const SPLASH_SIZES = {
  'drawable': [480, 800],
  'drawable-port-mdpi': [320, 480],
  'drawable-port-hdpi': [480, 800],
  'drawable-port-xhdpi': [720, 1280],
  'drawable-port-xxhdpi': [960, 1600],
  'drawable-port-xxxhdpi': [1280, 1920],
  'drawable-land-mdpi': [480, 320],
  'drawable-land-hdpi': [800, 480],
  'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960],
  'drawable-land-xxxhdpi': [1920, 1280],
};

async function run() {
  const resDir = path.resolve(__dirname, '../android/app/src/main/res');
  if (!fs.existsSync(resDir)) {
    console.log('Android res directory not found, skipping Android icon generation.');
    return;
  }

  const svgPath = path.resolve(__dirname, '../public/icon.svg');
  const svgBuffer = fs.readFileSync(svgPath);

  for (const [folder, size] of Object.entries(MIPMAP_SIZES)) {
    const dir = path.join(resDir, folder);
    fs.mkdirSync(dir, { recursive: true });

    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(path.join(dir, 'ic_launcher.png'));

    const circleMask = Buffer.from(
      `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`
    );
    await sharp(svgBuffer)
      .resize(size, size)
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toFile(path.join(dir, 'ic_launcher_round.png'));
  }

  for (const [folder, size] of Object.entries(FOREGROUND_SIZES)) {
    const dir = path.join(resDir, folder);
    fs.mkdirSync(dir, { recursive: true });
    const innerSize = Math.round(size * 0.68);
    const pad = Math.floor((size - innerSize) / 2);

    const innerBuffer = await sharp(svgBuffer).resize(innerSize, innerSize).png().toBuffer();
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 10, g: 12, b: 16, alpha: 0 },
      },
    })
      .composite([{ input: innerBuffer, top: pad, left: pad }])
      .png()
      .toFile(path.join(dir, 'ic_launcher_foreground.png'));
  }

  for (const [folder, [w, h]] of Object.entries(SPLASH_SIZES)) {
    const dir = path.join(resDir, folder);
    if (!fs.existsSync(dir)) continue;

    const iconSize = Math.round(Math.min(w, h) * 0.42);
    const logoBuffer = await sharp(svgBuffer).resize(iconSize, iconSize).png().toBuffer();
    await sharp({
      create: {
        width: w,
        height: h,
        channels: 4,
        background: { r: 10, g: 12, b: 16, alpha: 1 },
      },
    })
      .composite([
        {
          input: logoBuffer,
          top: Math.floor((h - iconSize) / 2),
          left: Math.floor((w - iconSize) / 2),
        },
      ])
      .png()
      .toFile(path.join(dir, 'splash.png'));
  }

  console.log('Successfully generated Android launcher icons and dark splash screens!');
}

run().catch((err) => {
  console.error('Failed to generate Android assets:', err);
  process.exit(1);
});
