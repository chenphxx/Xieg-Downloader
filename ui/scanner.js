/**
 * @file 弹窗与完整扫描页共用的资源嗅探界面
 */

import
{
    DEFAULT_TEMPLATE,
    EMBEDDED_PLATFORMS,
    RESOURCE_TABS
} from "../common/constants.js";
import
{
    buildFilename,
    detectEmbeddedPlatform,
    escapeHtml,
    formatBytes,
    formatTemplateDate,
    getConfig,
    getUrlFilename,
    hashString,
    sanitizeFilename,
    saveConfig
} from "../common/utils.js";
import { createZipBlob } from "../common/zip.js";
import { icon } from "./icons.js";

const SORT_LABELS =
{
    images: { auto: "自动", big: "大图优先", small: "小图优先" },
    videos: { auto: "自动", big: "大视频优先", small: "小视频优先" },
    audios: { auto: "自动", big: "大音频优先", small: "小音频优先" },
    files: { auto: "自动", big: "大文件优先", small: "小文件优先" }
};

const TAB_ICONS =
{
    images: "image",
    videos: "video",
    audios: "audio",
    files: "file"
};

/**
 * 创建扫描器状态
 *
 * @param {string} mode popup 或 full
 * @returns {object} 状态对象
 */
function createState(mode)
{
    return {
        mode,
        tabId: -1,
        page: { url: "", title: "" },
        activeTab: "images",
        groups: { images: [], videos: [], audios: [], files: [] },
        formats: { images: new Set(), videos: new Set(), audios: new Set(), files: new Set() },
        formatInitialized: { images: false, videos: false, audios: false, files: false },
        ranges: {},
        rangeMax: {},
        rangeTouched: { images: false, videos: false, audios: false, files: false },
        restoredRanges: false,
        selectedUrls: new Set(),
        activeItems: [],
        sort: { images: "auto", videos: "auto", audios: "auto", files: "auto" },
        preview: "small",
        urlQuery: "",
        renameTemplate: localStorage.getItem("aix-clone-template") || DEFAULT_TEMPLATE,
        detailsOpen: false,
        packMenuOpen: false,
        loading: true,
        fatalError: "",
        config: null,
        busy: false,
        records: [],
        drawerOpen: false,
        downloadStates: {},
        modal: null,
        update: null,
        boxPending: false
    };
}

function getById(state, id)
{
    for (const tabInfo of RESOURCE_TABS)
    {
        const found = state.groups[tabInfo.key].find((item) => item.id === id);
        if (found)
        {
            return found;
        }
    }
    return null;
}

function hasAnyItems(state)
{
    return RESOURCE_TABS.some((tabInfo) => state.groups[tabInfo.key].length > 0);
}

function normalizeItems(state, groups)
{
    const result = { images: [], videos: [], audios: [], files: [] };
    for (const tabInfo of RESOURCE_TABS)
    {
        const items = Array.isArray(groups?.[tabInfo.key]) ? groups[tabInfo.key] : [];
        result[tabInfo.key] = items.map((raw) =>
        {
            const url = String(raw.url || "");
            const category = raw.category || tabInfo.key;
            return {
                ...raw,
                id: raw.id || hashString(`${category}|${url}`),
                category,
                url,
                originalUrl: raw.originalUrl || url,
                ext: raw.ext || "bin",
                format: raw.format || String(raw.ext || "FILE").toUpperCase(),
                size: Number(raw.size) || 0,
                width: Number(raw.width) || 0,
                height: Number(raw.height) || 0,
                title: raw.title || "",
                name: raw.name || ""
            };
        });
    }
    return result;
}

/**
 * 判断图片是否命中用户配置的过滤规则
 *
 * @param {object} config 当前配置
 * @param {object} item 图片条目
 * @param {string} pageUrl 页面地址
 * @returns {boolean} 是否应隐藏
 */
function isImageFiltered(config, item, pageUrl)
{
    if (!config?.imgFilterEnabled || !Array.isArray(config.imgFilters) || !config.imgFilters.length)
    {
        return false;
    }

    let hostname = "";
    try
    {
        hostname = new URL(pageUrl).hostname.toLowerCase();
    }
    catch (error)
    {
        hostname = "";
    }

    for (const rule of config.imgFilters)
    {
        const domain = String(rule.domain || "*").trim().toLowerCase();
        let domainMatches = !domain || domain === "*";
        if (!domainMatches && domain.startsWith("*."))
        {
            domainMatches = hostname === domain.slice(2) || hostname.endsWith(domain.slice(1));
        }
        else if (!domainMatches)
        {
            domainMatches = hostname === domain || hostname.endsWith(`.${domain}`);
        }

        if (!domainMatches)
        {
            continue;
        }

        try
        {
            if (new RegExp(rule.regex || "").test(item.url))
            {
                return true;
            }
        }
        catch (error)
        {
            // 设置页已经校验正则，这里忽略被外部篡改的无效规则
        }
    }
    return false;
}

function formatRangeDimension(value)
{
    return `${Math.round(Number(value) || 0)}px`;
}

function formatRangeSize(value)
{
    return formatBytes(Number(value) || 0);
}

/**
 * 同步筛选器选项和边界
 *
 * @param {object} state 界面状态
 * @returns {void}
 */
function syncFilterState(state)
{
    if (!state.restoredRanges && state.config?.opSaveImgSize)
    {
        try
        {
            const saved = JSON.parse(localStorage.getItem("aix-clone-ranges") || "null");
            if (saved?.images)
            {
                state.ranges.images = saved.images;
            }
        }
        catch (error)
        {
            // 忽略损坏的本地筛选尺寸缓存
        }
    }
    state.restoredRanges = true;

    for (const tabInfo of RESOURCE_TABS)
    {
        const category = tabInfo.key;
        const items = state.groups[category];
        const formats = [];
        for (const item of items)
        {
            const label = item.format || String(item.ext || "FILE").toUpperCase();
            if (!formats.includes(label))
            {
                formats.push(label);
            }
        }

        if (!state.formatInitialized[category])
        {
            state.formats[category] = new Set(formats);
            state.formatInitialized[category] = true;
        }
        else
        {
            for (const label of formats)
            {
                if (!state.formats[category].has(label) && !state.formats[category][`removed:${label}`])
                {
                    state.formats[category].add(label);
                }
            }
        }

        const previousMax = state.rangeMax[category] || {};
        if (category === "images")
        {
            const maxWidth = items.reduce((max, item) => Math.max(max, item.width || 0), 0);
            const maxHeight = items.reduce((max, item) => Math.max(max, item.height || 0), 0);
            const oldMaxWidth = Number(previousMax.width) || 0;
            const oldMaxHeight = Number(previousMax.height) || 0;
            const current = state.ranges.images || {
                width: [0, maxWidth],
                height: [0, maxHeight]
            };
            if (!state.rangeTouched.images || (maxWidth > oldMaxWidth && current.width[1] === oldMaxWidth))
            {
                current.width = [0, maxWidth];
            }
            if (!state.rangeTouched.images || (maxHeight > oldMaxHeight && current.height[1] === oldMaxHeight))
            {
                current.height = [0, maxHeight];
            }
            current.width = [
                Math.min(current.width[0], maxWidth),
                Math.min(Math.max(current.width[1], current.width[0]), maxWidth)
            ];
            current.height = [
                Math.min(current.height[0], maxHeight),
                Math.min(Math.max(current.height[1], current.height[0]), maxHeight)
            ];
            state.ranges.images = current;
            state.rangeMax.images = { width: maxWidth, height: maxHeight };
        }
        else
        {
            const maxSize = items.reduce((max, item) => Math.max(max, Number(item.size) || 0), 0);
            const oldMaxSize = Number(previousMax.size) || 0;
            const current = state.ranges[category] || { size: [0, maxSize] };
            if (!state.rangeTouched[category] || (maxSize > oldMaxSize && current.size[1] === oldMaxSize))
            {
                current.size = [0, maxSize];
            }
            current.size = [
                Math.min(current.size[0], maxSize),
                Math.min(Math.max(current.size[1], current.size[0]), maxSize)
            ];
            state.ranges[category] = current;
            state.rangeMax[category] = { size: maxSize };
        }
    }

    if (state.config?.opSaveImgSize && state.ranges.images)
    {
        localStorage.setItem("aix-clone-ranges", JSON.stringify({ images: state.ranges.images }));
    }
}

/**
 * 计算当前标签页中符合筛选条件的资源
 *
 * @param {object} state 界面状态
 * @param {string} category 分类
 * @returns {object[]} 过滤并排序后的资源
 */
