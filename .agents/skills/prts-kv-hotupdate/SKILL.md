---
name: prts-kv-hotupdate
description: >-
  Build, upload, merge, and verify Aliyun OSS + Cloudflare KV dual-source hot-update patches
  for PRTS Stronghold and Stronghold Lite across active native versions (3.1.2 test -> 3.0.x public).
  Activate ONLY when pushing a hot-update per user instruction or authorized 3.1.2 self-test flow.
---

# PRTS Cloudflare KV 热更新标准作业流程（SOP）

## 适用触发场景
- **双层通道体系（旧版 `2.2.0` / `2.2.3` / `2.4.0` 及早期测试壳 `3.1.0` / `3.1.1` 已全部退役清空）**：
  1. **`3.1.2`（唯一活跃测试端）**：桌面端改动验证通过后，仅向 `3.1.2`（`stronghold/win`、`telemetry/win`，补丁号 `3.1.2-p<N>`）推送测试热更，不再向已退役的 `3.1.0` / `3.1.1` 写条目；
  2. **`3.0.0` / `3.0.1`（全四端公开版）**：测试端验收无误并获用户明确放量指令后，按用户指定公开版本范围推包放量（注意 `v3.0.0` 已公告为最后一版兼容热更，后续公开热更默认面向 `3.0.1`）。

## 执行步骤
1. **拉取线上现网基线**：用 `curl.exe -4` 请求各目标平台 `GET /v1/manifest.json?product=<p>&platform=<pl>&channel=stable&native=<ver>`，原样保存非本次升级版本的 `uiByNative` 条目（如推 `3.1.2` 测试端时锁死 `3.0.0` / `3.0.1`；推公开版时锁死 `3.1.2` 条目）。
2. **盘点底壳缺失增量资源**：对比 `v3.0.0` / `v3.1.0` 原生底壳构建基线提交（`9c42bbf`）至当前 `HEAD` 新增的被默认排除目录文件：
   `git -c core.quotepath=false diff --name-only --diff-filter=A 9c42bbf..HEAD -- public/assets/avatars public/assets/battlefields public/assets/strategies public/assets/bonds`
   去掉 `public/` 前缀后拼入 `--include-assets`（连续发补丁时每次都必须完整携带，防止槽位替换丢图）。
3. **构建与防缓存冲突命名**：执行对应产品构建后调用 `node scripts/build-hot-patch.cjs`。使用全新唯一 URL 路径（主 `ui.url` 对新壳优先走 `https://api.prts325.top/releases/hot-3x-p<N>`，面向仅放行 `ggff.net` 的存量 `v3.0.0` 原生底壳走 `https://api.arknightsprts.ggff.net/releases/hot-3x-p<N>` 与清单域复用 HTTP/2 连接；国内双源直连加速同步传入 `--mirror-url-base https://prts-stronghold-hot.oss-cn-hangzhou.aliyuncs.com/releases/<url-tag>` 生成可选 `mirrorUrls` 数组且不改动 Ed25519 签名），严禁复用历史上曾被 Cloudflare 边缘缓存过的旧 URL。
4. **双源上传（OSS 镜像 + KV 主源）与合并清单**：
   - 先运行 `node scripts/upload-oss-patch.cjs --file <zipPath> --key releases/<url-tag>/<zip>` 将 ZIP 同步上传至阿里云 OSS 国内镜像桶（默认走 `work/secrets/aliyun-oss.json`，上传后自动做 IPv4 匿名 `GET` 长度/SHA-256/Accept-Ranges 校验，严禁输出任何 AK/SK）；
   - 再向 Cloudflare KV `PUT /v1/admin/releases/<url-tag>/<zip>` 上传同份包体作为兜底主源（始终保留 `ui.url` 兼容存量老底壳，避免未内置 OSS 白名单的旧壳断链）；
   - 将新签名条目（含 `mirrorUrls`）与第 1 步备份的其余版本条目合并后 `PUT /v1/admin/manifest`（仅写入 `uiByNative`，顶层 `ui` 置 `null` 避免跨底壳串版）。
   - **一键熔断应急预案**：若遇阿里云 OSS 异常刷流或安全事件，可在阿里云 OSS 控制台开启 Bucket「阻止公共访问」（返回 HTTP `403`）；桌面端与安卓新版客户端会自动熔断并无缝回退 `ui.url`（`api.prts325.top` / `api.arknightsprts.ggff.net`）完成热更。
5. **端到端闭环校验与复位**：
   - 逐一请求 `3.1.0` / `3.0.0` 线上 manifest，断言 `version`、`min/maxNativeVersion`、`sha256`、`signature`、`mirrorUrls`（如启用）及 `native === null`；
   - 实包下载新 `ui.url`（带 `-D` 响应头），断言字节长度、`sha256` 完全一致且 `x-prts-asset-origin: kv`；如启用 OSS 镜像，同步核验 `upload-oss-patch.cjs` 返回的 `ok: true`、`sha256` 与 `acceptRanges`；
   - 若期间构建过 `telemetry`，末尾必须执行 `npm run build` 使 `dist/` 停留在 `stronghold`，并同步更新 `docs/HANDOFF.md` 推送 `origin/main`。
   - 端到端实包验通后，清理本次 `work/hot-patches/<tag>` 临时目录（或运行 `npm run clean:work`），避免本地补丁包长期堆积。

## 避坑检查点
- [ ] 本次修复是否仅涉及前端渲染层 `dist/`（若改了 `electron/*.cjs` 主进程或安卓原生白名单/CSP，不可靠推 UI 热更解决，须评估重打底壳）？
- [ ] 是否原样保留了其他通道的线上 `uiByNative` 条目（绝不用本地旧文件覆盖现网）？
- [ ] 顶层 `ui` 是否保持为 `null`，仅通过 `uiByNative['3.1.0']` / `uiByNative['3.0.0']` 精准路由？
- [ ] 目标 URL 路径是否为从未被 Cloudflare 边缘缓存过的全新路径？
- [ ] 是否完整带齐了 `9c42bbf..HEAD` 新增的全部本地图片资源？
- [ ] `ui.url` 是否继续保留兼容存量老底壳的 Cloudflare 地址，且双源（OSS `mirrorUrls` + KV `ui.url`）实包 SHA-256 校验均通过？
