# Xieg-Downloader

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

GitHub 仓库: [chenphxx/Xieg-Downloader](https://github.com/chenphxx/Xieg-Downloader)

这是一个面向 Edge / Chromium 的 Manifest V3 扩展, 功能与`AIX Downloader`相同, AIX目前会被douyin网页版检测到, 并且禁止使用, 本插件在复刻功能的前提下, 不会被douyin检测并禁用

本仓库不包含原插件的压缩源码、远程脚本、广告、统计逻辑或品牌图片, 与官方产品无关

## 已实现功能

- 工具栏弹窗与完整扫描页, 支持图片、视频、音频、文档四个资源分类
- 扫描 `<img>`、`<picture>` 当前地址、CSS 背景图、`video`、`audio`、下载链接与网络媒体响应
- 按宽度、高度、文件大小、格式、分类和 URL 关键字筛选, 支持大小/面积排序
- 批量下载、单项下载、ZIP 打包、链接导出与页面信息导出
- 文件名模板, 支持 `{DATE}`、`{NO}`、`{NO001}`、`{EXT}`、`{NAME}`、`{PAGETITLE}`
- 下载管理面板, 显示进度与状态, 可打开文件、定位目录、重试失败任务
- 右键菜单下载与页面图片拖拽下载
- 抖音、TikTok、X / Twitter 页面内嵌下载按钮与媒体选项面板
- 抖音与 TikTok 接口响应监听、React 页面数据提取和 DOM 回退嗅探
- X 推文 React Props 媒体提取, 支持多码率视频、GIF、图片与封面
- 弹窗底部的平台按钮开关, 可按 DouYin、TikTok、Twitter 分别启用
- 全局快捷键打开扫描页, 默认 `Alt+Z`
- 图片框选, 在页面拖动矩形后打开扫描页并自动选中区域内图片
- WEBP 转 JPG, 使用浏览器 `OffscreenCanvas` 在下载前转换
- 深色设置页, 包含常规、通知、下载归类、图片过滤、帮助五个分区
- 下载完成/失败通知与提示音, 提示音由 offscreen 文档播放
- 下载归类规则编辑与图片过滤规则导入/导出
- 工具栏弹窗 `版本更新` 按钮, 在线检查 GitHub Releases 最新正式版本
- 发现新版本后可选择暂不更新或更新到最新版本
- 浏览器管理的安装优先使用原生更新通道, 解压缩安装可下载 GitHub Release 更新包

## 安装方式

1. 打开 Edge 的 `edge://extensions/`
2. 开启左侧的 `开发人员模式`
3. 点击 `加载解压缩的扩展`
4. 选择本项目目录 `D:\Projects\Xieg-Downloader`(需替换为你的目录)
5. 将工具栏中的 `Xieg-Downloader` 固定到工具栏

扩展没有构建步骤, 修改源码后可在扩展管理页点击 `重新加载`

## 使用说明

- 点击扩展图标会扫描当前标签页
- 弹窗底部 `在新标签页打开` 会打开完整扫描页, 更适合大量图片筛选
- 资源列表右上角的圆形勾选框用于选择资源, `下载` 下载所选资源, 下拉箭头提供 ZIP 打包
- 筛选栏最右侧的向下箭头用于展开重命名模板、URL 过滤、排序与预览尺寸
- 图片卡片右下角提供打开原链接、预览和单项下载
- 完整扫描页右上角提供下载管理、关于与设置
- 设置页右下角的提示会反馈每次保存结果
- 点击弹窗底部 `版本更新` 会访问 GitHub Releases, 显示当前版本与最新版本
- 发现新版本后可选择 `暂不更新` 或 `更新到最新版本`

## 在线更新

在线更新不需要单独购买或部署服务器, 公共 GitHub 仓库和 GitHub Releases 即可承担版本检查与更新包分发

1. 在弹窗点击 `版本更新`
2. 扩展请求公开的 GitHub `releases/latest` API, 读取最新正式版本号、更新说明与发布资产
3. 版本较新时显示确认弹窗, 由用户决定是否更新
4. 通过扩展商店或企业策略由浏览器管理的安装会先请求 `chrome.runtime.requestUpdateCheck()` 原生更新通道
5. 使用 `加载解压缩的扩展` 安装时, 浏览器不允许扩展改写自己的源码目录, 因此会下载 `Xieg-Downloader-v版本号.zip` 到 `Downloads/Xieg-Downloader-updates`
6. 解压更新包覆盖扩展目录, 然后在 `edge://extensions/` 点击 `重新加载`

发布新版本的维护流程:

1. 同步更新 `manifest.json`, `package.json`, `options/options.html` 与 `CHANGELOG.md` 中的版本号
2. 提交并推送 `main`
3. 创建并推送 `v版本号` 标签, 例如 `git tag v1.2.0`、`git push origin v1.2.0`
4. 运行 `pwsh ./scripts/release.ps1 -Version 版本号 -Publish` 校验源码、生成 ZIP 与 SHA-256 文件并创建 GitHub Release

要让商店安装的版本在后台完全自动升级, 仍需发布到 Edge 加载项商店或 Chrome 应用商店; 自托管 CRX 自动升级还需要稳定扩展密钥、签名的 `.crx`、`update_url` 更新清单 XML, 以及 Edge 企业策略或受管部署配合

## 目录结构

```text
manifest.json           扩展清单
background.js           Service Worker, 网络嗅探、下载和消息路由
common/                 默认配置、工具函数、无依赖 ZIP 打包
content/                页面扫描、拖拽、快捷键和框选脚本
page/                   抖音、TikTok、X 主世界内嵌按钮与接口观察脚本
ui/                     弹窗与完整扫描页共用界面
popup/                  工具栏弹窗入口
imagePage/              完整扫描页入口
options/                深色设置页
offscreen.*             提示音播放
assets/                 自绘图标与提示音
scripts/check.mjs       源码语法与 JSON 校验
scripts/release.ps1     本地校验、打包与 GitHub Release 发布辅助脚本
LICENSE                 MITNC-1.0 许可证
```

## 验证

```powershell
npm run check
```

本次实现同时使用隔离的 Edge 配置加载扩展, 并在本地测试页验证 DOM 图片、CSS 背景图、音频、文档链接识别与界面交互

内嵌按钮使用路由到本机测试内容的 `douyin.com`、`tiktok.com`、`x.com` 页面验证, 覆盖 React Props、详情页全局数据、TikTok 接口响应、媒体选项面板、后台下载命名与平台开关

在线更新使用隔离 Edge 实际请求本仓库 GitHub Releases 验证版本比较、确认弹窗和更新包下载

## 能力边界

- 不破解 DRM、付费墙、登录鉴权或专有媒体协议
- YouTube 等站点可能受其服务条款与浏览器商店政策限制
- `blob:` 图片在页面仍打开时可通过内容脚本转换后下载, 单个资源上限为 24MB
- `blob:` 音视频通常依赖站点 MSE 分片, 复刻版只列出可直接访问的媒体地址
- 抖音、TikTok、X 会持续调整页面类名与数据结构, 复刻版同时使用多级选择器、React 数据与 DOM 回退, 站点大改后仍可能需要更新适配规则
- 内嵌按钮只处理页面公开暴露的媒体数据, 不绕过登录鉴权、付费内容、DRM 或访问限制
- ZIP 打包需要扩展页面能读取资源响应, 受跨域鉴权或一次性签名限制的资源可能无法打包, 但通常仍可交给浏览器原生下载
- 原插件内置的站点专用远程提取脚本未复刻, 复刻版使用通用的 DOM 与网络嗅探策略
- 扩展无法绕过浏览器安全边界自动覆盖一个已加载的解压缩目录; 没有商店或受管更新通道时, 最后一步需要用户解压并重新加载
- GitHub API 未认证请求存在每小时速率限制, 手动点击版本更新的正常使用不会触发限制

## 许可证

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), SPDX 标识为 `LicenseRef-MITNC-1.0`

MITNC-1.0 基于 MIT 风格条款, 但不向 Anthropic, PBC 及其关联方、代理和自动化系统授予任何权利, 因此属于 source-available 自定义许可证, 不是 OSI 认可的开源许可证, GitHub 可能将其识别为 `Other`

许可证原文与说明参考 [the-shop/mitnc](https://github.com/the-shop/mitnc)