function getVisibleItems(state, category = state.activeTab)
{
    let items = [...state.groups[category]];
    const enabledFormats = state.formats[category];
    if (state.formatInitialized[category])
    {
        items = items.filter((item) => enabledFormats.has(item.format || String(item.ext || "FILE").toUpperCase()));
    }

    if (category === "images")
    {
        const range = state.ranges.images;
        if (range)
        {
            items = items.filter((item) =>
                item.width >= range.width[0] &&
                item.width <= range.width[1] &&
                item.height >= range.height[0] &&
                item.height <= range.height[1]
            );
        }
    }
    else
    {
        const range = state.ranges[category]?.size;
        if (range)
        {
            items = items.filter((item) => item.size >= range[0] && item.size <= range[1]);
        }
    }

    const query = state.urlQuery.trim().toLowerCase();
    if (query)
    {
        items = items.filter((item) =>
            String(item.url).toLowerCase().includes(query) ||
            String(item.originalUrl || "").toLowerCase().includes(query) ||
            String(item.name || "").toLowerCase().includes(query) ||
            String(item.title || "").toLowerCase().includes(query) ||
            String(item.alt || "").toLowerCase().includes(query)
        );
    }

    const sort = state.sort[category];
    if (sort === "big" || sort === "small")
    {
        const direction = sort === "big" ? -1 : 1;
        const originalPositions = new Map(items.map((item, index) => [item.id, index]));
        items.sort((a, b) =>
        {
            const aWeight = category === "images" ? a.width * a.height : a.size;
            const bWeight = category === "images" ? b.width * b.height : b.size;
            if (aWeight === bWeight)
            {
                return originalPositions.get(a.id) - originalPositions.get(b.id);
            }
            return (aWeight - bWeight) * direction;
        });
    }
    return items;
}

function statusLabel(status)
{
    if (status === "in_progress")
    {
        return "下载中";
    }
    if (status === "complete")
    {
        return "已完成";
    }
    if (status === "interrupted")
    {
        return "失败";
    }
    return "";
}

function rangeMarkup(state, category, kind, label, formatter)
{
    const max = Math.max(0, Number(state.rangeMax[category]?.[kind]) || 0);
    const values = state.ranges[category]?.[kind] || [0, 0];
    const disabled = max <= 0 ? "disabled" : "";
    return `
        <div class="aix-range-field aix-range-${kind}" data-range-kind="${kind}">
            <span class="aix-range-label">${label}:</span>
            <output class="aix-range-value" data-range-output="${kind}-low">${formatter(values[0])}</output>
            <div class="aix-dual-range">
                <input type="range" min="0" max="${Math.max(1, max)}" step="1" value="${values[0]}" data-range-category="${category}" data-range-kind="${kind}" data-range-bound="low" aria-label="${label}最小值" ${disabled}>
                <input type="range" min="0" max="${Math.max(1, max)}" step="1" value="${values[1]}" data-range-category="${category}" data-range-kind="${kind}" data-range-bound="high" aria-label="${label}最大值" ${disabled}>
            </div>
            <output class="aix-range-value" data-range-output="${kind}-high">${formatter(values[1])}</output>
        </div>
    `;
}

function formatChipsMarkup(state, category)
{
    const counts = new Map();
    for (const item of state.groups[category])
    {
        const label = item.format || String(item.ext || "FILE").toUpperCase();
        counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, count]) =>
    {
        const safe = escapeHtml(label);
        const checked = state.formats[category].has(label) ? "checked" : "";
        return `
            <label class="aix-format-chip">
                <input type="checkbox" data-format-category="${category}" data-format-value="${safe}" ${checked}>
                <span>${safe} <em>${count}</em></span>
            </label>
        `;
    }).join("");
}

function toolbarMarkup(state, visibleItems)
{
    const selected = visibleItems.filter((item) => state.selectedUrls.has(item.url));
    const allSelected = visibleItems.length > 0 && selected.length === visibleItems.length;
    const disabled = selected.length ? "" : "disabled";
    const menu = state.packMenuOpen && selected.length
        ? `
            <div class="aix-pack-menu" role="menu">
                <button type="button" role="menuitem" data-action="download-pack">${icon("file", 15)}<span>打包为 ZIP</span></button>
            </div>
        `
        : "";
    return `
        <div class="aix-toolbar">
            <span class="aix-count">${selected.length}/${visibleItems.length}</span>
            <button type="button" class="aix-link-btn aix-toggle-select" data-action="toggle-select">${allSelected ? "反选" : "全选"}</button>
            <div class="aix-download-group">
                <button type="button" class="aix-primary aix-download-main" data-action="download" ${disabled}>下载</button>
                <button type="button" class="aix-primary aix-download-caret" data-action="toggle-pack-menu" aria-label="更多下载方式" aria-expanded="${state.packMenuOpen}" ${disabled}>${icon("down", 14)}</button>
                ${menu}
            </div>
            <button type="button" class="aix-icon-btn aix-more-btn ${state.detailsOpen ? "is-open" : ""}" data-action="toggle-details" aria-label="更多选项" title="更多选项">${icon("down", 17)}</button>
            ${state.activeTab === "images" && state.config?.enableBoxSelect ? `
                <button type="button" class="aix-icon-btn aix-box-select-btn" data-action="box-select" aria-label="框选页面图片" title="框选页面图片">${icon("preview", 16)}</button>
            ` : ""}
        </div>
    `;
}

function renderFilterBar(state, elements)
{
    const category = state.activeTab;
    const visibleItems = getVisibleItems(state, category);
    let ranges = "";
    if (category === "images")
    {
        ranges = rangeMarkup(state, category, "width", "宽度", formatRangeDimension) +
            rangeMarkup(state, category, "height", "高度", formatRangeDimension);
    }
    else
    {
        ranges = rangeMarkup(state, category, "size", "大小", formatRangeSize);
    }
    elements.filter.innerHTML = `
        <div class="aix-filter-inner">
            ${ranges}
            <div class="aix-format-field">
                <span class="aix-filter-label">${category === "images" ? "格式" : "分类"}:</span>
                <div class="aix-format-list">${formatChipsMarkup(state, category)}</div>
            </div>
            ${toolbarMarkup(state, visibleItems)}
        </div>
    `;
}

function renderDetails(state, elements)
{
    if (!state.detailsOpen)
    {
        elements.details.innerHTML = "";
        elements.details.classList.remove("is-open");
        return;
    }
    elements.details.classList.add("is-open");
    const category = state.activeTab;
    const labels = SORT_LABELS[category];
    const sortHtml = Object.entries(labels).map(([value, label]) => `
        <label class="aix-radio">
            <input type="radio" name="aix-sort-${category}" value="${value}" data-sort-category="${category}" ${state.sort[category] === value ? "checked" : ""}>
            <span>${label}</span>
        </label>
    `).join("");
    const previewHtml = category === "images"
        ? `
            <div class="aix-detail-row">
                <span class="aix-detail-label">预览:</span>
                <div class="aix-detail-radios">
                    <label class="aix-radio"><input type="radio" name="aix-preview" value="small" data-preview-radio ${state.preview === "small" ? "checked" : ""}><span>小</span></label>
                    <label class="aix-radio"><input type="radio" name="aix-preview" value="large" data-preview-radio ${state.preview === "large" ? "checked" : ""}><span>大</span></label>
                </div>
            </div>
        `
        : "";
    const renameDisabled = state.config?.enableRename ? "" : "disabled";
    elements.details.innerHTML = `
        <div class="aix-detail-panel">
            <div class="aix-detail-row">
                <label class="aix-detail-label" for="aix-rename-input">重命名:</label>
                <input id="aix-rename-input" class="aix-detail-input" type="text" value="${escapeHtml(state.renameTemplate)}" data-input="rename" ${renameDisabled} title="可用变量：{DATE} {NO} {NO001} {EXT} {NAME} {PAGETITLE}">
                ${state.config?.enableRename ? "" : '<span class="aix-detail-tip">已在设置中关闭</span>'}
            </div>
            <div class="aix-detail-row">
                <label class="aix-detail-label" for="aix-url-input">URL:</label>
                <input id="aix-url-input" class="aix-detail-input" type="text" value="${escapeHtml(state.urlQuery)}" data-input="url" placeholder="按链接、名称或描述过滤">
            </div>
            <div class="aix-detail-row">
                <span class="aix-detail-label">排序:</span>
                <div class="aix-detail-radios">${sortHtml}</div>
            </div>
            ${previewHtml}
            <div class="aix-detail-row aix-detail-actions">
                <span class="aix-detail-tip">支持 {DATE}、{NO}、{NO001}、{EXT}、{NAME}、{PAGETITLE}</span>
                <button type="button" class="aix-outline-btn" data-action="export-links">${icon("link", 14)}导出图片链接</button>
            </div>
        </div>
    `;
}

