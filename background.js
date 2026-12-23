/**
 * @file Xieg-Downloader 后台服务
 */

import
{
    DEFAULT_CONFIG,
    DEFAULT_TEMPLATE,
    EMBEDDED_PLATFORMS,
    MAX_DOWNLOAD_RECORDS,
    MAX_NETWORK_RESOURCES_PER_TAB,
    RESOURCE_TABS,
    UPDATE_API_URL,
    UPDATE_REPOSITORY
} from "./common/constants.js";
import
{
    applyFileRouter,
    buildFilename,
    classifyResource,
    compareVersions,
    detectEmbeddedPlatform,
    getConfig,
    getExtension,
    getUrlFilename,
    hashString,
    headersToObject,
    mergeConfig,
    parseVersion,
    sanitizeFilename
} from "./common/utils.js";

let config = mergeConfig(null);
let records = [];
let networkCache = null;
let networkQueue = Promise.resolve();
let recordQueue = Promise.resolve();
const lastProgressBroadcast = new Map();

const CONTEXT_MENU_ID = "aix-clone-download";
const RECORD_STORAGE_KEY = "downloadRecords";
const NETWORK_STORAGE_KEY = "networkResources";

/**
 * 初始化本地状态与默认配置
 *
 * @returns {Promise<void>}
 */
async function initialize()
{
    const stored = await chrome.storage.local.get(["config", RECORD_STORAGE_KEY]);
    const needsDefaultConfig = !stored.config;
    config = mergeConfig(stored.config);
    records = Array.isArray(stored[RECORD_STORAGE_KEY]) ? stored[RECORD_STORAGE_KEY] : [];

    if (needsDefaultConfig)
    {
        await chrome.storage.local.set({ config });
    }

    if (!Array.isArray(stored[RECORD_STORAGE_KEY]))
    {
        await chrome.storage.local.set({ [RECORD_STORAGE_KEY]: records });
    }

    await syncContextMenu();
    await syncDownloadShelf();
}

const runtimeReady = initialize();

/**
 * 根据当前配置同步右键菜单
 *
 * @returns {Promise<void>}
 */
async function syncContextMenu()
{
    try
    {
        await chrome.contextMenus.removeAll();
        if (config.hasContextMenu)
        {
            await chrome.contextMenus.create({
                id: CONTEXT_MENU_ID,
                title: "使用智能下载器下载",
                contexts: ["link", "image", "video", "audio"]
            });
        }
    }
    catch (error)
    {
        console.warn("同步右键菜单失败", error);
    }
}

/**
 * 同步浏览器下载栏开关
 *
 * @returns {Promise<void>}
 */
async function syncDownloadShelf()
{
    if (!chrome.downloads?.setShelfEnabled)
    {
        return;
    }

    try
    {
        chrome.downloads.setShelfEnabled(Boolean(config.useOriDowBar));
    }
    catch (error)
    {
        // 部分浏览器版本已移除该能力，不影响下载本身
    }
}

/**
 * 读取网络资源缓存
 *
 * @returns {Promise<Record<string,object[]>>}
 */
async function loadNetworkCache()
{
    if (networkCache)
    {
        return networkCache;
    }

    const stored = await chrome.storage.session.get(NETWORK_STORAGE_KEY);
    networkCache = stored[NETWORK_STORAGE_KEY] || {};
    return networkCache;
}

/**
 * 记录一个由网页请求触发的资源
 *
 * @param {number} tabId 标签页编号
 * @param {object} item 资源条目
 * @returns {Promise<void>}
 */
function recordNetworkResource(tabId, item)
{
    networkQueue = networkQueue.then(async () =>
    {
        const cache = await loadNetworkCache();
        const key = String(tabId);
        const list = cache[key] || [];
        const existing = list.find((entry) => entry.url === item.url);
        if (existing)
        {
            existing.size = Math.max(Number(existing.size) || 0, Number(item.size) || 0) || existing.size;
            existing.mime = existing.mime || item.mime;
            existing.format = existing.format || item.format;
            existing.ext = existing.ext || item.ext;
        }
        else
        {
            list.push(item);
            if (list.length > MAX_NETWORK_RESOURCES_PER_TAB)
            {
                list.splice(0, list.length - MAX_NETWORK_RESOURCES_PER_TAB);
            }
            cache[key] = list;
        }
        await chrome.storage.session.set({ [NETWORK_STORAGE_KEY]: cache });
    }).catch((error) =>
    {
        console.warn("记录网络资源失败", error);
    });
    return networkQueue;
}

/**
 * 获取某个标签页的网络资源快照
 *
 * @param {number} tabId 标签页编号
 * @returns {Promise<object[]>}
 */
async function getNetworkResources(tabId)
{
    await networkQueue;
    const cache = await loadNetworkCache();
    return [...(cache[String(tabId)] || [])];
}

