/**
 * @file 设置页逻辑
 */

import
{
    DEFAULT_ROUTER_RULES,
    EXTENSION_NAME
} from "../common/constants.js";
import
{
    escapeHtml,
    formatHotkey,
    getConfig,
    mergeConfig,
    sanitizeFilename,
    saveConfig
} from "../common/utils.js";
import { icon } from "../ui/icons.js";

const SECTIONS =
[
    { key: "general", label: "常规", icon: "settings" },
    { key: "notifications", label: "通知", icon: "info" },
    { key: "router", label: "下载文件归类", icon: "folder" },
    { key: "filter", label: "图片过滤", icon: "link" },
    { key: "help", label: "帮助", icon: "info" }
];

const state =
{
    section: "general",
    config: null,
    recordingHotkey: false
};

const nav = document.getElementById("op-nav");
const content = document.getElementById("op-content");
const toast = document.getElementById("op-toast");
const importInput = document.getElementById("op-filter-import");

function showToast(text, error = false)
{
    toast.textContent = text;
    toast.className = `op-toast is-visible${error ? " is-error" : ""}`;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("is-visible"), 2200);
}

async function persist(text = "设置已保存")
{
    await saveConfig(state.config);
    showToast(text);
}

function renderNav()
{
    nav.innerHTML = SECTIONS.map((section) => `
        <button type="button" class="op-nav-item ${state.section === section.key ? "is-active" : ""}" data-section="${section.key}">
            ${icon(section.icon, 18)}
            <span>${section.label}</span>
        </button>
    `).join("");
}

function switchRow(key, title, extra = "")
{
    const checked = state.config[key] ? "checked" : "";
    return `
        <div class="op-switch-row">
            <div class="op-switch-label">${escapeHtml(title)}${extra}</div>
            <label class="op-switch">
                <input type="checkbox" data-config-key="${key}" ${checked} aria-label="${escapeHtml(title)}">
                <span class="op-switch-track"><i></i></span>
            </label>
        </div>
    `;
}

function renderGeneral()
{
    const hotkeyText = state.recordingHotkey ? "请按下快捷键…" : formatHotkey(state.config);
    content.innerHTML = `
        <div class="op-section">
            ${switchRow("enableBoxSelect", "启用图片拖动框选")}
            ${switchRow("hasContextMenu", "为右键菜单启用“智能下载器下载”")}
            ${switchRow("enabledDragDownload", "开启拖拽下载")}
            ${switchRow("useImgHotKey", "新页面提取快捷键", `
                <button type="button" class="op-hotkey ${state.recordingHotkey ? "is-recording" : ""}" data-action="edit-hotkey" title="点击修改快捷键">
                    <span>${escapeHtml(hotkeyText)}</span>
                    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 20h4l11-11-4-4L4 16v4Zm12.5-16.5 4 4 1.2-1.2a1.4 1.4 0 0 0 0-2l-2-2a1.4 1.4 0 0 0-2 0l-1.2 1.2Z" fill="currentColor"/></svg>
                </button>
            `)}
            ${switchRow("enableRename", "重命名")}
            ${switchRow("opWebpToJpg", "WEBP转JPG")}
            ${switchRow("opMoreImgSel", "默认展示更多图片选项")}
            ${switchRow("opSaveImgSize", "记住图片筛选尺寸")}
            ${switchRow("opExpPage", "导出页面信息")}
        </div>
    `;
}

function renderNotifications()
{
    content.innerHTML = `
        <div class="op-section">
            ${switchRow("showSuccessNot", "下载完成通知")}
            ${switchRow("showFailedNot", "下载失败通知")}
            ${switchRow("playSuccessAud", "下载完成提示音")}
            ${switchRow("playFailedAud", "下载失败提示音")}
        </div>
        <p class="op-hint">通知与提示音仅在对应的开关开启后生效，浏览器可能会另行询问通知权限</p>
    `;
}

