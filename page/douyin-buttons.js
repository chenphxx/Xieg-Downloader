/**
 * @file 抖音页面内嵌下载按钮
 */

(() =>
{
    "use strict";

    const core = globalThis.AixCloneEmbedded;
    if (!core)
    {
        return;
    }

    const PLATFORM = "douyin";
    const MAX_AWEME_REGISTRY_SIZE = 160;
    const registry = new Map();
    const modifiedPositions = new Map();
    const overlayOwners = new Map();
    let overlayLayer = null;
    let lastPageUrl = location.href;
    let authorWorksMode = false;
    let observer = null;
    let scanTimer = null;
    let scanning = false;
    let stopApiObserver = null;

    function hashText(value)
    {
        let hash = 2166136261;
        const text = String(value || "");
        for (let index = 0; index < text.length; index += 1)
        {
            hash ^= text.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }

    function unwrapAweme(value)
    {
        if (value?.aweme_info && typeof value.aweme_info === "object")
        {
            return value.aweme_info;
        }
        if (value?.aweme_detail && typeof value.aweme_detail === "object")
        {
            return value.aweme_detail;
        }
        if (value?.itemInfo && typeof value.itemInfo === "object")
        {
            return value.itemInfo;
        }
        return value;
    }

    function awemeId(value)
    {
        const info = unwrapAweme(value);
        const id = info?.awemeId ?? info?.aweme_id ?? info?.groupId ?? info?.group_id ?? info?.id;
        return id === undefined || id === null ? "" : String(id);
    }

    function looksLikeAweme(value)
    {
        if (!value || typeof value !== "object")
        {
            return false;
        }
        const info = unwrapAweme(value);
        if (!info || !awemeId(info))
        {
            return false;
        }
        const video = info.video;
        const hasVideo = video && typeof video === "object" &&
            Boolean(video.playAddr || video.playApi || video.bitRateList || video.bitrateInfo ||
                video.playAddrH264 || video.playApiH264 || video.play_api || video.downloadAddr);
        const hasImages = Array.isArray(info.images) && info.images.length > 0 ||
            Array.isArray(info.image_post_info?.images) && info.image_post_info.images.length > 0;
        const hasContext = Boolean(info.desc || info.title || info.authorInfo || info.author ||
            info.music || info.statistics || info.stats || info.awemeType === 68 || info.aweme_type === 68);
        return (hasVideo && hasContext) || (hasImages && hasContext);
    }

    function rememberAweme(info)
    {
        const id = awemeId(info);
        if (!info || !id)
        {
            return null;
        }
        const media = extractAwemeMedia(info);
        if (!media.length)
        {
            return null;
        }
        if (registry.has(id))
        {
            registry.delete(id);
        }
        const entry =
        {
            id,
            media
        };
        registry.set(id, entry);
        while (registry.size > MAX_AWEME_REGISTRY_SIZE)
        {
            registry.delete(registry.keys().next().value);
        }
        return entry;
    }

    function registerAweme(raw)
    {
        const info = looksLikeAweme(raw) ? unwrapAweme(raw) : null;
        rememberAweme(info);
    }

    function ingestJson(data)
    {
        try
        {
            const matches = core.api.collectMatchingObjects(data, looksLikeAweme, {
                maxNodes: 9000,
                maxDepth: 9
            });
            for (const match of matches)
            {
                registerAweme(match);
            }
            if (matches.length)
            {
                scheduleScan();
            }
        }
        catch (error)
        {
            // 忽略无关接口数据
        }
    }

    function shouldObserveApi(url)
    {
        if (!url || !/douyin\.com/i.test(location.hostname + url))
        {
            return false;
        }
        return /\/aweme\/v[12]\/web\//i.test(String(url)) ||
            /\/(aweme\/post|aweme\/favorite|aweme\/detail|module\/feed)/i.test(String(url));
    }

    function findAweme(element)
    {
        if (!element)
        {
            return null;
        }
        const entries = core.api.findReactEntries(element);
        for (const entry of entries)
        {
            const found = core.api.walkObject(entry.value, (value) =>
            {
                return looksLikeAweme(value) ? unwrapAweme(value) : null;
            }, {
                maxNodes: 5500,
                maxDepth: 16
            });
            if (found)
            {
                const id = awemeId(found);
                return registry.get(id) || rememberAweme(found);
            }
        }
        return null;
    }

    function normalizeUrlList(value)
    {
        if (!value)
        {
            return [];
        }
        let rawList;
        if (typeof value === "string")
        {
            rawList = value.split(",").map((entry) => entry.trim()).filter(Boolean);
        }
        else if (Array.isArray(value))
        {
            rawList = value;
        }
        else if (typeof value === "object")
        {
            rawList = value.urlList || value.url_list || value.UrlList || value.urls ||
                (value.uri ? [value.uri] : []) || [];
        }
        else
        {
            rawList = [value];
        }
        const result = [];
        for (const entry of rawList)
        {
            let url = entry;
            if (url && typeof url === "object")
            {
                url = url.src || url.url || url.uri;
            }
            if (typeof url !== "string")
            {
                continue;
            }
            url = url.trim().replace(/^\/\//, "https://");
            if (/^https?:/i.test(url) && !result.includes(url))
            {
                result.push(url);
            }
        }
        return result;
    }

    function resolutionLabel(width, height)
    {
        const short = Math.min(Number(width) || 0, Number(height) || 0);
        if (!short)
        {
            return "";
        }
        const levels = [[240, "240p"], [360, "360p"], [480, "480p"], [540, "540p"], [720, "720p"], [1080, "1080p"], [1440, "1440p"], [2160, "4K"]];
        let label = `${short}p`;
        for (const [minimum, name] of levels)
        {
            if (short >= minimum)
            {
                label = name;
            }
        }
        return label;
    }

    function extractAwemeMedia(rawInfo)
    {
        const info = unwrapAweme(rawInfo);
        if (!info)
        {
            return [];
        }
        const id = awemeId(info) || Date.now().toString();
        const author = info.authorInfo || info.author || {};
        const nickname = author.nickname || author.name || author.uniqueId || "douyin";
        const title = info.title || info.desc || info.previewTitle || info.preview_title || "";
        const base = core.api.sanitizeFilename(`${nickname}-${core.api.truncateText(title || id, 20)}`, `douyin-${id}`, 92);
        const result = [];
        const qualityMap = new Map();
        const video = info.video || {};

        const addVideo = (values) =>
        {
            const urls = normalizeUrlList(values.urls);
            if (!urls.length)
            {
                return;
            }
            const width = Number(values.width) || 0;
            const height = Number(values.height) || 0;
            const label = resolutionLabel(width, height);
            const size = Number(values.size) || 0;
            const bitrate = Number(values.bitrate) || 0;
            const key = label || `${urls[0]}`;
            const existing = qualityMap.get(key);
            if (existing && existing.size >= size && existing.bitrate >= bitrate)
            {
                return;
            }
            qualityMap.set(key, {
                type: "video",
                urls,
                format: core.api.urlExtension(urls[0]) || "mp4",
                filename: `${base}${label ? `_${label}` : ""}`,
                resolution: label,
                size,
                bitrate,
                hasSound: true
            });
        };

        const bitrateList = Array.isArray(video.bitRateList) ? video.bitRateList :
            Array.isArray(video.bitrateInfo) ? video.bitrateInfo : Array.isArray(video.bit_rate) ? video.bit_rate : [];
        for (const entry of bitrateList)
        {
            const playValue = entry.playApi || entry.playAddr || entry.PlayAddr || entry.play_addr || entry.url || entry.UrlList;
            const address = playValue && typeof playValue === "object" ? playValue : {};
            addVideo({
                urls: normalizeUrlList(playValue),
                width: entry.width || entry.Width || address.width || address.Width,
                height: entry.height || entry.Height || address.height || address.Height,
                size: entry.dataSize || entry.DataSize || entry.size || address.DataSize,
                bitrate: entry.bitRate || entry.bitrate || entry.Bitrate
            });
        }
        if (!qualityMap.size)
        {
            const fallbackUrls = normalizeUrlList(
                video.playAddr || video.playAddrH264 || video.playApi || video.playApiH264 || video.play_api ||
                video.downloadAddr || video.download_addr || video.url
            );
            addVideo({
                urls: fallbackUrls,
                width: video.width,
                height: video.height,
                size: video.dataSize || video.size
            });
        }
        for (const entry of qualityMap.values())
        {
            result.push(entry);
        }
        result.sort((a, b) =>
        {
            const numeric = (value) => Number(String(value).match(/(\d+)/)?.[1]) || 0;
            return numeric(b.resolution) - numeric(a.resolution);
        });

        const coverValue = video.cover || video.originCover || video.origin_cover ||
            video.coverUrlList || video.originCoverUrlList || video.coverUrl;
        const coverUrls = normalizeUrlList(coverValue);
        if (coverUrls.length)
        {
            result.push({
                type: "cover",
                urls: [coverUrls[0]],
                format: core.api.urlExtension(coverUrls[0]) || "jpg",
                filename: `${base}_Cover`
            });
        }

        const musicValue = info.music?.playUrl || info.music?.play_url || info.music?.url ||
            info.music?.playUrl?.uri || info.music?.playUrl?.urlList;
        const musicUrls = normalizeUrlList(musicValue);
        if (musicUrls.length)
        {
            result.push({
                type: "music",
                urls: [musicUrls[0]],
                format: core.api.urlExtension(musicUrls[0]) || "mp3",
                filename: `${base}_Music`
            });
        }

        const imageEntries = Array.isArray(info.images) && info.images.length
            ? info.images
            : Array.isArray(info.image_post_info?.images) ? info.image_post_info.images : [];
        const imageUrls = [];
        for (const image of imageEntries)
        {
            if (typeof image === "string")
            {
                const urls = normalizeUrlList(image);
                if (urls.length && !imageUrls.includes(urls[0]))
                {
                    imageUrls.push(urls[0]);
                }
                continue;
            }
            const urls = normalizeUrlList(
                image.urlList || image.url_list || image.imageURL?.urlList || image.image_url?.url_list ||
                image.originUrl || image.origin_url || image.url
            );
            if (!urls.length)
            {
                continue;
            }
            const preferred = urls.find((url) => /\.(jpe?g|png|webp)(\?|$)/i.test(url)) || urls[0];
            if (!imageUrls.includes(preferred))
            {
                imageUrls.push(preferred);
            }
        }
        if (imageUrls.length)
        {
            result.push({
                type: "image",
                urls: imageUrls,
                multi: true,
                format: core.api.urlExtension(imageUrls[0]) || "jpg",
                filename: `${base}_Images`
            });
        }
        return core.api.normalizeItems(result);
    }

    function extractDomMedia(container)
    {
        const result = [];
        if (!container)
        {
            return result;
        }
        const title = core.api.sanitizeFilename(document.title || "douyin", "douyin", 70);
        for (const video of Array.from(container.querySelectorAll("video")).slice(0, 5))
        {
            const urls = normalizeUrlList([video.currentSrc, video.src, ...Array.from(video.querySelectorAll("source")).map((source) => source.src)])
                .filter((url) => !url.startsWith("blob:"));
            if (urls.length)
            {
                const label = resolutionLabel(video.videoWidth || video.clientWidth, video.videoHeight || video.clientHeight);
                result.push({
                    type: "video",
                    urls,
                    format: core.api.urlExtension(urls[0]) || "mp4",
                    filename: `${title}${label ? `_${label}` : ""}`,
                    resolution: label,
                    hasSound: true
                });
                if (video.poster && /^https?:/i.test(video.poster))
                {
                    result.push({
                        type: "cover",
                        urls: [video.poster],
                        format: core.api.urlExtension(video.poster) || "jpg",
                        filename: `${title}_Cover`
                    });
                }
                break;
            }
        }
        if (!result.some((item) => item.type === "video"))
        {
            const images = [];
            for (const image of Array.from(container.querySelectorAll("img")).slice(0, 30))
            {
                const src = image.currentSrc || image.src;
                if (src && /^https?:/i.test(src) && (image.naturalWidth >= 260 || image.naturalHeight >= 260) &&
                    !/avatar|icon/i.test(`${image.className} ${image.alt}`) && !images.includes(src))
                {
                    images.push(src);
                }
            }
            if (images.length)
            {
                result.push({
                    type: "image",
                    urls: images.slice(0, 12),
                    multi: true,
                    format: core.api.urlExtension(images[0]) || "jpg",
                    filename: `${title}_Images`
                });
            }
        }
        return core.api.normalizeItems(result);
    }

    function registryMatchesElement(element)
    {
        if (!element)
        {
            return null;
        }
        const sources = [];
        const video = element.querySelector("video");
        if (video)
        {
            sources.push(video.currentSrc, video.src, video.poster);
            video.querySelectorAll("source").forEach((source) => sources.push(source.src));
        }
        element.querySelectorAll("img").forEach((image) =>
        {
            if (image.currentSrc || image.src)
            {
                sources.push(image.currentSrc || image.src);
            }
        });
        const cleanSources = sources.filter((url) => url && /^https?:/i.test(url));
        if (!cleanSources.length)
        {
            return null;
        }
        const comparable = (url) =>
        {
            try
            {
                const parsed = new URL(url);
                return `${parsed.origin}${parsed.pathname}`;
            }
            catch (error)
            {
                return String(url).split("?")[0];
            }
        };
        const sourceKeys = new Set(cleanSources.map(comparable));
        for (const entry of registry.values())
        {
            for (const item of entry.media)
            {
                if (item.urls.some((url) =>
                {
                    const key = comparable(url);
                    return sourceKeys.has(key) ||
                        cleanSources.some((source) => source === url || source.startsWith(url) || url.startsWith(source));
                }))
                {
                    return entry;
                }
            }
        }
        return null;
    }

    function ensurePositioned(element, overflowVisible = false)
    {
        if (!element || !(element instanceof HTMLElement))
        {
            return;
        }
        const style = getComputedStyle(element);
        if (style.position === "static" || overflowVisible && style.overflow === "hidden")
        {
            if (!modifiedPositions.has(element))
            {
                modifiedPositions.set(element, {
                    position: element.style.position,
                    overflow: element.style.overflow
                });
                element.dataset.aixClonePositionAdjusted = "1";
            }
            if (style.position === "static")
            {
                element.style.position = "relative";
            }
            if (overflowVisible && style.overflow === "hidden")
            {
                element.style.overflow = "visible";
            }
        }
    }

    function isVisibleElement(element)
    {
        if (!(element instanceof HTMLElement))
        {
            return false;
        }
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0)
        {
            return false;
        }
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    /**
     * 判断元素主体是否位于当前视口内
     *
     * @param {HTMLElement} element 待检查元素
     * @returns {boolean} 至少一半面积位于视口内时返回 true
     */
    function isMostlyInViewport(element)
    {
        if (!isVisibleElement(element))
        {
            return false;
        }
        const rect = element.getBoundingClientRect();
        const width = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
        const height = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
        return width * height >= rect.width * rect.height * 0.5;
    }

    function isRailCandidate(element, scopeRect)
    {
        if (!isVisibleElement(element) || element === document.body || element === document.documentElement)
        {
            return false;
        }
        const rect = element.getBoundingClientRect();
        const interactiveCount = element.querySelectorAll("button, [role='button'], a, [tabindex], svg").length;
        return rect.width >= 28 &&
            rect.width <= 168 &&
            rect.height >= 150 &&
            rect.height <= 760 &&
            rect.height > rect.width * 1.25 &&
            rect.left >= scopeRect.left + scopeRect.width * 0.45 &&
            interactiveCount >= 3;
    }

    /**
     * 查找抖音播放器右侧的竖向操作栏
     *
     * 下载按钮优先挂在操作栏上方, 避免占用弹窗右上角关闭按钮的位置
     *
     * @param {HTMLElement} scope 播放器或弹窗容器
     * @param {HTMLElement} [anchor] 需要显示下载按钮的播放器容器
     * @returns {HTMLElement|null} 操作栏元素
     */
    function findActionRail(scope, anchor = scope)
    {
        const scopeRect = scope.getBoundingClientRect();
        const anchorRect = anchor?.getBoundingClientRect();
        if (scopeRect.width <= 0 || scopeRect.height <= 0 || !anchorRect)
        {
            return null;
        }

        const textMarker = Array.from(scope.querySelectorAll("span, div, p")).find((element) =>
        {
            if (!isVisibleElement(element))
            {
                return false;
            }
            const text = element.textContent?.trim();
            if (text !== "听抖音")
            {
                return false;
            }
            const rect = element.getBoundingClientRect();
            return rect.left >= scopeRect.left + scopeRect.width * 0.45;
        });

        const attributeMarkers = Array.from(scope.querySelectorAll("[aria-label], [title], [data-e2e]")).filter((element) =>
        {
            if (!isVisibleElement(element))
            {
                return false;
            }
            const label = [
                element.getAttribute("aria-label"),
                element.getAttribute("title"),
                element.getAttribute("data-e2e")
            ].filter(Boolean).join(" ");
            if (!/(听抖音|评论|收藏|分享|点赞|喜欢|更多)/.test(label))
            {
                return false;
            }
            const rect = element.getBoundingClientRect();
            return rect.left >= scopeRect.left + scopeRect.width * 0.45 &&
                rect.left <= scopeRect.left + scopeRect.width * 0.82;
        }).slice(0, 12);

        for (const marker of [textMarker, ...attributeMarkers].filter(Boolean))
        {
            let node = marker;
            for (let depth = 0; depth < 9 && node && node !== scope?.parentElement; depth += 1)
            {
                if (node === document.body || node === document.documentElement)
                {
                    break;
                }
                if (isRailCandidate(node, scopeRect))
                {
                    const railRect = node.getBoundingClientRect();
                    if (railRect.bottom > anchorRect.top && railRect.top < anchorRect.bottom)
                    {
                        return node;
                    }
                }
                if (!node.parentElement || node === scope)
                {
                    break;
                }
                node = node.parentElement;
            }
        }
        let fallback = null;
        for (const box of Array.from(scope.querySelectorAll(".positionBox")))
        {
            for (const child of Array.from(box.children))
            {
                if (!isRailCandidate(child, scopeRect))
                {
                    continue;
                }
                const rect = child.getBoundingClientRect();
                if (rect.bottom <= anchorRect.top || rect.top >= anchorRect.bottom)
                {
                    continue;
                }
                if (!fallback || rect.width * rect.height <
                    fallback.getBoundingClientRect().width * fallback.getBoundingClientRect().height)
                {
                    fallback = child;
                }
            }
        }
        return fallback;
    }

    function findActionRailNear(element)
    {
        let scope = element;
        for (let depth = 0; depth < 9 && scope && scope !== document.documentElement; depth += 1)
        {
            const rail = findActionRail(scope, element);
            if (rail)
            {
                return rail;
            }
            if (scope === document.body)
            {
                break;
            }
            scope = scope.parentElement;
        }
        return null;
    }

    function isLargeOverlayContainer(container)
    {
        const rect = container.getBoundingClientRect();
        const coversViewport = rect.width >= innerWidth * 0.65 &&
            rect.height >= innerHeight * 0.55;
        const rightModalPanel = rect.height >= innerHeight * 0.55 &&
            rect.width >= innerWidth * 0.25 &&
            rect.right >= innerWidth * 0.9;
        return (coversViewport || rightModalPanel) && rect.width > 0 && rect.height > 0;
    }

    /**
     * 大型弹窗的安全定位: 视口约 68% / 31% 处, 位于右侧操作栏上方
     *
     * @returns {object} 固定定位样式
     */
    function getOverlaySafeStyle(authorMode = false)
    {
        return {
            position: "fixed",
            top: authorMode ? "18vh" : "31vh",
            left: "68vw",
            right: "auto",
            bottom: "auto",
            transform: "translate(-50%, -50%)",
            width: "40px",
            height: "40px",
            zIndex: "1000"
        };
    }

    function getOverlayLayer()
    {
        if (overlayLayer?.isConnected)
        {
            return overlayLayer;
        }
        overlayLayer = document.createElement("div");
        overlayLayer.id = "aix-clone-douyin-overlay-layer";
        overlayLayer.style.cssText = "position:fixed;inset:0;z-index:2147483000;overflow:visible;pointer-events:none;";
        document.documentElement.appendChild(overlayLayer);
        return overlayLayer;
    }

    function clamp(value, minimum, maximum)
    {
        return Math.min(Math.max(value, minimum), maximum);
    }

    /**
     * 未找到右侧操作栏时, 将按钮放到播放器右侧中上部安全区
     *
     * @param {HTMLElement} container 播放器容器
     * @returns {object} 绝对定位样式
     */
    function getDetailFallbackStyle(container)
    {
        const containerRect = container.getBoundingClientRect();
        const videos = Array.from(container.querySelectorAll("video")).filter(isVisibleElement)
            .map((video) => ({ video, rect: video.getBoundingClientRect() }))
            .filter((entry) => entry.rect.width >= 160 && entry.rect.height >= 160)
            .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);

        if (videos.length && containerRect.width > 0 && containerRect.height > 0 &&
            videos[0].rect.width < containerRect.width * 0.9)
        {
            const videoRect = videos[0].rect;
            const gap = clamp(videoRect.width * 0.115, 44, 120);
            const targetX = videoRect.right + gap;
            const targetY = videoRect.top + clamp(videoRect.height * 0.3, 150, 290);
            return {
                position: "absolute",
                top: `${clamp(targetY - containerRect.top - 20, 10, Math.max(10, containerRect.height - 50))}px`,
                left: `${clamp(targetX - containerRect.left - 20, 10, Math.max(10, containerRect.width - 50))}px`,
                width: "40px",
                height: "40px",
                zIndex: "100"
            };
        }
        return {
            position: "absolute",
            top: "30%",
            left: "67%",
            transform: "translate(-50%, -50%)",
            width: "40px",
            height: "40px",
            zIndex: "100"
        };
    }

    function extractForContainer(container)
    {
        const entry = findAweme(container) || registryMatchesElement(container);
        return {
            entry,
            media: entry?.media?.length ? entry.media : extractDomMedia(container)
        };
    }

    function mountOnContainer(container, options)
    {
        if (!container)
        {
            return;
        }
        const first = extractForContainer(container);
        if (!first.media.length)
        {
            return;
        }
        const identity = first.entry?.id || hashText((first.media[0].urls[0] || location.pathname) + options.type);
        const id = `dy-${options.type}-${identity}`;
        const largeOverlay = isLargeOverlayContainer(container);
        const actionRail = options.preferActionRail || largeOverlay ? findActionRailNear(container) : null;
        const mountContainer = actionRail || (largeOverlay ? getOverlayLayer() : container);
        const placement = actionRail
            ? authorWorksMode ? "action-rail-author" : "action-rail"
            : largeOverlay
                ? authorWorksMode ? "overlay-safe-author" : "overlay-safe"
                : "container";
        let style;
        if (actionRail)
        {
            ensurePositioned(actionRail, true);
            style = {
                position: "absolute",
                top: authorWorksMode ? "-170px" : "-84px",
                left: "50%",
                right: "auto",
                transform: "translateX(-50%)",
                width: "40px",
                height: "40px",
                zIndex: "1000"
            };
        }
        else if (largeOverlay)
        {
            style = getOverlaySafeStyle(authorWorksMode);
        }
        else
        {
            ensurePositioned(container, options.overflowVisible);
            style = typeof options.style === "function" ? options.style(container) : options.style;
        }

        const existing = Array.from(document.querySelectorAll('[data-aix-clone-platform="douyin"]'))
            .find((element) => element.dataset.aixCloneEmbed === id);
        for (const [ownedId, owner] of Array.from(overlayOwners.entries()))
        {
            if (owner === container && ownedId !== id)
            {
                core.api.removeButton(ownedId);
                overlayOwners.delete(ownedId);
            }
        }
        if (existing && (existing.parentElement !== mountContainer || existing.dataset.aixClonePlacement !== placement))
        {
            core.api.removeButton(id);
            if (existing.isConnected)
            {
                existing.remove();
            }
        }

        const host = core.api.mountButton({
            id,
            type: options.type,
            container: mountContainer,
            hover: Boolean(options.hover),
            getItems: () =>
            {
                const latest = extractForContainer(container);
                return latest.media.length ? latest.media : first.media;
            },
            getCurrentImageIndex: (item) => core.api.findCurrentImageIndex(item?.urls, container),
            style
        });
        if (host)
        {
            host.dataset.aixClonePlacement = placement;
            overlayOwners.set(id, container);
        }
        return host?.dataset.aixCloneEmbed || String(id).replace(/[^a-zA-Z0-9_-]/g, "_");
    }

    function textNodeVisible(node)
    {
        const element = node?.parentElement;
        return element && isVisibleElement(element);
    }

    function elementLooksSelected(element)
    {
        let node = element;
        for (let depth = 0; depth < 4 && node; depth += 1)
        {
            if (node.getAttribute?.("aria-selected") === "true" ||
                ["active", "selected", "checked"].includes(node.getAttribute?.("data-state")) ||
                /\b(active|selected|checked)\b/i.test(typeof node.className === "string" ? node.className : ""))
            {
                return true;
            }
            const color = getComputedStyle(node).color || "";
            const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
            if (match)
            {
                const alpha = match[4] === undefined ? 1 : Number(match[4]);
                if (alpha >= 0.8 && Number(match[1]) >= 205 && Number(match[2]) >= 205 && Number(match[3]) >= 205)
                {
                    return true;
                }
            }
            node = node.parentElement;
        }
        return false;
    }

    function hasVisibleText(predicate)
    {
        if (!document.body)
        {
            return false;
        }
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node)
        {
            const text = node.nodeValue.replace(/\s+/g, "");
            if (text && predicate(text) && textNodeVisible(node))
            {
                return node.parentElement;
            }
            node = walker.nextNode();
        }
        return null;
    }

    /**
     * 判断当前右侧面板是否已切换到作者作品列表
     *
     * @returns {boolean} 作者作品面板是否激活
     */
    function isAuthorWorksPanelActive()
    {
        const worksLabel = hasVisibleText((text) => text === "TA的作品" || text === "TA作品");
        if (!worksLabel)
        {
            return false;
        }
        const commentsVisible = Boolean(hasVisibleText((text) =>
            text.includes("全部评论") || text.includes("留下你的精彩评论")));
        if (commentsVisible)
        {
            return false;
        }
        let thumbnailCount = 0;
        const rightBoundary = innerWidth * 0.65;
        for (const image of document.querySelectorAll("img"))
        {
            if (!isVisibleElement(image))
            {
                continue;
            }
            const rect = image.getBoundingClientRect();
            if (rect.left >= rightBoundary && rect.width >= 70 && rect.height >= 90)
            {
                thumbnailCount += 1;
                if (thumbnailCount >= 3)
                {
                    break;
                }
            }
        }
        return elementLooksSelected(worksLabel) || thumbnailCount >= 3;
    }

    /**
     * 判断播放器上下切换按钮是否实际可见
     *
     * @returns {boolean} 上下切换按钮可见时返回 true
     */
    function isVideoSwitcherVisible()
    {
        for (const switcher of document.querySelectorAll(".xgplayer-playswitch"))
        {
            if (!isMostlyInViewport(switcher) || switcher.closest(".positionBox")?.classList.contains("hideChangeVideo"))
            {
                continue;
            }
            const rect = switcher.getBoundingClientRect();
            if (rect.width >= 24 && rect.height >= 48)
            {
                return true;
            }
        }
        return false;
    }

    function clearDouyinButtons(all)
    {
        for (const host of Array.from(document.querySelectorAll('[data-aix-clone-platform="douyin"]')))
        {
            const placement = host.dataset.aixClonePlacement;
            if (!all && placement !== "overlay-safe" && placement !== "overlay-safe-author" &&
                placement !== "action-rail" && placement !== "action-rail-author")
            {
                continue;
            }
            const id = host.dataset.aixCloneEmbed;
            if (id)
            {
                core.api.removeButton(id);
            }
            if (host.isConnected)
            {
                host.remove();
            }
            overlayOwners.delete(id);
        }
        if (overlayLayer && !overlayLayer.querySelector("[data-aix-clone-embed]"))
        {
            overlayLayer.remove();
            overlayLayer = null;
        }
    }

    function pruneDetachedOverlayButtons()
    {
        core.api.pruneDetachedButtons();
        for (const [element] of Array.from(modifiedPositions.entries()))
        {
            if (!element.isConnected)
            {
                modifiedPositions.delete(element);
            }
        }
        const liveButtonIds = new Set(core.api.getButtonIds());
        for (const [id, owner] of Array.from(overlayOwners.entries()))
        {
            if (!owner?.isConnected || !liveButtonIds.has(id))
            {
                overlayOwners.delete(id);
            }
        }
        if (!overlayLayer)
        {
            return;
        }
        for (const [id, owner] of Array.from(overlayOwners.entries()))
        {
            if (!isVisibleElement(owner))
            {
                core.api.removeButton(id);
                overlayOwners.delete(id);
            }
        }
        if (!overlayLayer.querySelector("[data-aix-clone-embed]"))
        {
            overlayLayer.remove();
            overlayLayer = null;
        }
    }

    function scan()
    {
        if (scanning || !document.documentElement)
        {
            return;
        }
        scanning = true;
        try
        {
            const seenButtonIds = new Set();
            if (lastPageUrl !== location.href)
            {
                lastPageUrl = location.href;
                core.api.clearButtons();
                overlayOwners.clear();
                overlayLayer?.remove();
                overlayLayer = null;
            }
            pruneDetachedOverlayButtons();
            authorWorksMode = isAuthorWorksPanelActive() && isVideoSwitcherVisible();
            document.querySelectorAll(".video-detail-container").forEach((container) =>
            {
                const id = mountOnContainer(container, {
                    type: "detail",
                    preferActionRail: true,
                    style: getDetailFallbackStyle
                });
                if (id)
                {
                    seenButtonIds.add(id);
                }
            });
            document.querySelectorAll(".vs-detail-contaier-wrap .leftContainer .YjczwbRZ").forEach((container) =>
            {
                const id = mountOnContainer(container, {
                    type: "vs-detail",
                    style:
                    {
                        position: "absolute",
                        top: "20px",
                        right: "20px",
                        width: "40px",
                        height: "40px",
                        zIndex: "100"
                    }
                });
                if (id)
                {
                    seenButtonIds.add(id);
                }
            });
            const slideModeContainers = Array.from(document.querySelectorAll("#slideMode"));
            const swiperContainers = slideModeContainers.length
                ? []
                : Array.from(document.querySelectorAll(".dySwiperSlide"));
            const backgroundSlides = swiperContainers.filter((container) =>
                container.querySelector(".hiddenImgbackgroundPlugin"));
            const slideContainers = slideModeContainers.length
                ? slideModeContainers
                : backgroundSlides.length
                    ? backgroundSlides
                    : swiperContainers;
            const activeSlideIds = new Set();
            slideContainers.forEach((container) =>
            {
                if (!isMostlyInViewport(container))
                {
                    return;
                }
                if (!container.querySelector(".hiddenImgbackgroundPlugin, video, img"))
                {
                    return;
                }
                const id = mountOnContainer(container, {
                    type: "slide",
                    overflowVisible: true,
                    style:
                    {
                        position: "absolute",
                        top: "20px",
                        right: "20px",
                        width: "40px",
                        height: "40px",
                        zIndex: "100"
                    }
                });
                if (id)
                {
                    activeSlideIds.add(id);
                    seenButtonIds.add(id);
                }
            });
            document.querySelectorAll('[data-aix-clone-platform="douyin"][data-aix-clone-type="slide"]')
                .forEach((host) =>
                {
                    if (activeSlideIds.has(host.dataset.aixCloneEmbed))
                    {
                        return;
                    }
                    const id = host.dataset.aixCloneEmbed;
                    if (id)
                    {
                        core.api.removeButton(id);
                    }
                    if (host.isConnected)
                    {
                        host.remove();
                    }
                });
            const cardSelectors =
            [
                'div[data-e2e="user-post-list"]>ul>li',
                'div[data-e2e="user-like-list"]>ul>li',
                'div[data-e2e="author-card-list"]>div>div>ul>li>div',
                'ul[data-e2e="scroll-list"]>li',
                "#semiTabPanel0 .jingxuanFeedList .discover-video-card-item",
                "#waterFallScrollContainer>div",
                "#search-content-area [data-e2e=\"scroll-list\"] .search-result-card",
                ".search-result-card"
            ].join(",");
            document.querySelectorAll(cardSelectors).forEach((container) =>
            {
                const id = mountOnContainer(container, {
                    type: "card",
                    hover: true,
                    overflowVisible: true,
                    style:
                    {
                        position: "absolute",
                        top: "10px",
                        right: "10px",
                        width: "40px",
                        height: "40px",
                        zIndex: "100"
                    }
                });
                if (id)
                {
                    seenButtonIds.add(id);
                }
            });
            document.querySelectorAll("video").forEach((video) =>
            {
                const container = video.closest(".video-detail-container, .dySwiperSlide, li, article, [data-e2e]") ||
                    video.parentElement?.parentElement;
                if (!container || container.querySelector('[data-aix-clone-platform="douyin"]') ||
                    Array.from(overlayOwners.values()).includes(container))
                {
                    return;
                }
                const id = mountOnContainer(container, {
                    type: "video",
                    hover: true,
                    overflowVisible: true,
                    style:
                    {
                        position: "absolute",
                        top: "10px",
                        right: "10px",
                        width: "40px",
                        height: "40px",
                        zIndex: "100"
                    }
                });
                if (id)
                {
                    seenButtonIds.add(id);
                }
            });
            for (const [id, owner] of Array.from(overlayOwners.entries()))
            {
                if (seenButtonIds.has(id))
                {
                    continue;
                }
                core.api.removeButton(id);
                overlayOwners.delete(id);
                if (!owner?.isConnected)
                {
                    modifiedPositions.delete(owner);
                }
            }
        }
        finally
        {
            scanning = false;
        }
    }

    const scheduleScan = core.api.debounce(scan, 220);

    core.register({
        platform: PLATFORM,
        start(api, addCleanup)
        {
            scan();
            scanTimer = setInterval(scan, 1900);
            observer = new MutationObserver(scheduleScan);
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true
            });
            stopApiObserver = core.api.observeJson({
                shouldObserve: shouldObserveApi,
                onJson: ingestJson
            });
            addCleanup(() =>
            {
                stopApiObserver?.();
                stopApiObserver = null;
            });
        },
        stop()
        {
            clearInterval(scanTimer);
            scanTimer = null;
            observer?.disconnect();
            observer = null;
            stopApiObserver?.();
            stopApiObserver = null;
            for (const [element, original] of modifiedPositions)
            {
                try
                {
                    if (element.dataset.aixClonePositionAdjusted === "1")
                    {
                        element.style.position = original.position;
                        element.style.overflow = original.overflow;
                        delete element.dataset.aixClonePositionAdjusted;
                    }
                }
                catch (error)
                {
                    // 页面节点可能已移除
                }
            }
            modifiedPositions.clear();
            overlayOwners.clear();
            core.api.clearButtons();
            overlayLayer?.remove();
            overlayLayer = null;
        }
    });
})();
