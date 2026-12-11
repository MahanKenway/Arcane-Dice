import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const themesSrcDir = path.join(process.cwd(), 'node_modules', '@3d-dice', 'dice-themes', 'themes');
const boxAssetsSrcDir = path.join(process.cwd(), 'node_modules', '@3d-dice', 'dice-box', 'dist', 'assets');
const publicAssetsDir = path.join(process.cwd(), 'public', 'assets');
const distDir = path.join(process.cwd(), 'dist');
const distAssetsDir = path.join(distDir, 'assets');

function copyFolderSync(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  fs.readdirSync(from).forEach(element => {
    const srcElement = path.join(from, element);
    const destElement = path.join(to, element);
    if (fs.lstatSync(srcElement).isDirectory()) {
      copyFolderSync(srcElement, destElement);
    } else {
      fs.copyFileSync(srcElement, destElement);
    }
  });
}

function copyBoxCoreAssets(targetAssetsDir) {
  const assetMappings = [
    [['ammo', 'ammo.wasm.wasm'], ['ammo', 'ammo.wasm.wasm']],
    [['themes', 'default', 'default.json'], ['themes', 'default', 'default.json']],
    [['themes', 'default', 'default.json'], ['models', 'default.json']],
    [['themes', 'default', 'theme.config.json'], ['themes', 'default', 'theme.config.json']],
  ];
  for (const [srcSegments, destSegments] of assetMappings) {
    const srcFile = path.join(boxAssetsSrcDir, ...srcSegments);
    const destFile = path.join(targetAssetsDir, ...destSegments);
    if (fs.existsSync(srcFile)) {
      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      fs.copyFileSync(srcFile, destFile);
    }
  }
}

