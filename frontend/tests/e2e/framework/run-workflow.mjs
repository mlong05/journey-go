#!/usr/bin/env node
/**
 * Trình chạy Playwright E2E thống nhất theo chuẩn WF-03 cho mọi chức năng trong JourneyGo.
 *
 * Ví dụ (chạy từ thư mục `frontend/`):
 *   npm run test:e2e:wf -- --list
 *   npm run test:e2e:wf -- wf03
 *   npm run test:e2e:wf:fast -- wf03
 *   npm run test:e2e:wf -- wf04 --grep "Kịch bản 1" --slow 1200
 *   npm run test:e2e:wf -- wf04 --live --base-url http://localhost:8080
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '..');
const frontendDir = path.resolve(e2eDir, '..', '..');

function listSpecs() {
  if (!fs.existsSync(e2eDir)) return [];
  return fs
    .readdirSync(e2eDir)
    .filter((name) => name.endsWith('.spec.js') || name.endsWith('.spec.ts'))
    .sort();
}

function printHelp(specs) {
  console.log('\nCách dùng trình chạy Playwright E2E chuẩn JourneyGo:');
  console.log('  npm run test:e2e:wf -- <tên-hoặc-mã-workflow> [tùy chọn]\n');
  console.log('Tùy chọn:');
  console.log('  --fast                 Chạy nhanh không mở cửa sổ Chrome (headless, SLOW_MO=0)');
  console.log('  --slow <ms>            Tùy chỉnh độ trễ giữa mỗi thao tác (mặc định: 900ms)');
  console.log('  --grep "<text>"        Chỉ chạy kịch bản có tên khớp <text>');
  console.log('  --live                 Kết nối Backend thật (bật E2E_LIVE=1 & <WF>_LIVE=1)');
  console.log('  --base-url <url>       Trỏ tới địa chỉ web đang chạy sẵn (VD: http://localhost:8080)');
  console.log('  --list                 Liệt kê tất cả file spec có thể chạy\n');
  console.log('Các file spec hiện có trong tests/e2e/:');
  if (specs.length === 0) {
    console.log('  (Chưa có file *.spec.js nào)');
  } else {
    for (const file of specs) {
      console.log(`  • ${file}`);
    }
  }
  console.log('');
}

const args = process.argv.slice(2);
const specs = listSpecs();

let target = '';
let fast = false;
let live = false;
let slowMo = null;
let grep = '';
let baseUrl = '';
let showList = false;
const extraArgs = [];

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--list' || arg === '-l') {
    showList = true;
  } else if (arg === '--help' || arg === '-h') {
    printHelp(specs);
    process.exit(0);
  } else if (arg === '--fast') {
    fast = true;
  } else if (arg === '--live') {
    live = true;
  } else if ((arg === '--slow' || arg === '--slow-mo') && args[i + 1]) {
    slowMo = args[i + 1];
    i += 1;
  } else if ((arg === '--grep' || arg === '-g') && args[i + 1]) {
    grep = args[i + 1];
    i += 1;
  } else if (arg === '--base-url' && args[i + 1]) {
    baseUrl = args[i + 1];
    i += 1;
  } else if (!arg.startsWith('-') && !target) {
    target = arg;
  } else {
    extraArgs.push(arg);
  }
}

if (showList || !target) {
  printHelp(specs);
  process.exit(showList ? 0 : 1);
}

const normalizedTarget = target.replace(/\\/g, '/').toLowerCase();
const matchedSpec =
  specs.find((file) => file.toLowerCase() === normalizedTarget) ||
  specs.find((file) => `tests/e2e/${file}`.toLowerCase() === normalizedTarget) ||
  specs.find((file) => file.toLowerCase().startsWith(normalizedTarget)) ||
  specs.find((file) => file.toLowerCase().includes(normalizedTarget));

if (!matchedSpec) {
  console.error(`\n[LỖI] Không tìm thấy file spec nào khớp với "${target}".`);
  printHelp(specs);
  process.exit(1);
}

const specRelativePath = `tests/e2e/${matchedSpec}`;
const wfCodeMatch = matchedSpec.match(/^(wf\d+)/i);
const wfPrefix = wfCodeMatch ? wfCodeMatch[1].toUpperCase() : '';

const env = { ...process.env };
if (fast) {
  env.SLOW_MO = slowMo ?? '0';
} else if (slowMo !== null) {
  env.SLOW_MO = String(slowMo);
}
if (live) {
  env.E2E_LIVE = '1';
  if (wfPrefix) {
    env[`${wfPrefix}_LIVE`] = '1';
  }
}
if (baseUrl) {
  env.PLAYWRIGHT_BASE_URL = baseUrl;
}

const playwrightArgs = [
  'playwright',
  'test',
  specRelativePath,
  '--workers=1',
  '--reporter=list',
  '--project=Google Chrome Fullscreen',
];

if (!fast) {
  playwrightArgs.push('--headed');
}
if (grep) {
  playwrightArgs.push('-g', grep);
}
if (extraArgs.length > 0) {
  playwrightArgs.push(...extraArgs);
}

const modeLabel = fast ? 'NHANH (headless)' : `QUAN SÁT CHẬM (headed, SLOW_MO=${env.SLOW_MO ?? 900}ms)`;
const dataLabel = live ? 'BACKEND THẬT (LIVE)' : 'MOCK API (không cần Backend)';
console.log(`\n▶ Đang chạy ${specRelativePath}`);
console.log(`  • Chế độ : ${modeLabel}`);
console.log(`  • Dữ liệu: ${dataLabel}`);
if (env.PLAYWRIGHT_BASE_URL) {
  console.log(`  • BaseURL: ${env.PLAYWRIGHT_BASE_URL}`);
}
console.log('');

const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const child = spawn(npxBin, playwrightArgs, {
  cwd: frontendDir,
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

child.on('exit', (code) => {
  process.exit(code ?? 1);
});