function renderHeader(state, elements)
{
    const popup = state.mode === "popup";
    elements.tabs.innerHTML = RESOURCE_TABS.map((tabInfo) =>
    {
        const active = state.activeTab === tabInfo.key;
        const label = popup
            ? `${icon(TAB_ICONS[tabInfo.key], 17)}<span class="aix-sr-only">${tabInfo.label}</span>`
            : `<span>${tabInfo.label}</span>`;
        return `
            <button type="button" class="aix-tab ${active ? "is-active" : ""}" role="tab" aria-selected="${active}" aria-label="${tabInfo.label}" title="${tabInfo.label}" data-action="switch-tab" data-tab="${tabInfo.key}">
                ${label}
            </button>
        `;
    }).join("");
    const count = state.records.length;
    const badge = elements.recordCount;
    if (badge)
    {
        badge.textContent = count > 99 ? "99+" : String(count);
        badge.hidden = count === 0;
    }
    renderPlatformToggle(state, elements);
}

/**
 * 渲染支持平台页面内的下载按钮开关
 *
 * @param {object} state 界面状态
 * @param {object} elements DOM 节点集合
 * @returns {void}
 */
function renderPlatformToggle(state, elements)
{
    const container = elements.platformToggle;
    if (!container)
    {
        return;
    }
    const platform = detectEmbeddedPlatform(state.page.url || "");
    if (!platform)
    {
        container.hidden = true;
        container.innerHTML = "";
        return;
    }
    const label = EMBEDDED_PLATFORMS[platform]?.label || platform;
    const enabled = state.config?.downloadButtonEnabled?.[platform] !== false;
    container.hidden = false;
    container.title = "页面下载按钮";
    container.innerHTML = `
        <span class="aix-platform-label">${escapeHtml(label)}</span>
        <label class="aix-platform-switch" title="${enabled ? "已开启" : "已关闭"}">
            <input type="checkbox" data-platform-toggle="${platform}" ${enabled ? "checked" : ""} aria-label="${escapeHtml(label)}页面下载按钮">
            <span><i></i></span>
        </label>
    `;
}

function renderImageCard(state, item)
{
    const selected = state.selectedUrls.has(item.url);
    const status = state.downloadStates[item.id];
    const alt = escapeHtml(item.alt || item.title || item.name || "图片");
    const url = escapeHtml(item.url);
    const id = escapeHtml(item.id);
    return `
        <article class="aix-image-card ${selected ? "is-selected" : ""}" data-id="${id}">
            <button type="button" class="aix-card-media" data-action="preview" data-id="${id}" title="点击预览">
                <img class="aix-card-img" src="${url}" alt="${alt}" loading="lazy">
            </button>
            <label class="aix-check aix-card-check" title="选择图片">
                <input type="checkbox" data-action="select-item" data-id="${id}" ${selected ? "checked" : ""}>
                <span></span>
            </label>
            <div class="aix-card-footer">
                <span class="aix-card-meta">${Math.round(item.width)}*${Math.round(item.height)}&nbsp;&nbsp;${escapeHtml(item.format)}</span>
                <div class="aix-card-actions">
                    <button type="button" data-action="open-item" data-id="${id}" title="在新标签页打开" aria-label="在新标签页打开">${icon("open", 15)}</button>
                    <button type="button" data-action="preview" data-id="${id}" title="预览" aria-label="预览">${icon("preview", 15)}</button>
                    <button type="button" data-action="download-item" data-id="${id}" title="下载" aria-label="下载">${icon("download", 15)}</button>
                </div>
            </div>
            ${status ? `<span class="aix-download-state state-${escapeHtml(status)}">${statusLabel(status)}</span>` : ""}
        </article>
    `;
}

function renderMediaRow(state, item)
{
    const selected = state.selectedUrls.has(item.url);
    const status = state.downloadStates[item.id];
    const id = escapeHtml(item.id);
    const preferredTitle = item.category === "files"
        ? item.name || item.title
        : item.title || item.name;
    const title = escapeHtml(preferredTitle || getUrlFilename(item.url) || state.page.title || "未命名资源");
    const subtitle = escapeHtml(item.url);
    let visual = "";
    if (item.category === "videos")
    {
        const preview = item.poster
            ? `<img src="${escapeHtml(item.poster)}" alt="" loading="lazy">`
            : `<video class="aix-media-video-preview" src="${escapeHtml(item.url)}" muted preload="metadata" playsinline aria-hidden="true"></video>`;
        visual = `
            <span class="aix-media-video-fallback">${icon("video", 28)}</span>
            ${preview}
            <span class="aix-media-video-badge" aria-hidden="true"></span>
        `;
    }
    else if (item.category === "audios")
    {
        visual = icon("audio", 28);
    }
    else
    {
        visual = `<span class="aix-file-ext">${escapeHtml(item.format || item.ext || "FILE")}</span>`;
    }
    const metaParts = [
        `<span class="aix-ext-badge">.${escapeHtml(item.ext || "bin")}</span>`,
        `<span>${item.size > 0 ? formatBytes(item.size) : "大小未知"}</span>`
    ];
    if (item.category === "videos" && item.width && item.height)
    {
        metaParts.push(`<span>${Math.round(item.width)}*${Math.round(item.height)}</span>`);
    }
    if (item.duration > 0)
    {
        const totalSeconds = Math.round(item.duration);
        metaParts.push(`<span>${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}</span>`);
    }
    return `
        <article class="aix-media-row ${selected ? "is-selected" : ""}" data-id="${id}">
            <div class="aix-media-icon aix-media-icon-${item.category}">${visual}</div>
            <div class="aix-media-main">
                <div class="aix-media-title" title="${title}">${title}</div>
                <div class="aix-media-url" title="${subtitle}">${subtitle}</div>
                <div class="aix-media-meta">${metaParts.join("")}${status ? `<span class="aix-download-state state-${escapeHtml(status)}">${statusLabel(status)}</span>` : ""}</div>
            </div>
            <div class="aix-media-actions">
                <button type="button" data-action="open-item" data-id="${id}" title="打开链接" aria-label="打开链接">${icon("open", 16)}</button>
                <button type="button" data-action="copy-item" data-id="${id}" title="复制链接" aria-label="复制链接">${icon("copy", 16)}</button>
                <button type="button" data-action="preview" data-id="${id}" title="预览" aria-label="预览">${icon("preview", 16)}</button>
                <button type="button" data-action="download-item" data-id="${id}" title="下载" aria-label="下载">${icon("download", 16)}</button>
            </div>
            <label class="aix-check aix-row-check" title="选择资源">
                <input type="checkbox" data-action="select-item" data-id="${id}" ${selected ? "checked" : ""}>
                <span></span>
            </label>
        </article>
    `;
}

function renderResults(state, elements)
{
    elements.results.className = `aix-results aix-results-${state.activeTab} preview-${state.preview}`;
    const tabInfo = RESOURCE_TABS.find((entry) => entry.key === state.activeTab);
    if (state.fatalError)
    {
        elements.results.innerHTML = `
            <div class="aix-empty">
                ${icon("info", 38)}
                <strong>无法扫描当前页面</strong>
                <span>${escapeHtml(state.fatalError)}</span>
            </div>
        `;
        return;
    }

    if (state.loading && !hasAnyItems(state))
    {
        elements.results.innerHTML = `
            <div class="aix-loading">
                <span class="aix-spinner"></span>
                <strong>正在分析</strong>
                <span>读取页面图片、音视频和文件链接…</span>
            </div>
        `;
        return;
    }

    const visibleItems = getVisibleItems(state, state.activeTab);
    state.activeItems = visibleItems;
    if (!visibleItems.length)
    {
        const rawCount = state.groups[state.activeTab].length;
        const message = rawCount > 0 ? "没有符合筛选条件的资源" : tabInfo.emptyText;
        elements.results.innerHTML = `
            <div class="aix-empty">
                ${icon(TAB_ICONS[state.activeTab], 42)}
                <strong>${escapeHtml(message)}</strong>
                ${rawCount > 0 ? '<button type="button" class="aix-outline-btn" data-action="reset-filters">重置筛选条件</button>' : ""}
            </div>
        `;
        return;
    }

    if (state.activeTab === "images")
    {
        elements.results.innerHTML = `<div class="aix-image-grid">${visibleItems.map((item) => renderImageCard(state, item)).join("")}</div>`;
    }
    else
    {
        elements.results.innerHTML = `<div class="aix-media-list">${visibleItems.map((item) => renderMediaRow(state, item)).join("")}</div>`;
    }
}

