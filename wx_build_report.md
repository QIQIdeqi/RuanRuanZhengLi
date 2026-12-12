# 微信小游戏构建报告

- 时间：2026-12-12T05:15:31.416Z
- 平台：微信小游戏 / wxgame / WebGL / 竖屏 750×1334，fixedwidth。
- AppID：`wx39e5e3d5b065edcf`；无 AppSecret、无上传密钥。
- 上游 s0：`b7192bf853a6564c10e62304b9550b785fc9dd87`。
- 构建时 HEAD：`d96978e833aa8d27afbbc5e2c48d85fc28a49716`。本次包含下列工作区改动，尚未提交；HEAD 不能单独代表此包。
- 输入清单：`logs/wx-build/inputs.sha256`，SHA-256：`289f837b7936de358203ceeeb9574927baa282aadb071147069641b27263ad00`。
- 产物清单：`logs/wx-build/artifacts.sha256`，SHA-256：`44ef5f3ef0d5d6e580e8ad9b13a5fc79e5569e6dcc18928aaaa3085f0b7fd818`。
- 产物：`out-wx/`，46 个文件，3621484 字节。目录按现有规则不入 Git。

## 构建与检查

执行 `node scripts/build-wx.cjs`，内部调用 `node "layaair-home/windows-x64/Resources/cli-main.js" build wxgame -o "D:\06_独立游戏\02_微信小游戏\搬家日记\box导出_20261210\clear-room\out-wx" --skip-package-install`；退出码 0。
Node v24.18.0，win32/x64，本机 LayaAir CLI 3.4.3。完整日志：`logs/wx-build/build.log`。
设置 `LAYAAIR_CLI` 可指定已有工具链的 cli-main.js；不自动下载依赖。

检查通过：AppID / compileType、竖屏、设计尺寸、微信适配库与 game.js 的全部静态 require 文件齐全。
模型来源为 `extra_v3_1/` 的八件 GLB；相对路径 `res/<名称>.glb`，与导出逐文件 SHA-256 一致，无额外 GLB。
完成导出与模型复制后重新扫描了项目输入，文件集合与 SHA-256 均与构建前一致。

## 微信运行适配与广告

官方导出入口先加载 weapp-adapter、引擎及 laya.adapter-weixin，再加载游戏脚本。
玩法入口兼容微信启动参数与网页查询参数；触摸、存储沿用 Laya 微信适配器。
广告位由 `src/wx-config.ts` 配置。空广告位只显示提示。配置有效广告位后，当前局完整观看（onClose.isEnded=true）才增加一次库存并保存。取消、失败及旧局回调均不发奖。

## 使用与证据边界

用户手动在微信开发者工具导入 `out-wx/`，类型为小游戏，核对 project.config.json 中的 AppID。
本轮不启动桌面客户端、不登录、不扫码、不上传或发布。构建通过不等于开发者工具或微信真机验收通过；真机触摸、前后台、存档、广告与画面仍待本人操作验证。
截图与短片须绑定“微信小游戏 + 本次 HEAD + 输入清单 SHA-256 + 产物清单 SHA-256”；后续提交或重建需重新记录归属。

## 构建前 Git 状态

```text
M scripts/check-item-rewards.cjs
 M src/Main.ts
 M src/game/gen.ts
 M test/level-gen.test.mjs
?? extra_backup_v2_before_v3_1/
?? extra_v3_1/logs/
?? logs/
```
