/**
 * @file X / Twitter 页面内嵌下载按钮
 */

(() =>
{
    "use strict";

    const core = globalThis.AixCloneEmbedded;
    if (!core)
    {
        return;
    }

    const PLATFORM = "twitter";
    const TIMELINE_SELECTOR = 'article .css-175oi2r.r-1iusvr4.r-16y2uox.r-1777fci.r-kzbkwu';
    const DETAIL_SELECTOR = ".css-175oi2r.r-18u37iz.r-1udh08x.r-1c4vpko.r-1c7gwzm.r-1ny4l3l";
    const DETAIL_CLASS = "css-175oi2r r-18u37iz r-1udh08x r-1c4vpko r-1c7gwzm r-1ny4l3l";
    const DETAIL_CHILD_SELECTOR = ".css-175oi2r.r-16y2uox.r-1wbh5a2.r-1ny4l3l";
    const TIMELINE_PATH = ["children", 1, 2, "props", "tweet"];
    const DETAIL_PATH = ["children", 0, 2, "props", "children", 4, "props", "children", "props", "tweet"];
    let scanTimer = null;
    let observer = null;
    let scanning = false;
    let stopApiObserver = null;
    const tweetRegistry = new Map();
    const mediaRegistry = new Map();
    const modifiedPositions = new Map();

    function normalizeTweet(raw)
    {
        if (!raw || typeof raw !== "object")
        {
            return null;
        }
        const legacy = raw.legacy && typeof raw.legacy === "object" ? raw.legacy : null;
        if (!legacy)
        {
            return raw;
        }
        return {
            ...legacy,
            ...raw,
            user: raw.user || raw.core?.user || legacy.user,
            full_text: raw.full_text || legacy.full_text || raw.text,
            text: raw.text || legacy.full_text,
            entities: raw.entities || legacy.entities,
            extended_entities: raw.extended_entities || legacy.extended_entities,
            quoted_status: raw.quoted_status || legacy.quoted_status,
            retweeted_status: raw.retweeted_status || legacy.retweeted_status,
            card: raw.card || legacy.card
        };
    }

    function collectTweetMedia(tweet, depth = 0)
    {
        if (!tweet || depth > 3)
        {
            return [];
        }
        const media = [];
        for (const list of [
            tweet.extended_entities?.media,
            tweet.extendedEntities?.media,
            tweet.entities?.media,
            tweet.legacy?.extended_entities?.media,
            tweet.legacy?.entities?.media
        ])
        {
            if (Array.isArray(list))
            {
                media.push(...list);
            }
        }
        const unified = tweet.card?.binding_values?.unified_card?.string_value;
        if (unified)
        {
            try
            {
                const parsed = JSON.parse(unified);
                media.push(...Object.values(parsed.media_entities || {}));
            }
            catch (error)
            {
                // 忽略不可解析的卡片
            }
        }
        if (tweet.quoted_status)
        {
            media.push(...collectTweetMedia(normalizeTweet(tweet.quoted_status), depth + 1));
        }
        if (tweet.retweeted_status)
        {
            media.push(...collectTweetMedia(normalizeTweet(tweet.retweeted_status), depth + 1));
        }
        return media;
    }

    function hasTweetMedia(tweet)
    {
        return collectTweetMedia(tweet).some((media) =>
            media && (media.type === "photo" || media.type === "video" || media.type === "animated_gif"));
    }

    function looksLikeTweet(value, requireMedia = false)
    {
        if (!value || typeof value !== "object")
        {
            return false;
        }
        const tweet = normalizeTweet(value);
        if (!tweet?.id_str && !tweet?.rest_id)
        {
            return false;
        }
        const hasText = typeof tweet.full_text === "string" || typeof tweet.text === "string" ||
            typeof tweet.legacy?.full_text === "string";
        if (requireMedia)
        {
            return hasTweetMedia(tweet);
        }
        return hasText && (hasTweetMedia(tweet) || Boolean(tweet.legacy) || Boolean(tweet.retweeted_status));
    }

    function tweetId(tweet)
    {
        return String(tweet?.id_str || tweet?.rest_id || "");
    }

    function comparableMediaUrl(url)
    {
        const normalized = typeof url === "string" ? url.replace(/^\/\//, "https://") : "";
        if (!normalized)
        {
            return "";
        }
        try
        {
            const parsed = new URL(normalized);
            return `${parsed.hostname.toLowerCase()}${parsed.pathname}`;
        }
        catch (error)
        {
            return normalized.split("?")[0];
        }
    }

    function registerTweet(raw)
    {
        const tweet = normalizeTweet(raw);
        const id = tweetId(tweet);
        if (!id || !hasTweetMedia(tweet))
        {
            return;
        }
        tweetRegistry.set(id, tweet);
        for (const media of collectTweetMedia(tweet))
        {
            for (const key of [media?.media_url_https, media?.mediaUrl, media?.url])
            {
                const comparable = comparableMediaUrl(key);
                if (comparable)
                {
                    mediaRegistry.set(comparable, tweet);
                }
            }
        }
        if (tweetRegistry.size > 1000)
        {
            tweetRegistry.delete(tweetRegistry.keys().next().value);
        }
    }

    function lookupRegisteredTweet(tweet)
    {
        return tweetRegistry.get(tweetId(tweet)) || tweet;
    }

    function ingestGraphqlJson(data)
    {
        try
        {
            const matches = core.api.collectMatchingObjects(data, (value) => looksLikeTweet(value, true), {
                maxNodes: 12000,
                maxDepth: 12
            });
            for (const match of matches)
            {
                registerTweet(match);
            }
            if (matches.length)
            {
                scheduleScan();
            }
        }
        catch (error)
        {
            // 非推文 GraphQL 响应直接忽略
        }
    }

    function findRegisteredTweetForArticle(article)
    {
        if (!article)
        {
            return null;
        }
        const urls = [];
        for (const image of article.querySelectorAll("img"))
        {
            urls.push(image.currentSrc, image.src);
        }
        for (const video of article.querySelectorAll("video"))
        {
            urls.push(video.poster);
        }
        for (const url of urls)
        {
            const comparable = comparableMediaUrl(url);
            if (comparable && mediaRegistry.has(comparable))
            {
                return mediaRegistry.get(comparable);
            }
        }
        return null;
    }

    function pathValue(root, path)
    {
        let current = root;
        for (const key of path)
        {
            if (current == null)
            {
                return null;
            }
            current = current[key];
        }
        return current;
    }

    function findTweet(element, exactPath)
    {
        const entries = core.api.findReactEntries(element);
        for (const entry of entries)
        {
            if (entry.key.startsWith("__reactProps$"))
            {
                const exact = normalizeTweet(pathValue(entry.value, exactPath));
                if (looksLikeTweet(exact, true))
                {
                    return lookupRegisteredTweet(exact);
                }
            }
        }
        for (const entry of entries)
        {
            if (entry.key.startsWith("__reactProps$"))
            {
                const found = core.api.walkObject(entry.value, (value) => looksLikeTweet(value, true) ? lookupRegisteredTweet(normalizeTweet(value)) : null, {
                    maxNodes: 5000,
                    maxDepth: 14
                });
                if (found)
                {
                    return found;
                }
            }
        }
        for (const entry of entries)
        {
            if (!entry.key.startsWith("__reactFiber$"))
            {
                continue;
            }
            let fiber = entry.value;
            for (let depth = 0; depth < 30 && fiber; depth += 1)
            {
                for (const props of [fiber.memoizedProps, fiber.pendingProps])
                {
                    if (!props || typeof props !== "object")
                    {
                        continue;
                    }
                    const exact = normalizeTweet(pathValue(props, exactPath));
                    if (looksLikeTweet(exact, true))
                    {
                        return lookupRegisteredTweet(exact);
                    }
                    const found = core.api.walkObject(props, (value) => looksLikeTweet(value, true) ? lookupRegisteredTweet(normalizeTweet(value)) : null, {
                        maxNodes: 1600,
                        maxDepth: 10
                    });
                    if (found)
                    {
                        return found;
                    }
                }
                fiber = fiber.return;
            }
        }
        return null;
    }

    function normalizeMediaUrl(url)
    {
        if (typeof url !== "string" || !/^https?:|^\/\//i.test(url))
        {
            return "";
        }
        return url.replace(/^\/\//, "https://");
    }

    function upgradeTwitterImageUrl(url)
    {
        const normalized = normalizeMediaUrl(url);
        if (!normalized || !/pbs\.twimg\.com\/media\//i.test(normalized))
        {
            return normalized;
        }
        try
        {
            const parsed = new URL(normalized);
            parsed.searchParams.set("name", "orig");
            return parsed.toString();
        }
        catch (error)
        {
            return normalized;
        }
    }

    /**
     * X React 数据不可用时, 从当前帖子 DOM 中的图片和视频元素生成下载选项
     *
     * @param {HTMLElement} article 帖子容器
     * @returns {object[]} 媒体列表
     */
    function extractXDomMedia(article)
    {
        if (!article)
        {
            return [];
        }
        const base = core.api.sanitizeFilename(`${document.title || "X"}-${article.querySelector('[data-testid="User-Name"]')?.textContent?.trim() || "media"}`, "x-media", 82);
        const result = [];
        const images = [];
        const imageSelector = [
            'img[src*="pbs.twimg.com/media/"]',
            'img[src*="pbs.twimg.com/ext_tw_video_thumb/"]',
            'img[src*="pbs.twimg.com/tweet_video_thumb/"]'
        ].join(", ");
        for (const image of Array.from(article.querySelectorAll(imageSelector)).slice(0, 12))
        {
            const url = upgradeTwitterImageUrl(image.currentSrc || image.src);
            if (url && !images.includes(url))
            {
                images.push(url);
            }
        }
        if (images.length)
        {
            result.push({
                type: "image",
                urls: images,
                multi: true,
                format: core.api.urlExtension(images[0]) || "jpg",
                filename: `${base}_Images`
            });
        }
        for (const video of Array.from(article.querySelectorAll("video")).slice(0, 4))
        {
            const poster = normalizeMediaUrl(video.poster || video.getAttribute("poster") || "");
            if (poster && !images.includes(poster))
            {
                images.push(poster);
                if (result.length === 1 && result[0].type === "image")
                {
                    result[0].urls = [...images];
                }
                else
                {
                    result.push({
                        type: "image",
                        urls: [poster],
                        multi: false,
                        format: core.api.urlExtension(poster) || "jpg",
                        filename: `${base}_Preview`
                    });
                }
            }
        }
        for (const video of Array.from(article.querySelectorAll("video")).slice(0, 4))
        {
            const candidates = [video.currentSrc, video.src, ...Array.from(video.querySelectorAll("source")).map((source) => source.src)]
                .map(normalizeMediaUrl)
                .filter((url) => url && !url.startsWith("blob:"));
            if (!candidates.length)
            {
                continue;
            }
            result.push({
                type: "video",
                urls: Array.from(new Set(candidates)),
                format: core.api.urlExtension(candidates[0]) || "mp4",
                filename: base,
                hasSound: true
            });
            break;
        }
        return core.api.normalizeItems(result);
    }

    function findActionBar(article)
    {
        const group = article.querySelector('[role="group"]');
        if (group)
        {
            return group;
        }
        const reply = article.querySelector('[aria-label*="回复"], [aria-label*="Reply"], [data-testid="reply"]');
        return reply?.parentElement || null;
    }

    function resolutionLabel(value)
    {
        const text = String(value || "").toLowerCase();
        const match = text.match(/(\d+)\s*[x×*]\s*(\d+)/);
        let height = 0;
        if (match)
        {
            height = Math.min(Number(match[1]), Number(match[2]));
        }
        else
        {
            const p = text.match(/(\d+)p/);
            height = p ? Number(p[1]) : 0;
        }
        if (!height)
        {
            return String(value || "");
        }
        const levels =
        [
            [120, "120p"],
            [144, "144p"],
            [240, "240p"],
            [360, "360p"],
            [480, "480p"],
            [540, "540p"],
            [720, "720p"],
            [1080, "1080p"],
            [1440, "1440p"],
            [2160, "4K"],
            [4320, "8K"]
        ];
        let label = `${height}p`;
        for (const [minimum, name] of levels)
        {
            if (height >= minimum)
            {
                label = name;
            }
        }
        return label;
    }

    function extractXMedia(rawTweet)
    {
        const tweet = normalizeTweet(rawTweet);
        if (!tweet)
        {
            return [];
        }
        const id = String(tweet.id_str || tweet.rest_id || "");
        if (!id)
        {
            return [];
        }
        const authorName = tweet.user?.name ||
            tweet.core?.user_results?.result?.core?.name ||
            tweet.core?.user_results?.result?.legacy?.name ||
            "X";
        const text = tweet.full_text || tweet.text || tweet.legacy?.full_text || tweet.legacy?.text || id;
        const base = core.api.sanitizeFilename(`${authorName}-${core.api.truncateText(text, 20)}`, `x-${id}`, 92);
        const videos = new Map();
        const images = [];
        let cover = null;
        let videoSeen = false;

        const addCover = (media) =>
        {
            if (cover || !media?.media_url_https)
            {
                return;
            }
            const url = media.media_url_https.replace(/^\/\//, "https://");
            cover = {
                type: "cover",
                urls: [url],
                format: core.api.urlExtension(url) || "jpg",
                filename: `${base}_Cover`
            };
        };

        const addVideoVariant = (variant, media, isGif = false) =>
        {
            if (!variant?.url)
            {
                return;
            }
            const url = variant.url.replace(/^\/\//, "https://");
            const original = url.match(/(\d+)x(\d+)/);
            const resolution = original ? resolutionLabel(`${original[1]}x${original[2]}`) : "视频";
            const bitrate = Number(variant.bitrate) || 0;
            const existing = videos.get(resolution);
            if (existing && !isGif && existing.bitrate >= bitrate)
            {
                return;
            }
            const rateLabel = bitrate ? `_${Math.round(bitrate / 1000)}kbps` : "";
            videos.set(resolution, {
                type: "video",
                urls: [url],
                format: core.api.urlExtension(url) || "mp4",
                filename: isGif ? `${base}_GIF` : `${base}${rateLabel}_${resolution}`,
                resolution,
                bitrate,
                hasSound: true
            });
        };

        const addPhoto = (media) =>
        {
            if (media?.type === "photo" && media.media_url_https)
            {
                images.push(media.media_url_https.replace(/^\/\//, "https://"));
            }
        };

        const processMedia = (mediaList) =>
        {
            if (!Array.isArray(mediaList) || !mediaList.length)
            {
                return;
            }
            for (const media of mediaList)
            {
                if (!media)
                {
                    continue;
                }
                addCover(media);
                if (media.type === "video")
                {
                    if (videoSeen)
                    {
                        continue;
                    }
                    videoSeen = true;
                    const variants = (media.video_info?.variants || media.videoInfo?.variants || [])
                        .filter((variant) => variant.content_type === "video/mp4" && variant.url)
                        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
                    for (const variant of variants)
                    {
                        addVideoVariant(variant, media, false);
                    }
                }
                else if (media.type === "animated_gif")
                {
                    if (videoSeen)
                    {
                        continue;
                    }
                    videoSeen = true;
                    const variant = (media.video_info?.variants || media.videoInfo?.variants || [])
                        .find((entry) => entry.content_type === "video/mp4" && entry.url);
                    if (variant)
                    {
                        addVideoVariant(variant, media, true);
                    }
                }
                else
                {
                    addPhoto(media);
                }
            }
        };

        processMedia(tweet.extended_entities?.media || tweet.entities?.media || []);
        const unifiedCard = tweet.card?.binding_values?.unified_card?.string_value;
        if (unifiedCard)
        {
            try
            {
                const parsed = JSON.parse(unifiedCard);
                processMedia(Object.values(parsed.media_entities || {}));
            }
            catch (error)
            {
                // 忽略无法解析的推广卡片
            }
        }
        if (tweet.quoted_status)
        {
            const quoted = normalizeTweet(tweet.quoted_status);
            processMedia(quoted?.extended_entities?.media || quoted?.entities?.media || []);
        }

        const result = Array.from(videos.values());
        if (cover && !images.length)
        {
            result.push(cover);
        }
        const uniqueImages = Array.from(new Set(images));
        if (uniqueImages.length)
        {
            result.push({
                type: "image",
                urls: uniqueImages,
                multi: true,
                format: core.api.urlExtension(uniqueImages[0]) || "jpg",
                filename: `${base}_Images`
            });
        }
        if (!result.length && tweet.retweeted_status)
        {
            return extractXMedia(tweet.retweeted_status);
        }
        return result;
    }

    function ensurePositioned(element)
    {
        if (!element || !(element instanceof HTMLElement))
        {
            return;
        }
        const style = getComputedStyle(element);
        if (style.position === "static")
        {
            if (!modifiedPositions.has(element))
            {
                modifiedPositions.set(element, element.style.position);
            }
            element.style.position = "relative";
        }
    }

    function mountForTweet(container, tweet, config)
    {
        if (!container || !tweet || container.closest('[aria-modal="true"]') && config.allowModal !== true)
        {
            return;
        }
        const id = String(tweet.id_str || tweet.rest_id || "");
        if (!id || container.querySelector(`[data-aix-clone-embed="${config.id}"]`))
        {
            return;
        }
        const media = extractXMedia(tweet);
        if (!media.length)
        {
            return;
        }
        ensurePositioned(container);
        core.api.mountButton({
            id: config.id,
            type: config.type,
            container,
            getItems: () => extractXMedia(findTweet(config.tweetRoot || container, config.path || DETAIL_PATH) || tweet),
            style: config.style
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
            document.querySelectorAll(TIMELINE_SELECTOR).forEach((container) =>
            {
                if (container.closest('[aria-modal="true"]') || container.querySelector("[data-aix-clone-embed]"))
                {
                    return;
                }
                const tweet = findTweet(container, TIMELINE_PATH);
                if (!tweet?.id_str)
                {
                    return;
                }
                mountForTweet(container, tweet, {
                    id: `x-timeline-${tweet.id_str}`,
                    type: "timeline",
                    style:
                    {
                        position: "absolute",
                        left: "-50px",
                        top: "70px",
                        width: "40px",
                        height: "40px"
                    }
                });
            });

            document.querySelectorAll(DETAIL_SELECTOR).forEach((container) =>
            {
                if (container.className !== DETAIL_CLASS || container.closest('[aria-modal="true"]') ||
                    container.querySelector("[data-aix-clone-embed]"))
                {
                    return;
                }
                const root = container.querySelector(DETAIL_CHILD_SELECTOR);
                if (!root)
                {
                    return;
                }
                const tweet = findTweet(root, DETAIL_PATH);
                if (!tweet?.id_str)
                {
                    return;
                }
                mountForTweet(container, tweet, {
                    id: `x-detail-${tweet.id_str}`,
                    type: "detail",
                    tweetRoot: root,
                    path: DETAIL_PATH,
                    style:
                    {
                        position: "absolute",
                        right: "10px",
                        top: "50px",
                        width: "40px",
                        height: "40px"
                    }
                });
            });

            document.querySelectorAll('article[data-testid="tweet"], [data-testid="tweet"], article').forEach((article, index) =>
            {
                if (article.querySelector("[data-aix-clone-embed]"))
                {
                    return;
                }
                const actionBar = findActionBar(article);
                if (!actionBar)
                {
                    return;
                }
                const tweet = findTweet(article, TIMELINE_PATH) || findRegisteredTweetForArticle(article);
                const resolvedTweetId = tweetId(tweet);
                const id = `x-inline-${resolvedTweetId || `dom-${index}`}`;
                const extractedMedia = tweet ? extractXMedia(tweet) : [];
                const media = extractedMedia.length ? extractedMedia : extractXDomMedia(article);
                if (!media.length)
                {
                    return;
                }
                core.api.mountButton({
                    id,
                    type: "inline",
                    container: actionBar,
                    getItems: () =>
                    {
                        const latestTweet = findTweet(article, TIMELINE_PATH) ||
                            findRegisteredTweetForArticle(article) ||
                            tweet;
                        const latestMedia = latestTweet ? extractXMedia(latestTweet) : [];
                        return latestMedia.length ? latestMedia : extractXDomMedia(article);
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
                        marginRight: "8px"
                    }
                });
            });
        }
        finally
        {
            scanning = false;
        }
    }

    const scheduleScan = core.api.debounce(scan, 260);

    core.register({
        platform: PLATFORM,
        start(api, addCleanup)
        {
            scan();
            scanTimer = setInterval(scan, 2500);
            observer = new MutationObserver(scheduleScan);
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true
            });
            stopApiObserver = core.api.observeJson({
                shouldObserve: (url) => /\/i\/api\/graphql\/|\/graphql\/|\/i\/api\//i.test(String(url || "")),
                onJson: ingestGraphqlJson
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
                    element.style.position = originalPosition;
                }
                catch (error)
                {
                    // 页面节点可能已移除
                }
            }
            modifiedPositions.clear();
            tweetRegistry.clear();
            mediaRegistry.clear();
            core.api.clearButtons();
        }
    });
})();
