/**
 * @file 资源识别、格式化与文件名处理工具
 */

import
{
    AUDIO_EXTENSIONS,
    DEFAULT_CONFIG,
    DEFAULT_ROUTER_RULES,
    DEFAULT_TEMPLATE,
    FILE_EXTENSIONS,
    IMAGE_EXTENSIONS,
    MIME_TYPES,
    VIDEO_EXTENSIONS
} from "./constants.js";

const EXTENSION_SETS =
{
    images: new Set(IMAGE_EXTENSIONS),
    videos: new Set(VIDEO_EXTENSIONS),
    audios: new Set(AUDIO_EXTENSIONS),
    files: new Set(FILE_EXTENSIONS)
};

const FORMAT_LABELS =
{
    jpg: "JPEG",
    jpeg: "JPEG",
    tif: "TIFF",
    tiff: "TIFF"
};

/**
 * 合并存储配置与默认配置
 *
 * @param {object} config 已存储的配置
 * @returns {object} 完整配置
 */
export function mergeConfig(config)
{
    const merged =
    {
        ...DEFAULT_CONFIG,
        ...(config || {})
    };
    merged.downloadButtonEnabled =
    {
        ...DEFAULT_CONFIG.downloadButtonEnabled,
        ...(config?.downloadButtonEnabled || {})
    };
    return merged;
}

/**
 * 识别页面所属的内嵌下载按钮平台
 *
 * @param {string} url 页面地址
 * @returns {"douyin"|"tiktok"|"twitter"|""} 平台标识
 */
export function detectEmbeddedPlatform(url)
{
    try
    {
        const hostname = new URL(url).hostname.toLowerCase();
        if (hostname === "douyin.com" || hostname.endsWith(".douyin.com"))
        {
            return "douyin";
        }
        if (hostname === "tiktok.com" || hostname.endsWith(".tiktok.com"))
        {
            return "tiktok";
        }
        if (hostname === "x.com" || hostname.endsWith(".x.com") ||
            hostname === "twitter.com" || hostname.endsWith(".twitter.com"))
        {
            return "twitter";
        }
    }
    catch (error)
    {
        return "";
    }
    return "";
}

/**
 * 读取并归一化扩展配置
 *
 * @returns {Promise<object>} 当前配置
 */
export async function getConfig()
{
    const stored = await chrome.storage.local.get("config");
    return mergeConfig(stored.config);
}

/**
 * 保存扩展配置
 *
 * @param {object} config 待保存配置
 * @returns {Promise<void>}
 */
export async function saveConfig(config)
{
    await chrome.storage.local.set({
        config: mergeConfig(config)
    });
}

/**
 * 读取资源的路径扩展名
 *
 * @param {string} url 资源地址
 * @returns {string} 小写扩展名，未知时为空字符串
 */
export function getExtension(url)
{
    if (!url || typeof url !== "string")
    {
        return "";
    }

    let value = url.trim();
    const hashIndex = value.indexOf("#");
    if (hashIndex >= 0)
    {
        value = value.slice(0, hashIndex);
    }

    const queryIndex = value.indexOf("?");
    if (queryIndex >= 0)
    {
        value = value.slice(0, queryIndex);
    }

    if (value.startsWith("data:"))
    {
        const mimeMatch = value.match(/^data:([^;,]+)/i);
        return mimeMatch ? mimeToExtension(mimeMatch[1]) : "";
    }

    value = value.replace(/[\\/]+$/, "");
    const slashIndex = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
    const filename = slashIndex >= 0 ? value.slice(slashIndex + 1) : value;
    const dotIndex = filename.lastIndexOf(".");
    if (dotIndex <= 0 || dotIndex === filename.length - 1)
    {
        return "";
    }

    const ext = filename.slice(dotIndex + 1).toLowerCase();
    return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "";
}

/**
 * 由 MIME 类型推断扩展名
 *
 * @param {string} mimeType MIME 类型
 * @returns {string} 扩展名
 */
export function mimeToExtension(mimeType)
{
    if (!mimeType)
    {
        return "";
    }

    const normalized = mimeType.split(";")[0].trim().toLowerCase();
    const aliases =
    {
        "image/jpg": "jpg",
        "image/pjpeg": "jpg",
        "image/vnd.microsoft.icon": "ico",
        "audio/mpeg": "mp3",
        "audio/mp3": "mp3",
        "audio/x-wav": "wav",
        "audio/wave": "wav",
        "audio/x-m4a": "m4a",
        "video/x-msvideo": "avi",
        "video/quicktime": "mov",
        "application/x-pdf": "pdf",
        "application/x-zip-compressed": "zip",
        "application/x-7z-compressed": "7z",
        "application/x-rar-compressed": "rar"
    };

    if (aliases[normalized])
    {
        return aliases[normalized];
    }

    const entry = Object.entries(MIME_TYPES).find(([, mime]) => mime === normalized);
    if (entry)
    {
        return entry[0];
    }

    if (normalized === "image/svg+xml")
    {
        return "svg";
    }

    return "";
}

