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
            const hostname = parsed.hostname.toLowerCase();
            let pathname = parsed.pathname;
            if (hostname === "pbs.twimg.com" &&
                /\/(?:media|amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)\//i.test(pathname))
            {
                // X 页面使用 Imgix 的无扩展名 URL, GraphQL 中同一张图通常带 .jpg 后缀
                pathname = pathname.replace(/\.(?:gif|jpe?g|png|webp)$/i, "");
            }
            return `${hostname}${pathname}`;
        }
        catch (error)
        {
            return normalized.split("?")[0];
        }
    }

    function stableHash(value)
    {
        let hash = 2166136261;
        for (let index = 0; index < value.length; index += 1)
        {
            hash ^= value.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }

    function isVideoVariant(value)
    {
        return Boolean(value && typeof value === "object" &&
            value.url && /^https?:|^\/\//i.test(String(value.url)) &&
            (/mp4/i.test(String(value.content_type || value.contentType || value.container || value.format || "")) ||
                /\.mp4(?:\?|$)/i.test(String(value.url))));
    }

    function mediaUrl(media)
    {
        return media?.media_url_https || media?.mediaUrl || media?.media_url || "";
    }

    function mediaVariants(media)
    {
        const variants = media?.video_info?.variants || media?.videoInfo?.variants || media?.variants;
        return Array.isArray(variants) ? variants : [];
    }

    function isMediaDescriptor(value)
    {
        if (!value || typeof value !== "object" || !["video", "animated_gif", "photo"].includes(value.type))
        {
            return false;
        }
        if (value.media_url_https || value.mediaUrl || value.media_url)
        {
            return true;
        }
        return mediaVariants(value).some(isVideoVariant);
    }

    function syntheticTweetFromMedia(media)
    {
        const firstVariant = mediaVariants(media).find(isVideoVariant);
        const identity = media.media_key || media.mediaKey || media.id_str ||
            comparableMediaUrl(mediaUrl(media) || firstVariant?.url || JSON.stringify(media.id || "media"));
        const id = String(identity || stableHash(JSON.stringify(media)));
        return {
            id_str: id,
            full_text: "X media",
            user: { name: "X" },
            extended_entities: { media: [media] }
        };
    }

    function registerMediaKeys(media, tweet)
    {
        const keys = [
            mediaUrl(media),
            media?.url,
            ...mediaVariants(media).filter(isVideoVariant).map((variant) => variant.url)
        ];
        for (const key of keys)
        {
            const comparable = comparableMediaUrl(key);
            if (comparable)
            {
                mediaRegistry.set(comparable, tweet);
            }
        }
    }

    function registerMediaDescriptor(media)
    {
        if (!isMediaDescriptor(media))
        {
            return null;
        }
        const tweet = syntheticTweetFromMedia(media);
        const registered = lookupRegisteredTweet(tweet);
        if (registered !== tweet)
        {
            return registered;
        }
        tweetRegistry.set(tweetId(tweet), tweet);
        registerMediaKeys(media, tweet);
        return tweet;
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
            registerMediaKeys(media, tweet);
        }
        if (tweetRegistry.size > 1000)
        {
            tweetRegistry.delete(tweetRegistry.keys().next().value);
        }
    }

    function lookupRegisteredTweet(tweet)
    {
        const byId = tweetRegistry.get(tweetId(tweet));
        if (byId)
        {
            return byId;
        }
        for (const media of collectTweetMedia(normalizeTweet(tweet)))
        {
            for (const key of [
                mediaUrl(media),
                media?.url,
                ...mediaVariants(media).filter(isVideoVariant).map((variant) => variant.url)
            ])
            {
                const registered = mediaRegistry.get(comparableMediaUrl(key));
                if (registered)
                {
                    return registered;
                }
            }
        }
        return tweet;
    }

    function ingestGraphqlJson(data)
    {
        try
        {
            const matches = core.api.collectMatchingObjects(data, (value) => looksLikeTweet(value, true), {
                maxNodes: 24000,
                maxDepth: 15
            });
            for (const match of matches)
            {
                registerTweet(match);
            }
            const descriptors = core.api.collectMatchingObjects(data, isMediaDescriptor, {
                maxNodes: 30000,
                maxDepth: 16
            });
            for (const descriptor of descriptors)
            {
                registerMediaDescriptor(descriptor);
            }
            if (matches.length || descriptors.length)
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
        for (const element of article.querySelectorAll('[style*="background"], [data-testid="videoPlayer"], [data-testid="videoComponent"]'))
        {
            try
            {
                const background = getComputedStyle(element).backgroundImage || "";
                for (const match of background.matchAll(/url\(["']?([^"')]+)["']?\)/g))
                {
                    urls.push(match[1]);
                }
            }
            catch (error)
            {
                // 忽略不可读取样式的节点
            }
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

    function genericTweetFromProps(props)
    {
        if (!props || typeof props !== "object")
        {
            return null;
        }
        const descriptor = core.api.walkObject(props, (value) => isMediaDescriptor(value) ? value : null, {
            maxNodes: 1800,
            maxDepth: 11
        });
        if (descriptor)
        {
            return lookupRegisteredTweet(syntheticTweetFromMedia(descriptor));
        }
        const variant = core.api.walkObject(props, (value) => isVideoVariant(value) ? value : null, {
            maxNodes: 1800,
            maxDepth: 12
        });
        if (variant)
        {
            return lookupRegisteredTweet(syntheticTweetFromMedia({
                type: "video",
                video_info: { variants: [variant] }
            }));
        }
        return null;
    }

    function findGenericMediaTweet(element)
    {
        const candidates = [];
        const addCandidate = (candidate) =>
        {
            if (candidate instanceof Element && !candidates.includes(candidate))
            {
                candidates.push(candidate);
            }
        };
        addCandidate(element);
        if (element instanceof Element)
        {
            addCandidate(element.querySelector("video"));
            addCandidate(element.querySelector(
                'img[src*="amplify_video_thumb"], img[src*="ext_tw_video_thumb"], ' +
                'img[src*="tweet_video_thumb"], img[src*="pbs.twimg.com/media/"]'
            ));
            for (const control of Array.from(element.querySelectorAll('button, [role="button"]')).slice(0, 12))
            {
                addCandidate(control);
            }
            for (const child of Array.from(element.children).slice(0, 12))
            {
                addCandidate(child);
            }
            let discovered = 0;
            let inspected = 0;
            for (const descendant of element.querySelectorAll("*"))
            {
                if (++inspected > 160)
                {
                    break;
                }
                if (!candidates.includes(descendant) && core.api.findReactEntries(descendant).length)
                {
                    addCandidate(descendant);
                    discovered += 1;
                    if (discovered >= 8)
                    {
                        break;
                    }
                }
            }
        }

        const entries = [];
        for (const candidate of candidates)
        {
            for (const entry of core.api.findReactEntries(candidate))
            {
                entries.push(entry);
            }
        }
        for (const entry of entries)
        {
            if (entry.key.startsWith("__reactProps$"))
            {
                const found = genericTweetFromProps(entry.value);
                if (found)
                {
                    return found;
                }
            }
        }
        const visitedFibers = new WeakSet();
        for (const entry of entries)
        {
            if (!entry.key.startsWith("__reactFiber$"))
            {
                continue;
            }
            let fiber = entry.value;
            for (let depth = 0; depth < 24 && fiber; depth += 1)
            {
                if (!visitedFibers.has(fiber))
                {
                    visitedFibers.add(fiber);
                    for (const props of [fiber.memoizedProps, fiber.pendingProps])
                    {
                        const found = genericTweetFromProps(props);
                        if (found)
                        {
                            return found;
                        }
                    }
                }
                fiber = fiber.return;
            }
        }
        return null;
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
        return findGenericMediaTweet(element);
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
        const backgroundCandidates = article.querySelectorAll(
            '[style*="background-image"], [data-testid="videoPlayer"] [style], [data-testid="videoComponent"] [style]'
        );
        for (const element of Array.from(backgroundCandidates).slice(0, 30))
        {
            try
            {
                const background = getComputedStyle(element).backgroundImage || "";
                for (const match of background.matchAll(/url\(["']?([^"')]+)["']?\)/g))
                {
                    const url = normalizeMediaUrl(match[1]);
                    if (/pbs\.twimg\.com\/(?:media|ext_tw_video_thumb|tweet_video_thumb|amplify_video_thumb)\//i.test(url) &&
                        !images.includes(url))
                    {
                        images.push(url);
                    }
                }
            }
            catch (error)
            {
                // 忽略不可读取样式的节点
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
        if (!article)
        {
            return null;
        }
        const groups = Array.from(article.querySelectorAll('[role="group"]'))
            .filter((group) => group.closest("article") === article);
        let best = null;
        let bestScore = -Infinity;
        for (const group of groups)
        {
            let score = 0;
            const controls = Array.from(group.querySelectorAll('button, [role="button"], a[href]'));
            for (const control of controls)
            {
                const label = [
                    control.getAttribute("aria-label"),
                    control.getAttribute("title"),
                    control.getAttribute("data-testid"),
                    control.textContent
                ].filter(Boolean).join(" ").toLowerCase();
                if (/(?:^|[\s。])(?:reply|回复)|(?:reply|回复)(?:$|[\s。])/.test(label))
                {
                    score += 12;
                }
                else if (/repost|retweet|转帖|转发/.test(label))
                {
                    score += 10;
                }
                else if (/like|点赞/.test(label))
                {
                    score += 12;
                }
                else if (/bookmark|书签/.test(label))
                {
                    score += 8;
                }
                else if (/(?:^|\s)share|分享/.test(label))
                {
                    score += 8;
                }
                else if (/play|pause|播放|暂停/.test(label))
                {
                    score -= 20;
                }
            }
            const groupLabel = String(group.getAttribute("aria-label") || "").toLowerCase();
            if (/回复|reply|转帖|retweet|repost|点赞|like|书签|bookmark|分享|share/.test(groupLabel))
            {
                score += 6;
            }
            const rect = group.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0)
            {
                score -= 1000;
            }
            if (score > bestScore)
            {
                best = group;
                bestScore = score;
            }
        }
        if (best && bestScore > 0)
        {
            return best;
        }
        const reply = article.querySelector(
            '[data-testid="reply"], [aria-label*="回复"], [aria-label*="Reply"]'
        );
        return reply?.closest('[role="group"]') || reply?.parentElement || best;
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
        if (height >= 4320)
        {
            return "8K";
        }
        if (height >= 2160)
        {
            return "4K";
        }
        return `${height}p`;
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
            const url = mediaUrl(media).replace(/^\/\//, "https://");
            if (cover || !url)
            {
                return;
            }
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
            const url = mediaUrl(media).replace(/^\/\//, "https://");
            if (media?.type === "photo" && url)
            {
                images.push(url);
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
                    const variants = mediaVariants(media)
                        .filter(isVideoVariant)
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
                    const variant = mediaVariants(media).find(isVideoVariant);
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
                const actionBar = findActionBar(article);
                if (!actionBar)
                {
                    return;
                }
                const embedded = Array.from(article.querySelectorAll("[data-aix-clone-embed]"))
                    .filter((element) => element.closest("article") === article);
                if (embedded.some((element) => actionBar.contains(element)))
                {
                    return;
                }
                for (const element of embedded)
                {
                    const ownerGroup = element.closest('[role="group"]');
                    if (element.dataset?.aixCloneType === "inline" && ownerGroup && ownerGroup !== actionBar)
                    {
                        // 旧版本误把操作栏按钮挂到视频播放控件组, 清掉后重新挂到底部操作栏
                        core.api.removeButton(element.dataset.aixCloneEmbed);
                        if (element.isConnected)
                        {
                            element.remove();
                        }
                    }
                }
                if (embedded.some((element) => element.isConnected && !actionBar.contains(element)))
                {
                    return;
                }
                const tweet = findRegisteredTweetForArticle(article) || findTweet(article, TIMELINE_PATH);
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
                        const latestTweet = findRegisteredTweetForArticle(article) ||
                            findTweet(article, TIMELINE_PATH) ||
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
