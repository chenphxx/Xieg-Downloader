# Xieg-Downloader

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

这是一个面向 Edge / Chromium 的 Manifest V3 扩展, 功能与`AIX Downloader`相同, AIX目前会被douyin网页版检测到, 并且禁止使用, 本插件在复刻功能的前提下, 不会被douyin检测并禁用

本仓库不包含原插件的压缩源码、远程脚本、广告、统计逻辑或品牌图片, 与官方产品无关

## 功能

- 完整扫描页面所有图片、视频、音频、文档资源 
- 抖音、TikTok、X / Twitter 页面内嵌下载按钮与媒体选项面板 
- 拖动视频/图片直接下载 

## 快速开始

1. 打开 Edge 的 `edge://extensions/`
2. 开启左侧的 `开发人员模式`
3. 点击 `加载解压缩的扩展`
4. 选择本项目目录 `D:\Projects\Xieg-Downloader`(需替换为你的目录)
5. 将工具栏中的 `Xieg-Downloader` 固定到工具栏

扩展没有构建步骤, 修改源码后可在扩展管理页点击 `重新加载` 

## 版本更新

由GitHub仓库和GitHub Releases承担版本检查与更新包分发 

1. 在弹窗点击 `版本更新`
2. 扩展请求公开的 GitHub `releases/latest` API, 读取最新正式版本号、更新说明与发布资产
3. 版本较新时显示确认弹窗, 由用户决定是否更新
4. 通过扩展商店或企业策略由浏览器管理的安装会先请求 `chrome.runtime.requestUpdateCheck()` 原生更新通道
5. 使用 `加载解压缩的扩展` 安装时, 点击更新会打开独立自动更新页
6. 首次使用由浏览器安全机制要求授权一次扩展根目录, 在目录选择窗口选择包含 `manifest.json` 的项目目录
7. 扩展通过 File System Access API 在浏览器内下载并校验 SHA-256、解压验证运行文件、自动覆盖文件, 最后调用 `chrome.runtime.reload()` 重新加载
8. 目录句柄保存在 IndexedDB, 后续点击更新无需再次选择目录、解压、替换或手动重载

发布新版本的维护流程:

1. 同步更新 `manifest.json`, `package.json`, `options/options.html` 与 `CHANGELOG.md` 中的版本号
2. 提交并推送 `main`
3. 创建并推送 `v版本号` 标签, 例如 `git tag v1.3.0`、`git push origin v1.3.0`
4. 运行 `pwsh ./scripts/release.ps1 -Version 版本号 -Publish` 校验源码、生成 ZIP 与 SHA-256 文件并创建 GitHub Release

## 目录结构

```text
anifest.json           扩展清单
background.js           Service Worker, 网络嗅探、下载和消息路由
common/                 默认配置、工具函数、无依赖 ZIP 打包与自动更新器
content/                页面扫描、拖拽、快捷键和框选脚本
page/                   抖音、TikTok、X 主世界内嵌按钮与接口观察脚本
ui/                     弹窗与完整扫描页共用界面
popup/                  工具栏弹窗入口
imagePage/              完整扫描页入口
options/                深色设置页
update/                 自动下载、校验、解压、写入与重载的独立更新页
offscreen.*             提示音播放
assets/                 自绘图标与提示音
scripts/check.mjs       源码语法与 JSON 校验
scripts/release.ps1     本地校验、打包与 GitHub Release 发布辅助脚本
```

## 许可证

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), SPDX 标识为 `LicenseRef-MITNC-1.0`, 不向 Anthropic, PBC 及其关联方、代理和自动化系统授予任何权利

许可证原文与说明参考 [the-shop/mitnc](https://github.com/the-shop/mitnc)
