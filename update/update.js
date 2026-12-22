/**
 * @file 独立更新页: 下载校验并自动写入扩展目录
 */

import { downloadAndApplyReleaseUpdate } from "../common/auto-update.js";
import { icon } from "../ui/icons.js";

const app = document.getElementById("app");
const params = new URLSearchParams(location.search);
const targetVersion = params.get("version") || "";
const fromVersion = params.get("from") || chrome.runtime.getManifest().version;
let release = null;
let state = {
    status: "preparing",
    message: "",
    phase: "",
    percent: 0,
    loaded: 0,
    total: 0,
    written: 0,
    fileCount: 0
};

function formatBytes(bytes)
{
    const value = Number(bytes) || 0;
    if (value < 1024)
    {
        return `${value}B`;
    }
    if (value < 1024 * 1024)
    {
        return `${(value / 1024).toFixed(1)}KB`;
    }
    return `${(value / 1024 / 1024).toFixed(2)}MB`;
}

function phaseIndex(phase)
{
    return { downloading: 1, verifying: 2, extracting: 3, writing: 4, restarting: 5 }[phase] || 1;
}

function renderProgress()
{
    const current = phaseIndex(state.phase);
    const steps =
    [
        ["downloading", "下载 GitHub Release 更新包"],
        ["verifying", "验证 SHA-256 校验和"],
        ["extracting", "解压并校验每个文件"],
        ["writing", "自动写入扩展运行文件"],
        ["restarting", "重新加载扩展"]
    ];
    let detail = "正在准备自动更新…";
    if (state.phase === "downloading")
    {
        detail = state.total > 0
            ? `${formatBytes(state.loaded)} / ${formatBytes(state.total)}`
            : `已下载 ${formatBytes(state.loaded)}`;
    }
    else if (state.phase === "writing")
    {
        detail = `${state.written} / ${state.fileCount} 个文件`;
    }
    else if (state.phase === "verifying")
    {
        detail = "更新包完整性校验中";
    }
    else if (state.phase === "extracting")
    {
        detail = "安全解压并校验文件内容";
    }
    return `
        <div class="upd-status">
            <span class="upd-spinner"></span>
            <h2>${state.message || "正在自动更新"}</h2>
            <p>更新过程无需手动解压或替换文件, 请保持此页面打开。</p>
        </div>
        <div class="upd-progress">
            <div class="upd-progress-track"><span style="width:${Math.max(4, state.percent)}%"></span></div>
            <div class="upd-progress-meta"><span>${detail}</span><span>${state.percent}%</span></div>
        </div>
        <ol class="upd-steps">
            ${steps.map(([phase, label], index) =>
            {
                const number = index + 1;
                const cls = number < current ? "is-done" : number === current ? "is-active" : "";
                return `<li class="upd-step ${cls}">${label}</li>`;
            }).join("")}
        </ol>
    `;
}

function render()
{
    const versions = `
        <div class="upd-versions">
            <span>当前 <b>v${fromVersion}</b></span>
            <i>→</i>
            <span>目标 <b>v${targetVersion || "最新"}</b></span>
        </div>
    `;
    const head = `
        <div class="upd-head">
            <img src="../assets/icons/icon48.png" width="44" height="44" alt="">
            <div>
                <small>Xieg-Downloader 自动更新</small>
                <h1>${
                    state.status === "success" ? "更新已完成" :
                    state.status === "error" ? "自动更新未完成" :
                    state.status === "authorize" ? "授权扩展目录" :
                    state.status === "written-warning" ? "文件已写入" : "正在更新"
                }</h1>
            </div>
        </div>
    `;
    let body = "";
    if (["preparing", "updating", "restarting"].includes(state.status))
    {
        body = renderProgress();
    }
    else if (state.status === "authorize")
    {
        body = `
            <div class="upd-status">
                <span class="upd-warning">${icon("folder", 27)}</span>
                <h2>首次自动更新需要一次目录授权</h2>
                <p>请选择当前在 <code>edge://extensions/</code> 中加载的扩展根目录, 即包含 <code>manifest.json</code> 的项目文件夹。浏览器会记住这次读写授权, 后续版本可直接自动更新。</p>
            </div>
            ${state.message ? `<div class="upd-error-box">${state.message}</div>` : ""}
            <p class="upd-source-note">授权后, 更新页会自动下载并校验 GitHub Release, 写入扩展运行文件, 最后调用扩展重载。你的设置、下载记录和下载文件不会被删除。</p>
            <div class="upd-actions">
                <button type="button" class="upd-btn" data-action="close">取消</button>
                <button type="button" class="upd-btn upd-btn-primary" data-action="authorize">选择扩展目录并自动更新</button>
            </div>
        `;
    }
    else if (state.status === "success")
    {
        body = `
            <div class="upd-status">
                <span class="upd-check">${icon("check", 27)}</span>
                <h2>已自动更新到 v${targetVersion}</h2>
                <p>扩展文件已写入并完成重新加载, 无需手动解压、替换或再次点击重新加载。</p>
            </div>
            <p class="upd-source-note">已打开的抖音、TikTok 或 X 页面若需加载新版页面脚本, 请刷新对应网页。</p>
            <div class="upd-actions">
                <button type="button" class="upd-btn upd-btn-primary" data-action="close">关闭更新页面</button>
            </div>
        `;
    }
    else if (state.status === "written-warning")
    {
        body = `
            <div class="upd-status">
                <span class="upd-warning">${icon("info", 27)}</span>
                <h2>更新文件已写入</h2>
                <p>文件已成功覆盖并请求重新加载, 但当前加载的扩展版本仍为 v${chrome.runtime.getManifest().version}。请确认选择的目录确实是当前扩展目录, 然后在扩展管理页点击一次重新加载。</p>
            </div>
            <div class="upd-actions">
                <button type="button" class="upd-btn upd-btn-primary" data-action="close">知道了</button>
            </div>
        `;
    }
    else
    {
        body = `
            <div class="upd-status">
                <span class="upd-warning">${icon("info", 27)}</span>
                <h2>自动更新未完成</h2>
                <p>${state.message || "更新过程中发生错误"}</p>
            </div>
            <div class="upd-actions">
                <button type="button" class="upd-btn" data-action="close">关闭</button>
                <button type="button" class="upd-btn upd-btn-primary" data-action="retry">重试</button>
            </div>
        `;
    }
    app.innerHTML = `<section class="upd-card">${head}${versions}${body}</section>`;
}