/**
 * 移除标签页关联的临时资源
 *
 * @param {number} tabId 标签页编号
 * @returns {Promise<void>}
 */
function removeTabResources(tabId)
{
    networkQueue = networkQueue.then(async () =>
    {
        const cache = await loadNetworkCache();
        delete cache[String(tabId)];
        await chrome.storage.session.set({ [NETWORK_STORAGE_KEY]: cache });
        await chrome.storage.session.remove([
            `boxSelection:${tabId}`,
            `manualResource:${tabId}`
        ]);
    }).catch(() => {});
    return networkQueue;
}

chrome.webRequest.onResponseStarted.addListener(
    (details) =>
    {
        if (!details || details.tabId < 0 || !/^https?:/i.test(details.url))
        {
            return;
        }

        if (String(details.initiator || "").startsWith("chrome-extension://"))
        {
            return;
        }

        const headers = headersToObject(details.responseHeaders);
        const contentType = headers["content-type"] || "";
        const classified = classifyResource(details.url, contentType);
        if (!classified || classified.category === "images")
        {
            return;
        }

        const size = Number(headers["content-length"]) || 0;
        const filename = getUrlFilename(details.url);
        const item = {
            id: hashString(`${classified.category}|${details.url}`),
            category: classified.category,
            url: details.url,
            originalUrl: details.url,
            ext: classified.ext,
            format: classified.format,
            size,
            mime: contentType,
            name: filename || classified.format,
            title: "",
            source: "network"
        };
        recordNetworkResource(details.tabId, item);
    },
    { urls: ["<all_urls>"] },
    ["responseHeaders"]
);

/**
 * 确保目标标签页内存在内容脚本
 *
 * @param {chrome.tabs.Tab} tab 目标标签页
 * @returns {Promise<boolean>} 是否可用
 */
async function ensureContentScript(tab)
{
    if (!tab?.id)
    {
        return false;
    }

    try
    {
        await chrome.tabs.sendMessage(tab.id, { type: "AIX_PING" });
        return true;
    }
    catch (error)
    {
        // 已打开页面可能早于扩展加载，下面补注入一次
    }

    if (!/^https?:/i.test(tab.url || ""))
    {
        return false;
    }

    try
    {
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["content/content.js"]
        });
        await chrome.scripting.insertCSS({
            target: { tabId: tab.id },
            files: ["content/content.css"]
        });
        await new Promise((resolve) => setTimeout(resolve, 80));
        return true;
    }
    catch (error)
    {
        console.warn("注入内容脚本失败", error);
        return false;
    }
}

/**
 * 合并 DOM 与网络资源
 *
 * @param {object[]} domItems DOM 资源
 * @param {object[]} networkItems 网络资源
 * @returns {object[]} 合并结果
 */
function mergeResourceLists(domItems, networkItems)
{
    const result = [];
    const positions = new Map();

    const add = (item, preferExisting) =>
    {
        if (!item?.url)
        {
            return;
        }
        const existingIndex = positions.get(item.url);
        if (existingIndex === undefined)
        {
            positions.set(item.url, result.length);
            result.push({ ...item });
            return;
        }

        const existing = result[existingIndex];
        const primary = preferExisting ? existing : item;
        const secondary = preferExisting ? item : existing;
        result[existingIndex] = {
            ...secondary,
            ...primary,
            size: Number(primary.size) || Number(secondary.size) || 0,
            width: Number(primary.width) || Number(secondary.width) || 0,
            height: Number(primary.height) || Number(secondary.height) || 0,
            mime: primary.mime || secondary.mime || "",
            alt: primary.alt || secondary.alt || "",
            poster: primary.poster || secondary.poster || "",
            title: primary.title || secondary.title || "",
            name: primary.name || secondary.name || "",
            duration: Number(primary.duration) || Number(secondary.duration) || 0
        };
    };

    domItems.forEach((item) => add(item, true));
    networkItems.forEach((item) => add(item, false));
    return result;
}

/**
 * 扫描指定标签页
 *
 * @param {number} tabId 标签页编号
 * @returns {Promise<object>} 页面与资源数据
 */
