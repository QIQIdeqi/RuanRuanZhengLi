# 软软整理 · 灰盒

## 试玩
- 3D：https://qiqideqi.github.io/banjia-riji-greybox/3d/
- 2D（旧）：https://qiqideqi.github.io/banjia-riji-greybox/
- 本机：`./scripts/build-web.sh` 后 `python3 -m http.server 8765 -d out-web`

## 构建
`./scripts/build-web.sh` → `out-web/`（当前入口是 3D 表现层；2D 备份在 `/workspace/ruanruan-3d/Main2D.ts.bak`）

## 规则术语
occlusion stack / depth-order、slot capacity(5)、color queue tray、release order、deadlock、isometric orthographic、clearance tween