function renderRouter()
{
    const rules = Array.isArray(state.config.fileRouterList) ? state.config.fileRouterList : DEFAULT_ROUTER_RULES;
    const rows = rules.map((rule, index) => `
        <tr>
            <td class="op-col-check">
                <label class="op-table-check">
                    <input type="checkbox" data-router-check="${index}" ${rule.checked ? "checked" : ""}>
                    <span></span>
                </label>
            </td>
            <td class="op-folder-cell">${escapeHtml(rule.folder)}</td>
            <td class="op-formats-cell">${escapeHtml((rule.formats || []).join(" , "))}</td>
            <td class="op-col-actions">
                <button type="button" class="op-table-btn" data-action="router-edit" data-index="${index}" title="编辑">${icon("settings", 15)}</button>
                <button type="button" class="op-table-btn is-danger" data-action="router-delete" data-index="${index}" title="删除">${icon("trash", 15)}</button>
            </td>
        </tr>
    `).join("");
    content.innerHTML = `
        <div class="op-section op-router-section">
            ${switchRow("enableRouter", "开启下载归类")}
            <p class="op-description">此功能会自动将文件分发到下载文件夹中相应的子文件夹中。下面是一个文件扩展名的列表，以及下载后它们将被放置的目录。</p>
            <div class="op-table-wrap">
                <table class="op-table op-router-table">
                    <thead>
                        <tr>
                            <th></th>
                            <th>文件夹</th>
                            <th>格式</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                </table>
                <div class="op-table-scroll">
                    <table class="op-table op-router-table">
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            </div>
            <button type="button" class="op-add-row" data-action="router-add"><span>添加目录</span><b>＋</b></button>
        </div>
    `;
}

function renderFilter()
{
    const filters = Array.isArray(state.config.imgFilters) ? state.config.imgFilters : [];
    const rows = filters.length
        ? filters.map((rule, index) => `
            <tr>
                <td class="op-domain-cell">${escapeHtml(rule.domain || "*")}</td>
                <td class="op-regex-cell"><code>${escapeHtml(rule.regex || "")}</code></td>
                <td class="op-col-actions">
                    <button type="button" class="op-table-btn" data-action="filter-edit" data-index="${index}" title="编辑">${icon("settings", 15)}</button>
                    <button type="button" class="op-table-btn is-danger" data-action="filter-delete" data-index="${index}" title="删除">${icon("trash", 15)}</button>
                </td>
            </tr>
        `).join("")
        : '<tr class="op-empty-row"><td colspan="3">暂无数据</td></tr>';
    content.innerHTML = `
        <div class="op-section op-filter-section">
            ${switchRow("imgFilterEnabled", "开启图片过滤")}
            <p class="op-description">开启此功能将过滤掉网站中你不想提取的图片</p>
            <p class="op-description op-example">示例：<br>域名 “*”，正则表达式“.*?”，表示过滤全网全部图片。（域名设置为 “*” 或不填写代表全网过滤）<br>域名“www.example.com”，正则表达式“abc”，表示过滤“www.example.com”域名下图片链接中包含“abc”的图片。</p>
            <div class="op-table-wrap">
                <table class="op-table">
                    <thead>
                        <tr>
                            <th>域名</th>
                            <th>正则表达式</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                </table>
                <div class="op-table-scroll">
                    <table class="op-table">
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            </div>
            <div class="op-filter-actions">
                <button type="button" class="op-add-row" data-action="filter-add"><span>添加规则</span><b>＋</b></button>
                <div class="op-import-export">
                    <button type="button" class="op-text-action" data-action="filter-import">导入</button>
                    <button type="button" class="op-text-action" data-action="filter-export">导出</button>
                </div>
            </div>
        </div>
    `;
}

function renderHelp()
{
    content.innerHTML = `
        <div class="op-help">
            <h2>${EXTENSION_NAME}</h2>
            <p class="op-help-lead">高效管理下载，并扫描网页中的图片、视频、音频与文档链接，快速提取你想要的内容。</p>
            <div class="op-help-grid">
                <div>
                    <h3>已实现的核心能力</h3>
                    <ul>
                        <li>图片 DOM、懒加载当前地址与 CSS 背景图扫描</li>
                        <li>视频、音频和文档链接识别及网络响应嗅探</li>
                        <li>按尺寸、大小、格式和 URL 筛选</li>
                        <li>批量下载、ZIP 打包、文件名模板与链接导出</li>
                        <li>右键下载、拖拽下载、快捷键与框选图片</li>
                        <li>抖音、TikTok、X 页面内嵌下载按钮与媒体选项面板</li>
                        <li>下载归类、通知提示音、图片过滤规则</li>
                    </ul>
                </div>
                <div>
                    <h3>边界说明</h3>
                    <ul>
                        <li>受 DRM、登录鉴权或专有协议保护的媒体不会被破解</li>
                        <li>YouTube 等站点可能受其服务条款或浏览器商店政策限制</li>
                        <li>大型流式视频建议使用原始页面提供的下载方式</li>
                        <li>扫描与下载记录仅保存在本机浏览器存储中</li>
                    </ul>
                </div>
            </div>
            <div class="op-help-note">
                <strong>独立实现声明</strong>
                <span>本扩展是面向学习与个人使用的复刻实现，不包含原插件的远程脚本、广告或统计代码，与官方产品无关。</span>
            </div>
        </div>
    `;
}