async function scanTab(tabId)
{
    let tab;
    try
    {
        tab = await chrome.tabs.get(tabId);
    }
    catch (error)
    {
        return {
            ok: false,
            error: "目标标签页已关闭",
            page: { id: tabId, url: "", title: "" },
            groups: { images: [], videos: [], audios: [], files: [] }
        };
    }

    let dom = null;
    if (await ensureContentScript(tab))
    {
        try
        {
            dom = await chrome.tabs.sendMessage(tab.id, { type: "SCAN_COLLECT" });
        }
        catch (error)
        {
            dom = null;
        }
    }

    const groups = {};
    for (const tabInfo of RESOURCE_TABS)
    {
        const domItems = dom?.groups?.[tabInfo.key] || [];
        const networkItems = (await getNetworkResources(tab.id)).filter((item) => item.category === tabInfo.key);
        groups[tabInfo.key] = mergeResourceLists(domItems, networkItems);
    }

    const stored = await chrome.storage.session.get(`manualResource:${tab.id}`);
    const manual = stored[`manualResource:${tab.id}`];
    if (manual?.url)
    {
        const classified = classifyResource(manual.url, "", manual.category || "");
        if (classified)
        {
            const name = getUrlFilename(manual.url) || "manual";
            groups[classified.category].unshift({
                id: hashString(`${classified.category}|${manual.url}`),
                category: classified.category,
                url: manual.url,
                originalUrl: manual.url,
                ext: classified.ext,
                format: classified.format,
                size: 0,
                width: 0,
                height: 0,
                name,
                title: tab.title || name,
                source: "context",
                fromContextMenu: true
            });
        }
    }

    return {
        ok: true,
        page: {
            id: tab.id,
            url: tab.url || dom?.page?.url || "",
            title: tab.title || dom?.page?.title || ""
        },
        groups
    };
}

/**
 * 持久化下载记录
 *
 * @returns {Promise<void>}
 */
function persistRecords()
{
    recordQueue = recordQueue.then(async () =>
    {
        if (records.length > MAX_DOWNLOAD_RECORDS)
        {
            records = records.slice(0, MAX_DOWNLOAD_RECORDS);
        }
        await chrome.storage.local.set({ [RECORD_STORAGE_KEY]: records });
    }).catch((error) =>
    {
        console.warn("保存下载记录失败", error);
    });
    return recordQueue;
}

/**
 * 向扩展页面广播下载更新
 *
 * @param {object} payload 消息负载
 * @returns {Promise<void>}
 */
async function broadcast(payload)
{
    try
    {
        await chrome.runtime.sendMessage(payload);
    }
    catch (error)
    {
        // 没有打开的扩展页面时属于正常情况
    }
}

/**
 * 调用下载接口
 *
 * @param {object} options downloads.download 参数
 * @returns {Promise<number>} 下载编号
 */
function startNativeDownload(options)
{
    return new Promise((resolve, reject) =>
    {
        chrome.downloads.download(options, (downloadId) =>
        {
            const error = chrome.runtime.lastError;
            if (error || typeof downloadId !== "number")
            {
                reject(new Error(error?.message || "浏览器未能创建下载任务"));
                return;
            }
            resolve(downloadId);
        });
    });
}

/**
 * 为资源生成最终文件名
 *
 * @param {object} item 资源
 * @param {object} currentConfig 当前配置
 * @param {string} template 用户模板
 * @param {string} pageTitle 页面标题
 * @param {number} index 序号
 * @returns {string} 相对下载路径
 */
function resolveFilename(item, currentConfig, template, pageTitle, index)
{
    if (item.explicitFilename)
    {
        return applyFileRouter(sanitizeFilename(item.explicitFilename, 170), currentConfig);
    }
    const useTemplate = currentConfig.enableRename && template ? template : "{NAME}.{EXT}";
    const filename = buildFilename(item, index, {
        template: useTemplate,
        pageTitle
    });
    return applyFileRouter(filename, currentConfig);
}

/**
 * 创建单个下载任务并写入记录
 *
 * @param {object} item 下载资源
 * @param {object} options 批量选项
 * @returns {Promise<object>} 单项结果
 */
async function createDownload(item, options)
{
    const currentConfig = options.config || await getConfig();
    const url = String(item.url || "").trim();
    if (!/^(https?:|data:|blob:)/i.test(url))
    {
        return {
            ok: false,
            clientId: item.clientId || "",
            error: "不支持的资源地址"
        };
    }

    const classified = classifyResource(url, item.mime || "", item.category || "");
    const ext = String(item.ext || getExtension(url) || classified?.ext || "bin").replace(/^\./, "");
    const normalizedItem = {
        ...item,
        url,
        ext,
        format: item.format || classified?.format || ext.toUpperCase(),
        name: item.name || getUrlFilename(url) || ext.toUpperCase()
    };
    const filename = resolveFilename(
        normalizedItem,
        currentConfig,
        options.template || "",
        options.pageTitle || "",
        Number(options.index) || 1
    );

    try
    {
        const nativeOptions = {
            url,
            filename,
            conflictAction: "uniquify",
            saveAs: false
        };
        if (Array.isArray(item.headers) && item.headers.length)
        {
            nativeOptions.headers = item.headers
                .filter((header) => header && header.name && typeof header.value === "string")
                .map((header) =>
                {
                    return {
                        name: String(header.name),
                        value: header.value
                    };
                });
        }
        const downloadId = await startNativeDownload(nativeOptions);
        const record = {
            id: downloadId,
            clientId: item.clientId || "",
            url,
            filename,
            suggestedFilename: filename,
            state: "in_progress",
            bytesReceived: 0,
            totalBytes: Number(item.size) || 0,
            createdAt: Date.now(),
            tabId: options.sourceTabId || -1,
            ext: normalizedItem.ext,
            format: normalizedItem.format,
            name: normalizedItem.name,
            title: options.pageTitle || "",
            template: options.template || "",
            error: ""
        };
        records.unshift(record);
        await persistRecords();
        await broadcast({ type: "download:updated", record });
        return {
            ok: true,
            id: downloadId,
            clientId: item.clientId || "",
            filename
        };
    }
    catch (error)
    {
        return {
            ok: false,
            clientId: item.clientId || "",
            filename,
            error: error.message || "下载失败"
        };
    }
}

