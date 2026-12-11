const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'out-wx');
const evidence = path.join(root, 'logs', 'wx-build');
const models = ['books', 'box', 'lamp', 'mover', 'packbox', 'room', 'sofa', 'truck'].map(n => n + '.glb');
const modelRoot = path.join(root, 'extra_v3_1');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => fs.readFileSync(file);
const json = file => JSON.parse(read(file).toString('utf8'));
const relative = file => path.relative(root, file).split(path.sep).join('/');
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const file = path.join(dir, e.name);
    return e.isDirectory() ? files(file) : [file];
  }).sort();
}
const manifest = list => list.map(file => `${hash(read(file))}  ${relative(file)}`).join('\n') + '\n';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const cli = process.env.LAYAAIR_CLI || [
  'layaair-home/windows-x64/Resources/cli-main.js',
  'layaair-home/3.4.3/Resources/cli-main.js',
].map(p => path.join(root, p)).find(p => fs.existsSync(p));
assert(cli && fs.existsSync(cli), 'Missing LayaAir CLI; set LAYAAIR_CLI to its cli-main.js');
function projectInputs() {
  assert.deepEqual(files(modelRoot).filter(f => /\.glb$/i.test(f)).map(f => path.relative(modelRoot, f)).sort(), models);
  const dirs = ['src', 'settings', 'assets', 'build-templates', 'scripts', 'engine'];
  if (fs.existsSync(path.join(root, 'packages'))) dirs.push('packages');
  const inputs = dirs.flatMap(p => files(path.join(root, p)))
    .concat(models.map(n => path.join(modelRoot, n)), ['Demo2D.laya', 'package.json', 'package-lock.json', 'tsconfig.json'].map(p => path.join(root, p)));
  return manifest(inputs.sort());
}
const inputManifest = projectInputs();
if (process.argv.includes('--print-inputs')) {
  process.stdout.write(inputManifest);
  return;
}
const head = git('rev-parse', 'HEAD');
const status = git('status', '--short');
fs.mkdirSync(evidence, { recursive: true });
fs.writeFileSync(path.join(evidence, 'inputs.sha256'), inputManifest);
const args = [cli, 'build', 'wxgame', '-o', out, '--skip-package-install'];
const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const log = (result.stdout || '') + (result.stderr || '') + (result.error ? '\n' + result.error.stack : '');
fs.writeFileSync(path.join(evidence, 'build.log'), log);
process.stdout.write(log);
try {
  assert.equal(result.status, 0, 'LayaAir wxgame build failed; see logs/wx-build/build.log');
  fs.mkdirSync(path.join(out, 'res'), { recursive: true });
  for (const name of models) fs.copyFileSync(path.join(modelRoot, name), path.join(out, 'res', name));
  assert.equal(projectInputs(), inputManifest, 'Build inputs changed during export; rebuild after edits finish');
  assert.deepEqual(files(out).filter(f => /\.glb$/i.test(f)).map(f => path.relative(out, f).split(path.sep).join('/')).sort(), models.map(n => 'res/' + n));
  for (const name of models) assert.equal(hash(read(path.join(out, 'res', name))), hash(read(path.join(modelRoot, name))), name);
  const config = json(path.join(out, 'project.config.json'));
  assert.equal(config.appid, json(path.join(root, 'settings/BuildSettings.json')).wxgame.appid);
  assert.equal(config.compileType, 'game');
  assert.equal(json(path.join(out, 'game.json')).deviceOrientation, 'portrait');
  const game = read(path.join(out, 'game.js')).toString('utf8');
  assert(game.includes('libs/laya.adapter-weixin.js'));
  for (const match of game.matchAll(/require\("([^\"]+)"\)/g)) assert(fs.existsSync(path.join(out, match[1])), match[1]);
  const index = read(path.join(out, 'js/index.js')).toString('utf8');
  const playerConfig = JSON.parse(index.match(/JSON\.parse\(`([^`]+)`\)/)[1]);
  assert.equal(playerConfig.resolution.designWidth, 750);
  assert.equal(playerConfig.resolution.designHeight, 1334);
  assert.equal(playerConfig.resolution.scaleMode, 'fixedwidth');
  const outputFiles = files(out);
  const artifacts = manifest(outputFiles);
  fs.writeFileSync(path.join(evidence, 'artifacts.sha256'), artifacts);
  const bytes = outputFiles.reduce((n, f) => n + fs.statSync(f).size, 0);
  const sourceId = hash(inputManifest);
  const artifactId = hash(artifacts);
  fs.writeFileSync(path.join(root, 'wx_build_report.md'), `# 微信小游戏构建报告

- 时间：${new Date().toISOString()}
- 平台：微信小游戏 / wxgame / WebGL / 竖屏 750×1334，fixedwidth。
- AppID：\`${config.appid}\`；无 AppSecret、无上传密钥。
- 上游 s0：\`b7192bf853a6564c10e62304b9550b785fc9dd87\`。
- 构建时 HEAD：\`${head}\`。本次包含下列工作区改动，尚未提交；HEAD 不能单独代表此包。
- 输入清单：\`logs/wx-build/inputs.sha256\`，SHA-256：\`${sourceId}\`。
- 产物清单：\`logs/wx-build/artifacts.sha256\`，SHA-256：\`${artifactId}\`。
- 产物：\`out-wx/\`，${outputFiles.length} 个文件，${bytes} 字节。目录按现有规则不入 Git。

## 构建与检查

执行 \`node scripts/build-wx.cjs\`，内部调用 \`node "${relative(cli)}" build wxgame -o "${out}" --skip-package-install\`；退出码 ${result.status}。
Node ${process.version}，${process.platform}/${process.arch}，本机 LayaAir CLI 3.4.3。完整日志：\`logs/wx-build/build.log\`。
设置 \`LAYAAIR_CLI\` 可指定已有工具链的 cli-main.js；不自动下载依赖。

检查通过：AppID / compileType、竖屏、设计尺寸、微信适配库与 game.js 的全部静态 require 文件齐全。
模型来源为 \`extra_v3_1/\` 的八件 GLB；相对路径 \`res/<名称>.glb\`，与导出逐文件 SHA-256 一致，无额外 GLB。
完成导出与模型复制后重新扫描了项目输入，文件集合与 SHA-256 均与构建前一致。

## 微信运行适配与广告

官方导出入口先加载 weapp-adapter、引擎及 laya.adapter-weixin，再加载游戏脚本。
玩法入口兼容微信启动参数与网页查询参数；触摸、存储沿用 Laya 微信适配器。
广告位由 \`src/wx-config.ts\` 配置。空广告位只显示提示。配置有效广告位后，当前局完整观看（onClose.isEnded=true）才增加一次库存并保存。取消、失败及旧局回调均不发奖。

## 使用与证据边界

用户手动在微信开发者工具导入 \`out-wx/\`，类型为小游戏，核对 project.config.json 中的 AppID。
本轮不启动桌面客户端、不登录、不扫码、不上传或发布。构建通过不等于开发者工具或微信真机验收通过；真机触摸、前后台、存档、广告与画面仍待本人操作验证。
截图与短片须绑定“微信小游戏 + 本次 HEAD + 输入清单 SHA-256 + 产物清单 SHA-256”；后续提交或重建需重新记录归属。

## 构建前 Git 状态

\`\`\`text
${status || '(clean)'}
\`\`\`
`);
  console.log(`WX_BUILD_OK files=${outputFiles.length} bytes=${bytes} manifest=${artifactId}`);
} catch (error) {
  fs.writeFileSync(path.join(root, 'wx_build_report.md'), `# 微信构建失败\n\n${new Date().toISOString()}\n\n${error.message}\n\nHEAD: ${head}\n\n本次输出不作为验收包；日志：logs/wx-build/build.log。\n`);
  throw error;
}