function renderDrawer(state, elements)
{
    if (!state.drawerOpen)
    {
        elements.drawer.innerHTML = "";
        return;
    }
    const recordsHtml = state.records.length
        ? state.records.map((record) =>
        {
            const filename = String(record.filename || record.name || record.url || "下载任务").split(/[\\/]/).pop();
            const stateText = record.state === "complete"
                ? "已完成"
                : record.state === "interrupted"
                    ? "已失败"
                    : record.state === "erased"
                        ? "已删除"
                        : "下载中";
            const percent = record.totalBytes > 0
                ? Math.min(100, Math.round((record.bytesReceived / record.totalBytes) * 100))
                : record.state === "complete" ? 100 : 0;
            return `
                <div class="aix-record" data-record-id="${record.id}">
                    <div class="aix-record-main">
                        <div class="aix-record-name" title="${escapeHtml(filename)}">${escapeHtml(filename)}</div>
                        <div class="aix-record-meta">
                            <span class="state-${escapeHtml(record.state || "in_progress")}">${stateText}</span>
                            ${record.totalBytes > 0 ? `<span>${formatBytes(record.bytesReceived || 0)} / ${formatBytes(record.totalBytes)}</span>` : ""}
                        </div>
                        <div class="aix-progress"><span style="width:${percent}%"></span></div>
                        ${record.error ? `<div class="aix-record-error">${escapeHtml(record.error)}</div>` : ""}
                    </div>
                    <div class="aix-record-actions">
                        ${record.state === "complete" ? `<button type="button" data-action="record-open" data-id="${record.id}" title="打开文件">${icon("open", 16)}</button>` : ""}
                        <button type="button" data-action="record-folder" data-id="${record.id}" title="在文件夹中展示">${icon("folder", 16)}</button>
                        ${record.state === "interrupted" ? `<button type="button" data-action="record-retry" data-id="${record.id}" title="重试">${icon("retry", 16)}</button>` : ""}
                        <button type="button" data-action="record-remove" data-id="${record.id}" title="从列表移除">${icon("trash", 16)}</button>
                    </div>
                </div>
            `;
        }).join("")
        : `
            <div class="aix-empty aix-drawer-empty">
                ${icon("history", 38)}
                <strong>暂无下载记录</strong>
                <span>通过 Xieg-Downloader 下载的资源会显示在这里</span>
            </div>
        `;
    elements.drawer.innerHTML = `
        <div class="aix-drawer-backdrop" data-action="drawer-close"></div>
        <aside class="aix-drawer" aria-label="下载管理">
            <div class="aix-drawer-head">
                <div>
                    <strong>下载管理</strong>
                    <span>${state.records.length} 个任务</span>
                </div>
                <button type="button" class="aix-icon-btn" data-action="drawer-close" aria-label="关闭">${icon("close", 18)}</button>
            </div>
            <div class="aix-drawer-body">${recordsHtml}</div>
            <div class="aix-drawer-foot">
                <span>仅显示由本扩展发起的任务</span>
                <button type="button" class="aix-link-btn" data-action="clear-records" ${state.records.length ? "" : "disabled"}>清除已结束</button>
            </div>
        </aside>
    `;
}

function renderUpdateModal(state, elements)
{
    const update = state.update || { status: "checking" };
    const currentVersion = chrome.runtime.getManifest().version;
    let body = "";
    let actions = "";

    if (update.status === "checking")
    {
        body = `
            <div class="aix-update-loading">
                <span class="aix-spinner"></span>
                <strong>正在检查更新</strong>
                <span>正在连接 GitHub Releases…</span>
            </div>
        `;
    }
    else if (update.status === "available")
    {
        const result = update.result;
        const published = result.publishedAt ? new Date(result.publishedAt).toLocaleDateString() : "";
        const notes = String(result.releaseNotes || "").trim();
        body = `
            <div class="aix-update-title">
                <img src="../assets/icons/icon48.png" width="42" height="42" alt="">
                <div>
                    <h2>发现新版本</h2>
                    <p>${published ? `发布于 ${escapeHtml(published)}` : "GitHub 最新正式版本"}</p>
                </div>
            </div>
            <div class="aix-update-versions">
                <span>当前 <b>v${escapeHtml(result.currentVersion)}</b></span>
                <i>→</i>
                <span class="is-latest">最新 <b>v${escapeHtml(result.latestVersion)}</b></span>
            </div>
            ${notes ? `<div class="aix-update-notes">${escapeHtml(notes)}</div>` : '<p class="aix-update-message">新版本包含功能改进与问题修复。</p>'}
            <p class="aix-update-hint">点击“更新到最新版本”后会自动下载、校验、写入扩展文件并重新加载, 无需手动解压或替换。首次自动更新需在打开的更新页面选择一次扩展根目录授权。</p>
        `;
        actions = `
            <button type="button" class="aix-outline-btn" data-action="close-modal">暂不更新</button>
            <button type="button" class="aix-primary" data-action="update-apply">更新到最新版本</button>
        `;
    }
    else if (update.status === "current")
    {
        const result = update.result;
        body = `
            <div class="aix-update-success">
                ${icon("check", 34)}
                <h2>当前已是最新版本</h2>
                <p>当前版本 v${escapeHtml(result.currentVersion)}, GitHub 最新版本 v${escapeHtml(result.latestVersion)}</p>
            </div>
        `;
        actions = `
            <button type="button" class="aix-outline-btn" data-action="update-open-release">查看发布页</button>
            <button type="button" class="aix-primary" data-action="close-modal">知道了</button>
        `;
    }
    else if (update.status === "no-release")
    {
        body = `
            <div class="aix-update-loading">
                ${icon("info", 34)}
                <strong>GitHub 尚未发布正式版本</strong>
                <span>发布首个 Release 后即可在这里检查更新</span>
            </div>
        `;
        actions = `
            <button type="button" class="aix-outline-btn" data-action="update-open-release">打开发布页</button>
            <button type="button" class="aix-primary" data-action="close-modal">知道了</button>
        `;
    }
    else if (update.status === "error")
    {
        body = `
            <div class="aix-update-error">
                ${icon("info", 34)}
                <h2>检查更新失败</h2>
                <p>${escapeHtml(update.error || "无法连接 GitHub Releases")}</p>
                <span>请检查网络连接或代理设置后重试</span>
            </div>
        `;
        actions = `
            <button type="button" class="aix-outline-btn" data-action="update-open-release">打开发布页</button>
            <button type="button" class="aix-primary" data-action="update-retry">重试</button>
        `;
    }
    else if (update.status === "applying" || update.status === "downloading")
    {
        body = `
            <div class="aix-update-loading">
                <span class="aix-spinner"></span>
                <strong>${update.status === "applying" ? "正在选择更新方式" : "正在下载更新包"}</strong>
                <span>${update.status === "applying" ? "正在询问浏览器更新通道…" : "已交给浏览器下载, 可在下载管理器中查看进度"}</span>
            </div>
        `;
    }
    else if (update.status === "browser-updating")
    {
        body = `
            <div class="aix-update-success">
                ${icon("check", 34)}
                <h2>浏览器已开始更新</h2>
                <p>更新由 Edge / Chrome 扩展更新通道接管, 下载安装完成后重启浏览器即可生效。</p>
            </div>
        `;
        actions = '<button type="button" class="aix-primary" data-action="close-modal">知道了</button>';
    }
    else if (update.status === "opening-updater")
    {
        body = `
            <div class="aix-update-loading">
                <span class="aix-spinner"></span>
                <strong>正在打开自动更新页面</strong>
                <span>更新将自动下载、校验、写入并重新加载扩展…</span>
            </div>
        `;
    }
    else if (update.status === "manual")
    {
        body = `
            <div class="aix-update-success">
                ${icon("open", 34)}
                <h2>已打开发布页面</h2>
                <p>该 Release 暂未提供自动下载的更新包, 请在 GitHub 页面下载源码压缩包, 覆盖扩展目录后点击“重新加载”。</p>
            </div>
        `;
        actions = '<button type="button" class="aix-primary" data-action="close-modal">知道了</button>';
    }

    elements.modal.innerHTML = `
        <div class="aix-modal-backdrop" data-action="close-modal"></div>
        <section class="aix-modal aix-update-modal" role="dialog" aria-modal="true" aria-label="版本更新">
            <button type="button" class="aix-modal-close aix-icon-btn" data-action="close-modal" aria-label="关闭">${icon("close", 18)}</button>
            <div class="aix-update-kicker">Xieg-Downloader · 当前版本 v${escapeHtml(currentVersion)}</div>
            ${body}
            ${actions ? `<div class="aix-update-actions">${actions}</div>` : ""}
        </section>
    `;
}