/**
 * 批量创建下载任务
 *
 * @param {object[]} items 资源列表
 * @param {object} options 命名与来源选项
 * @returns {Promise<object[]>} 每项结果
 */
async function createDownloadBatch(items, options)
{
    const currentConfig = await getConfig();
    const results = [];
    let index = Number(options.startIndex) || 1;
    for (const item of items)
    {
        results.push(await createDownload(item, {
            ...options,
            config: currentConfig,
            index
        }));
        index += 1;
    }
    return results;
}

/**
 * 下载页面内嵌按钮提交的平台媒体
 *
 * @param {object} message 下载请求
 * @param {chrome.runtime.MessageSender} sender 消息发送者
 * @returns {Promise<object>} 下载结果
 */
async function createEmbeddedDownload(message, sender)
{
    const platform = String(message?.platform || "");
    const platformInfo = EMBEDDED_PLATFORMS[platform];
    const pageUrl = sender.tab?.url || message.pageUrl || "";
    if (!platformInfo || detectEmbeddedPlatform(pageUrl) !== platform)
    {
        return {
            ok: false,
            error: "内嵌下载请求来源不匹配"
        };
    }

    const currentConfig = await getConfig();
    if (currentConfig.downloadButtonEnabled?.[platform] === false)
    {
        return {
            ok: false,
            error: "当前平台的页面下载按钮已关闭"
        };
    }

    const rawItems = Array.isArray(message.items) ? message.items : (message.item ? [message.item] : []);
    if (!rawItems.length || rawItems.length > 20)
    {
        return {
            ok: false,
            error: "没有可下载的媒体项目"
        };
    }

    const requestId = sanitizeFilename(message.requestId || Date.now().toString(36), 40);
    const results = [];
    for (let itemIndex = 0; itemIndex < rawItems.length; itemIndex += 1)
    {
        const item = rawItems[itemIndex] || {};
        const candidates = (Array.isArray(item.urls) ? item.urls : [item.url])
            .map((url) => String(url || "").trim())
            .filter((url) => /^(https?:|blob:|data:)/i.test(url));
        if (!candidates.length)
        {
            results.push({
                ok: false,
                error: "媒体地址无效"
            });
            continue;
        }

        const isMulti = Boolean(item.multi || item.downloadType === "multi");
        const extensionSource = item.format || getExtension(candidates[0]) || (item.type === "image" || item.type === "cover" ? "jpg" : "mp4");
        const ext = String(extensionSource).replace(/^\./, "").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
        let baseName = sanitizeFilename(item.filename || message.pageTitle || platform, 96);
        const resolution = String(item.resolution || "").replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "");
        if (resolution && !baseName.toLowerCase().includes(resolution.toLowerCase()) && item.type === "video")
        {
            baseName = `${baseName}_${resolution}`;
        }

        if (isMulti)
        {
            for (let urlIndex = 0; urlIndex < candidates.length; urlIndex += 1)
            {
                const result = await createDownload({
                    url: candidates[urlIndex],
                    ext,
                    format: item.format || ext.toUpperCase(),
                    name: item.filename || platform,
                    size: item.size || 0,
                    headers: item.headers,
                    explicitFilename: `${baseName}_${urlIndex + 1}.${ext}`,
                    clientId: `embedded-${requestId}-${itemIndex}-${urlIndex}`
                }, {
                    config: currentConfig,
                    template: "",
                    pageTitle: message.pageTitle || "",
                    index: results.length + 1,
                    sourceTabId: sender.tab?.id || -1
                });
                results.push(result);
            }
            continue;
        }

        let lastResult = null;
        for (let urlIndex = 0; urlIndex < candidates.length; urlIndex += 1)
        {
            lastResult = await createDownload({
                url: candidates[urlIndex],
                ext,
                format: item.format || ext.toUpperCase(),
                name: item.filename || platform,
                size: item.size || 0,
                headers: item.headers,
                explicitFilename: `${baseName}.${ext}`,
                clientId: `embedded-${requestId}-${itemIndex}-${urlIndex}`
            }, {
                config: currentConfig,
                template: "",
                pageTitle: message.pageTitle || "",
                index: results.length + 1,
                sourceTabId: sender.tab?.id || -1
            });
            if (lastResult.ok)
            {
                break;
            }
        }
        results.push(lastResult || { ok: false, error: "下载失败" });
    }

    return {
        ok: results.some((result) => result.ok),
        results
    };
}

