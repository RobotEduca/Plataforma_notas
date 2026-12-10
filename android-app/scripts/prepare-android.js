/**
 * ============================================================================
 * PREPARADOR NATIVO ANDROID (CAPACITOR 6) — PLATAFORMA ENSDP
 * ============================================================================
 * Modos de uso:
 *  - node scripts/prepare-android.js --web [--src DIR] [--www DIR]
 *      Copia el bundle web compilado (pwa/ o raíz) a android-app/www/,
 *      enlaza las librerías locales en ./vendor/ si existen (100 % offline)
 *      y desactiva el Service Worker dentro del WebView nativo.
 *
 *  - node scripts/prepare-android.js --native [--android DIR]
 *      Genera íconos PNG válidos en todas las densidades mipmap-* y asegura
 *      de forma idempotente los permisos en AndroidManifest.xml.
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function leerArgValor(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  return '';
}

function resolverOrigenWeb() {
  const explicito = leerArgValor('--src');
  if (explicito && fs.existsSync(path.join(explicito, 'index.html'))) {
    return explicito;
  }
  const candidatos = [
    path.resolve(__dirname, '../../pwa'),
    path.resolve(__dirname, '../..')
  ];
  for (const c of candidatos) {
    if (fs.existsSync(path.join(c, 'index.html'))) {
      return c;
    }
  }
  throw new Error('No se encontró index.html en ../../pwa ni en ../../ para preparar android-app/www.');
}

function prepararWeb() {
  const srcDir = resolverOrigenWeb();
  const wwwDir = leerArgValor('--www') || path.resolve(__dirname, '../www');
  if (!fs.existsSync(wwwDir)) fs.mkdirSync(wwwDir, { recursive: true });

  const archivosCopiar = ['index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
  for (const arch of archivosCopiar) {
    const origen = path.join(srcDir, arch);
    if (fs.existsSync(origen)) {
      fs.copyFileSync(origen, path.join(wwwDir, arch));
    }
  }

  let html = fs.readFileSync(path.join(wwwDir, 'index.html'), 'utf8');
  const vendorDir = path.join(wwwDir, 'vendor');
  const mapeoVendor = [
    {
      archivo: 'xlsx.full.min.js',
      cdn: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
      local: './vendor/xlsx.full.min.js'
    },
    {
      archivo: 'qrcode.min.js',
      cdn: 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
      local: './vendor/qrcode.min.js'
    },
    {
      archivo: 'jspdf.umd.min.js',
      cdn: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
      local: './vendor/jspdf.umd.min.js'
    },
    {
      archivo: 'pdf.min.js',
      cdn: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      local: './vendor/pdf.min.js'
    },
    {
      archivo: 'pdf.worker.min.js',
      cdn: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
      local: './vendor/pdf.worker.min.js'
    }
  ];

  let reescritos = 0;
  for (const item of mapeoVendor) {
    if (fs.existsSync(path.join(vendorDir, item.archivo))) {
      html = html.split(item.cdn).join(item.local);
      reescritos++;
    }
  }

  if (fs.existsSync(path.join(vendorDir, 'pdf.worker.min.js')) && !html.includes('window.PDFJS_WORKER_SRC =')) {
    html = html.replace(
      '</head>',
      '  <script>window.PDFJS_WORKER_SRC = "./vendor/pdf.worker.min.js";</script>\n</head>'
    );
  }

  // En APK nativo Capacitor sirve archivos locales directamente; no registrar Service Worker
  if (html.includes("navigator.serviceWorker.register('./sw.js')") && !html.includes('CAPACITOR_SW_DISABLED')) {
    html = html.replace(
      /if\s*\([^)]*'serviceWorker'\s+in\s+navigator[^)]*\)/g,
      "if (false /* CAPACITOR_SW_DISABLED */ && 'serviceWorker' in navigator)"
    );
  }

  fs.writeFileSync(path.join(wwwDir, 'index.html'), html, 'utf8');
  console.log(`✅ android-app/www preparado desde ${srcDir} (${reescritos} librerías vendor locales).`);
}

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function crearPngIcono(size, options) {
  const opts = options || {};
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const escala = opts.foreground ? 0.68 : 1.0;
  const radOuter = size * 0.36 * escala;
  const radInner = size * 0.14 * escala;
  const cornerR = opts.round ? (size * 0.5) : (size * 0.22);

  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowOff + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const t = (x + y) / (size * 2);

      let r = Math.round(0 + t * 29);
      let g = Math.round(113 - t * 40);
      let b = Math.round(227 - t * 65);
      let a = opts.foreground ? 0 : 255;

      if (!opts.foreground) {
        if (opts.round) {
          if (dist > cornerR) a = 0;
        } else {
          const ex = Math.max(0, Math.abs(dx) - (cx - cornerR));
          const ey = Math.max(0, Math.abs(dy) - (cy - cornerR));
          if (Math.sqrt(ex * ex + ey * ey) > cornerR) a = 0;
        }
      }

      if (dist <= radInner) {
        r = 255; g = 214; b = 0; a = 255;
      } else if (Math.abs(dist - radOuter) < size * 0.045 * escala) {
        r = 255; g = 255; b = 255; a = 255;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function prepararNativo() {
  const androidDir = leerArgValor('--android') || path.resolve(__dirname, '../android');
  const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
  if (!fs.existsSync(resDir)) fs.mkdirSync(resDir, { recursive: true });

  const densidades = [
    { carpeta: 'mipmap-mdpi', launcher: 48, fg: 108 },
    { carpeta: 'mipmap-hdpi', launcher: 72, fg: 162 },
    { carpeta: 'mipmap-xhdpi', launcher: 96, fg: 216 },
    { carpeta: 'mipmap-xxhdpi', launcher: 144, fg: 324 },
    { carpeta: 'mipmap-xxxhdpi', launcher: 192, fg: 432 }
  ];

  for (const d of densidades) {
    const dirMip = path.join(resDir, d.carpeta);
    if (!fs.existsSync(dirMip)) fs.mkdirSync(dirMip, { recursive: true });
    fs.writeFileSync(path.join(dirMip, 'ic_launcher.png'), crearPngIcono(d.launcher, { round: false }));
    fs.writeFileSync(path.join(dirMip, 'ic_launcher_round.png'), crearPngIcono(d.launcher, { round: true }));
    fs.writeFileSync(path.join(dirMip, 'ic_launcher_foreground.png'), crearPngIcono(d.fg, { foreground: true }));
  }

  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    let manifest = fs.readFileSync(manifestPath, 'utf8');
    const requeridos = [
      { clave: 'android.permission.INTERNET', linea: '    <uses-permission android:name="android.permission.INTERNET" />' },
      { clave: 'android.permission.ACCESS_NETWORK_STATE', linea: '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />' },
      { clave: 'android.permission.CAMERA', linea: '    <uses-permission android:name="android.permission.CAMERA" />' },
      { clave: 'android.hardware.camera', linea: '    <uses-feature android:name="android.hardware.camera" android:required="false" />' }
    ];

    const faltantes = [];
    for (const req of requeridos) {
      if (!manifest.includes(req.clave)) {
        faltantes.push(req.linea);
      }
    }

    if (faltantes.length > 0 && manifest.includes('<application')) {
      manifest = manifest.replace('<application', faltantes.join('\n') + '\n    <application');
      fs.writeFileSync(manifestPath, manifest, 'utf8');
    }
  }

  const gradlePath = path.join(androidDir, 'app', 'build.gradle');
  if (fs.existsSync(gradlePath)) {
    let gradle = fs.readFileSync(gradlePath, 'utf8');
    const verCode = Math.max(1, parseInt(process.env.ANDROID_VERSION_CODE || '1', 10) || 1);
    const verName = String(process.env.ANDROID_VERSION_NAME || ('1.0.' + verCode)).replace(/"/g, '');

    if (/versionCode\s+\d+/.test(gradle)) {
      gradle = gradle.replace(/versionCode\s+\d+/, 'versionCode ' + verCode);
    }
    if (/versionName\s+"[^"]*"/.test(gradle)) {
      gradle = gradle.replace(/versionName\s+"[^"]*"/, 'versionName "' + verName + '"');
    }

    if (!gradle.includes('ENSDP_RELEASE_SIGNING') && /buildTypes\s*\{/.test(gradle)) {
      const signingBlock = [
        '    // ENSDP_RELEASE_SIGNING',
        '    signingConfigs {',
        '        release {',
        '            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")',
        '            if (ksPath) {',
        '                storeFile file(ksPath)',
        '                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")',
        '                keyAlias System.getenv("ANDROID_KEY_ALIAS")',
        '                keyPassword System.getenv("ANDROID_KEY_PASSWORD")',
        '            }',
        '        }',
        '    }',
        '    buildTypes {'
      ].join('\n');
      gradle = gradle.replace(/^\s*buildTypes\s*\{/m, signingBlock);
      gradle = gradle.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
        '$1\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }'
      );
    }

    fs.writeFileSync(gradlePath, gradle, 'utf8');
  }

  console.log('✅ Proyecto nativo Android configurado (íconos mipmap, AndroidManifest.xml y build.gradle).');
}

if (process.argv.includes('--web')) prepararWeb();
if (process.argv.includes('--native')) prepararNativo();
if (!process.argv.includes('--web') && !process.argv.includes('--native')) {
  prepararWeb();
  prepararNativo();
}