async function checkExtensionUpdate(state, elements)
{
    state.modal = { type: "update" };
    state.update = { status: "checking" };
    renderModal(state, elements);
    let response;
    try
    {
        response = await chrome.runtime.sendMessage({ type: "update:check" });
    }
    catch (error)
    {
        response = { ok: false, error: error.message || "无法连接后台更新服务" };
    }
    if (state.modal?.type !== "update")
    {
        return;
    }
    if (!response?.ok)
    {
        state.update = {
            status: "error",
            error: response?.error || "检查更新失败"
        };
    }
    else if (response.noRelease)
    {
        state.update = {
            status: "no-release",
            result: response
        };
    }
    else if (response.available)
    {
        state.update = {
            status: "available",
            result: response
        };
    }
    else
    {
        state.update = {
            status: "current",
            result: response
        };
    }
    renderModal(state, elements);
}

async function applyExtensionUpdate(state, elements)
{
    if (state.update?.status !== "available")
    {
        return;
    }
    const result = state.update.result;
    let installType = "development";
    try
    {
        const self = await chrome.management.getSelf();
        installType = self?.installType || installType;
    }
    catch (error)
    {
        installType = "development";
    }
    if (installType !== "development")
    {
        state.update.status = "applying";
        renderModal(state, elements);
        let browserResult = null;
        try
        {
            browserResult = await chrome.runtime.sendMessage({ type: "update:request-browser" });
        }
        catch (error)
        {
            browserResult = { available: false };
        }
        if (browserResult?.available)
        {
            state.update.status = "browser-updating";
            renderModal(state, elements);
            return;
        }
    }
    if (result.downloadUrl)
    {
        state.update.status = "opening-updater";
        renderModal(state, elements);
        const query = new URLSearchParams({
            version: result.latestVersion,
            from: chrome.runtime.getManifest().version
        });
        await chrome.tabs.create({
            url: chrome.runtime.getURL(`update/update.html?${query.toString()}`),
            active: true
        });
        setTimeout(() => window.close(), 350);
        return;
    }
    chrome.tabs.create({ url: result.releaseUrl });
    state.update.status = "manual";
    renderModal(state, elements);
}

function renderModal(state, elements)
{
    if (!state.modal)
    {
        elements.modal.innerHTML = "";
        return;
    }
    if (state.modal.type === "update")
    {
        renderUpdateModal(state, elements);
        return;
    }
    if (state.modal.type === "about")
    {
        elements.modal.innerHTML = `
            <div class="aix-modal-backdrop" data-action="close-modal"></div>
            <section class="aix-modal aix-about-modal" role="dialog" aria-modal="true" aria-label="关于">
                <button type="button" class="aix-modal-close aix-icon-btn" data-action="close-modal" aria-label="关闭">${icon("close", 18)}</button>
                <img src="../assets/icons/icon48.png" width="48" height="48" alt="">
                <h2>Xieg-Downloader</h2>
                <p>一个独立实现的浏览器资源扫描与下载工具，支持图片、音视频、文档链接提取，批量下载、ZIP 打包、命名模板、拖拽下载、右键菜单、下载归类与过滤规则。</p>
                <p class="aix-about-note">本扩展采用独立实现, 不包含广告、统计代码或远程下发脚本, 与 AIX Downloader 官方无关。</p>
                <button type="button" class="aix-primary" data-action="close-modal">知道了</button>
            </section>
        `;
        return;
    }

    const item = state.modal.item;
    let body = "";
    let openable = /^https?:/i.test(item.originalUrl || item.url);
    if (item.category === "images")
    {
        body = `<img class="aix-preview-image" src="${escapeHtml(item.url)}" alt="${escapeHtml(item.alt || "预览")}">`;
    }
    else if (item.category === "videos")
    {
        body = `<video class="aix-preview-video" controls autoplay src="${escapeHtml(item.url)}" ${item.poster ? `poster="${escapeHtml(item.poster)}"` : ""}></video>`;
    }
    else if (item.category === "audios")
    {
        body = `
            <div class="aix-audio-preview">
                ${icon("audio", 56)}
                <strong>${escapeHtml(item.title || item.name || "音频预览")}</strong>
                <audio controls autoplay src="${escapeHtml(item.url)}"></audio>
            </div>
        `;
    }
    else
    {
        body = `
            <div class="aix-file-preview">
                ${icon("file", 54)}
                <strong>${escapeHtml(item.title || item.name || state.page.title || "文件")}</strong>
                <span>${escapeHtml(item.format || item.ext || "FILE")} · ${item.size > 0 ? formatBytes(item.size) : "大小未知"}</span>
            </div>
        `;
    }
    elements.modal.innerHTML = `
        <div class="aix-modal-backdrop" data-action="close-modal"></div>
        <section class="aix-modal aix-preview-modal" role="dialog" aria-modal="true" aria-label="资源预览">
            <button type="button" class="aix-modal-close aix-icon-btn" data-action="close-modal" aria-label="关闭">${icon("close", 18)}</button>
            <div class="aix-preview-body">${body}</div>
            <div class="aix-preview-foot">
                <span title="${escapeHtml(item.url)}">${escapeHtml(item.title || item.name || getUrlFilename(item.url) || "资源预览")}</span>
                <div>
                    <button type="button" class="aix-outline-btn" data-action="copy-item" data-id="${escapeHtml(item.id)}">${icon("copy", 14)}复制链接</button>
                    ${openable ? `<button type="button" class="aix-outline-btn" data-action="open-item" data-id="${escapeHtml(item.id)}">${icon("open", 14)}打开原页面</button>` : ""}
                    <button type="button" class="aix-primary" data-action="download-item" data-id="${escapeHtml(item.id)}">${icon("download", 14)}下载</button>
                </div>
            </div>
        </section>
    `;
}

/**
 * 更新工具栏计数和按钮状态
 *
 * @param {object} state 状态
 * @param {object} elements DOM 节点集合
 * @returns {void}
 */
function refreshToolbarState(state, elements)
{
    const visible = getVisibleItems(state, state.activeTab);
    const selected = visible.filter((item) => state.selectedUrls.has(item.url));
    const count = elements.filter.querySelector(".aix-count");
    if (count)
    {
        count.textContent = `${selected.length}/${visible.length}`;
    }
    const toggle = elements.filter.querySelector('[data-action="toggle-select"]');
    if (toggle)
    {
        toggle.textContent = visible.length > 0 && selected.length === visible.length ? "反选" : "全选";
    }
    const disabled = selected.length === 0;
    elements.filter.querySelectorAll('[data-action="download"], [data-action="toggle-pack-menu"]').forEach((button) =>
    {
        button.disabled = disabled;
    });
}

function showToast(text, type = "success")
{
    const old = document.querySelector(".aix-toast");
    old?.remove();
    const toast = document.createElement("div");
    toast.className = `aix-toast aix-toast-${type}`;
    toast.textContent = text;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("is-visible"));
    setTimeout(() =>
    {
        toast.classList.remove("is-visible");
        setTimeout(() => toast.remove(), 220);
    }, 2400);
}

async function showRecentAutomaticUpdate()
{
    try
    {
        const stored = await chrome.storage.local.get("lastAutomaticUpdate");
        const update = stored.lastAutomaticUpdate;
        if (!update || update.notified || Date.now() - Number(update.appliedAt || 0) > 5 * 60 * 1000)
        {
            return;
        }
        update.notified = true;
        await chrome.storage.local.set({ lastAutomaticUpdate: update });
        setTimeout(() => showToast(`已自动更新到 v${update.target}`), 250);
    }
    catch (error)
    {
        // 更新完成提示失败不影响扩展使用
    }
}

function selectVisible(state, elements)
{
    const visible = getVisibleItems(state, state.activeTab);
    const allSelected = visible.length > 0 && visible.every((item) => state.selectedUrls.has(item.url));
    if (allSelected)
    {
        visible.forEach((item) => state.selectedUrls.delete(item.url));
    }
    else
    {
        visible.forEach((item) => state.selectedUrls.add(item.url));
    }
    renderFilterBar(state, elements);
    renderResults(state, elements);
}

function resetFilters(state, elements)
{
    const category = state.activeTab;
    state.urlQuery = "";
    state.formatInitialized[category] = false;
    state.rangeTouched[category] = false;
    state.rangeMax[category] = {};
    state.ranges[category] = null;
    syncFilterState(state);
    renderFilterBar(state, elements);
    renderDetails(state, elements);
    renderResults(state, elements);
}