/**
 * 使用系统通知反馈下载状态
 *
 * @param {object} record 下载记录
 * @returns {Promise<void>}
 */
async function notifyDownloadResult(record)
{
    const latest = await getConfig();
    const succeeded = record.state === "complete";
    if ((succeeded && !latest.showSuccessNot) || (!succeeded && !latest.showFailedNot))
    {
        return;
    }

    const notificationId = `aix-clone-dl-${record.id}`;
    const filename = String(record.filename || "").split(/[\\/]/).pop();
    try
    {
        await chrome.notifications.create(notificationId, {
            type: "basic",
            iconUrl: chrome.runtime.getURL("assets/icons/icon128.png"),
            title: succeeded ? "Nice, 下载成功了" : "啊哦, 下载失败了",
            message: filename || record.url,
            buttons: [
                { title: succeeded ? "打开文件" : "打开下载页" },
                { title: "在文件夹中展示" }
            ]
        });
    }
    catch (error)
    {
        console.warn("创建下载通知失败", error);
    }
}

/**
 * 使用 offscreen 文档播放提示音
 *
 * @param {boolean} success 是否成功
 * @returns {Promise<void>}
 */
async function playNotificationSound(success)
{
    if (!chrome.offscreen)
    {
        return;
    }

    try
    {
        const url = chrome.runtime.getURL(success ? "assets/sounds/success.wav" : "assets/sounds/error.wav");
        const contexts = await chrome.runtime.getContexts({
            contextTypes: ["OFFSCREEN_DOCUMENT"],
            documentUrls: [chrome.runtime.getURL("offscreen.html")]
        });
        if (!contexts.length)
        {
            try
            {
                await chrome.offscreen.createDocument({
                    url: "offscreen.html",
                    reasons: ["AUDIO_PLAYBACK"],
                    justification: "播放下载完成或失败提示音"
                });
            }
            catch (error)
            {
                if (!String(error.message).includes("single offscreen"))
                {
                    throw error;
                }
            }
        }
        await chrome.runtime.sendMessage({
            target: "offscreen",
            type: "PLAY_SOUND",
            url
        });
    }
    catch (error)
    {
        console.warn("播放提示音失败", error);
    }
}

/**
 * 从浏览器同步下载状态到本地记录
 *
 * @param {number} downloadId 下载编号
 * @returns {Promise<object|null>} 更新后的记录
 */
async function refreshRecordFromBrowser(downloadId)
{
    const index = records.findIndex((record) => record.id === downloadId);
    if (index < 0)
    {
        return null;
    }

    const items = await new Promise((resolve) => chrome.downloads.search({ id: downloadId }, resolve));
    if (!items.length)
    {
        records[index].state = "erased";
        records[index].error = "文件已被删除或记录已清除";
        await persistRecords();
        return records[index];
    }

    const native = items[0];
    records[index] = {
        ...records[index],
        state: native.state,
        bytesReceived: native.bytesReceived || native.fileSize || 0,
        totalBytes: native.totalBytes || native.fileSize || records[index].totalBytes || 0,
        filename: native.filename || records[index].filename,
        error: native.error || "",
        paused: Boolean(native.paused)
    };
    await persistRecords();
    return records[index];
}

chrome.downloads.onChanged.addListener(async (delta) =>
{
    await runtimeReady;
    if (!delta.state && !delta.filename && !delta.paused && (delta.bytesReceived || delta.totalBytes))
    {
        const index = records.findIndex((record) => record.id === delta.id);
        if (index < 0)
        {
            return;
        }
        if (delta.bytesReceived)
        {
            records[index].bytesReceived = delta.bytesReceived.current || 0;
        }
        if (delta.totalBytes)
        {
            records[index].totalBytes = delta.totalBytes.current || records[index].totalBytes || 0;
        }
        const now = Date.now();
        if (now - (lastProgressBroadcast.get(delta.id) || 0) >= 450)
        {
            lastProgressBroadcast.set(delta.id, now);
            await persistRecords();
            await broadcast({ type: "download:updated", record: records[index] });
        }
        return;
    }

    if (!delta.state && !delta.filename && !delta.paused)
    {
        return;
    }

    const record = await refreshRecordFromBrowser(delta.id);
    if (!record)
    {
        return;
    }

    await broadcast({ type: "download:updated", record });
    if (delta.state?.current === "complete" || delta.state?.current === "interrupted")
    {
        lastProgressBroadcast.delete(delta.id);
        const currentConfig = await getConfig();
        if (record.state === "complete")
        {
            if (currentConfig.playSuccessAud)
            {
                await playNotificationSound(true);
            }
        }
        else if (record.state === "interrupted" && currentConfig.playFailedAud)
        {
            await playNotificationSound(false);
        }
        await notifyDownloadResult(record);
    }
});

