/**
 * @file 页面主世界内嵌下载按钮的公共挂载、面板和消息桥
 */

(() =>
{
    "use strict";

    const DOWNLOAD_REQUEST_TYPE = "DOWNLOAD_REQUEST_V2";

    /**
     * 扩展更新后旧版主世界脚本仍在运行, 将旧请求改成新类型以绕过失效的内容脚本
     */
    function installLegacyRequestBridge()
    {
        if (globalThis.__AIX_CLONE_REQUEST_BRIDGE_V2__ || typeof globalThis.postMessage !== "function")
        {
            return;
        }
        const originalPostMessage = globalThis.postMessage;
        try
        {
            globalThis.postMessage = function(message, ...rest)
            {
                if (message && typeof message === "object" &&
                    message.source === "aix-clone-embedded" && message.type === "DOWNLOAD_REQUEST")
                {
                    return Reflect.apply(originalPostMessage, this, [
                        {
                            ...message,
                            type: DOWNLOAD_REQUEST_TYPE
                        },
                        ...rest
                    ]);
                }
                return Reflect.apply(originalPostMessage, this, [message, ...rest]);
            };
            Object.defineProperty(globalThis, "__AIX_CLONE_REQUEST_BRIDGE_V2__", {
                value: true
            });
        }
        catch (error)
        {
            // 页面锁定 postMessage 时保持原行为
        }
    }

    installLegacyRequestBridge();
    if (globalThis.AixCloneEmbedded)
    {
        return;
    }

    const DOWNLOAD_ICON = `
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path fill="currentColor" d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/>
        </svg>
    `;

    const STATUS_ICONS =
    {
        download: `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" stroke="#409eff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        `,
        loading: `
            <svg class="aix-embed-spinner" viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="10" stroke="#409eff" stroke-width="3" stroke-linecap="round" stroke-dasharray="60" stroke-dashoffset="15"/>
            </svg>
        `,
        success: `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="10" fill="#67c23a"/>
                <path d="m7 13 3 3 7-7" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        `,
        error: `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="10" fill="#f56c6c"/>
                <path d="m15 9-6 6M9 9l6 6" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
            </svg>
        `,
        choose: `
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                <path d="m9 5 7 7-7 7" stroke="#409eff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        `
    };

    const TYPE_ICONS =
    {
        video: `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <rect x="2" y="5" width="20" height="14" rx="2" stroke="#409eff" stroke-width="2"/>
                <path d="m10 9 5 3-5 3V9z" fill="#409eff" stroke="#409eff" stroke-width="1.5" stroke-linejoin="round"/>
            </svg>
        `,
        cover: `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke="#409eff" stroke-width="2"/>
                <circle cx="8.5" cy="8.5" r="1.5" fill="#409eff"/>
                <path d="m21 15-5-5L5 21" stroke="#409eff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        `,
        music: `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path d="M9 18V6l10-2v12" stroke="#409eff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="7" cy="18" r="2.3" fill="#409eff"/>
                <circle cx="17" cy="16" r="2.3" fill="#409eff"/>
            </svg>
        `,
        audio: `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path d="M9 18V6l10-2v12" stroke="#409eff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="7" cy="18" r="2.3" fill="#409eff"/>
                <circle cx="17" cy="16" r="2.3" fill="#409eff"/>
            </svg>
        `,
        image: `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke="#409eff" stroke-width="2"/>
                <rect x="7" y="7" width="10" height="10" rx="1" stroke="#409eff" stroke-width="2"/>
                <path d="m7 17 3-3 2 2 2-2 3 3" stroke="#409eff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        `,
        file: `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-7-7z" stroke="#409eff" stroke-width="2" stroke-linejoin="round"/>
                <path d="M13 2v7h7" stroke="#409eff" stroke-width="2" stroke-linejoin="round"/>
            </svg>
        `
    };

    const PANEL_STYLE = `
        :host {
            box-sizing: border-box;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Microsoft YaHei", Arial, sans-serif;
        }
        *, *::before, *::after {
            box-sizing: border-box;
        }
        .aix-embed-trigger {
            display: flex;
            width: 40px;
            height: 40px;
            align-items: center;
            justify-content: center;
            padding: 0;
            border: 0;
            border-radius: 11px;
            outline: none;
            background: rgba(84, 84, 84, 0.5);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
            color: #ffffff;
            cursor: pointer;
            transition: background 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
            user-select: none;
        }
        .aix-embed-trigger:hover,
        .aix-embed-trigger:focus-visible {
            background: rgba(84, 84, 84, 0.82);
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
            transform: translateY(-1px);
        }
        .aix-embed-trigger:active {
            background: rgba(84, 84, 84, 0.92);
            transform: translateY(0);
        }
        .aix-embed-trigger svg {
            display: block;
            width: 25px;
            height: 25px;
            pointer-events: none;
        }
        .aix-embed-panel {
            position: absolute;
            top: 0;
            z-index: 2147483647;
            width: max-content;
            min-width: 244px;
            max-width: min(360px, calc(100vw - 24px));
            max-height: min(500px, calc(100vh - 24px));
            padding: 5px 0;
            overflow-y: auto;
            border: 1px solid rgba(222, 228, 223, 0.9);
            border-radius: 10px;
            background: #ffffff;
            box-shadow: 0 7px 24px rgba(15, 30, 19, 0.22);
            color: #333333;
            font-size: 14px;
            scrollbar-width: thin;
            scrollbar-color: #bfc8c1 #f1f1f1;
        }
        .aix-embed-panel[hidden] {
            display: none;
        }
        .aix-embed-panel[popover] {
            position: fixed;
            inset: auto;
            margin: 0;
            overflow-y: auto;
            color-scheme: light;
        }
        .aix-embed-panel.to-left {
            right: calc(100% + 10px);
        }
        .aix-embed-panel.to-right {
            left: calc(100% + 10px);
        }
        .aix-embed-panel-title {
            padding: 7px 14px 6px;
            border-bottom: 1px solid #eef1ee;
            color: #7a867d;
            font-size: 11px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
        }
        .aix-embed-row {
            display: flex;
            width: 100%;
            min-height: 44px;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 10px 14px;
            border: 0;
            border-left: 3px solid transparent;
            background: #ffffff;
            color: #333333;
            font: inherit;
            font-weight: 500;
            text-align: left;
            cursor: pointer;
            transition: background 0.16s ease, border-color 0.16s ease;
        }
        .aix-embed-row:hover:not(.is-busy),
        .aix-embed-row:focus-visible {
            border-left-color: #409eff;
            outline: none;
            background: #f5f5f5;
        }
        .aix-embed-row.is-busy {
            cursor: wait;
        }
        .aix-embed-row-main {
            display: flex;
            min-width: 0;
            flex: 1 1 auto;
            align-items: center;
            gap: 10px;
        }
        .aix-embed-type-icon,
        .aix-embed-status {
            display: inline-flex;
            flex: 0 0 auto;
            align-items: center;
            justify-content: center;
        }
        .aix-embed-row-label {
            min-width: 0;
            font-size: 14px;
            line-height: 1.4;
            overflow-wrap: anywhere;
            white-space: normal;
        }
        .aix-embed-status {
            margin-left: 4px;
            transition: transform 0.16s ease;
        }
        .aix-embed-row:hover:not(.is-busy) .aix-embed-status {
            transform: scale(1.15);
        }
        .aix-embed-empty {
            padding: 20px 16px;
            color: #999999;
            text-align: center;
        }
        .aix-embed-selector-head {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 6px 10px 6px 6px;
            border-bottom: 1px solid #eef1ee;
        }
        .aix-embed-selector-back {
            padding: 5px 7px;
            border: 0;
            border-radius: 6px;
            background: transparent;
            color: #5f6d62;
            font: inherit;
            font-size: 12px;
            cursor: pointer;
        }
        .aix-embed-selector-back:hover,
        .aix-embed-selector-back:focus-visible {
            outline: none;
            background: #f0f5f1;
            color: #2f6d42;
        }
        .aix-embed-selector-title {
            color: #56645a;
            font-size: 12px;
            font-weight: 600;
        }
        .aix-embed-image-grid {
            display: grid;
            grid-template-columns: repeat(3, 82px);
            gap: 8px;
            padding: 11px 12px;
        }
        .aix-embed-image-option {
            position: relative;
            width: 82px;
            height: 82px;
            padding: 0;
            overflow: hidden;
            border: 2px solid transparent;
            border-radius: 8px;
            background: #edf2ee;
            cursor: pointer;
            transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
        }
        .aix-embed-image-option:hover,
        .aix-embed-image-option:focus-visible {
            outline: none;
            transform: translateY(-1px);
            box-shadow: 0 3px 10px rgba(25, 63, 35, 0.16);
        }
        .aix-embed-image-option.is-selected {
            border-color: #409eff;
            box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.18);
        }
        .aix-embed-image-option img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
            pointer-events: none;
        }
        .aix-embed-image-option.is-broken img {
            display: none;
        }
        .aix-embed-image-option.is-broken::before {
            content: "图片加载失败";
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 8px;
            color: #7d8c81;
            font-size: 11px;
            line-height: 1.3;
            text-align: center;
        }
        .aix-embed-image-index {
            position: absolute;
            left: 5px;
            bottom: 5px;
            min-width: 19px;
            padding: 1px 5px;
            border-radius: 9px;
            background: rgba(24, 33, 26, 0.72);
            color: #ffffff;
            font-size: 10px;
            line-height: 16px;
            text-align: center;
            pointer-events: none;
        }
        .aix-embed-image-check {
            position: absolute;
            top: 5px;
            right: 5px;
            width: 20px;
            height: 20px;
            border: 1px solid rgba(255, 255, 255, 0.9);
            border-radius: 50%;
            background: rgba(28, 39, 31, 0.42);
            box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
            pointer-events: none;
        }
        .aix-embed-image-option.is-selected .aix-embed-image-check {
            border-color: #409eff;
            background: #409eff;
        }
        .aix-embed-image-option.is-selected .aix-embed-image-check::after {
            content: "";
            position: absolute;
            left: 6px;
            top: 3px;
            width: 5px;
            height: 9px;
            border: solid #ffffff;
            border-width: 0 2px 2px 0;
            transform: rotate(45deg);
        }
        .aix-embed-selector-foot {
            position: sticky;
            bottom: -5px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 9px 12px;
            border-top: 1px solid #eef1ee;
            background: rgba(255, 255, 255, 0.97);
        }
        .aix-embed-selector-count {
            color: #758278;
            font-size: 12px;
        }
        .aix-embed-selector-download {
            min-height: 31px;
            padding: 5px 11px;
            border: 0;
            border-radius: 6px;
            background: #409eff;
            color: #ffffff;
            font: inherit;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
        }
        .aix-embed-selector-download:disabled {
            background: #c5d9eb;
            cursor: default;
        }
        .aix-embed-spinner {
            animation: aix-embed-rotate 0.9s linear infinite;
        }
        @keyframes aix-embed-rotate {
            to { transform: rotate(360deg); }
        }
    `;

    const TOAST_STYLE = `
        :host {
            all: initial;
            position: fixed;
            z-index: 2147483647;
            left: 50%;
            top: 22px;
            display: flex;
            max-width: min(460px, calc(100vw - 32px));
            flex-direction: column;
            gap: 8px;
            transform: translateX(-50%);
            pointer-events: none;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Microsoft YaHei", Arial, sans-serif;
        }
        .aix-embed-toast {
            padding: 11px 18px;
            border-radius: 6px;
            background: #409eff;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
            color: #ffffff;
            font-size: 14px;
            line-height: 1.45;
            text-align: center;
            animation: aix-embed-toast-in 0.22s ease-out;
            transition: opacity 0.2s ease, transform 0.2s ease;
        }
        .aix-embed-toast.success { background: #67c23a; }
        .aix-embed-toast.error { background: #f56c6c; }
        .aix-embed-toast.is-leaving {
            opacity: 0;
            transform: translateY(-10px);
        }
        @keyframes aix-embed-toast-in {
            from { opacity: 0; transform: translateY(-12px); }
            to { opacity: 1; transform: translateY(0); }
        }
    `;

    const state =
    {
        platform: "",
        enabled: true,
        started: false,
        registration: null,
        buttons: new Map(),
        activePanel: null,
        activeHost: null,
        outsideListener: null,
        keyListener: null,
        toastHost: null,
        toastShadow: null,
        requestCounter: 0,
        pendingRequests: new Map(),
        cleanups: []
    };

    function normalizeUrls(value)
    {
        const list = Array.isArray(value) ? value : [value];
        const seen = new Set();
        const result = [];
        for (const raw of list)
        {
            const url = String(raw || "").trim().replace(/^\/\//, "https://");
            if (!/^(https?:|blob:|data:)/i.test(url) || seen.has(url))
            {
                continue;
            }
            seen.add(url);
            result.push(url);
        }
        return result;
    }

    function urlExtension(url)
    {
        if (!url)
        {
            return "";
        }
        if (/^data:/i.test(url))
        {
            const match = url.match(/^data:([^;,/]+)\/([^;,]+)/i);
            if (!match)
            {
                return "";
            }
            const sub = match[2].toLowerCase();
            return sub === "jpeg" ? "jpg" : sub === "svg+xml" ? "svg" : sub;
        }
        let clean = String(url).split("#")[0].split("?")[0];
        try
        {
            clean = new URL(clean, location.href).pathname;
        }
        catch (error)
        {
            // 保持原字符串继续匹配
        }
        const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
        const filename = clean.slice(slash + 1);
        const dot = filename.lastIndexOf(".");
        if (dot < 0 || dot === filename.length - 1)
        {
            return "";
        }
        const ext = filename.slice(dot + 1).toLowerCase();
        return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "";
    }

    function sanitizeFilename(value, fallback = "download", maxLength = 90)
    {
        let text = String(value || "")
            .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, "")
            .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, " ")
            .replace(/\s+/g, " ")
            .replace(/[. ]+$/g, "")
            .trim();
        if (!text)
        {
            text = fallback;
        }
        return text.slice(0, maxLength);
    }

    function truncateText(value, maxLength = 24)
    {
        const chars = Array.from(String(value || ""));
        return chars.length <= maxLength ? chars.join("") : `${chars.slice(0, maxLength).join("")}...`;
    }

    function normalizeItem(raw)
    {
        if (!raw || typeof raw !== "object")
        {
            return null;
        }
        const urls = normalizeUrls(raw.urls ?? raw.url);
        if (!urls.length)
        {
            return null;
        }
        const type = ["video", "cover", "music", "audio", "image", "file", "multi"].includes(raw.type)
            ? raw.type
            : "file";
        const fallbackFormat = type === "image" || type === "cover" ? "jpg" : type === "music" || type === "audio" ? "mp3" : "mp4";
        const format = String(raw.format || urlExtension(urls[0]) || fallbackFormat).replace(/^\./, "").toLowerCase();
        return {
            type,
            urls,
            multi: Boolean(raw.multi || raw.downloadType === "multi" || (type === "image" && urls.length > 1)),
            format,
            filename: sanitizeFilename(raw.filename || document.title || state.platform, state.platform || "download", 96),
            customName: raw.customName || "",
            resolution: raw.resolution || "",
            bitrate: raw.bitrate || 0,
            size: Number(raw.size || raw.metadata?.contentLength) || 0,
            hasSound: raw.hasSound !== false,
            headers: Array.isArray(raw.headers) ? raw.headers : undefined
        };
    }

    function videoResolutionHeight(item)
    {
        const text = String(item.resolution || "").trim().toUpperCase().replace(/×/g, "X");
        if (!text)
        {
            return 0;
        }
        const aliases = [[/\b8K\b/, 4320], [/\b4K\b/, 2160], [/\b2K\b/, 1440]];
        for (const [pattern, height] of aliases)
        {
            if (pattern.test(text))
            {
                return height;
            }
        }
        const dimensions = text.match(/(\d{3,4})\s*[X*]\s*(\d{3,4})/);
        if (dimensions)
        {
            return Math.min(Number(dimensions[1]), Number(dimensions[2]));
        }
        const progressive = text.match(/(\d{3,4})\s*P\b/);
        if (progressive)
        {
            return Number(progressive[1]);
        }
        const numeric = text.match(/\d{3,4}/);
        return numeric ? Number(numeric[0]) : 0;
    }

    function normalizeItems(rawItems)
    {
        const list = Array.isArray(rawItems) ? rawItems : [];
        const seen = new Set();
        const result = [];
        for (const raw of list)
        {
            const item = normalizeItem(raw);
            if (!item)
            {
                continue;
            }
            const key = `${item.type}|${item.displayName || ""}|${item.urls.join("|")}`;
            if (!seen.has(key))
            {
                seen.add(key);
                result.push(item);
            }
        }
        const order = { video: 0, audio: 1, music: 1, cover: 2, image: 3, multi: 4, file: 5 };
        result.sort((a, b) =>
        {
            const typeOrder = (order[a.type] ?? 9) - (order[b.type] ?? 9);
            if (typeOrder !== 0)
            {
                return typeOrder;
            }
            if (a.type === "video")
            {
                const resolutionOrder = videoResolutionHeight(b) - videoResolutionHeight(a);
                if (resolutionOrder !== 0)
                {
                    return resolutionOrder;
                }
                const sizeOrder = (Number(b.size) || 0) - (Number(a.size) || 0);
                if (sizeOrder !== 0)
                {
                    return sizeOrder;
                }
                return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
            }
            if (a.type === "audio" || a.type === "music")
            {
                return (Number(b.size) || 0) - (Number(a.size) || 0);
            }
            return 0;
        });
        return result;
    }

    function formatBytes(bytes)
    {
        const value = Number(bytes);
        if (!Number.isFinite(value) || value <= 0)
        {
            return "";
        }
        if (value < 1024)
        {
            return `${Math.round(value)}B`;
        }
        const units = ["KB", "MB", "GB"];
        let size = value / 1024;
        let index = 0;
        while (size >= 1024 && index < units.length - 1)
        {
            size /= 1024;
            index += 1;
        }
        return `${size.toFixed(size >= 100 ? 0 : 1)}${units[index]}`;
    }

    function itemLabel(item)
    {
        if (item.customName)
        {
            return item.customName;
        }
        if (item.type === "video")
        {
            const details = [item.resolution, formatBytes(item.size)].filter(Boolean);
            return `${item.format}${details.length ? ` (${details.join(" · ")})` : ""}`;
        }
        if (item.type === "music" || item.type === "audio")
        {
            return `音频 (${item.format})`;
        }
        if (item.type === "cover")
        {
            return `封面图 (${item.format})`;
        }
        if (item.type === "image" || item.type === "multi")
        {
            return `图片 (${item.urls.length})`;
        }
        return item.format.toUpperCase();
    }

    function isImageCollection(item)
    {
        return Boolean(item && (item.type === "image" || item.type === "multi") && item.urls.length > 1);
    }

    function imageUrlKeys(value)
    {
        const raw = String(value || "").trim().replace(/^\/\//, "https://");
        if (!raw)
        {
            return null;
        }
        if (/^data:/i.test(raw))
        {
            return {
                full: raw,
                pathname: ""
            };
        }
        try
        {
            const parsed = new URL(raw, location.href);
            return {
                full: `${parsed.origin}${parsed.pathname}`,
                pathname: parsed.pathname
            };
        }
        catch (error)
        {
            return {
                full: raw.split(/[?#]/)[0],
                pathname: ""
            };
        }
    }

    function getVisibleArea(element)
    {
        if (!(element instanceof Element))
        {
            return 0;
        }
        const rect = element.getBoundingClientRect();
        const width = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
        const height = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
        if (width <= 0 || height <= 0)
        {
            return 0;
        }
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0)
        {
            return 0;
        }
        if (typeof element.checkVisibility === "function" &&
            !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
        {
            return 0;
        }
        return width * height;
    }

    function extractBackgroundUrls(value)
    {
        const result = [];
        const pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
        let match;
        while ((match = pattern.exec(String(value || ""))))
        {
            const url = (match[1] || match[2] || match[3] || "").trim();
            if (url)
            {
                result.push(url);
            }
        }
        return result;
    }

    /**
     * 在页面中查找当前可见图片位于图片集合中的序号
     *
     * @param {string[]} urls 图片地址集合
     * @param {Document|Element} scope 搜索范围
     * @returns {number} 从 0 开始的序号, 未识别时返回 -1
     */
    function findCurrentImageIndex(urls, scope = document)
    {
        const normalized = normalizeUrls(urls);
        if (!normalized.length || !scope?.querySelectorAll)
        {
            return -1;
        }
        const exactMatches = new Map();
        const pathnameMatches = new Map();
        normalized.forEach((url, index) =>
        {
            const keys = imageUrlKeys(url);
            if (!keys)
            {
                return;
            }
            if (!exactMatches.has(keys.full))
            {
                exactMatches.set(keys.full, index);
            }
            if (keys.pathname)
            {
                pathnameMatches.set(keys.pathname, pathnameMatches.has(keys.pathname) ? -1 : index);
            }
        });
        const matchIndex = (url) =>
        {
            const keys = imageUrlKeys(url);
            if (!keys)
            {
                return -1;
            }
            if (exactMatches.has(keys.full))
            {
                return exactMatches.get(keys.full);
            }
            return keys.pathname ? pathnameMatches.get(keys.pathname) ?? -1 : -1;
        };
        let bestIndex = -1;
        let bestArea = 0;
        const consider = (url, element) =>
        {
            const index = matchIndex(url);
            const area = getVisibleArea(element);
            if (index >= 0 && area > bestArea)
            {
                bestIndex = index;
                bestArea = area;
            }
        };
        for (const image of scopedQueryAll(scope, "img"))
        {
            consider(image.currentSrc || image.src, image);
        }
        const backgroundElements = Array.from(scopedQueryAll(scope,
            '[style*="background"], .hiddenImgbackgroundPlugin')).slice(0, 500);
        for (const element of backgroundElements)
        {
            const value = element.style?.backgroundImage || getComputedStyle(element).backgroundImage;
            for (const url of extractBackgroundUrls(value))
            {
                consider(url, element);
            }
        }
        if (bestIndex >= 0)
        {
            return bestIndex;
        }
        const markers = Array.from(scopedQueryAll(scope,
            '[aria-current="true"], [aria-selected="true"], [data-state="active"], .active, .is-active, .selected, .swiper-pagination-bullet-active'))
            .slice(0, 100);
        for (const marker of markers)
        {
            const descriptor = [
                typeof marker.className === "string" ? marker.className : "",
                typeof marker.parentElement?.className === "string" ? marker.parentElement.className : "",
                marker.getAttribute("role") || ""
            ].join(" ");
            const siblings = marker.parentElement ? Array.from(marker.parentElement.children) : [];
            if (siblings.length === normalized.length &&
                /(bullet|dot|indicator|pagination|slide|swiper|carousel|image)/i.test(descriptor))
            {
                return siblings.indexOf(marker);
            }
        }
        return -1;
    }

    function scopedQueryAll(scope, selector)
    {
        const elements = Array.from(scope.querySelectorAll(selector));
        if (scope instanceof Element && scope.matches(selector))
        {
            elements.unshift(scope);
        }
        return elements;
    }

    function createImageDownloadItem(item, urls, suffix)
    {
        const normalized = normalizeUrls(urls);
        const base = String(item.filename || document.title || state.platform || "images")
            .replace(/_(?:Images|Image(?:_\d+)?|Selected(?:_\d+)?)$/i, "");
        return {
            ...item,
            type: "image",
            urls: normalized,
            multi: normalized.length > 1,
            format: urlExtension(normalized[0]) || item.format || "jpg",
            filename: `${base}_${suffix}`,
            customName: ""
        };
    }

    async function resolveCurrentImageIndex(control, item)
    {
        let index = -1;
        try
        {
            if (typeof control.getCurrentImageIndex === "function")
            {
                index = await control.getCurrentImageIndex(item);
            }
        }
        catch (error)
        {
            index = -1;
        }
        if (!Number.isInteger(index) || index < 0 || index >= item.urls.length)
        {
            index = findCurrentImageIndex(item.urls);
        }
        return index;
    }

    function showToast(text, type = "info", duration = 3000)
    {
        if (!state.toastHost)
        {
            state.toastHost = document.createElement("div");
            state.toastHost.id = "aix-clone-embedded-toasts";
            state.toastShadow = state.toastHost.attachShadow({ mode: "open" });
            state.toastShadow.innerHTML = `<style>${TOAST_STYLE}</style><div class="aix-embed-toast-stack"></div>`;
            (document.documentElement || document.body).appendChild(state.toastHost);
        }
        const stack = state.toastShadow.querySelector(".aix-embed-toast-stack");
        const toast = document.createElement("div");
        toast.className = `aix-embed-toast ${type}`;
        toast.textContent = text;
        stack.appendChild(toast);
        setTimeout(() =>
        {
            toast.classList.add("is-leaving");
            setTimeout(() => toast.remove(), 220);
        }, duration);
    }

    function closePanel()
    {
        if (state.activePanel)
        {
            try
            {
                if (state.activePanel.matches(":popover-open"))
                {
                    state.activePanel.hidePopover();
                }
            }
            catch (error)
            {
                // 不支持 Popover API 时按普通绝对定位面板关闭
            }
            state.activePanel.hidden = true;
            state.activePanel.innerHTML = "";
        }
        if (state.outsideListener)
        {
            document.removeEventListener("click", state.outsideListener, true);
            state.outsideListener = null;
        }
        if (state.keyListener)
        {
            document.removeEventListener("keydown", state.keyListener, true);
            state.keyListener = null;
        }
        state.activePanel = null;
        state.activeHost = null;
    }

    function requestDownload(item)
    {
        return new Promise((resolve, reject) =>
        {
            const requestId = `aix-${state.platform}-${Date.now().toString(36)}-${++state.requestCounter}`;
            const timer = setTimeout(() =>
            {
                state.pendingRequests.delete(requestId);
                reject(new Error("下载请求超时"));
            }, 25000);
            state.pendingRequests.set(requestId, {
                resolve,
                reject,
                timer
            });
            window.postMessage({
                source: "aix-clone-embedded",
                type: DOWNLOAD_REQUEST_TYPE,
                requestId,
                platform: state.platform,
                pageUrl: location.href,
                pageTitle: document.title,
                item
            }, "*");
        });
    }

    function createPanelRow(labelText, iconMarkup, statusMarkup)
    {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "aix-embed-row";
        row.setAttribute("role", "menuitem");

        const main = document.createElement("span");
        main.className = "aix-embed-row-main";
        const typeIcon = document.createElement("span");
        typeIcon.className = "aix-embed-type-icon";
        typeIcon.innerHTML = iconMarkup;
        const label = document.createElement("span");
        label.className = "aix-embed-row-label";
        label.textContent = labelText;
        main.append(typeIcon, label);

        const status = document.createElement("span");
        status.className = "aix-embed-status";
        status.innerHTML = statusMarkup;
        row.append(main, status);
        return { row, status };
    }

    async function runRowDownload(row, status, itemOrResolver)
    {
        if (row.classList.contains("is-busy"))
        {
            return;
        }
        row.classList.add("is-busy");
        status.innerHTML = STATUS_ICONS.loading;
        let success = false;
        try
        {
            const item = typeof itemOrResolver === "function" ? await itemOrResolver() : itemOrResolver;
            if (!item)
            {
                throw new Error("未找到可下载的图片");
            }
            const response = await requestDownload(item);
            success = Boolean(response?.ok);
            if (!success)
            {
                throw new Error(response?.error || "下载失败");
            }
            status.innerHTML = STATUS_ICONS.success;
            showToast("已添加到下载", "success", 1800);
        }
        catch (error)
        {
            status.innerHTML = STATUS_ICONS.error;
            showToast(error.message || "下载失败", "error", 3200);
        }
        finally
        {
            setTimeout(() =>
            {
                if (status.isConnected)
                {
                    row.classList.remove("is-busy");
                    status.innerHTML = success ? STATUS_ICONS.download : STATUS_ICONS.error;
                    if (!success)
                    {
                        setTimeout(() =>
                        {
                            if (status.isConnected && !row.classList.contains("is-busy"))
                            {
                                status.innerHTML = STATUS_ICONS.download;
                            }
                        }, 1800);
                    }
                }
            }, 1600);
        }
    }

    function populateImageSelector(control, panel, host, item)
    {
        panel.innerHTML = "";
        panel.classList.add("is-image-selector");
        const selected = new Set();

        const head = document.createElement("div");
        head.className = "aix-embed-selector-head";
        const back = document.createElement("button");
        back.type = "button";
        back.className = "aix-embed-selector-back";
        back.textContent = "‹ 返回";
        const title = document.createElement("span");
        title.className = "aix-embed-selector-title";
        title.textContent = `选择图片 (${item.urls.length})`;
        head.append(back, title);

        const grid = document.createElement("div");
        grid.className = "aix-embed-image-grid";
        const options = [];
        item.urls.forEach((url, index) =>
        {
            const option = document.createElement("button");
            option.type = "button";
            option.className = "aix-embed-image-option";
            option.setAttribute("aria-pressed", "false");
            option.setAttribute("aria-label", `选择第 ${index + 1} 张图片`);
            const image = document.createElement("img");
            image.src = url;
            image.alt = "";
            image.loading = "lazy";
            image.draggable = false;
            image.addEventListener("error", () => option.classList.add("is-broken"));
            const number = document.createElement("span");
            number.className = "aix-embed-image-index";
            number.textContent = String(index + 1);
            const check = document.createElement("span");
            check.className = "aix-embed-image-check";
            option.append(image, number, check);
            option.addEventListener("click", (event) =>
            {
                event.preventDefault();
                event.stopPropagation();
                if (selected.has(index))
                {
                    selected.delete(index);
                    option.classList.remove("is-selected");
                    option.setAttribute("aria-pressed", "false");
                }
                else
                {
                    selected.add(index);
                    option.classList.add("is-selected");
                    option.setAttribute("aria-pressed", "true");
                }
                updateControls();
            });
            options.push(option);
            grid.appendChild(option);
        });

        const foot = document.createElement("div");
        foot.className = "aix-embed-selector-foot";
        const toggleAll = document.createElement("button");
        toggleAll.type = "button";
        toggleAll.className = "aix-embed-selector-back";
        const count = document.createElement("span");
        count.className = "aix-embed-selector-count";
        const download = document.createElement("button");
        download.type = "button";
        download.className = "aix-embed-selector-download";
        download.textContent = "下载所选";
        foot.append(toggleAll, count, download);
        let busy = false;
        const updateControls = () =>
        {
            const allSelected = selected.size === item.urls.length;
            toggleAll.textContent = allSelected ? "取消全选" : "全选";
            count.textContent = `已选 ${selected.size}/${item.urls.length}`;
            download.disabled = busy || selected.size === 0;
            download.textContent = busy ? "正在添加…" : "下载所选";
        };
        back.addEventListener("click", (event) =>
        {
            event.preventDefault();
            event.stopPropagation();
            populatePanel(control, panel, host);
            positionPanel(host, panel);
        });
        toggleAll.addEventListener("click", (event) =>
        {
            event.preventDefault();
            event.stopPropagation();
            const selectAll = selected.size !== item.urls.length;
            selected.clear();
            options.forEach((option, index) =>
            {
                option.classList.toggle("is-selected", selectAll);
                option.setAttribute("aria-pressed", String(selectAll));
                if (selectAll)
                {
                    selected.add(index);
                }
            });
            updateControls();
        });
        download.addEventListener("click", async (event) =>
        {
            event.preventDefault();
            event.stopPropagation();
            if (busy || !selected.size)
            {
                return;
            }
            busy = true;
            updateControls();
            const urls = Array.from(selected).sort((a, b) => a - b).map((index) => item.urls[index]);
            try
            {
                const response = await requestDownload(createImageDownloadItem(item, urls, "Selected"));
                if (!response?.ok)
                {
                    throw new Error(response?.error || "下载失败");
                }
                showToast(`已添加 ${urls.length} 张图片`, "success", 1800);
            }
            catch (error)
            {
                showToast(error.message || "下载失败", "error", 3200);
            }
            finally
            {
                busy = false;
                updateControls();
            }
        });
        panel.append(head, grid, foot);
        updateControls();
    }

    function populatePanel(control, panel, host)
    {
        panel.innerHTML = "";
        panel.classList.remove("is-image-selector");
        const title = document.createElement("div");
        title.className = "aix-embed-panel-title";
        title.textContent = "下载选项";
        panel.appendChild(title);

        let rawItems;
        try
        {
            rawItems = typeof control.getItems === "function" ? control.getItems() : control.items;
        }
        catch (error)
        {
            rawItems = [];
        }
        const items = normalizeItems(rawItems);
        if (!items.length)
        {
            const empty = document.createElement("div");
            empty.className = "aix-embed-empty";
            empty.textContent = "暂无可下载内容";
            panel.appendChild(empty);
            return;
        }

        for (const item of items)
        {
            const downloadRow = createPanelRow(
                itemLabel(item),
                TYPE_ICONS[item.type] || TYPE_ICONS.file,
                STATUS_ICONS.download
            );
            downloadRow.row.addEventListener("click", (event) =>
            {
                event.preventDefault();
                event.stopPropagation();
                runRowDownload(downloadRow.row, downloadRow.status, item);
            });
            panel.appendChild(downloadRow.row);

            if (!isImageCollection(item))
            {
                continue;
            }
            const selectRow = createPanelRow("选择图片", TYPE_ICONS.image, STATUS_ICONS.choose);
            selectRow.row.dataset.action = "select-images";
            selectRow.row.addEventListener("click", (event) =>
            {
                event.preventDefault();
                event.stopPropagation();
                populateImageSelector(control, panel, host, item);
                positionPanel(host, panel);
            });
            panel.appendChild(selectRow.row);

            const currentRow = createPanelRow("当前图片", TYPE_ICONS.image, STATUS_ICONS.download);
            currentRow.row.dataset.action = "current-image";
            currentRow.row.addEventListener("click", (event) =>
            {
                event.preventDefault();
                event.stopPropagation();
                runRowDownload(currentRow.row, currentRow.status, async () =>
                {
                    const index = await resolveCurrentImageIndex(control, item);
                    if (index < 0)
                    {
                        throw new Error("未识别到当前图片, 请使用“选择图片”");
                    }
                    return createImageDownloadItem(item, [item.urls[index]], `Image_${index + 1}`);
                });
            });
            panel.appendChild(currentRow.row);
        }
    }

    function positionPanel(host, panel)
    {
        const hostRect = host.getBoundingClientRect();
        if (!panel.matches(":popover-open"))
        {
            panel.classList.remove("to-left", "to-right");
            panel.classList.add(hostRect.left < 280 ? "to-right" : "to-left");
            return;
        }
        const panelRect = panel.getBoundingClientRect();
        let left = hostRect.left - panelRect.width - 10;
        if (left < 8)
        {
            left = hostRect.right + 10;
        }
        left = Math.min(Math.max(8, left), Math.max(8, innerWidth - panelRect.width - 8));
        let top = hostRect.top;
        if (top + panelRect.height > innerHeight - 8)
        {
            top = innerHeight - panelRect.height - 8;
        }
        top = Math.max(8, top);
        panel.style.left = `${Math.round(left)}px`;
        panel.style.top = `${Math.round(top)}px`;
        panel.style.right = "auto";
        panel.style.bottom = "auto";
    }

    function togglePanel(control, host, trigger, panel)
    {
        if (state.activePanel === panel)
        {
            closePanel();
            return;
        }
        closePanel();
        let openedAsPopover = false;
        if (typeof panel.showPopover === "function")
        {
            try
            {
                panel.setAttribute("popover", "manual");
                panel.hidden = false;
                panel.showPopover();
                openedAsPopover = panel.matches(":popover-open");
            }
            catch (error)
            {
                openedAsPopover = false;
            }
        }
        panel.hidden = false;
        populatePanel(control, panel, host);
        positionPanel(host, panel);
        if (!openedAsPopover)
        {
            panel.classList.remove("to-left", "to-right");
            panel.classList.add(host.getBoundingClientRect().left < 280 ? "to-right" : "to-left");
        }
        state.activePanel = panel;
        state.activeHost = host;
        state.outsideListener = (event) =>
        {
            if (!event.composedPath().includes(host))
            {
                closePanel();
            }
        };
        state.keyListener = (event) =>
        {
            if (event.key === "Escape")
            {
                closePanel();
                trigger.focus();
            }
        };
        setTimeout(() =>
        {
            if (state.activePanel === panel)
            {
                document.addEventListener("click", state.outsideListener, true);
                document.addEventListener("keydown", state.keyListener, true);
            }
        }, 0);
    }

    function removeButton(id)
    {
        const normalizedId = String(id).replace(/[^a-zA-Z0-9_-]/g, "_");
        const control = state.buttons.get(normalizedId);
        if (!control)
        {
            return;
        }
        if (state.activeHost === control.host)
        {
            closePanel();
        }
        control.cleanup?.();
        control.host.remove();
        state.buttons.delete(normalizedId);
    }

    function pruneDetachedButtons()
    {
        for (const [id, control] of Array.from(state.buttons.entries()))
        {
            if (control.host?.isConnected)
            {
                continue;
            }
            if (state.activeHost === control.host)
            {
                closePanel();
            }
            control.cleanup?.();
            control.host?.remove();
            state.buttons.delete(id);
        }
    }

    function clearButtons()
    {
        closePanel();
        for (const control of state.buttons.values())
        {
            control.cleanup?.();
            control.host.remove();
        }
        state.buttons.clear();
        document.querySelectorAll("[data-aix-clone-embed]").forEach((element) => element.remove());
    }

    function mountButton(options)
    {
        if (!state.enabled || !options?.container || !options.id)
        {
            return null;
        }
        const id = String(options.id).replace(/[^a-zA-Z0-9_-]/g, "_");
        pruneDetachedButtons();
        const existing = state.buttons.get(id);
        if (existing?.host.isConnected)
        {
            existing.getItems = typeof options.getItems === "function" ? options.getItems : () => options.items || [];
            existing.getCurrentImageIndex = typeof options.getCurrentImageIndex === "function"
                ? options.getCurrentImageIndex
                : null;
            existing.items = options.items || [];
            return existing.host;
        }
        if (existing)
        {
            state.buttons.delete(id);
        }
        const stale = Array.from(options.container.children).find((child) => child.dataset?.aixCloneEmbed === id);
        if (stale)
        {
            stale.remove();
        }

        const host = document.createElement("div");
        host.className = "aix-clone-embed-host";
        host.dataset.aixCloneEmbed = id;
        host.dataset.aixClonePlatform = state.platform;
        host.dataset.aixCloneType = options.type || "default";
        host.style.cssText = "display:block;width:40px;height:40px;position:absolute;z-index:1000;pointer-events:auto;";
        Object.assign(host.style, options.style || {});
        if (!host.style.top && !host.style.bottom && host.style.position !== "relative" && host.style.position !== "static")
        {
            host.style.top = "10px";
        }
        if (!host.style.left && !host.style.right && host.style.position !== "relative" && host.style.position !== "static")
        {
            host.style.right = "10px";
        }

        const shadow = host.attachShadow({ mode: "open" });
        shadow.innerHTML = `<style>${PANEL_STYLE}</style><button type="button" class="aix-embed-trigger" aria-label="使用 Xieg-Downloader 下载" title="Xieg-Downloader">${DOWNLOAD_ICON}</button><div class="aix-embed-panel" role="menu" hidden></div>`;
        const trigger = shadow.querySelector(".aix-embed-trigger");
        const panel = shadow.querySelector(".aix-embed-panel");
        const control =
        {
            id,
            host,
            container: options.container,
            items: options.items || [],
            getItems: typeof options.getItems === "function" ? options.getItems : () => options.items || [],
            getCurrentImageIndex: typeof options.getCurrentImageIndex === "function" ? options.getCurrentImageIndex : null,
            type: options.type || "default",
            cleanup: () =>
            {
            }
        };

        for (const eventName of ["pointerdown", "mousedown", "mouseup", "click", "keydown"])
        {
            host.addEventListener(eventName, (event) => event.stopPropagation());
        }
        trigger.addEventListener("click", (event) =>
        {
            event.preventDefault();
            event.stopPropagation();
            togglePanel(control, host, trigger, panel);
        });
        host.addEventListener("mouseenter", () =>
        {
            if (state.activeHost && state.activeHost !== host)
            {
                closePanel();
            }
        });

        options.container.appendChild(host);
        state.buttons.set(id, control);

        if (options.hover)
        {
            host.style.display = "none";
            const showOnHover = () =>
            {
                host.style.display = "block";
            };
            const hideOnLeave = () =>
            {
                if (state.activeHost !== host)
                {
                    host.style.display = "none";
                }
            };
            options.container.addEventListener("mouseenter", showOnHover);
            options.container.addEventListener("mouseleave", hideOnLeave);
            control.cleanup = () =>
            {
                options.container.removeEventListener("mouseenter", showOnHover);
                options.container.removeEventListener("mouseleave", hideOnLeave);
            };
        }
        return host;
    }

    function findReactEntries(element)
    {
        if (!element)
        {
            return [];
        }
        const entries = [];
        for (const key of Object.keys(element))
        {
            if (key.startsWith("__reactProps$") || key.startsWith("__reactFiber$"))
            {
                entries.push({
                    key,
                    value: element[key]
                });
            }
        }
        return entries;
    }

    function walkObject(root, visitor, options = {})
    {
        if (!root || typeof root !== "object")
        {
            return null;
        }
        const maxNodes = options.maxNodes || 4000;
        const maxDepth = options.maxDepth || 10;
        const skipKeys = options.skipKeys || new Set(["return", "stateNode", "ownerDocument", "defaultView", "window", "document", "parentNode", "parentElement"]);
        const seen = new WeakSet();
        const stack = [{ value: root, depth: 0 }];
        let visited = 0;
        while (stack.length && visited < maxNodes)
        {
            const current = stack.pop();
            const value = current.value;
            if (!value || typeof value !== "object" || seen.has(value))
            {
                continue;
            }
            if (typeof Node !== "undefined" && value instanceof Node)
            {
                continue;
            }
            seen.add(value);
            visited += 1;
            try
            {
                const found = visitor(value);
                if (found)
                {
                    return found;
                }
            }
            catch (error)
            {
                // 页面对象可能包含会抛错的 getter，跳过当前节点
            }
            if (current.depth >= maxDepth)
            {
                continue;
            }
            let keys;
            try
            {
                keys = Object.keys(value);
            }
            catch (error)
            {
                continue;
            }
            for (let index = keys.length - 1; index >= 0; index -= 1)
            {
                const key = keys[index];
                if (skipKeys.has(key))
                {
                    continue;
                }
                try
                {
                    const child = value[key];
                    if (child && typeof child === "object")
                    {
                        stack.push({ value: child, depth: current.depth + 1 });
                    }
                }
                catch (error)
                {
                    // 忽略不可读取属性
                }
            }
        }
        return null;
    }

    function collectMatchingObjects(root, predicate, options = {})
    {
        const results = [];
        const seen = new WeakSet();
        const stack = [{ value: root, depth: 0 }];
        const maxNodes = options.maxNodes || 5000;
        const maxDepth = options.maxDepth || 8;
        let visited = 0;
        while (stack.length && visited < maxNodes)
        {
            const current = stack.pop();
            const value = current.value;
            if (!value || typeof value !== "object" || seen.has(value))
            {
                continue;
            }
            if (typeof Node !== "undefined" && value instanceof Node)
            {
                continue;
            }
            seen.add(value);
            visited += 1;
            try
            {
                if (predicate(value))
                {
                    results.push(value);
                }
            }
            catch (error)
            {
                // 忽略页面对象上的异常 getter
            }
            if (current.depth >= maxDepth)
            {
                continue;
            }
            let keys;
            try
            {
                keys = Object.keys(value);
            }
            catch (error)
            {
                continue;
            }
            for (const key of keys)
            {
                if (key === "return" || key === "stateNode" || key === "__reactFiber$" || key === "__reactProps$")
                {
                    continue;
                }
                try
                {
                    const child = value[key];
                    if (child && typeof child === "object")
                    {
                        stack.push({ value: child, depth: current.depth + 1 });
                    }
                }
                catch (error)
                {
                    // 忽略不可读取属性
                }
            }
        }
        return results;
    }

    function debounce(callback, delay = 180)
    {
        let timer = null;
        return (...args) =>
        {
            clearTimeout(timer);
            timer = setTimeout(() => callback(...args), delay);
        };
    }

    function observeJson(options)
    {
        const shouldObserve = options?.shouldObserve || (() => false);
        const onJson = options?.onJson || (() => {});
        const cleanups = [];
        const originalFetch = window.fetch;
        if (typeof originalFetch === "function")
        {
            const wrappedFetch = function(...args)
            {
                const responsePromise = originalFetch.apply(this, args);
                try
                {
                    const input = args[0];
                    const url = typeof input === "string" ? input : input?.url || String(input || "");
                    if (shouldObserve(url))
                    {
                        responsePromise.then((response) =>
                        {
                            try
                            {
                                const finalUrl = response.url || url;
                                if (shouldObserve(finalUrl))
                                {
                                    response.clone().json().then(onJson).catch(() => {});
                                }
                            }
                            catch (error)
                            {
                                // 忽略不可克隆或不支持 JSON 的响应
                            }
                        }).catch(() => {});
                    }
                }
                catch (error)
                {
                    // 观察逻辑不能影响页面原请求
                }
                return responsePromise;
            };
            try
            {
                window.fetch = wrappedFetch;
                cleanups.push(() =>
                {
                    if (window.fetch === wrappedFetch)
                    {
                        window.fetch = originalFetch;
                    }
                });
            }
            catch (error)
            {
                // 页面可能锁定 fetch
            }
        }

        const xhr = XMLHttpRequest.prototype;
        const originalOpen = xhr.open;
        const originalSend = xhr.send;
        const wrappedOpen = function(method, url, ...rest)
        {
            this.__aixCloneRequestUrl = String(url || "");
            return originalOpen.call(this, method, url, ...rest);
        };
        const wrappedSend = function(...args)
        {
            try
            {
                const url = this.__aixCloneRequestUrl || "";
                if (shouldObserve(url))
                {
                    this.addEventListener("load", () =>
                    {
                        try
                        {
                            if (this.status < 200 || this.status >= 300)
                            {
                                return;
                            }
                            const responseUrl = this.responseURL || url;
                            if (!shouldObserve(responseUrl))
                            {
                                return;
                            }
                            if (this.responseType === "json" && this.response)
                            {
                                onJson(this.response);
                            }
                            else if (!this.responseType || this.responseType === "text")
                            {
                                const text = this.responseText;
                                if (text && text.length < 8 * 1024 * 1024)
                                {
                                    onJson(JSON.parse(text));
                                }
                            }
                        }
                        catch (error)
                        {
                            // 非 JSON 响应直接忽略
                        }
                    });
                }
            }
            catch (error)
            {
                // 观察逻辑不能影响页面原请求
            }
            return originalSend.apply(this, args);
        };
        try
        {
            xhr.open = wrappedOpen;
            xhr.send = wrappedSend;
            cleanups.push(() =>
            {
                if (xhr.open === wrappedOpen)
                {
                    xhr.open = originalOpen;
                }
                if (xhr.send === wrappedSend)
                {
                    xhr.send = originalSend;
                }
            });
        }
        catch (error)
        {
            // 页面可能锁定 XMLHttpRequest
        }
        return () =>
        {
            for (const cleanup of cleanups.reverse())
            {
                try
                {
                    cleanup();
                }
                catch (error)
                {
                    // 清理失败不影响页面
                }
            }
        };
    }

    const api =
    {
        mountButton,
        removeButton,
        pruneDetachedButtons,
        clearButtons,
        getButtonIds: () => Array.from(state.buttons.keys()),
        getButtonCount: () => state.buttons.size,
        showToast,
        closePanel,
        findReactEntries,
        walkObject,
        collectMatchingObjects,
        debounce,
        observeJson,
        sanitizeFilename,
        truncateText,
        urlExtension,
        normalizeItems,
        findCurrentImageIndex,
        requestDownload
    };

    function stopPlatform()
    {
        if (!state.started)
        {
            return;
        }
        try
        {
            state.registration?.stop?.(api);
        }
        catch (error)
        {
            // 停止失败时仍清理按钮
        }
        while (state.cleanups.length)
        {
            try
            {
                state.cleanups.pop()();
            }
            catch (error)
            {
                // 忽略单项清理错误
            }
        }
        clearButtons();
        state.started = false;
    }

    function startPlatform()
    {
        if (!state.enabled || state.started || !state.registration)
        {
            return;
        }
        state.started = true;
        try
        {
            state.registration.start(api, (cleanup) =>
            {
                if (typeof cleanup === "function")
                {
                    state.cleanups.push(cleanup);
                }
            });
        }
        catch (error)
        {
            state.started = false;
            console.warn("[AIX Clone] 页面下载按钮启动失败", error);
        }
    }

    window.addEventListener("message", (event) =>
    {
        if (event.source !== window || !event.data || typeof event.data !== "object")
        {
            return;
        }
        if (event.data.source === "aix-clone-extension" && event.data.type === "EMBEDDED_CONFIG" &&
            event.data.platform === state.platform)
        {
            state.enabled = Boolean(event.data.enabled);
            if (state.enabled)
            {
                startPlatform();
            }
            else
            {
                stopPlatform();
            }
            return;
        }
        if (event.data.source === "aix-clone-extension" && event.data.type === "EMBEDDED_DOWNLOAD_RESULT")
        {
            const pending = state.pendingRequests.get(event.data.requestId);
            if (!pending)
            {
                return;
            }
            clearTimeout(pending.timer);
            state.pendingRequests.delete(event.data.requestId);
            pending.resolve(event.data.response || { ok: false, error: "后台没有响应" });
        }
    });

    function register(registration)
    {
        if (!registration?.platform || typeof registration.start !== "function")
        {
            return;
        }
        state.platform = registration.platform;
        state.registration = registration;
        startPlatform();
    }

    globalThis.AixCloneEmbedded =
    {
        register,
        api
    };
})();
