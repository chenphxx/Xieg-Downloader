/**
 * @file TikTok 页面内嵌下载按钮
 */

(() =>
{
    "use strict";

    const core = globalThis.AixCloneEmbedded;
    if (!core)
    {
        return;
    }

    const PLATFORM = "tiktok";
    const API_PATTERNS =
    [
        "/api/post/item_list",
        "/api/trending/topics/info",
        "/api/explore/item_list",
        "/api/search/",
        "/api/challenge/item_list",
        "/api/item/detail",
        "/api/comment/list",
        "/api/creator/item_list",
        "/api/favorite/item_list",
        "/api/collection/item_list",
        "/api/recommend/item_list",
        "/api/preload/item_list",
        "/api/friends/item_list",
        "/api/following/item_list",
        "/api/repost/item_list",
        "/api/related/item_list"
    ];

    const registry = new Map();
    const modifiedPositions = new Map();
    let observer = null;
    let scanTimer = null;
    let scanning = false;
    let stopApiObserver = null;

    function unwrapItem(value)
    {
        if (value?.item && typeof value.item === "object")
        {
            return value.item;
        }
        return value;
    }

    function itemId(value)
    {
        const item = unwrapItem(value);
        const id = item?.id ?? item?.aweme_id ?? item?.item_id;
        return id === undefined || id === null ? "" : String(id);
    }

    function looksLikeItem(value)
    {
        if (!value || typeof value !== "object")
        {
            return false;
        }
        const item = unwrapItem(value);
        if (!item || !itemId(item))
        {
            return false;
        }
        const hasVideo = item.video && typeof item.video === "object" &&
            Boolean(item.video.playAddr || item.video.playApi || item.video.bitrateInfo || item.video.bitRateList ||
                item.video.id || item.video.cover || item.video.duration);
        const hasImages = Array.isArray(item.imagePost?.images) || Array.isArray(item.images);
        const hasContext = Boolean(item.desc || item.author || item.stats || item.music || item.imagePost);
        return (hasVideo && hasContext) || (hasImages && hasContext);
    }

    function collectItem(value)
    {
        return looksLikeItem(value) ? unwrapItem(value) : null;
    }

    function registerItem(raw)
    {
        const item = collectItem(raw);
        const id = itemId(item);
        if (!item || !id)
        {
            return;
        }
        registry.set(id, item);
        if (registry.size > 600)
        {
            registry.delete(registry.keys().next().value);
        }
    }

    function ingestJson(data)
    {
        try
        {
            const matches = core.api.collectMatchingObjects(data, looksLikeItem, {
                maxNodes: 8000,
                maxDepth: 9
            });
            for (const match of matches)
            {
                registerItem(match);
            }
            if (matches.length)
            {
                scheduleScan();
            }
        }
        catch (error)
        {
            // 非目标接口数据直接忽略
        }
    }

    function shouldObserveApi(url)
    {
        if (!url || !/tiktok\.com/i.test(location.hostname + url))
        {
            return false;
        }
        return API_PATTERNS.some((pattern) => String(url).includes(pattern));
    }

    function findReactItem(element)
    {
        const found = core.api.walkObject(element, (value) =>
        {
            return looksLikeItem(value) ? unwrapItem(value) : null;
        }, {
            maxNodes: 2500,
            maxDepth: 12
        });
        if (found)
        {
            return registry.get(itemId(found)) || found;
        }
        for (const entry of core.api.findReactEntries(element))
        {
            const nested = core.api.walkObject(entry.value, (value) =>
            {
                return looksLikeItem(value) ? unwrapItem(value) : null;
            }, {
                maxNodes: 3500,
                maxDepth: 14
            });
            if (nested)
            {
                return registry.get(itemId(nested)) || nested;
            }
        }
        return null;
    }

    function normalizeUrlList(value)
    {
        const list = Array.isArray(value) ? value : [value];
        const result = [];
        for (const raw of list)
        {
            let url = raw;
            if (url && typeof url === "object")
            {
                url = url.Src || url.src || url.Url || url.url || url.urlList?.[0] || url.UrlList?.[0];
            }
            if (typeof url === "string")
            {
                url = url.trim().replace(/^\/\//, "https://");
                if (/^https?:/i.test(url) && !result.includes(url))
                {
                    result.push(url);
                }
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

    function extractTikTokMedia(rawItem)
    {
        const item = unwrapItem(rawItem);
        if (!item)
        {
            return [];
        }
        const id = itemId(item) || Date.now().toString();
        const desc = item.desc || item.title || "";
        const author = item.author?.uniqueId || item.author?.nickname || item.author?.name || "tiktok";
        const base = core.api.sanitizeFilename(`${author}-${core.api.truncateText(desc || id, 20)}`, `tiktok-${id}`, 92);
        const result = [];
        const video = item.video || {};
        const qualityMap = new Map();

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
            const existing = qualityMap.get(label || `${urls[0]}`);
            if (existing && existing.size >= size && existing.bitrate >= bitrate)
            {
                return;
            }
            qualityMap.set(label || `${urls[0]}`, {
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

        const bitrateInfo = Array.isArray(video.bitrateInfo) ? video.bitrateInfo :
            Array.isArray(video.bitRateList) ? video.bitRateList : [];
        for (const entry of bitrateInfo)
        {
            const address = entry.PlayAddr || entry.playAddr || entry;
            const urls = normalizeUrlList(address.UrlList || address.urlList || entry.playApi || entry.url);
            addVideo({
                urls,
                width: address.Width || entry.Width || entry.width,
                height: address.Height || entry.Height || entry.height,
                size: address.DataSize || entry.DataSize || entry.dataSize,
                bitrate: entry.Bitrate || entry.bitrate
            });
        }
        if (!qualityMap.size)
        {
            const urls = normalizeUrlList(video.playAddr || video.playApi || video.downloadAddr || video.download_addr || video.url);
            addVideo({
                urls,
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

        const cover = video.cover || video.originCover || video.dynamicCover || video.origin_cover?.url_list?.[0];
        if (typeof cover === "string" && /^https?:|^\/\//i.test(cover))
        {
            const url = cover.replace(/^\/\//, "https://");
            result.push({
                type: "cover",
                urls: [url],
                format: core.api.urlExtension(url) || "jpg",
                filename: `${base}_Cover`
            });
        }

        const music = item.music?.playUrl || item.music?.play_url || item.music?.url;
        if (typeof music === "string" && /^https?:|^\/\//i.test(music))
        {
            const url = music.replace(/^\/\//, "https://");
            result.push({
                type: "music",
                urls: [url],
                format: core.api.urlExtension(url) || "mp3",
                filename: `${base}_Music`
            });
        }

        const images = Array.isArray(item.imagePost?.images) ? item.imagePost.images :
            Array.isArray(item.images) ? item.images : [];
        const imageUrls = [];
        for (const image of images)
        {
            const list = image?.imageURL?.urlList || image?.urlList || image?.url_list || [];
            const candidates = normalizeUrlList(list);
            if (!candidates.length)
            {
                continue;
            }
            const preferred = candidates.find((url) => /\.(jpe?g|png)(\?|$)/i.test(url)) || candidates[0];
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
        const title = core.api.sanitizeFilename(document.title || "tiktok", "tiktok", 70);
        if (!container)
        {
            return result;
        }
        for (const video of Array.from(container.querySelectorAll("video")).slice(0, 6))
        {
            const urls = normalizeUrlList([video.currentSrc, video.src, ...Array.from(video.querySelectorAll("source")).map((source) => source.src)])
                .filter((url) => !url.startsWith("blob:"));
            if (!urls.length)
            {
                continue;
            }
            const label = resolutionLabel(video.videoWidth || video.clientWidth, video.videoHeight || video.clientHeight);
            result.push({
                type: "video",
                urls,
                format: core.api.urlExtension(urls[0]) || "mp4",
                filename: `${title}${label ? `_${label}` : ""}`,
                resolution: label,
                hasSound: true
            });
            if (video.poster)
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
        if (!result.some((item) => item.type === "video"))
        {
            const imageUrls = [];
            for (const image of Array.from(container.querySelectorAll("img")).slice(0, 30))
            {
                const src = image.currentSrc || image.src;
                if (src && /^https?:/i.test(src) && (image.naturalWidth >= 240 || image.naturalHeight >= 240) &&
                    !/avatar|profile|icon/i.test(`${image.alt} ${image.className}`) && !imageUrls.includes(src))
                {
                    imageUrls.push(src);
                }
            }
            if (imageUrls.length)
            {
                result.push({
                    type: "image",
                    urls: imageUrls.slice(0, 12),
                    multi: true,
                    format: core.api.urlExtension(imageUrls[0]) || "jpg",
                    filename: `${title}_Images`
                });
            }
        }
        return result;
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
        for (const item of registry.values())
        {
            const media = extractTikTokMedia(item);
            for (const entry of media)
            {
                if (entry.urls.some((url) =>
                {
                    const key = comparable(url);
                    return sourceKeys.has(key) ||
                        cleanSources.some((source) => source === url || source.startsWith(url) || url.startsWith(source));
                }))
                {
                    return item;
                }
            }
        }
        return null;
    }

    function ensurePositioned(element)
    {
        if (!element || !(element instanceof HTMLElement))
        {
            return;
        }
        if (getComputedStyle(element).position === "static")
        {
            if (!modifiedPositions.has(element))
            {
                modifiedPositions.set(element, element.style.position);
                element.dataset.aixClonePositionAdjusted = "1";
            }
            element.style.position = "relative";
        }
    }

    function getDetailItem()
    {
        try
        {
            const universal = window.__$UNIVERSAL_DATA$__?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
            if (looksLikeItem(universal))
            {
                registerItem(universal);
                return universal;
            }
        }
        catch (error)
        {
            // 页面未使用该全局数据结构
        }
        try
        {
            const moduleItem = window.SIGI_STATE?.ItemModule ? Object.values(window.SIGI_STATE.ItemModule).find(looksLikeItem) : null;
            if (moduleItem)
            {
                registerItem(moduleItem);
                return moduleItem;
            }
        }
        catch (error)
        {
            // 页面未使用该全局数据结构
        }
        return null;
    }

    function mountDetail(container)
    {
        if (!container || container.querySelector('[data-aix-clone-platform="tiktok"]'))
        {
            return;
        }
        let item = findReactItem(container) || getDetailItem();
        if (!item)
        {
            const root = container.closest("article, main, body") || document.body;
            item = registryMatchesElement(root) || findReactItem(root);
        }
        const media = item ? extractTikTokMedia(item) : extractDomMedia(container.parentElement || container);
        if (!media.length)
        {
            return;
        }
        const id = `tt-detail-${item ? itemId(item) : core.api.truncateText(core.api.sanitizeFilename(document.title), 28)}`;
        core.api.mountButton({
            id,
            type: "detail",
            container,
            getItems: () =>
            {
                const latest = findReactItem(container) || getDetailItem() || item;
                return latest ? extractTikTokMedia(latest) : extractDomMedia(container.parentElement || container);
            },
            style:
            {
                position: "relative",
                display: "inline-flex",
                width: "40px",
                height: "40px",
                flex: "0 0 40px",
                alignItems: "center",
                justifyContent: "center",
                order: "-1",
                marginBottom: "10px"
            }
        });
    }

    function mountRightBar(article)
    {
        if (!article || article.querySelector('[data-aix-clone-platform="tiktok"]'))
        {
            return;
        }
        const actionBar = article.querySelector('section[class*="SectionActionBarContainer"]');
        if (!actionBar || !article.querySelector('div[class*="BasePlayerContainer"]'))
        {
            return;
        }
        const item = findReactItem(actionBar) || findReactItem(article) || registryMatchesElement(article);
        const media = item ? extractTikTokMedia(item) : extractDomMedia(article);
        if (!media.length)
        {
            return;
        }
        const id = `tt-rightbar-${item ? itemId(item) : core.api.truncateText(core.api.sanitizeFilename(document.title), 28)}`;
        core.api.mountButton({
            id,
            type: "rightbar",
            container: actionBar,
            getItems: () => extractTikTokMedia(findReactItem(actionBar) || findReactItem(article) || item),
            style:
            {
                position: "relative",
                display: "inline-flex",
                width: "40px",
                height: "40px",
                flex: "0 0 40px",
                alignItems: "center",
                justifyContent: "center",
                order: "-1",
                marginBottom: "10px"
            }
        });
    }

    function mountPlayerCard(player)
    {
        if (!player)
        {
            return;
        }
        const card = player.closest('[data-e2e], article[class*="ArticleItemContainer"], article, [class*="DivItemContainer"], li') || player;
        if (card.querySelector('[data-aix-clone-platform="tiktok"]'))
        {
            return;
        }
        const item = findReactItem(player) || findReactItem(card) || registryMatchesElement(card);
        const media = item ? extractTikTokMedia(item) : extractDomMedia(card);
        if (!media.length)
        {
            return;
        }
        ensurePositioned(card);
        const id = `tt-card-${item ? itemId(item) : core.api.truncateText(core.api.sanitizeFilename(location.pathname + document.title), 28)}`;
        core.api.mountButton({
            id,
            type: "card",
            container: card,
            hover: true,
            getItems: () => extractTikTokMedia(findReactItem(player) || findReactItem(card) || item),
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
            document.querySelectorAll('div[class*="DivActionItemContainer"]').forEach(mountDetail);
            document.querySelectorAll('article[class*="ArticleItemContainer"]').forEach(mountRightBar);
            document.querySelectorAll('div[class*="DivPlayerContainer"]').forEach((player) =>
            {
                if (player.closest('div[class*="DivActionItemContainer"]'))
                {
                    return;
                }
                mountPlayerCard(player);
            });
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
            scanTimer = setInterval(scan, 1600);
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
            for (const [element, originalPosition] of modifiedPositions)
            {
                try
                {
                    if (element.dataset.aixClonePositionAdjusted === "1")
                    {
                        element.style.position = originalPosition;
                        delete element.dataset.aixClonePositionAdjusted;
                    }
                }
                catch (error)
                {
                    // 节点可能已从页面移除
                }
            }
            modifiedPositions.clear();
            core.api.clearButtons();
        }
    });
})();