async function copyText(text)
{
    try
    {
        await navigator.clipboard.writeText(text);
        return true;
    }
    catch (error)
    {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        let copied = false;
        try
        {
            copied = document.execCommand("copy");
        }
        catch (copyError)
        {
            copied = false;
        }
        textarea.remove();
        return copied;
    }
}

function nativeDownload(options)
{
    return new Promise((resolve, reject) =>
    {
        chrome.downloads.download(options, (downloadId) =>
        {
            if (chrome.runtime.lastError || typeof downloadId !== "number")
            {
                reject(new Error(chrome.runtime.lastError?.message || "创建下载失败"));
                return;
            }
            resolve(downloadId);
        });
    });
}

async function blobToDataUrl(blob)
{
    return new Promise((resolve, reject) =>
    {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("读取转换结果失败"));
        reader.readAsDataURL(blob);
    });
}

async function convertWebpToJpeg(item)
{
    const response = await fetch(item.url, {
        credentials: "include"
    });
    if (!response.ok)
    {
        throw new Error(`HTTP ${response.status}`);
    }
    const sourceBlob = await response.blob();
    const bitmap = await createImageBitmap(sourceBlob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const converted = await canvas.convertToBlob({
        type: "image/jpeg",
        quality: 0.92
    });
    return {
        url: await blobToDataUrl(converted),
        ext: "jpg",
        format: "JPEG",
        mime: "image/jpeg",
        size: converted.size
    };
}

async function prepareDownloadItem(state, item, config)
{
    const prepared = {
        url: item.url,
        ext: item.ext,
        format: item.format,
        mime: item.mime || "",
        size: item.size || 0,
        name: item.name || "",
        title: item.title || "",
        category: item.category,
        clientId: item.id
    };

    if (item.url.startsWith("blob:") && state.tabId > 0)
    {
        const resolved = await chrome.tabs.sendMessage(state.tabId, {
            type: "RESOLVE_BLOB",
            url: item.url
        });
        if (!resolved?.ok)
        {
            throw new Error(resolved?.error || "无法读取页面 blob 资源");
        }
        prepared.url = resolved.dataUrl;
        prepared.size = resolved.size || prepared.size;
        prepared.mime = resolved.mime || prepared.mime;
        prepared.ext = resolved.ext || prepared.ext;
        prepared.format = String(prepared.ext).toUpperCase();
    }

    if (config.opWebpToJpg && String(prepared.ext).toLowerCase() === "webp")
    {
        const converted = await convertWebpToJpeg(prepared);
        Object.assign(prepared, converted);
    }
    return prepared;
}

function exportLinks(state, items)
{
    const source = items.length ? items : state.activeItems;
    if (!source.length)
    {
        showToast("当前没有可导出的链接", "warning");
        return;
    }
    const text = source.map((item) => item.originalUrl || item.url).join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const suffix = state.activeTab === "images" ? "图片" : "资源";
    nativeDownload({
        url,
        filename: `${sanitizeFilename(state.page.title || "page", 60)}_${suffix}链接.txt`,
        conflictAction: "uniquify",
        saveAs: false
    }).finally(() =>
    {
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    showToast(`已导出 ${source.length} 条链接`);
}

async function exportPageInfo(state)
{
    const lines = [
        `标题: ${state.page.title || ""}`,
        `网址: ${state.page.url || ""}`,
        `导出时间: ${new Date().toLocaleString()}`,
        `图片: ${state.groups.images.length}`,
        `视频: ${state.groups.videos.length}`,
        `音频: ${state.groups.audios.length}`,
        `文档: ${state.groups.files.length}`
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try
    {
        await nativeDownload({
            url,
            filename: `${sanitizeFilename(state.page.title || "page", 60)}_页面信息.txt`,
            conflictAction: "uniquify",
            saveAs: false
        });
    }
    catch (error)
    {
        // 页面信息导出失败不阻断主下载
    }
    finally
    {
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
}

async function downloadItems(state, elements, items, pack = false)
{
    if (state.busy || !items.length)
    {
        return;
    }
    state.busy = true;
    state.packMenuOpen = false;
    renderFilterBar(state, elements);
    if (pack)
    {
        await packItems(state, elements, items);
        state.busy = false;
        renderFilterBar(state, elements);
        return;
    }

    showToast(`正在准备 ${items.length} 个下载任务…`);
    try
    {
        const config = await getConfig();
        state.config = config;
        const prepared = [];
        const failures = [];
        for (const item of items)
        {
            try
            {
                prepared.push(await prepareDownloadItem(state, item, config));
            }
            catch (error)
            {
                failures.push(`${item.name || item.format}: ${error.message}`);
                state.downloadStates[item.id] = "interrupted";
            }
        }

        if (prepared.length)
        {
            const response = await chrome.runtime.sendMessage({
                type: "download:start",
                items: prepared,
                template: state.renameTemplate,
                pageTitle: state.page.title || "page",
                startIndex: 1,
                tabId: state.tabId
            });
            const results = response?.results || [];
            for (const result of results)
            {
                if (result.clientId)
                {
                    state.downloadStates[result.clientId] = result.ok ? "in_progress" : "interrupted";
                }
                if (!result.ok)
                {
                    failures.push(result.error || "下载失败");
                }
            }
            const successCount = results.filter((result) => result.ok).length;
            if (successCount > 0)
            {
                showToast(`已开始下载 ${successCount} 个文件`);
            }
            if (config.opExpPage)
            {
                await exportPageInfo(state);
            }
        }

        if (failures.length)
        {
            showToast(`${failures.length} 个资源未能下载：${failures[0]}`, "error");
        }
    }
    catch (error)
    {
        showToast(error.message || "下载失败", "error");
    }
    finally
    {
        state.busy = false;
        renderResults(state, elements);
        await refreshRecords(state, elements);
    }
}

async function packItems(state, elements, items)
{
    if (items.length > 300)
    {
        showToast("单次最多打包 300 个资源", "error");
        return;
    }
    showToast(`正在打包 ${items.length} 个资源…`);
    try
    {
        const config = await getConfig();
        const entries = [];
        const usedNames = new Set();
        let index = 1;
        for (const item of items)
        {
            const prepared = await prepareDownloadItem(state, item, config);
            const response = await fetch(prepared.url, {
                credentials: "include"
            });
            if (!response.ok)
            {
                throw new Error(`${item.format}: HTTP ${response.status}`);
            }
            const buffer = await response.arrayBuffer();
            let name = buildFilename(prepared, index, {
                template: config.enableRename ? state.renameTemplate : "{NAME}.{EXT}",
                pageTitle: state.page.title || "page"
            });
            if (usedNames.has(name))
            {
                const dot = name.lastIndexOf(".");
                name = dot > 0 ? `${name.slice(0, dot)}_${index}${name.slice(dot)}` : `${name}_${index}`;
            }
            usedNames.add(name);
            entries.push({
                name,
                data: new Uint8Array(buffer)
            });
            index += 1;
        }
        const zip = createZipBlob(entries);
        const url = URL.createObjectURL(zip);
        const zipName = `${sanitizeFilename(state.page.title || "AIX下载", 60)}_${formatTemplateDate()}.zip`;
        await nativeDownload({
            url,
            filename: zipName,
            conflictAction: "uniquify",
            saveAs: false
        });
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        showToast(`已打包 ${entries.length} 个资源`);
    }
    catch (error)
    {
        showToast(`打包失败：${error.message || "未知错误"}`, "error");
    }
}

async function refreshRecords(state, elements)
{
    try
    {
        const response = await chrome.runtime.sendMessage({ type: "download:list" });
        if (response?.ok)
        {
            state.records = response.records || [];
            renderHeader(state, elements);
            renderDrawer(state, elements);
        }
    }
    catch (error)
    {
        // 后台尚未就绪时保持空列表
    }
}

async function refreshResources(state, elements, silent = false)
{
    if (!state.tabId || state.tabId <= 0)
    {
        state.loading = false;
        renderFilterBar(state, elements);
        renderResults(state, elements);
        return;
    }
    if (!silent)
    {
        state.loading = true;
        if (!hasAnyItems(state))
        {
            renderFilterBar(state, elements);
            renderResults(state, elements);
        }
    }

    let response;
    try
    {
        response = await chrome.runtime.sendMessage({
            type: "scan:get",
            tabId: state.tabId
        });
    }
    catch (error)
    {
        if (!silent)
        {
            state.loading = false;
            state.fatalError = error.message || "后台服务不可用";
            renderResults(state, elements);
        }
        return;
    }

    if (!response?.ok)
    {
        if (!silent)
        {
            state.loading = false;
            state.fatalError = response?.error || "无法读取页面资源";
            renderResults(state, elements);
        }
        return;
    }

    const previousSignature = JSON.stringify(state.groups);
    const nextGroups = normalizeItems(state, response.groups);
    const latestConfig = await getConfig();
    state.config = latestConfig;
    const pageUrl = response.page?.url || state.page.url || "";
    nextGroups.images = nextGroups.images.filter((item) => !isImageFiltered(latestConfig, item, pageUrl));
    const changed = previousSignature !== JSON.stringify(nextGroups);
    state.groups = nextGroups;
    state.page = {
        url: response.page?.url || state.page.url,
        title: response.page?.title || state.page.title || "未命名页面"
    };
    document.title = state.page.title || document.title;
    state.fatalError = "";
    state.loading = false;
    syncFilterState(state);

    if (state.boxPending)
    {
        const stored = await chrome.storage.session.get(`boxSelection:${state.tabId}`);
        const selection = stored[`boxSelection:${state.tabId}`];
        if (selection?.urls)
        {
            state.groups.images.forEach((item) =>
            {
                if (selection.urls.includes(item.url))
                {
                    state.selectedUrls.add(item.url);
                }
            });
        }
        state.boxPending = false;
        await chrome.storage.session.remove(`boxSelection:${state.tabId}`);
    }

    if (changed || !silent)
    {
        renderHeader(state, elements);
        renderFilterBar(state, elements);
        renderDetails(state, elements);
        renderResults(state, elements);
    }
}

/**
 * 挂载扫描器界面
 *
 * @param {{mode:"popup"|"full",container:HTMLElement}} options 挂载参数
 * @returns {Promise<void>}
 */
export async function mountScanner(options)
{
    const { mode, container } = options;
    const state = createState(mode);
    state.config = await getConfig();
    state.detailsOpen = Boolean(state.config.opMoreImgSel);

    container.innerHTML = `
        <div class="aix-scanner aix-scanner-${mode}">
            <header class="aix-header">
                ${mode === "popup" ? `
                    <div class="aix-brand">
                        <img src="../assets/icons/icon48.png" width="24" height="24" alt="">
                        <span>Xieg-Downloader</span>
                    </div>
                ` : ""}
                <nav class="aix-tabs" id="aix-tabs" role="tablist" aria-label="资源分类"></nav>
                ${mode === "full" ? `
                    <div class="aix-header-actions">
                        <button type="button" class="aix-header-action" data-action="drawer-toggle" title="下载管理">
                            ${icon("history", 17)}<span>下载管理</span><b id="aix-record-count" hidden>0</b>
                        </button>
                        <button type="button" class="aix-icon-btn" data-action="about" title="关于" aria-label="关于">${icon("info", 18)}</button>
                        <button type="button" class="aix-icon-btn" data-action="settings" title="设置" aria-label="设置">${icon("settings", 18)}</button>
                    </div>
                ` : ""}
            </header>
            <section class="aix-filter" id="aix-filter" aria-label="筛选与下载"></section>
            <section class="aix-details" id="aix-details"></section>
            <main class="aix-results" id="aix-results"></main>
            ${mode === "popup" ? `
                <footer class="aix-footer">
                    <button type="button" class="aix-footer-open" data-action="open-full">在新标签页打开</button>
                    <div class="aix-footer-actions">
                        <button type="button" class="aix-update-entry" data-action="check-update" title="检查 GitHub Releases 最新版本">${icon("retry", 14)}<span>版本更新</span></button>
                        <span id="aix-platform-toggle" class="aix-platform-toggle" hidden></span>
                        <button type="button" class="aix-icon-btn" data-action="about" title="关于" aria-label="关于">${icon("info", 19)}</button>
                        <button type="button" class="aix-icon-btn" data-action="settings" title="设置" aria-label="设置">${icon("settings", 19)}</button>
                    </div>
                </footer>
            ` : ""}
            <div id="aix-drawer-root"></div>
        </div>
        <div id="aix-modal-root"></div>
    `;

    const elements =
    {
        scanner: container.querySelector(".aix-scanner"),
        tabs: container.querySelector("#aix-tabs"),
        filter: container.querySelector("#aix-filter"),
        details: container.querySelector("#aix-details"),
        results: container.querySelector("#aix-results"),
        drawer: container.querySelector("#aix-drawer-root"),
        modal: container.querySelector("#aix-modal-root"),
        recordCount: container.querySelector("#aix-record-count"),
        platformToggle: container.querySelector("#aix-platform-toggle")
    };

    const params = new URLSearchParams(location.search);
    state.boxPending = params.get("selected") === "box";
    const explicitTabId = Number(params.get("tabId"));
    let targetTab = null;
    if (explicitTabId > 0)
    {
        try
        {
            targetTab = await chrome.tabs.get(explicitTabId);
        }
        catch (error)
        {
            targetTab = null;
        }
    }
    else
    {
        const activeTabs = await chrome.tabs.query({
            active: true,
            currentWindow: true
        });
        targetTab = activeTabs.find((tab) => /^https?:/i.test(tab.url || "")) || activeTabs[0] || null;
    }

    if (!targetTab)
    {
        state.loading = false;
        state.fatalError = "未找到可分析的活动页面";
    }
    else if (!/^(https?:|file:)/i.test(targetTab.url || ""))
    {
        state.loading = false;
        state.fatalError = "浏览器内部页面、扩展商店和本地扩展页不允许扫描";
    }
    else
    {
        state.tabId = targetTab.id;
        state.page = {
            url: targetTab.url || "",
            title: targetTab.title || "正在分析"
        };
    }

    const openItem = (id) =>
    {
        const item = getById(state, id);
        if (!item)
        {
            return;
        }
        const url = item.originalUrl || item.url;
        if (/^https?:/i.test(url))
        {
            chrome.tabs.create({ url });
        }
        else
        {
            showToast("该资源没有可直接打开的网页地址", "warning");
        }
    };

    container.addEventListener("click", async (event) =>
    {
        const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
        if (!target)
        {
            return;
        }
        const action = target.dataset.action;
        const id = target.dataset.id || target.closest("[data-id]")?.dataset.id || "";
        const item = id ? getById(state, id) : null;

        switch (action)
        {
            case "switch-tab":
                state.activeTab = target.dataset.tab;
                state.packMenuOpen = false;
                renderHeader(state, elements);
                renderFilterBar(state, elements);
                renderDetails(state, elements);
                renderResults(state, elements);
                break;
            case "toggle-select":
                selectVisible(state, elements);
                break;
            case "toggle-pack-menu":
                state.packMenuOpen = !state.packMenuOpen;
                renderFilterBar(state, elements);
                break;
            case "toggle-details":
                state.detailsOpen = !state.detailsOpen;
                renderFilterBar(state, elements);
                renderDetails(state, elements);
                break;
            case "box-select":
                if (state.tabId > 0)
                {
                    try
                    {
                        await chrome.tabs.sendMessage(state.tabId, { type: "START_BOX_SELECT" });
                        showToast("请在页面中拖动鼠标框选图片");
                    }
                    catch (error)
                    {
                        showToast("当前页面无法启动框选", "error");
                    }
                }
                break;
            case "download":
                await downloadItems(state, elements, state.activeItems.filter((entry) => state.selectedUrls.has(entry.url)), false);
                break;
            case "download-pack":
                await downloadItems(state, elements, state.activeItems.filter((entry) => state.selectedUrls.has(entry.url)), true);
                break;
            case "download-item":
                if (item)
                {
                    await downloadItems(state, elements, [item], false);
                }
                break;
            case "preview":
                if (item)
                {
                    state.modal = { type: "preview", item };
                    renderModal(state, elements);
                }
                break;
            case "open-item":
                openItem(id);
                break;
            case "copy-item":
                if (item)
                {
                    showToast(await copyText(item.originalUrl || item.url) ? "复制成功" : "复制失败", item ? "success" : "error");
                }
                break;
            case "export-links":
                exportLinks(state, getVisibleItems(state, state.activeTab));
                break;
            case "reset-filters":
                resetFilters(state, elements);
                break;
            case "open-full":
                if (state.tabId > 0)
                {
                    chrome.tabs.create({
                        url: chrome.runtime.getURL(`imagePage/imagePage.html?from=popup&tabId=${state.tabId}`)
                    });
                }
                break;
            case "check-update":
                await checkExtensionUpdate(state, elements);
                break;
            case "update-retry":
                await checkExtensionUpdate(state, elements);
                break;
            case "update-apply":
                await applyExtensionUpdate(state, elements);
                break;
            case "update-open-release":
            {
                const releaseUrl = state.update?.result?.releaseUrl ||
                    state.update?.result?.repositoryUrl ||
                    "https://github.com/chenphxx/Xieg-Downloader/releases";
                if (/^https:\/\/github\.com\/chenphxx\/Xieg-Downloader(?:\/|$)/i.test(releaseUrl))
                {
                    chrome.tabs.create({ url: releaseUrl });
                }
                break;
            }
            case "update-show-download":
                if (state.update?.downloadId)
                {
                    const response = await chrome.runtime.sendMessage({
                        type: "update:show-download",
                        id: state.update.downloadId
                    });
                    if (!response?.ok)
                    {
                        showToast(response?.error || "无法定位更新包", "error");
                    }
                }
                break;
            case "settings":
                chrome.runtime.openOptionsPage();
                break;
            case "about":
                state.modal = { type: "about" };
                renderModal(state, elements);
                break;
            case "close-modal":
                state.modal = null;
                renderModal(state, elements);
                break;
            case "drawer-toggle":
                state.drawerOpen = true;
                await refreshRecords(state, elements);
                renderDrawer(state, elements);
                break;
            case "drawer-close":
                state.drawerOpen = false;
                renderDrawer(state, elements);
                break;
            case "record-open":
                await chrome.runtime.sendMessage({ type: "download:open", id: Number(id) });
                break;
            case "record-folder":
                await chrome.runtime.sendMessage({ type: "download:show", id: Number(id) });
                break;
            case "record-retry":
            {
                const response = await chrome.runtime.sendMessage({ type: "download:retry", id: Number(id) });
                showToast(response?.ok ? "已重新开始下载" : response?.error || "重试失败", response?.ok ? "success" : "error");
                await refreshRecords(state, elements);
                break;
            }
            case "record-remove":
                await chrome.runtime.sendMessage({ type: "download:remove-record", id: Number(id) });
                await refreshRecords(state, elements);
                break;
            case "clear-records":
                await chrome.runtime.sendMessage({ type: "download:clear-records", mode: "completed" });
                await refreshRecords(state, elements);
                break;
            default:
                break;
        }
    });

    container.addEventListener("change", async (event) =>
    {
        const input = event.target;
        if (!(input instanceof HTMLInputElement))
        {
            return;
        }
        if (input.dataset.platformToggle)
        {
            const platform = input.dataset.platformToggle;
            const latest = await getConfig();
            latest.downloadButtonEnabled =
            {
                ...(latest.downloadButtonEnabled || {}),
                [platform]: input.checked
            };
            state.config = latest;
            await saveConfig(latest);
            const label = EMBEDDED_PLATFORMS[platform]?.label || platform;
            showToast(`${label} 页面下载按钮已${input.checked ? "开启" : "关闭"}，页面即将刷新`);
            renderHeader(state, elements);
            if (state.tabId > 0)
            {
                setTimeout(() => chrome.tabs.reload(state.tabId), 350);
            }
            return;
        }
        if (input.dataset.action === "select-item")
        {
            const item = getById(state, input.dataset.id);
            if (!item)
            {
                return;
            }
            if (input.checked)
            {
                state.selectedUrls.add(item.url);
            }
            else
            {
                state.selectedUrls.delete(item.url);
            }
            input.closest(".aix-image-card, .aix-media-row")?.classList.toggle("is-selected", input.checked);
            refreshToolbarState(state, elements);
            return;
        }
        if (input.dataset.formatCategory)
        {
            const category = input.dataset.formatCategory;
            const value = input.dataset.formatValue;
            if (input.checked)
            {
                state.formats[category].add(value);
            }
            else
            {
                state.formats[category].delete(value);
                state.formats[category][`removed:${value}`] = true;
            }
            renderResults(state, elements);
            refreshToolbarState(state, elements);
            return;
        }
        if (input.dataset.rangeCategory)
        {
            renderFilterBar(state, elements);
            renderResults(state, elements);
            return;
        }
        if (input.dataset.sortCategory)
        {
            state.sort[input.dataset.sortCategory] = input.value;
            renderResults(state, elements);
            refreshToolbarState(state, elements);
            return;
        }
        if (input.hasAttribute("data-preview-radio"))
        {
            state.preview = input.value;
            renderResults(state, elements);
        }
    });

    container.addEventListener("input", (event) =>
    {
        const input = event.target;
        if (!(input instanceof HTMLInputElement))
        {
            return;
        }
        if (input.dataset.rangeCategory)
        {
            const category = input.dataset.rangeCategory;
            const kind = input.dataset.rangeKind;
            const bound = input.dataset.rangeBound;
            const range = state.ranges[category][kind];
            let value = Number(input.value);
            if (bound === "low")
            {
                value = Math.min(value, range[1]);
                range[0] = value;
            }
            else
            {
                value = Math.max(value, range[0]);
                range[1] = value;
            }
            input.value = String(value);
            state.rangeTouched[category] = true;
            const formatter = category === "images" ? formatRangeDimension : formatRangeSize;
            const outputs = input.closest(".aix-range-field").querySelectorAll("[data-range-output]");
            outputs[0].textContent = formatter(range[0]);
            outputs[1].textContent = formatter(range[1]);
            if (state.config?.opSaveImgSize && category === "images")
            {
                localStorage.setItem("aix-clone-ranges", JSON.stringify({ images: state.ranges.images }));
            }
            renderResults(state, elements);
            refreshToolbarState(state, elements);
            return;
        }
        if (input.dataset.input === "rename")
        {
            state.renameTemplate = input.value;
            localStorage.setItem("aix-clone-template", input.value);
            return;
        }
        if (input.dataset.input === "url")
        {
            state.urlQuery = input.value;
            renderResults(state, elements);
            refreshToolbarState(state, elements);
        }
    });

    container.addEventListener("error", (event) =>
    {
        if (event.target instanceof HTMLImageElement && event.target.closest(".aix-card-media"))
        {
            event.target.closest(".aix-card-media").classList.add("is-broken");
        }
        if ((event.target instanceof HTMLImageElement || event.target instanceof HTMLVideoElement) &&
            event.target.closest(".aix-media-icon-videos"))
        {
            event.target.closest(".aix-media-icon-videos").classList.add("is-preview-broken");
        }
    }, true);

    container.addEventListener("loadedmetadata", (event) =>
    {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement) || !video.classList.contains("aix-media-video-preview") ||
            video.dataset.previewSeeked === "1")
        {
            return;
        }
        video.dataset.previewSeeked = "1";
        const previewTime = Number.isFinite(video.duration) && video.duration > 0
            ? Math.min(0.1, video.duration / 2)
            : 0.1;
        try
        {
            video.currentTime = previewTime;
        }
        catch (error)
        {
            // 部分流媒体地址不允许跳转，保留浏览器默认首帧
        }
    }, true);

    container.addEventListener("loadeddata", (event) =>
    {
        if (event.target instanceof HTMLVideoElement &&
            event.target.classList.contains("aix-media-video-preview"))
        {
            event.target.classList.add("is-ready");
        }
    }, true);

    document.addEventListener("click", (event) =>
    {
        if (!state.packMenuOpen)
        {
            return;
        }
        if (event.target instanceof Element && event.target.closest(".aix-download-group"))
        {
            return;
        }
        state.packMenuOpen = false;
        renderFilterBar(state, elements);
    });

    document.addEventListener("keydown", (event) =>
    {
        if (event.key === "Escape" && state.modal)
        {
            state.modal = null;
            renderModal(state, elements);
        }
    });

    chrome.runtime.onMessage.addListener((message) =>
    {
        if (message?.type === "download:updated" && message.record)
        {
            const record = message.record;
            const index = state.records.findIndex((entry) => entry.id === record.id);
            if (index >= 0)
            {
                state.records[index] = record;
            }
            else
            {
                state.records.unshift(record);
            }
            if (record.clientId)
            {
                state.downloadStates[record.clientId] = record.state;
            }
            renderHeader(state, elements);
            renderDrawer(state, elements);
            renderResults(state, elements);
        }
        else if (message?.type === "download:records-changed")
        {
            refreshRecords(state, elements);
        }
    });

    renderHeader(state, elements);
    renderFilterBar(state, elements);
    renderDetails(state, elements);
    renderResults(state, elements);
    if (mode === "popup")
    {
        showRecentAutomaticUpdate();
    }
    await refreshRecords(state, elements);
    await refreshResources(state, elements, false);

    if (state.tabId > 0)
    {
        setInterval(() =>
        {
            if (document.visibilityState === "visible" && !state.modal && !state.drawerOpen)
            {
                refreshResources(state, elements, true);
            }
        }, 2600);
    }
}