/**
 * 将扩展名转换为界面展示格式
 *
 * @param {string} ext 扩展名
 * @returns {string} 展示格式
 */
export function formatLabel(ext)
{
    const normalized = String(ext || "").toLowerCase();
    return FORMAT_LABELS[normalized] || normalized.toUpperCase() || "FILE";
}

/**
 * 判断资源所属分类
 *
 * @param {string} url 资源地址
 * @param {string} contentType 响应 MIME 类型
 * @param {string} hint 已知分类提示
 * @returns {{category:string,ext:string,format:string}|null} 分类结果
 */
export function classifyResource(url, contentType = "", hint = "")
{
    let ext = getExtension(url);
    if (!ext)
    {
        ext = mimeToExtension(contentType);
    }

    let category = "";
    if (hint && EXTENSION_SETS[hint]?.has(ext))
    {
        category = hint;
    }
    else
    {
        category = Object.keys(EXTENSION_SETS).find((key) => EXTENSION_SETS[key].has(ext)) || "";
    }

    const mime = String(contentType || "").toLowerCase();
    if (!category && mime)
    {
        if (mime.startsWith("image/"))
        {
            category = "images";
        }
        else if (mime.startsWith("video/"))
        {
            category = "videos";
        }
        else if (mime.startsWith("audio/"))
        {
            category = "audios";
        }
        else if (mime.includes("pdf") || mime.includes("word") || mime.includes("excel") ||
            mime.includes("powerpoint") || mime.includes("zip") || mime.includes("compressed"))
        {
            category = "files";
        }
    }

    if (!category)
    {
        return null;
    }

    if (!ext)
    {
        ext = category === "images" ? "img" : "bin";
    }

    return {
        category,
        ext,
        format: formatLabel(ext)
    };
}

/**
 * 格式化字节数
 *
 * @param {number} bytes 字节数
 * @returns {string} 可读大小
 */
export function formatBytes(bytes)
{
    const value = Number(bytes);
    if (!Number.isFinite(value) || value < 0)
    {
        return "未知";
    }

    if (value < 1024)
    {
        return `${Math.round(value)}B`;
    }

    const units = ["KB", "MB", "GB", "TB"];
    let size = value / 1024;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1)
    {
        size /= 1024;
        unitIndex += 1;
    }

    const digits = size >= 100 ? 0 : 2;
    return `${size.toFixed(digits).replace(/\.?0+$/, "")}${units[unitIndex]}`;
}

/**
 * 获取 URL 最后一段作为文件名
 *
 * @param {string} url 资源地址
 * @returns {string} 解码后的文件名
 */
export function getUrlFilename(url)
{
    if (!url || !/^https?:/i.test(url))
    {
        return "";
    }

    try
    {
        const parsed = new URL(url);
        const part = parsed.pathname.split("/").filter(Boolean).pop() || "";
        return decodeURIComponent(part);
    }
    catch (error)
    {
        return "";
    }
}

/**
 * 清理 Windows 文件名中的非法字符
 *
 * @param {string} name 原始名称
 * @param {number} maxLength 最大长度
 * @returns {string} 安全名称
 */
export function sanitizeFilename(name, maxLength = 150)
{
    let value = String(name || "")
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
        .replace(/\s+/g, " ")
        .replace(/[. ]+$/g, "")
        .trim();

    if (!value || value === "." || value === "..")
    {
        value = "download";
    }

    return value.slice(0, maxLength);
}

/**
 * 格式化模板日期
 *
 * @param {Date} date 日期
 * @returns {string} YYYYMMDDHHmmss
 */
export function formatTemplateDate(date = new Date())
{
    const pad = (value) => String(value).padStart(2, "0");
    return [
        date.getFullYear(),
        pad(date.getMonth() + 1),
        pad(date.getDate()),
        pad(date.getHours()),
        pad(date.getMinutes()),
        pad(date.getSeconds())
    ].join("");
}

/**
 * 按模板生成下载文件名
 *
 * @param {object} item 资源条目
 * @param {number} index 从 1 开始的序号
 * @param {object} options 命名选项
 * @returns {string} 文件名
 */