chrome.notifications?.onClicked.addListener(async (notificationId) =>
{
    if (!notificationId.startsWith("aix-clone-dl-"))
    {
        return;
    }
    const downloadId = Number(notificationId.slice("aix-clone-dl-".length));
    const record = records.find((entry) => entry.id === downloadId);
    if (!record)
    {
        return;
    }
    if (record.state === "complete")
    {
        try
        {
            chrome.downloads.open(downloadId);
        }
        catch (error)
        {
            chrome.downloads.show(downloadId);
        }
    }
    else
    {
        chrome.downloads.showDefaultFolder?.();
    }
    chrome.notifications.clear(notificationId);
});

chrome.notifications?.onButtonClicked.addListener((notificationId, buttonIndex) =>
{
    if (!notificationId.startsWith("aix-clone-dl-"))
    {
        return;
    }
    const downloadId = Number(notificationId.slice("aix-clone-dl-".length));
    const record = records.find((entry) => entry.id === downloadId);
    if (!record)
    {
        return;
    }
    if (buttonIndex === 0 && record.state === "complete")
    {
        try
        {
            chrome.downloads.open(downloadId);
        }
        catch (error)
        {
            chrome.downloads.show(downloadId);
        }
    }
    else
    {
        chrome.downloads.show(downloadId);
    }
    chrome.notifications.clear(notificationId);
});

/**
 * 扩展安装或更新后向已经打开的受支持页面补注入脚本
 *
 * @returns {Promise<void>}
 */
async function injectIntoExistingPlatformTabs()
{
    const patterns =
    [
        "*://*.douyin.com/*",
        "*://*.tiktok.com/*",
        "*://x.com/*",
        "*://twitter.com/*"
    ];
    let tabs = [];
    try
    {
        tabs = await chrome.tabs.query({ url: patterns });
    }
    catch (error)
    {
        return;
    }
    for (const tab of tabs)
    {
        if (!tab.id || !tab.url)
        {
            continue;
        }
        let hostname = "";
        try
        {
            hostname = new URL(tab.url).hostname.toLowerCase();
        }
        catch (error)
        {
            continue;
        }
        const platformScripts = hostname.endsWith("douyin.com")
            ? ["page/embedded-core.js", "page/douyin-buttons.js"]
            : hostname.endsWith("tiktok.com")
                ? ["page/embedded-core.js", "page/tiktok-buttons.js"]
                : hostname === "x.com" || hostname.endsWith(".x.com") ||
                    hostname === "twitter.com" || hostname.endsWith(".twitter.com")
                    ? ["page/embedded-core.js", "page/x-buttons.js"]
                    : [];
        if (!platformScripts.length)
        {
            continue;
        }
        try
        {
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ["content/content.js"]
            });
            await chrome.scripting.insertCSS({
                target: { tabId: tab.id },
                files: ["content/content.css"]
            });
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: platformScripts,
                world: "MAIN"
            });
        }
        catch (error)
        {
            // 标签页可能处于冻结、丢弃或受保护状态
        }
    }
}

chrome.runtime.onInstalled.addListener(async (details) =>
{
    await runtimeReady;
    config = await getConfig();
    await syncContextMenu();
    if (details?.reason === "install" || details?.reason === "update")
    {
        await injectIntoExistingPlatformTabs();
    }
});

chrome.runtime.onStartup.addListener(async () =>
{
    await runtimeReady;
    config = await getConfig();
    await syncContextMenu();
});

chrome.storage.onChanged.addListener(async (changes, areaName) =>
{
    if (areaName !== "local" || !changes.config)
    {
        return;
    }
    config = mergeConfig(changes.config.newValue);
    await syncContextMenu();
    await syncDownloadShelf();
});

chrome.tabs.onRemoved.addListener((tabId) =>
{
    removeTabResources(tabId);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) =>
{
    await runtimeReady;
    if (info.menuItemId !== CONTEXT_MENU_ID || !tab?.id)
    {
        return;
    }

    const url = info.srcUrl || info.linkUrl || info.pageUrl || tab.url || "";
    let category = "";
    if (info.mediaType === "image")
    {
        category = "images";
    }
    else if (info.mediaType === "video")
    {
        category = "videos";
    }
    else if (info.mediaType === "audio")
    {
        category = "audios";
    }

    await chrome.storage.session.set({
        [`manualResource:${tab.id}`]: {
            url,
            category,
            createdAt: Date.now()
        }
    });
    await chrome.tabs.create({
        url: chrome.runtime.getURL(`imagePage/imagePage.html?from=contextmenu&tabId=${tab.id}`),
        active: true
    });
});

/**
 * 打开扫描器完整页面
 *
 * @param {number} tabId 源标签页编号
 * @returns {Promise<void>}
 */