async function beginUpdate(interactive)
{
    state =
    {
        status: "updating",
        message: "正在准备更新",
        phase: "downloading",
        percent: 0,
        loaded: 0,
        total: Number(release?.assetSize) || 0,
        written: 0,
        fileCount: 0
    };
    render();
    let lastRender = 0;
    try
    {
        const result = await downloadAndApplyReleaseUpdate(release, {
            interactive,
            onProgress: (progress) =>
            {
                state.phase = progress.phase;
                state.percent = Number(progress.percent) || 0;
                state.loaded = Number(progress.loaded) || state.loaded;
                state.total = Number(progress.total) || state.total;
                state.written = Number(progress.written) || state.written;
                state.fileCount = Number(progress.total) || state.fileCount;
                if (progress.phase === "downloading")
                {
                    state.message = "正在下载更新包";
                }
                else if (progress.phase === "extracting")
                {
                    state.phase = "extracting";
                    state.message = "正在解压并验证文件";
                    state.percent = 75;
                }
                else if (progress.phase === "verifying")
                {
                    state.message = "正在校验更新包";
                    state.percent = 70;
                }
                else if (progress.phase === "writing")
                {
                    state.message = "正在自动写入扩展文件";
                    state.percent = 82 + Math.round((Number(progress.percent) || 0) * 0.18);
                }
                const now = Date.now();
                if (now - lastRender > 80 || progress.percent === 100)
                {
                    lastRender = now;
                    render();
                }
            }
        });
        await chrome.storage.local.set({
            lastAutomaticUpdate: {
                from: fromVersion,
                target: targetVersion,
                appliedAt: Date.now(),
                notified: false,
                files: result.filesWritten
            }
        });
        state.status = "restarting";
        state.phase = "restarting";
        state.percent = 100;
        state.message = "更新已写入, 正在重新加载扩展";
        render();
        setTimeout(() => chrome.runtime.reload(), 950);
    }
    catch (error)
    {
        const directoryCodes =
        [
            "DIRECTORY_ACCESS_REQUIRED",
            "DIRECTORY_SELECTION_CANCELLED",
            "DIRECTORY_PICKER_FAILED",
            "DIRECTORY_PICKER_UNAVAILABLE",
            "INVALID_SOURCE_DIRECTORY"
        ];
        if (directoryCodes.includes(error.code))
        {
            state.status = "authorize";
            state.message = error.code === "DIRECTORY_ACCESS_REQUIRED" ? "" : (error.message || "");
        }
        else
        {
            state.status = "error";
            state.message = error.message || "自动更新失败";
        }
        render();
    }
}

app.addEventListener("click", (event) =>
{
    const button = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    if (!button)
    {
        return;
    }
    if (button.dataset.action === "close")
    {
        window.close();
    }
    else if (button.dataset.action === "retry")
    {
        init(true);
    }
    else if (button.dataset.action === "authorize")
    {
        beginUpdate(true);
    }
});

async function init(retry = false)
{
    const currentVersion = chrome.runtime.getManifest().version;
    if (currentVersion === targetVersion)
    {
        state.status = "success";
        render();
        return;
    }
    const stored = await chrome.storage.local.get("lastAutomaticUpdate");
    const recent = stored.lastAutomaticUpdate;
    if (recent?.target === targetVersion && Date.now() - Number(recent.appliedAt) < 10 * 60 * 1000)
    {
        state.status = "written-warning";
        render();
        return;
    }
    state = { ...state, status: "preparing", message: retry ? "正在重新连接更新服务…" : "" };
    render();
    let response;
    try
    {
        response = await chrome.runtime.sendMessage({ type: "update:check" });
    }
    catch (error)
    {
        state.status = "error";
        state.message = error.message || "无法连接更新服务";
        render();
        return;
    }
    if (!response?.ok || !response.available || response.latestVersion !== targetVersion ||
        !response.downloadUrl || !response.checksumUrl)
    {
        state.status = "error";
        state.message = response?.error || "GitHub Release 信息已变化, 请返回弹窗重新检查更新";
        render();
        return;
    }
    release = response;
    await beginUpdate(false);
}

init().catch((error) =>
{
    state.status = "error";
    state.message = error.message || "更新页面初始化失败";
    render();
});