function renderContent()
{
    if (state.section === "general")
    {
        renderGeneral();
    }
    else if (state.section === "notifications")
    {
        renderNotifications();
    }
    else if (state.section === "router")
    {
        renderRouter();
    }
    else if (state.section === "filter")
    {
        renderFilter();
    }
    else
    {
        renderHelp();
    }
}

async function updateConfig(mutator, message)
{
    const next = structuredClone(state.config);
    mutator(next);
    state.config = mergeConfig(next);
    await persist(message);
}

function validateRegex(pattern)
{
    try
    {
        new RegExp(pattern);
        return true;
    }
    catch (error)
    {
        return false;
    }
}

function downloadJson(filename, data)
{
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

nav.addEventListener("click", (event) =>
{
    const button = event.target instanceof Element ? event.target.closest("[data-section]") : null;
    if (!button)
    {
        return;
    }
    state.section = button.dataset.section;
    state.recordingHotkey = false;
    renderNav();
    renderContent();
});

content.addEventListener("change", async (event) =>
{
    const input = event.target;
    if (!(input instanceof HTMLInputElement))
    {
        return;
    }
    if (input.dataset.configKey)
    {
        const key = input.dataset.configKey;
        await updateConfig((config) =>
        {
            config[key] = input.checked;
        }, input.checked ? "已开启" : "已关闭");
        return;
    }
    if (input.dataset.routerCheck !== undefined)
    {
        const index = Number(input.dataset.routerCheck);
        await updateConfig((config) =>
        {
            config.fileRouterList[index].checked = input.checked;
        }, "归类规则已更新");
    }
});

content.addEventListener("click", async (event) =>
{
    const button = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    if (!button)
    {
        return;
    }
    const action = button.dataset.action;
    const index = Number(button.dataset.index);
    if (action === "edit-hotkey")
    {
        state.recordingHotkey = true;
        renderGeneral();
        return;
    }
    if (action === "router-add")
    {
        const folder = window.prompt("请输入文件夹名称", "downloads");
        if (folder === null)
        {
            return;
        }
        const formatsText = window.prompt("请输入扩展名，使用逗号分隔", "mp4, mp3, pdf");
        if (formatsText === null)
        {
            return;
        }
        const normalizedFolder = sanitizeFilename(folder, 40).replace(/\./g, "_");
        const formats = Array.from(new Set(formatsText.split(/[,，\s;；]+/).map((value) => value.trim().replace(/^\./, "").toLowerCase()).filter(Boolean)));
        if (!normalizedFolder || !formats.length)
        {
            showToast("文件夹和格式不能为空", true);
            return;
        }
        if (state.config.fileRouterList.some((rule) => rule.folder.toLowerCase() === normalizedFolder.toLowerCase()))
        {
            showToast("文件夹不可重复", true);
            return;
        }
        await updateConfig((config) =>
        {
            config.fileRouterList.push({ checked: true, folder: normalizedFolder, formats });
        }, "目录已添加");
        renderContent();
        return;
    }
    if (action === "router-edit")
    {
        const rule = state.config.fileRouterList[index];
        if (!rule)
        {
            return;
        }
        const folder = window.prompt("修改文件夹名称", rule.folder);
        if (folder === null)
        {
            return;
        }
        const formatsText = window.prompt("修改扩展名，使用逗号分隔", rule.formats.join(", "));
        if (formatsText === null)
        {
            return;
        }
        const normalizedFolder = sanitizeFilename(folder, 40).replace(/\./g, "_");
        const formats = Array.from(new Set(formatsText.split(/[,，\s;；]+/).map((value) => value.trim().replace(/^\./, "").toLowerCase()).filter(Boolean)));
        if (!normalizedFolder || !formats.length)
        {
            showToast("文件夹和格式不能为空", true);
            return;
        }
        if (state.config.fileRouterList.some((entry, entryIndex) => entryIndex !== index && entry.folder.toLowerCase() === normalizedFolder.toLowerCase()))
        {
            showToast("文件夹不可重复", true);
            return;
        }
        await updateConfig((config) =>
        {
            config.fileRouterList[index] = {
                checked: rule.checked,
                folder: normalizedFolder,
                formats
            };
        }, "归类规则已更新");
        renderContent();
        return;
    }
    if (action === "router-delete")
    {
        if (!state.config.fileRouterList[index])
        {
            return;
        }
        await updateConfig((config) =>
        {
            config.fileRouterList.splice(index, 1);
        }, "目录已删除");
        renderContent();
        return;
    }
    if (action === "filter-add" || action === "filter-edit")
    {
        const existing = action === "filter-edit" ? state.config.imgFilters[index] : null;
        if (action === "filter-edit" && !existing)
        {
            return;
        }
        const domain = window.prompt("请输入域名（* 或留空代表全网）", existing?.domain || "*");
        if (domain === null)
        {
            return;
        }
        const regex = window.prompt("请输入正则表达式", existing?.regex || "abc");
        if (regex === null)
        {
            return;
        }
        const normalizedDomain = domain.trim().toLowerCase() || "*";
        if (!validateRegex(regex))
        {
            showToast("正则表达式格式错误", true);
            return;
        }
        if (state.config.imgFilters.some((rule, ruleIndex) => ruleIndex !== index && String(rule.domain || "*").toLowerCase() === normalizedDomain))
        {
            showToast("域名不可重复", true);
            return;
        }
        await updateConfig((config) =>
        {
            if (action === "filter-edit")
            {
                config.imgFilters[index] = { domain: normalizedDomain, regex };
            }
            else
            {
                config.imgFilters.push({ domain: normalizedDomain, regex });
            }
        }, action === "filter-edit" ? "过滤规则已更新" : "过滤规则已添加");
        renderContent();
        return;
    }
    if (action === "filter-delete")
    {
        if (!state.config.imgFilters[index])
        {
            return;
        }
        await updateConfig((config) =>
        {
            config.imgFilters.splice(index, 1);
        }, "过滤规则已删除");
        renderContent();
        return;
    }
    if (action === "filter-export")
    {
        downloadJson("aix-clone-image-filters.json", state.config.imgFilters || []);
        showToast("规则已导出");
        return;
    }
    if (action === "filter-import")
    {
        importInput.value = "";
        importInput.click();
    }
});

importInput.addEventListener("change", async () =>
{
    const file = importInput.files?.[0];
    if (!file)
    {
        return;
    }
    try
    {
        const parsed = JSON.parse(await file.text());
        const list = Array.isArray(parsed) ? parsed : parsed.imgFilters;
        if (!Array.isArray(list))
        {
            throw new Error("JSON 格式不正确");
        }
        const normalized = [];
        const domains = new Set();
        for (const rule of list)
        {
            const domain = String(rule.domain || "*").trim().toLowerCase() || "*";
            const regex = String(rule.regex || "");
            if (!validateRegex(regex))
            {
                throw new Error(`正则表达式无效：${regex}`);
            }
            if (domains.has(domain))
            {
                throw new Error(`域名重复：${domain}`);
            }
            domains.add(domain);
            normalized.push({ domain, regex });
        }
        await updateConfig((config) =>
        {
            config.imgFilters = normalized;
        }, `已导入 ${normalized.length} 条规则`);
        renderContent();
    }
    catch (error)
    {
        showToast(error.message || "导入失败", true);
    }
});

document.addEventListener("keydown", async (event) =>
{
    if (!state.recordingHotkey)
    {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape")
    {
        state.recordingHotkey = false;
        renderGeneral();
        return;
    }
    if (["Control", "Alt", "Shift", "Meta", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight", "CapsLock", "Tab"].includes(event.key) ||
        ["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight", "CapsLock", "Tab"].includes(event.code))
    {
        return;
    }
    state.recordingHotkey = false;
    await updateConfig((config) =>
    {
        config.imgHotKey = event.code;
        config.imgHotKeyAlt = event.altKey;
        config.imgHotKeyCtrl = event.ctrlKey;
        config.imgHotKeyShift = event.shiftKey;
    }, "快捷键已更新");
    renderGeneral();
}, true);

async function init()
{
    state.config = await getConfig();
    if (!Array.isArray(state.config.fileRouterList))
    {
        state.config.fileRouterList = structuredClone(DEFAULT_ROUTER_RULES);
    }
    if (!Array.isArray(state.config.imgFilters))
    {
        state.config.imgFilters = [];
    }
    renderNav();
    renderContent();
}

init().catch((error) =>
{
    content.textContent = `设置页加载失败：${error.message || error}`;
});