async function openScanner(tabId)
{
    await chrome.tabs.create({
        url: chrome.runtime.getURL(`imagePage/imagePage.html?from=shortcut&tabId=${tabId}`),
        active: true
    });
}

/**
 * 从 GitHub Releases 检查最新版本
 *
 * @returns {Promise<object>} 更新检查结果
 */
async function checkForUpdates()
{
    const currentVersion = chrome.runtime.getManifest().version;
    const repositoryUrl = `https://github.com/${UPDATE_REPOSITORY}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try
    {
        const response = await fetch(UPDATE_API_URL, {
            cache: "no-store",
            headers: {
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28"
            },
            signal: controller.signal
        });
        if (response.status === 404)
        {
            return {
                ok: true,
                available: false,
                noRelease: true,
                currentVersion,
                latestVersion: currentVersion,
                repositoryUrl,
                releaseUrl: `${repositoryUrl}/releases`
            };
        }
        if (!response.ok)
        {
            throw new Error(`GitHub API HTTP ${response.status}`);
        }
        const release = await response.json();
        const latestVersion = String(release.tag_name || "").replace(/^v/i, "");
        if (!parseVersion(latestVersion).length)
        {
            throw new Error("GitHub Release 版本号格式无效");
        }
        const assets = Array.isArray(release.assets) ? release.assets : [];
        const asset = assets.find((entry) => /\.zip$/i.test(entry.name || "")) ||
            assets.find((entry) => /\.crx$/i.test(entry.name || "")) ||
            null;
        const checksumAsset = asset
            ? assets.find((entry) => entry.name === `${asset.name}.sha256` || /\.sha256$/i.test(entry.name || ""))
            : null;
        return {
            ok: true,
            available: compareVersions(latestVersion, currentVersion) > 0,
            noRelease: false,
            currentVersion,
            latestVersion,
            releaseName: release.name || release.tag_name || latestVersion,
            releaseNotes: release.body || "",
            releaseUrl: release.html_url || `${repositoryUrl}/releases`,
            publishedAt: release.published_at || "",
            downloadUrl: asset?.browser_download_url || "",
            downloadName: asset?.name || "",
            assetSize: Number(asset?.size) || 0,
            checksumUrl: checksumAsset?.browser_download_url || "",
            checksumName: checksumAsset?.name || "",
            repositoryUrl
        };
    }
    catch (error)
    {
        return {
            ok: false,
            available: false,
            currentVersion,
            error: error.name === "AbortError" ? "连接 GitHub 超时" : (error.message || "检查更新失败"),
            repositoryUrl
        };
    }
    finally
    {
        clearTimeout(timer);
    }
}

/**
 * 下载 GitHub Release 中的更新包
 *
 * @param {object} message 下载参数
 * @returns {Promise<object>} 下载结果
 */
async function downloadUpdatePackage(message)
{
    const url = String(message.downloadUrl || "");
    const version = String(message.version || "").replace(/[^0-9.]/g, "");
    const expectedPrefix = `https://github.com/${UPDATE_REPOSITORY}/releases/download/`;
    if (!parseVersion(version).length || !url.startsWith(expectedPrefix))
    {
        return {
            ok: false,
            error: "更新包地址无效"
        };
    }
    const extension = /\.crx(?:\?|$)/i.test(url) ? "crx" : "zip";
    const filename = `Xieg-Downloader-updates/Xieg-Downloader-v${version}.${extension}`;
    try
    {
        const downloadId = await startNativeDownload({
            url,
            filename,
            conflictAction: "uniquify",
            saveAs: false
        });
        return {
            ok: true,
            downloadId,
            filename
        };
    }
    catch (error)
    {
        return {
            ok: false,
            error: error.message || "更新包下载失败"
        };
    }
}

/**
 * 请求浏览器通过自身更新通道检查更新
 *
 * @returns {Promise<object>} 浏览器更新检查状态
 */
function requestBrowserUpdateCheck()
{
    return new Promise((resolve) =>
    {
        let settled = false;
        const finish = (result) =>
        {
            if (!settled)
            {
                settled = true;
                clearTimeout(timer);
                resolve(result);
            }
        };
        const timer = setTimeout(() =>
        {
            finish({
                ok: false,
                available: false,
                status: "timeout",
                error: "浏览器更新检查超时"
            });
        }, 5000);
        try
        {
            chrome.runtime.requestUpdateCheck((status) =>
            {
                const error = chrome.runtime.lastError;
                finish({
                    ok: !error,
                    available: !error && (status === "update_available" || status === "update_found"),
                    status,
                    error: error?.message || ""
                });
            });
        }
        catch (error)
        {
            finish({
                ok: false,
                available: false,
                status: "unsupported",
                error: error.message || "当前安装方式不支持浏览器自动更新"
            });
        }
    });
}

chrome.runtime.onUpdateAvailable?.addListener((details) =>
{
    broadcast({
        type: "update:available",
        version: details?.version || ""
    });
});

