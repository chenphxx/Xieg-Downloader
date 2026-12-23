/**
 * @file 页面资源扫描、拖拽下载与快捷键内容脚本
 */

(() =>
{
    "use strict";

    if (globalThis.__AIX_CLONE_CONTENT_LOADED__)
    {
        return;
    }
    globalThis.__AIX_CLONE_CONTENT_LOADED__ = true;

    const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "ico", "tif", "tiff", "avif"];
    const VIDEO_EXTENSIONS = ["mp4", "m4v", "webm", "ogv", "mov", "mkv", "avi", "flv", "wmv", "mpg", "mpeg", "3gp", "ts", "m3u8", "mpd"];
    const AUDIO_EXTENSIONS = ["mp3", "wav", "ogg", "oga", "opus", "aac", "m4a", "flac", "wma", "aiff", "amr"];
    const FILE_EXTENSIONS = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "xml", "rtf", "md", "zip", "rar", "7z", "gz", "tar", "iso", "epub", "mobi", "apk", "exe", "msi", "dmg", "deb", "torrent"];
    const DEFAULT_TEMPLATE = "DM_{DATE}_{NO001}.{EXT}";

    const DEFAULT_SETTINGS =
    {
        enableBoxSelect: true,
        enabledDragDownload: true,
        useImgHotKey: true,
        imgHotKey: "KeyZ",
        imgHotKeyAlt: true,
        imgHotKeyCtrl: false,
        imgHotKeyShift: false,
        enableRename: true,
        downloadButtonEnabled:
        {
            douyin: true,
            tiktok: true,
            twitter: true
        }
    };

    let settings = { ...DEFAULT_SETTINGS };
    let dropPanel = null;
    let draggedResource = null;
    let armedVideo = null;
    let armedDragSurface = null;
    let armedDragSurfaceWasDraggable = false;
    let hidePanelTimer = null;
    let boxSelectCleanup = null;

    /**
     * 从本地存储加载内容脚本所需配置
     *
     * @returns {Promise<void>}
     */
    async function loadSettings()
    {
        try
        {
            const stored = await chrome.storage.local.get("config");
            const storedConfig = stored.config || {};
            settings = {
                ...DEFAULT_SETTINGS,
                ...storedConfig,
                downloadButtonEnabled:
                {
                    ...DEFAULT_SETTINGS.downloadButtonEnabled,
                    ...(storedConfig.downloadButtonEnabled || {})
                }
            };
        }
        catch (error)
        {
            settings = { ...DEFAULT_SETTINGS };
        }
        syncDropPanel();
        postEmbeddedConfig();
    }

    /**
     * 识别当前页面可用的内嵌下载按钮平台
     *
     * @returns {"douyin"|"tiktok"|"twitter"|""} 平台标识
     */
    function getEmbeddedPlatform()
    {
        const hostname = location.hostname.toLowerCase();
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
        return "";
    }

    /**
     * 向页面主世界脚本同步当前平台按钮开关
     *
     * @returns {void}
     */
    function postEmbeddedConfig()
    {
        const platform = getEmbeddedPlatform();
        if (!platform)
        {
            return;
        }
        const enabledMap = settings.downloadButtonEnabled || {};
        window.postMessage({
            source: "aix-clone-extension",
            type: "EMBEDDED_CONFIG",
            platform,
            enabled: enabledMap[platform] !== false
        }, "*");
    }

    /**
     * 判断当前内容脚本是否仍属于有效的扩展上下文
     *
     * @returns {boolean} 扩展重新加载后, 旧内容脚本会返回 false
     */
    function hasValidExtensionContext()
    {
        try
        {
            return Boolean(globalThis.chrome?.runtime?.id);
        }
        catch (error)
        {
            return false;
        }
    }

    /**
     * 判断错误是否由扩展重新加载导致
     *
     * @param {unknown} error 捕获到的异常
     * @returns {boolean} 是否为失活的扩展上下文
     */
    function isExtensionContextInvalidated(error)
    {
        return /extension context invalidated/i.test(String(error?.message || error || ""));
    }

    /**
     * 将主世界脚本的下载请求转发给后台
     *
     * @param {MessageEvent} event 页面消息事件
     * @returns {Promise<void>}
     */
    async function handleEmbeddedWindowMessage(event)
    {
        if (event.source !== window || event.data?.source !== "aix-clone-embedded" ||
            !["DOWNLOAD_REQUEST", "DOWNLOAD_REQUEST_V2"].includes(event.data?.type))
        {
            return;
        }
        if (!hasValidExtensionContext())
        {
            // 扩展更新后旧页面的监听器仍会收到消息, 交给补注入的新监听器处理
            return;
        }
        event.stopImmediatePropagation();
        const request = event.data;
        const platform = getEmbeddedPlatform();
        let response;
        try
        {
            if (!platform || request.platform !== platform)
            {
                throw new Error("当前页面不支持此下载请求");
            }
            if (settings.downloadButtonEnabled?.[platform] === false)
            {
                throw new Error("页面下载按钮已关闭");
            }
            response = await chrome.runtime.sendMessage({
                type: "download:embedded",
                platform,
                requestId: request.requestId,
                pageUrl: location.href,
                pageTitle: document.title,
                item: request.item
            });
            if (!response)
            {
                response = {
                    ok: false,
                    error: "后台没有响应"
                };
            }
        }
        catch (error)
        {
            if (isExtensionContextInvalidated(error))
            {
                // 扩展恰好在请求期间重载时, 不把已发出的下载误报为失败
                return;
            }
            response = {
                ok: false,
                error: error.message || "下载请求失败"
            };
        }
        window.postMessage({
            source: "aix-clone-extension",
            type: "EMBEDDED_DOWNLOAD_RESULT",
            requestId: request.requestId,
            response
        }, "*");
    }

    function hashString(value)
    {
        let hash = 2166136261;
        for (let index = 0; index < value.length; index += 1)
        {
            hash ^= value.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }

    function formatLabel(ext)
    {
        const normalized = String(ext || "").toLowerCase();
        if (normalized === "jpg" || normalized === "jpeg")
        {
            return "JPEG";
        }
        if (normalized === "tif" || normalized === "tiff")
        {
            return "TIFF";
        }
        return normalized ? normalized.toUpperCase() : "FILE";
    }

    function resolveUrl(raw)
    {
        if (!raw || typeof raw !== "string")
        {
            return "";
        }
        const value = raw.trim().replace(/^['"]|['"]$/g, "");
        if (!value)
        {
            return "";
        }
        if (value.startsWith("data:image/"))
        {
            return value;
        }
        try
        {
            const parsed = new URL(value, document.baseURI);
            return /^(https?:|blob:|data:image\/)/i.test(parsed.href) ? parsed.href : "";
        }
        catch (error)
        {
            return "";
        }
    }

    function mimeToExt(mime)
    {
        const normalized = String(mime || "").split(";")[0].trim().toLowerCase();
        const map =
        {
            "image/jpeg": "jpg",
            "image/jpg": "jpg",
            "image/png": "png",
            "image/gif": "gif",
            "image/webp": "webp",
            "image/svg+xml": "svg",
            "image/bmp": "bmp",
            "image/avif": "avif",
            "image/x-icon": "ico",
            "video/mp4": "mp4",
            "video/webm": "webm",
            "video/quicktime": "mov",
            "video/x-matroska": "mkv",
            "audio/mpeg": "mp3",
            "audio/wav": "wav",
            "audio/x-wav": "wav",
            "audio/ogg": "ogg",
            "audio/opus": "opus",
            "audio/aac": "aac",
            "audio/mp4": "m4a",
            "audio/flac": "flac",
            "application/pdf": "pdf"
        };
        return map[normalized] || "";
    }

    function extensionFromUrl(url, mimeHint = "")
    {
        if (!url)
        {
            return "";
        }
        if (/^data:/i.test(url))
        {
            const match = url.match(/^data:([^;,]+)/i);
            return mimeToExt(match?.[1] || mimeHint);
        }
        if (/^blob:/i.test(url))
        {
            return mimeToExt(mimeHint);
        }

        let clean = url.split("#")[0].split("?")[0].replace(/[\\/]+$/, "");
        const part = clean.slice(Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\")) + 1);
        const dot = part.lastIndexOf(".");
        if (dot <= 0)
        {
            return mimeToExt(mimeHint);
        }
        const ext = part.slice(dot + 1).toLowerCase();
        return /^[a-z0-9]{1,8}$/.test(ext) ? ext : mimeToExt(mimeHint);
    }

    function filenameFromUrl(url)
    {
        if (!/^https?:/i.test(url))
        {
            return "";
        }
        try
        {
            const part = new URL(url).pathname.split("/").filter(Boolean).pop() || "";
            return decodeURIComponent(part);
        }
        catch (error)
        {
            return "";
        }
    }

    /**
     * 创建统一的资源对象
     *
     * @param {string} category 分类
     * @param {string} url 资源地址
     * @param {object} values 附加字段
     * @returns {object|null} 资源对象
     */
    function makeItem(category, url, values = {})
    {
        const normalizedUrl = resolveUrl(url);
        if (!normalizedUrl)
        {
            return null;
        }
        const ext = String(values.ext || extensionFromUrl(normalizedUrl, values.mime || "") || (category === "images" ? "img" : "bin")).toLowerCase();
        return {
            id: hashString(`${category}|${normalizedUrl}`),
            category,
            url: normalizedUrl,
            originalUrl: normalizedUrl,
            ext,
            format: formatLabel(ext),
            name: values.name || filenameFromUrl(normalizedUrl) || formatLabel(ext),
            title: values.title || "",
            alt: values.alt || "",
            size: Number(values.size) || 0,
            width: Number(values.width) || 0,
            height: Number(values.height) || 0,
            duration: Number(values.duration) || 0,
            poster: values.poster ? resolveUrl(values.poster) : "",
            mime: values.mime || "",
            source: values.source || category
        };
    }

    function measureImage(url, fallbackWidth, fallbackHeight)
    {
        return new Promise((resolve) =>
        {
            if (!url.startsWith("data:"))
            {
                // HTTP 图片尺寸由 Image 对象读取，读取不到时使用元素尺寸
            }
            const image = new Image();
            let settled = false;
            const finish = (width, height) =>
            {
                if (settled)
                {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                resolve({
                    width: width || fallbackWidth || 0,
                    height: height || fallbackHeight || 0
                });
            };
            const timer = setTimeout(() => finish(fallbackWidth, fallbackHeight), 1800);
            image.onload = () => finish(image.naturalWidth, image.naturalHeight);
            image.onerror = () => finish(fallbackWidth, fallbackHeight);
            image.src = url;
        });
    }

    /**
     * 收集页面中直接展示的图片和 CSS 背景图
     *
     * @returns {Promise<object[]>} 图片列表
     */
    async function collectImages()
    {
        const result = [];
        const positions = new Map();

        const add = (rawUrl, values) =>
        {
            const item = makeItem("images", rawUrl, values);
            if (!item)
            {
                return;
            }
            const existingIndex = positions.get(item.url);
            if (existingIndex === undefined)
            {
                positions.set(item.url, result.length);
                result.push(item);
                return;
            }
            const existing = result[existingIndex];
            existing.width = Math.max(existing.width, item.width);
            existing.height = Math.max(existing.height, item.height);
            existing.alt = existing.alt || item.alt;
            existing.source = existing.source === "img" ? existing.source : item.source;
        };

        const images = Array.from(document.images).slice(0, 2500);
        for (const image of images)
        {
            const rawUrl = image.currentSrc || image.src || image.getAttribute("data-src") || image.getAttribute("data-original") || "";
            if (!rawUrl)
            {
                continue;
            }
            if (image.complete && image.naturalWidth === 0 && !rawUrl.startsWith("data:"))
            {
                continue;
            }
            add(rawUrl, {
                width: image.naturalWidth || image.width || 0,
                height: image.naturalHeight || image.height || 0,
                alt: image.alt || image.title || "",
                title: document.title,
                source: "img"
            });
        }

        const backgroundCandidates = Array.from(document.querySelectorAll("body, body [class], body [style*='background']")).slice(0, 4500);
        const pendingBackgrounds = [];
        for (const element of backgroundCandidates)
        {
            let backgroundImage = "";
            try
            {
                backgroundImage = getComputedStyle(element).backgroundImage;
            }
            catch (error)
            {
                continue;
            }
            if (!backgroundImage || !backgroundImage.includes("url("))
            {
                continue;
            }
            const urlPattern = /url\((['"]?)(.*?)\1\)/g;
            let match;
            while ((match = urlPattern.exec(backgroundImage)) !== null)
            {
                const normalized = resolveUrl(match[2]);
                if (!normalized)
                {
                    continue;
                }
                const ext = extensionFromUrl(normalized, "image/png");
                if (!IMAGE_EXTENSIONS.includes(ext) && !normalized.startsWith("data:image/"))
                {
                    continue;
                }
                pendingBackgrounds.push({
                    url: normalized,
                    width: element.clientWidth || element.getBoundingClientRect().width || 0,
                    height: element.clientHeight || element.getBoundingClientRect().height || 0
                });
                if (pendingBackgrounds.length >= 80)
                {
                    break;
                }
            }
            if (pendingBackgrounds.length >= 80)
            {
                break;
            }
        }

        const measured = await Promise.all(pendingBackgrounds.map((entry) => measureImage(entry.url, entry.width, entry.height)));
        pendingBackgrounds.forEach((entry, index) =>
        {
            add(entry.url, {
                width: measured[index].width,
                height: measured[index].height,
                title: document.title,
                source: "background"
            });
        });

        return result;
    }

    /**
     * 收集视频或音频元素及其 source 子项
     *
     * @param {"videos"|"audios"} category 分类
     * @returns {object[]} 媒体列表
     */
    function collectMedia(category)
    {
        const result = [];
        const seen = new Set();
        const selector = category === "videos" ? "video" : "audio";
        const elements = Array.from(document.querySelectorAll(selector)).slice(0, 500);

        const add = (rawUrl, values) =>
        {
            const item = makeItem(category, rawUrl, values);
            if (!item || seen.has(item.url))
            {
                return;
            }
            seen.add(item.url);
            result.push(item);
        };

        for (const element of elements)
        {
            const common = {
                title: document.title,
                name: document.title || category,
                poster: category === "videos" ? element.poster || "" : "",
                width: category === "videos" ? element.videoWidth || element.clientWidth || 0 : 0,
                height: category === "videos" ? element.videoHeight || element.clientHeight || 0 : 0,
                duration: Number.isFinite(element.duration) ? element.duration : 0,
                mime: element.getAttribute("type") || "",
                source: category
            };

            add(element.currentSrc, common);
            add(element.getAttribute("src") || element.src, common);
            for (const source of Array.from(element.querySelectorAll("source")).slice(0, 20))
            {
                const mime = source.getAttribute("type") || "";
                add(source.getAttribute("src") || source.src, {
                    ...common,
                    mime,
                    ext: mimeToExt(mime) || extensionFromUrl(source.src, mime)
                });
            }
        }
        return result;
    }

    /**
     * 收集页面中的文档、压缩包和安装包链接
     *
     * @returns {object[]} 文件列表
     */
    function collectFiles()
    {
        const result = [];
        const seen = new Set();
        const anchors = Array.from(document.querySelectorAll("a[href]")).slice(0, 6000);
        for (const anchor of anchors)
        {
            const rawUrl = anchor.href;
            const ext = extensionFromUrl(rawUrl);
            if (!FILE_EXTENSIONS.includes(ext) || seen.has(rawUrl))
            {
                continue;
            }
            seen.add(rawUrl);
            const item = makeItem("files", rawUrl, {
                ext,
                name: (anchor.textContent || "").trim().replace(/\s+/g, " ").slice(0, 120) || filenameFromUrl(rawUrl),
                title: anchor.getAttribute("download") || document.title,
                source: "link"
            });
            if (item)
            {
                result.push(item);
            }
        }
        return result;
    }

    /**
     * 扫描页面全部可下载资源
     *
     * @returns {Promise<object>} 扫描结果
     */
    async function collectAll()
    {
        const images = await collectImages();
        return {
            ok: true,
            page: {
                url: location.href,
                title: document.title
            },
            groups: {
                images,
                videos: collectMedia("videos"),
                audios: collectMedia("audios"),
                files: collectFiles()
            }
        };
    }

    /**
     * 将页面内 blob 资源转换为可交给下载接口的 data URL
     *
     * @param {string} url blob 地址
     * @returns {Promise<object>} 转换结果
     */
    async function resolveBlob(url)
    {
        if (!url || !url.startsWith("blob:"))
        {
            return { ok: false, error: "不是 blob 地址" };
        }
        try
        {
            const response = await fetch(url);
            const blob = await response.blob();
            if (blob.size > 24 * 1024 * 1024)
            {
                return { ok: false, error: "blob 资源超过 24MB，无法安全传递" };
            }
            const dataUrl = await new Promise((resolve, reject) =>
            {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error("读取 blob 失败"));
                reader.readAsDataURL(blob);
            });
            return {
                ok: true,
                dataUrl,
                size: blob.size,
                mime: blob.type || "",
                ext: mimeToExt(blob.type || "")
            };
        }
        catch (error)
        {
            return {
                ok: false,
                error: error.message || "读取 blob 失败"
            };
        }
    }

    function ensureDropPanel()
    {
        if (dropPanel && dropPanel.isConnected)
        {
            return dropPanel;
        }
        dropPanel = document.createElement("div");
        dropPanel.id = "aix-clone-drop-panel";
        dropPanel.setAttribute("role", "region");
        dropPanel.setAttribute("aria-label", "AIX 拖拽下载区域");
        dropPanel.innerHTML = `
            <button type="button" class="aix-clone-drop-close" aria-label="关闭拖拽下载提示">×</button>
            <div class="aix-clone-drop-main">
                <div class="aix-clone-drop-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M11 3a1 1 0 0 1 2 0v9.17l3.59-3.58a1 1 0 0 1 1.41 1.41l-5.29 5.3a1 1 0 0 1-1.42 0L6 10a1 1 0 1 1 1.41-1.41L11 12.17V3Zm-6 15a1 1 0 0 1 1-1h12a1 1 0 1 1 0 2H6a1 1 0 0 1-1-1Z"/></svg>
                </div>
                <div>
                    <div class="aix-clone-drop-title">拖拽到此处完成下载</div>
                    <div class="aix-clone-drop-desc">图片或视频将完成下载</div>
                </div>
            </div>
            <div class="aix-clone-drop-brand">AIX智能下载器</div>
        `;
        document.documentElement.appendChild(dropPanel);
        dropPanel.querySelector(".aix-clone-drop-close").addEventListener("click", (event) =>
        {
            event.stopPropagation();
            hideDropPanel();
            sessionStorage.setItem("aix-clone-drop-dismissed", "1");
        });
        dropPanel.addEventListener("dragenter", (event) =>
        {
            event.preventDefault();
            dropPanel.classList.add("is-over");
        });
        dropPanel.addEventListener("dragover", (event) =>
        {
            event.preventDefault();
            if (event.dataTransfer)
            {
                event.dataTransfer.dropEffect = "copy";
            }
            dropPanel.classList.add("is-over");
        });
        dropPanel.addEventListener("dragleave", () => dropPanel.classList.remove("is-over"));
        dropPanel.addEventListener("drop", handleDrop);
        return dropPanel;
    }

    function syncDropPanel()
    {
        if (settings.enabledDragDownload)
        {
            ensureDropPanel();
        }
        else if (dropPanel)
        {
            dropPanel.remove();
            dropPanel = null;
        }
    }

    function showDropPanel()
    {
        if (!settings.enabledDragDownload || sessionStorage.getItem("aix-clone-drop-dismissed") === "1")
        {
            return;
        }
        const panel = ensureDropPanel();
        clearTimeout(hidePanelTimer);
        panel.classList.add("is-visible");
    }

    function hideDropPanel()
    {
        if (dropPanel)
        {
            dropPanel.classList.remove("is-visible", "is-over");
        }
    }

    function releaseArmedVideo()
    {
        if (!armedDragSurface)
        {
            return;
        }
        if (armedDragSurfaceWasDraggable)
        {
            armedDragSurface.setAttribute("draggable", "true");
        }
        else
        {
            armedDragSurface.removeAttribute("draggable");
        }
        armedVideo = null;
        armedDragSurface = null;
        armedDragSurfaceWasDraggable = false;
    }

    /**
     * 在按下视频或其覆盖层时临时启用原生拖拽，避免长期修改页面元素属性
     *
     * @param {PointerEvent} event 指针事件
     * @returns {void}
     */
    function armVideoDrag(event)
    {
        if (!settings.enabledDragDownload || event.button !== 0 || !(event.target instanceof Element))
        {
            return;
        }
        const target = event.target;
        const directVideo = target.closest("video") ||
            event.composedPath().find((node) => node instanceof HTMLVideoElement) ||
            null;
        const video = directVideo ||
            document.elementsFromPoint(event.clientX, event.clientY).find((element) => element instanceof HTMLVideoElement) ||
            null;
        if (!video)
        {
            return;
        }
        if (!directVideo && target.closest("a[href], button, input, select, textarea, [role='button'], [contenteditable='true'], [contenteditable='']"))
        {
            return;
        }
        if (video.controls)
        {
            const rect = video.getBoundingClientRect();
            const controlsHeight = Math.min(56, rect.height * 0.3);
            if (rect.height > 0 && event.clientY >= rect.bottom - controlsHeight)
            {
                return;
            }
        }
        const dragSurface = directVideo || (target instanceof HTMLElement ? target : null);
        if (!dragSurface)
        {
            return;
        }
        releaseArmedVideo();
        armedVideo = video;
        armedDragSurface = dragSurface;
        armedDragSurfaceWasDraggable = dragSurface.draggable;
        dragSurface.setAttribute("draggable", "true");
    }

    /**
     * 读取视频元素当前可用的媒体地址
     *
     * @param {HTMLVideoElement} video 视频元素
     * @returns {object|null} 拖拽资源
     */
    function getVideoDragResource(video)
    {
        if (!video)
        {
            return null;
        }
        const candidates = [];
        const add = (url, mime = "") =>
        {
            if (url && !candidates.some((entry) => entry.url === url))
            {
                candidates.push({ url, mime });
            }
        };
        const sources = Array.from(video.querySelectorAll("source"));
        const currentMime = sources.find((source) => source.src === video.currentSrc)?.type || video.getAttribute("type") || "";
        add(video.currentSrc, currentMime);
        add(video.getAttribute("src") ? video.src : "", video.getAttribute("type") || "");
        sources.forEach((source) => add(source.src || source.getAttribute("src") || "", source.type || ""));
        const selected = candidates.find((entry) => /^https?:/i.test(entry.url)) ||
            candidates.find((entry) => /^(blob:|data:)/i.test(entry.url)) ||
            candidates[0];
        if (!selected)
        {
            return null;
        }
        const ext = extensionFromUrl(selected.url, selected.mime) ||
            (selected.url.startsWith("blob:") ? "" : "mp4");
        return {
            url: selected.url,
            category: "videos",
            ext,
            mime: selected.mime
        };
    }

    function readDraggedResource(dataTransfer)
    {
        if (!dataTransfer)
        {
            return draggedResource;
        }
        try
        {
            const custom = dataTransfer.getData("application/x-aix-resource");
            if (custom)
            {
                const parsed = JSON.parse(custom);
                if (parsed?.url)
                {
                    return parsed;
                }
            }
        }
        catch (error)
        {
            // 继续读取浏览器标准拖拽数据
        }
        const uri = (dataTransfer.getData("text/uri-list") || dataTransfer.getData("text/plain") || "")
            .split(/\r?\n/)
            .find((line) => /^(https?:|blob:|data:)/i.test(line.trim()));
        if (uri)
        {
            const normalized = uri.trim();
            return draggedResource?.url === normalized
                ? { ...draggedResource, url: normalized }
                : { url: normalized };
        }
        return draggedResource;
    }

    async function handleDrop(event)
    {
        event.preventDefault();
        event.stopPropagation();
        const resource = readDraggedResource(event.dataTransfer);
        hideDropPanel();
        if (!resource?.url || !/^(https?:|data:|blob:)/i.test(resource.url))
        {
            return;
        }
        let url = resource.url;
        let ext = String(resource.ext || "").replace(/^\./, "").toLowerCase();
        let mime = String(resource.mime || "");
        const category = ["images", "videos", "audios", "files"].includes(resource.category)
            ? resource.category
            : "";
        if (url.startsWith("blob:"))
        {
            const resolved = await resolveBlob(url);
            if (!resolved.ok)
            {
                showContentToast(resolved.error || "该资源无法下载");
                return;
            }
            url = resolved.dataUrl;
            ext = resolved.ext || ext;
            mime = resolved.mime || mime;
        }
        if (category === "videos" && !ext)
        {
            ext = "mp4";
        }
        if (category === "videos" && ext === "mp4" && !mime)
        {
            mime = "video/mp4";
        }
        try
        {
            const response = await chrome.runtime.sendMessage({
                type: "DOWNLOAD_DIRECT",
                url,
                category,
                ext,
                mime,
                template: settings.enableRename ? DEFAULT_TEMPLATE : ""
            });
            showContentToast(response?.ok ? "已添加到下载" : response?.error || "下载失败", response?.ok);
        }
        catch (error)
        {
            showContentToast("下载失败", false);
        }
    }

    function classifyAnchor(anchor)
    {
        if (!anchor)
        {
            return null;
        }
        const url = anchor.href;
        const ext = extensionFromUrl(url);
        if (IMAGE_EXTENSIONS.includes(ext))
        {
            return { url, ext, category: "images" };
        }
        if (VIDEO_EXTENSIONS.includes(ext))
        {
            return { url, ext, category: "videos" };
        }
        if (AUDIO_EXTENSIONS.includes(ext))
        {
            return { url, ext, category: "audios" };
        }
        return null;
    }

    document.addEventListener("dragstart", (event) =>
    {
        if (!settings.enabledDragDownload)
        {
            return;
        }
        const target = event.target instanceof Element ? event.target : null;
        const video = target?.closest("video") || (armedVideo?.isConnected ? armedVideo : null);
        const image = target?.closest("img");
        let resource = null;
        if (video)
        {
            resource = getVideoDragResource(video);
        }
        else if (image)
        {
            const url = image.currentSrc || image.src;
            resource = url ? { url, category: "images", ext: extensionFromUrl(url, "image/png") } : null;
        }
        else
        {
            resource = classifyAnchor(target?.closest("a[href]"));
        }
        if (!resource)
        {
            return;
        }
        draggedResource = resource;
        try
        {
            event.dataTransfer.setData("application/x-aix-resource", JSON.stringify(resource));
            event.dataTransfer.setData("text/uri-list", resource.url);
            event.dataTransfer.effectAllowed = "copy";
        }
        catch (error)
        {
            // 某些页面会锁定 dataTransfer，面板仍可显示
        }
        showDropPanel();
        clearTimeout(hidePanelTimer);
        hidePanelTimer = setTimeout(hideDropPanel, 30000);
    }, true);

    document.addEventListener("pointerdown", armVideoDrag, true);
    document.addEventListener("pointerup", () =>
    {
        setTimeout(releaseArmedVideo, 0);
    }, true);
    document.addEventListener("pointercancel", releaseArmedVideo, true);

    document.addEventListener("dragend", () =>
    {
        releaseArmedVideo();
        hidePanelTimer = setTimeout(hideDropPanel, 120);
    }, true);

    function showContentToast(text, success = true)
    {
        const existing = document.getElementById("aix-clone-page-toast");
        existing?.remove();
        const toast = document.createElement("div");
        toast.id = "aix-clone-page-toast";
        toast.className = success === false ? "is-error" : "";
        toast.textContent = text;
        document.documentElement.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add("is-visible"));
        setTimeout(() =>
        {
            toast.classList.remove("is-visible");
            setTimeout(() => toast.remove(), 220);
        }, 1800);
    }

    function isEditableTarget(target)
    {
        if (!(target instanceof Element))
        {
            return false;
        }
        return Boolean(target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']"));
    }

    document.addEventListener("keydown", (event) =>
    {
        if (!settings.useImgHotKey || !settings.imgHotKey || isEditableTarget(event.target))
        {
            return;
        }
        const sameKey = event.code === settings.imgHotKey;
        const sameModifiers = event.ctrlKey === Boolean(settings.imgHotKeyCtrl) &&
            event.altKey === Boolean(settings.imgHotKeyAlt) &&
            event.shiftKey === Boolean(settings.imgHotKeyShift);
        if (!sameKey || !sameModifiers)
        {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        chrome.runtime.sendMessage({ type: "OPEN_SCANNER" }).catch(() => {});
    }, true);

    function intersects(a, b)
    {
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    }

    /**
     * 启动框选图片交互
     *
     * @returns {void}
     */
    function startBoxSelect()
    {
        if (boxSelectCleanup)
        {
            boxSelectCleanup();
        }

        const overlay = document.createElement("div");
        overlay.id = "aix-clone-box-overlay";
        overlay.innerHTML = '<div class="aix-clone-box-rect"></div><div class="aix-clone-box-tip">拖动鼠标框选图片，按 Esc 取消</div>';
        const rectElement = overlay.querySelector(".aix-clone-box-rect");
        document.documentElement.appendChild(overlay);

        let start = null;
        let current = null;
        const cleanup = () =>
        {
            window.removeEventListener("mousemove", onMove, true);
            window.removeEventListener("mouseup", onUp, true);
            window.removeEventListener("keydown", onKey, true);
            overlay.remove();
            boxSelectCleanup = null;
        };

        const updateRect = () =>
        {
            if (!start || !current)
            {
                return;
            }
            const left = Math.min(start.x, current.x);
            const top = Math.min(start.y, current.y);
            const width = Math.abs(current.x - start.x);
            const height = Math.abs(current.y - start.y);
            Object.assign(rectElement.style, {
                left: `${left}px`,
                top: `${top}px`,
                width: `${width}px`,
                height: `${height}px`
            });
        };

        const onDown = (event) =>
        {
            if (event.button !== 0)
            {
                return;
            }
            event.preventDefault();
            start = { x: event.clientX, y: event.clientY };
            current = { ...start };
            rectElement.style.display = "block";
            updateRect();
        };

        const onMove = (event) =>
        {
            if (!start)
            {
                return;
            }
            event.preventDefault();
            current = { x: event.clientX, y: event.clientY };
            updateRect();
        };

        const onKey = (event) =>
        {
            if (event.key === "Escape")
            {
                event.preventDefault();
                cleanup();
            }
        };

        const onUp = async (event) =>
        {
            if (!start)
            {
                return;
            }
            event.preventDefault();
            current = { x: event.clientX, y: event.clientY };
            const selection = {
                left: Math.min(start.x, current.x),
                top: Math.min(start.y, current.y),
                right: Math.max(start.x, current.x),
                bottom: Math.max(start.y, current.y)
            };
            cleanup();
            if (selection.right - selection.left < 6 || selection.bottom - selection.top < 6)
            {
                showContentToast("框选区域太小，请重新拖动", false);
                return;
            }
            const urls = [];
            for (const image of Array.from(document.images))
            {
                const rect = image.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0 || !intersects(rect, selection))
                {
                    continue;
                }
                const url = image.currentSrc || image.src;
                if (url && !urls.includes(url))
                {
                    urls.push(url);
                }
            }
            if (!urls.length)
            {
                showContentToast("框选区域内没有图片", false);
                return;
            }
            try
            {
                await chrome.runtime.sendMessage({
                    type: "BOX_SELECT_RESULT",
                    urls
                });
            }
            catch (error)
            {
                showContentToast("无法打开图片选择结果", false);
            }
        };

        overlay.addEventListener("mousedown", onDown);
        window.addEventListener("mousemove", onMove, true);
        window.addEventListener("mouseup", onUp, true);
        window.addEventListener("keydown", onKey, true);
        boxSelectCleanup = cleanup;
    }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
    {
        if (!message || !message.type)
        {
            return false;
        }

        switch (message.type)
        {
            case "AIX_PING":
                sendResponse({ ok: true });
                return false;
            case "SCAN_COLLECT":
                collectAll()
                    .then(sendResponse)
                    .catch((error) => sendResponse({ ok: false, error: error.message, groups: { images: [], videos: [], audios: [], files: [] } }));
                return true;
            case "RESOLVE_BLOB":
                resolveBlob(message.url)
                    .then(sendResponse);
                return true;
            case "START_BOX_SELECT":
                startBoxSelect();
                sendResponse({ ok: true });
                return false;
            case "ADD_DROP_PANEL":
                syncDropPanel();
                sendResponse({ ok: true });
                return false;
            case "REMOVE_DROP_PANEL":
                if (dropPanel)
                {
                    dropPanel.remove();
                    dropPanel = null;
                }
                sendResponse({ ok: true });
                return false;
            default:
                return false;
        }
    });

    chrome.storage.onChanged.addListener((changes, areaName) =>
    {
        if (areaName === "local" && changes.config)
        {
            const nextConfig = changes.config.newValue || {};
            settings = {
                ...DEFAULT_SETTINGS,
                ...nextConfig,
                downloadButtonEnabled:
                {
                    ...DEFAULT_SETTINGS.downloadButtonEnabled,
                    ...(nextConfig.downloadButtonEnabled || {})
                }
            };
            syncDropPanel();
            postEmbeddedConfig();
        }
    });

    // 捕获阶段处理并阻止旧请求继续传播, 避免同一请求被重复转发
    window.addEventListener("message", handleEmbeddedWindowMessage, true);

    postEmbeddedConfig();
    loadSettings();
})();