function hasImageMagick() {
  try {
    execFileSync('convert', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function runConvert(args) {
  execFileSync('convert', args, { stdio: 'pipe' });
}

const hdMastersDir = path.join(process.cwd(), 'scripts', 'hd-masters');

const THEME_TUNING = {
  diceOfRolling: { bumpTexture: 'normal.png', diffuseLevel: 1, bumpLevel: 0.8, specularPower: 1 },
  default: { diffuseLevel: 1, bumpLevel: 0.85, specularPower: 1 },
  blueGreenMetal: { diffuseLevel: 1, bumpLevel: 0.85, specularPower: 1 },
  gemstone: { diffuseLevel: 1, bumpLevel: 0.8 },
  gemstoneMarble: { diffuseLevel: 1.3, bumpLevel: 0.85 },
  rock: { diffuseLevel: 1, bumpLevel: 1.05, specularPower: 0.5 },
  rust: { diffuseLevel: 1, bumpLevel: 1.05, specularPower: 1 },
  smooth: { diffuseLevel: 1, bumpLevel: 0.9 },
  wooden: { diffuseLevel: 1, bumpLevel: 0.8 },
};

function enhanceThemes(targetThemesDir) {
  const activeThemes = [...Object.keys(THEME_TUNING), 'default-extras'];
  const canConvert = hasImageMagick();

  if (!canConvert) {
    console.warn('ImageMagick `convert` not found; skipping texture HD upscaling.');
  }

  for (const theme of activeThemes) {
    const srcThemeDir = path.join(themesSrcDir, theme);
    const destThemeDir = path.join(targetThemesDir, theme);
    if (!fs.existsSync(srcThemeDir) || !fs.existsSync(destThemeDir)) continue;

    // 1. Prefer official GitHub master mesh/config overrides when available (e.g. diceOfRolling 0.2.1)
    const masterThemeDir = path.join(hdMastersDir, theme);
    if (fs.existsSync(masterThemeDir)) {
      for (const masterEntry of fs.readdirSync(masterThemeDir)) {
        const masterExt = path.extname(masterEntry).toLowerCase();
        if (masterExt === '.json') {
          fs.copyFileSync(path.join(masterThemeDir, masterEntry), path.join(destThemeDir, masterEntry));
        }
      }
    }

    // 2. Apply exact material tuning (keeping original diffuseLevel brightness, sharpening bump relief)
    const cfgPath = path.join(destThemeDir, 'theme.config.json');
    if (fs.existsSync(cfgPath) && THEME_TUNING[theme]) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (cfg.material) {
        Object.assign(cfg.material, THEME_TUNING[theme]);
        fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      }
    }

    const files = fs.readdirSync(srcThemeDir);
    for (const file of files) {
      const masterFile = path.join(masterThemeDir, file);
      const srcFile = path.join(srcThemeDir, file);
      const destFile = path.join(destThemeDir, file);
      const ext = path.extname(file).toLowerCase();
      if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') continue;

      // Prefer native 2K/4K master bake from official 3d-dice/dice-themes repository when available
      if (fs.existsSync(masterFile)) {
        fs.copyFileSync(masterFile, destFile);
        continue;
      }

      if (!canConvert) continue;

      if (file.includes('normal')) {
        // diceOfRolling's bundled normal.png is 256-color Palette, while smooth/normal.png is 24-bit TrueColor on identical UVs
        const normalSource =
          theme === 'diceOfRolling' && fs.existsSync(path.join(themesSrcDir, 'smooth', 'normal.png'))
            ? path.join(themesSrcDir, 'smooth', 'normal.png')
            : srcFile;
        const normalSize = theme === 'rock' || theme === 'rust' ? '1024x1024' : '2048x2048';
        // Deband all normal maps into 24-bit TrueColor without altering surface angle balance
        runConvert([
          normalSource,
          '-filter', 'Catrom',
          '-resize', normalSize,
          '-unsharp', '0x0.45+0.35+0.01',
          '-strip',
          `PNG24:${destFile}`,
        ]);
      } else if (file.includes('spec') || file.includes('rough')) {
        // Sharpen specular/roughness maps to 1024x1024 4:4:4 without brightening
        runConvert([
          srcFile,
          '-filter', 'Lanczos',
          '-resize', '1024x1024',
          '-unsharp', '0x0.75+0.7+0.02',
          '-sampling-factor', '1x1',
          '-quality', '92',
          '-strip',
          destFile,
        ]);
      } else if (ext === '.jpg' || ext === '.jpeg') {
        // Standard material diffuse JPG -> crisp 2048x2048 4:4:4 preserving exact original colors & brightness
        runConvert([
          srcFile,
          '-filter', 'Lanczos',
          '-resize', '2048x2048',
          '-unsharp', '0x0.9+0.9+0.02',
          '-sampling-factor', '1x1',
          '-quality', '92',
          '-strip',
          destFile,
        ]);
      } else if (ext === '.png') {
        // Color-tinted material diffuse PNG -> crisp 32-bit RGBA preserving exact original luminance & fast load size
        const isTexturedSurface = theme === 'rock' || theme === 'rust';
        const targetSize = isTexturedSurface ? '1024x1024' : '2048x2048';
        runConvert([
          srcFile,
          '-filter', 'Lanczos',
          '-resize', targetSize,
          '-channel', isTexturedSurface ? 'RGBA' : 'A',
          '-unsharp', isTexturedSurface ? '0x0.8+0.8+0.02' : '0x0.9+1.0+0.02',
          '+channel',
          '-strip',
          `PNG32:${destFile}`,
        ]);
      }
    }
  }
}

console.log('Syncing @3d-dice assets...');
if (fs.existsSync(themesSrcDir)) {
  const publicThemesDir = path.join(publicAssetsDir, 'themes');
  fs.rmSync(publicThemesDir, { recursive: true, force: true });
  copyFolderSync(themesSrcDir, publicThemesDir);
  if (fs.existsSync(boxAssetsSrcDir)) {
    copyBoxCoreAssets(publicAssetsDir);
    console.log('Successfully synced dice-box core assets to:', publicAssetsDir);
  } else {
    console.error('Source dice-box assets directory not found in node_modules!');
  }
  enhanceThemes(publicThemesDir);
  console.log('Successfully synced & enhanced public themes:', publicThemesDir);

  if (fs.existsSync(distDir)) {
    const distThemesDir = path.join(distAssetsDir, 'themes');
    fs.rmSync(distThemesDir, { recursive: true, force: true });
    copyFolderSync(publicAssetsDir, distAssetsDir);
    console.log('Successfully synced enhanced assets to dist:', distAssetsDir);
  }
} else {
  console.error('Source themes directory not found in node_modules!');
}