/**
 * 处理内容脚本与扩展页面消息
 *
 * @param {object} message 消息
 * @param {chrome.runtime.MessageSender} sender 发送者
 * @returns {Promise<unknown>} 响应
 */
async function handleMessage(message, sender)
{
    await runtimeReady;
    switch (message?.type)
    {
        case "scan:get":
        {
            return scanTab(Number(message.tabId) || sender.tab?.id);
        }
        case "download:start":
        {
            const results = await createDownloadBatch(message.items || [], {
                template: message.template || "",
                pageTitle: message.pageTitle || "",
                startIndex: message.startIndex || 1,
                sourceTabId: message.tabId || -1
            });
            return { ok: true, results };
        }
        case "download:embedded":
        {
            return createEmbeddedDownload(message, sender);
        }
        case "update:check":
        {
            return checkForUpdates();
        }
        case "update:download":
        {
            return downloadUpdatePackage(message);
        }
        case "update:request-browser":
        {
            return requestBrowserUpdateCheck();
        }
        case "update:show-download":
        {
            try
            {
                chrome.downloads.show(Number(message.id));
                return { ok: true };
            }
            catch (error)
            {
                return { ok: false, error: error.message || "无法定位更新包" };
            }
        }
        case "download:retry":
        {
            const record = records.find((entry) => entry.id === Number(message.id));
            if (!record)
            {
                return { ok: false, error: "未找到下载记录" };
            }
            return createDownload({
                url: record.url,
                ext: record.ext,
                format: record.format,
                name: record.name,
                size: record.totalBytes,
                clientId: `retry-${record.id}`
            }, {
                template: record.template || "",
                pageTitle: record.title || "",
                index: records.length + 1,
                sourceTabId: record.tabId
            });
        }
        case "download:list":
        {
            const refreshed = [];
            for (const record of records)
            {
                const updated = await refreshRecordFromBrowser(record.id);
                refreshed.push(updated || record);
            }
            return { ok: true, records: refreshed.filter(Boolean) };
        }
        case "download:remove-record":
        {
            records = records.filter((entry) => entry.id !== Number(message.id));
            await persistRecords();
            await broadcast({ type: "download:records-changed" });
            return { ok: true };
        }
        case "download:clear-records":
        {
            records = message.mode === "all" ? [] : records.filter((entry) => entry.state === "in_progress");
            await persistRecords();
            await broadcast({ type: "download:records-changed" });
            return { ok: true };
        }
        case "download:open":
        {
            chrome.downloads.open(Number(message.id));
            return { ok: true };
        }
        case "download:show":
        {
            chrome.downloads.show(Number(message.id));
            return { ok: true };
        }
        case "DOWNLOAD_DIRECT":
        {
            if (!sender.tab?.id || !message.url)
            {
                return { ok: false };
            }
            const category = ["images", "videos", "audios", "files"].includes(message.category)
                ? message.category
                : "images";
            const categorized = classifyResource(message.url, message.mime || "", category);
            const ext = String(message.ext || categorized?.ext || getExtension(message.url) || (category === "videos" ? "mp4" : "bin"))
                .replace(/^\./, "")
                .toLowerCase();
            const result = await createDownload({
                url: message.url,
                ext,
                format: categorized?.format || ext.toUpperCase(),
                category: categorized?.category || category,
                mime: message.mime || "",
                clientId: "drag"
            }, {
                template: message.template || "",
                pageTitle: sender.tab.title || "",
                index: 1,
                sourceTabId: sender.tab.id
            });
            if (result.ok)
            {
                chrome.action.setBadgeBackgroundColor({ color: "#67c23a" });
                chrome.action.setBadgeText({ text: "✓" });
                setTimeout(() => chrome.action.setBadgeText({ text: "" }), 1800);
            }
            return result;
        }
        case "OPEN_SCANNER":
        {
            if (sender.tab?.id)
            {
                await openScanner(sender.tab.id);
            }
            return { ok: true };
        }
        case "BOX_SELECT_RESULT":
        {
            if (!sender.tab?.id)
            {
                return { ok: false };
            }
            await chrome.storage.session.set({
                [`boxSelection:${sender.tab.id}`]: {
                    urls: message.urls || [],
                    createdAt: Date.now()
                }
            });
            await chrome.tabs.create({
                url: chrome.runtime.getURL(`imagePage/imagePage.html?from=box&selected=box&tabId=${sender.tab.id}`),
                active: true
            });
            return { ok: true };
        }
        default:
        {
            return undefined;
        }
    }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
{
    if (message?.target === "offscreen")
    {
        return false;
    }

    handleMessage(message, sender)
        .then((result) => sendResponse(result))
        .catch((error) =>
        {
            console.error("后台消息处理失败", error);
            sendResponse({
                ok: false,
                error: error?.message || "后台处理失败"
            });
        });
    return true;
});