export function buildFilename(item, index, options = {})
{
    const template = options.template || DEFAULT_TEMPLATE;
    const pageTitle = sanitizeFilename(options.pageTitle || "page", 80);
    const originalName = getUrlFilename(item.url);
    let baseName = originalName;
    const originalExt = getExtension(originalName);
    if (originalExt)
    {
        baseName = originalName.slice(0, -(originalExt.length + 1));
    }

    const ext = String(item.ext || getExtension(item.url) || "bin").replace(/^\./, "");
    const name = sanitizeFilename(baseName || pageTitle || "file", 80);
    let result = template
        .replace(/\{DATE\}/gi, formatTemplateDate())
        .replace(/\{NAME\}/gi, name)
        .replace(/\{PAGETITLE\}/gi, pageTitle)
        .replace(/\{EXT\}/gi, ext)
        .replace(/\{NO(\d*)\}/gi, (match, width) =>
        {
            if (!width)
            {
                return String(index);
            }
            return String(index).padStart(Number(width), "0");
        });

    if (!result.includes(".") && ext)
    {
        result = `${result}.${ext}`;
    }

    const dotIndex = result.lastIndexOf(".");
    if (dotIndex > 0)
    {
        const stem = sanitizeFilename(result.slice(0, dotIndex), 140);
        const suffix = result.slice(dotIndex + 1).replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || ext;
        return `${stem}.${suffix}`;
    }

    return sanitizeFilename(result, 150);
}

/**
 * 根据归类规则添加子目录
 *
 * @param {string} filename 文件名
 * @param {object} config 当前配置
 * @returns {string} 最终相对路径
 */
export function applyFileRouter(filename, config)
{
    if (!config?.enableRouter)
    {
        return filename;
    }

    const rules = Array.isArray(config.fileRouterList) ? config.fileRouterList : DEFAULT_ROUTER_RULES;
    const ext = getExtension(filename);
    const rule = rules.find((entry) => entry.checked && Array.isArray(entry.formats) && entry.formats.includes(ext));
    if (!rule || !rule.folder)
    {
        return filename;
    }

    const folder = sanitizeFilename(rule.folder, 50).replace(/\./g, "_");
    return `${folder}/${filename}`;
}

/**
 * 生成短的稳定标识
 *
 * @param {string} value 原始字符串
 * @returns {string} FNV-1a 哈希
 */
export function hashString(value)
{
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1)
    {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

/**
 * HTML 转义，避免页面内容注入扩展界面
 *
 * @param {unknown} value 待转义值
 * @returns {string} 转义后的字符串
 */
export function escapeHtml(value)
{
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * 将响应头数组转换为小写键对象
 *
 * @param {Array<{name:string,value:string}>} headers 响应头
 * @returns {Record<string,string>} 头对象
 */
export function headersToObject(headers)
{
    const result = {};
    for (const header of headers || [])
    {
        if (header?.name)
        {
            result[header.name.toLowerCase()] = header.value || "";
        }
    }
    return result;
}

/**
 * 格式化快捷键名称
 *
 * @param {object} config 配置
 * @returns {string} 展示名称
 */
export function formatHotkey(config)
{
    if (!config?.imgHotKey)
    {
        return "未设置";
    }

    const parts = [];
    if (config.imgHotKeyCtrl)
    {
        parts.push("Ctrl");
    }
    if (config.imgHotKeyAlt)
    {
        parts.push("Alt");
    }
    if (config.imgHotKeyShift)
    {
        parts.push("Shift");
    }

    let key = String(config.imgHotKey).replace(/^Key/, "");
    if (/^Digit\d$/.test(key))
    {
        key = key.slice(-1);
    }
    parts.push(key.length === 1 ? key.toUpperCase() : key);
    return parts.join("+");
}

/**
 * 将版本标签解析为数字段
 *
 * @param {string} version 版本号或 v 前缀标签
 * @returns {number[]} 版本数字段
 */
export function parseVersion(version)
{
    const normalized = String(version || "").trim().replace(/^v/i, "").split("-")[0];
    if (!/^\d+(?:\.\d+){0,3}$/.test(normalized))
    {
        return [];
    }
    return normalized.split(".").map((part) => Number(part));
}

/**
 * 比较两个扩展版本号
 *
 * @param {string} left 左侧版本
 * @param {string} right 右侧版本
 * @returns {number} 左侧较大返回 1, 相等返回 0, 较小返回 -1
 */
export function compareVersions(left, right)
{
    const a = parseVersion(left);
    const b = parseVersion(right);
    const length = Math.max(a.length, b.length);
    for (let index = 0; index < length; index += 1)
    {
        const difference = (a[index] || 0) - (b[index] || 0);
        if (difference !== 0)
        {
            return difference > 0 ? 1 : -1;
        }
    }
    return 0;
}
