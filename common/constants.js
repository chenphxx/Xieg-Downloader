/**
 * @file 扩展共享常量与默认配置
 */

export const EXTENSION_NAME = "Xieg-Downloader";
export const UPDATE_REPOSITORY = "chenphxx/Xieg-Downloader";
export const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`;

export const RESOURCE_TABS =
[
    { key: "images", label: "图片", emptyText: "暂无数据" },
    { key: "videos", label: "视频", emptyText: "没有获取到视频？试试网页中播放后再获取" },
    { key: "audios", label: "音频", emptyText: "没有获取到音频？试试网页中播放后再获取" },
    { key: "files", label: "文档", emptyText: "暂无数据" }
];

export const DEFAULT_TEMPLATE = "DM_{DATE}_{NO001}.{EXT}";

export const DEFAULT_ROUTER_RULES =
[
    {
        checked: true,
        folder: "pictures",
        formats: ["jpg", "jpeg", "png", "gif", "webp", "bmp", "ico", "svg", "tiff", "avif"]
    },
    {
        checked: true,
        folder: "music",
        formats: ["mp3", "aac", "wav", "ogg", "flac", "wma", "m4a", "opus"]
    },
    {
        checked: true,
        folder: "videos",
        formats: ["mp4", "mkv", "avi", "mov", "webm", "flv", "wmv", "m4v", "ts", "m3u8"]
    },
    {
        checked: true,
        folder: "documents",
        formats: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "xml", "rtf", "md"]
    },
    {
        checked: true,
        folder: "archives",
        formats: ["zip", "rar", "7z", "gz", "tar", "iso"]
    },
    {
        checked: true,
        folder: "programs",
        formats: ["exe", "msi", "apk", "dmg", "deb", "jar", "py"]
    }
];

export const DEFAULT_CONFIG =
{
    enableBoxSelect: true,
    hasContextMenu: true,
    enabledDragDownload: true,
    useImgHotKey: true,
    imgHotKey: "KeyZ",
    imgHotKeyAlt: true,
    imgHotKeyCtrl: false,
    imgHotKeyShift: false,
    enableRename: true,
    opWebpToJpg: false,
    opMoreImgSel: false,
    opSaveImgSize: false,
    opExpPage: false,
    dupImgLinkNaming: false,
    showSuccessNot: false,
    showFailedNot: false,
    playSuccessAud: false,
    playFailedAud: false,
    useOriDowBar: true,
    enableRouter: false,
    fileRouterList: DEFAULT_ROUTER_RULES,
    imgFilterEnabled: false,
    imgFilters: [],
    downloadButtonEnabled:
    {
        douyin: true,
        tiktok: true,
        twitter: true
    }
};

export const EMBEDDED_PLATFORMS =
{
    douyin:
    {
        label: "DouYin",
        matches: ["douyin.com"]
    },
    tiktok:
    {
        label: "TikTok",
        matches: ["tiktok.com"]
    },
    twitter:
    {
        label: "Twitter",
        matches: ["x.com", "twitter.com"]
    }
};

export const IMAGE_EXTENSIONS =
[
    "jpg",
    "jpeg",
    "png",
    "gif",
    "webp",
    "bmp",
    "svg",
    "ico",
    "tif",
    "tiff",
    "avif"
];

export const VIDEO_EXTENSIONS =
[
    "mp4",
    "m4v",
    "webm",
    "ogv",
    "mov",
    "mkv",
    "avi",
    "flv",
    "wmv",
    "mpg",
    "mpeg",
    "3gp",
    "ts",
    "m3u8",
    "mpd"
];

export const AUDIO_EXTENSIONS =
[
    "mp3",
    "wav",
    "ogg",
    "oga",
    "opus",
    "aac",
    "m4a",
    "flac",
    "wma",
    "aiff",
    "amr"
];

export const FILE_EXTENSIONS =
[
    "pdf",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "txt",
    "csv",
    "xml",
    "rtf",
    "md",
    "zip",
    "rar",
    "7z",
    "gz",
    "tar",
    "iso",
    "epub",
    "mobi",
    "apk",
    "exe",
    "msi",
    "dmg",
    "deb",
    "torrent"
];

export const MIME_TYPES =
{
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    ico: "image/x-icon",
    avif: "image/avif",
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    mkv: "video/x-matroska",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    opus: "audio/opus",
    aac: "audio/aac",
    m4a: "audio/mp4",
    flac: "audio/flac",
    pdf: "application/pdf",
    zip: "application/zip"
};

export const MAX_NETWORK_RESOURCES_PER_TAB = 300;
export const MAX_DOWNLOAD_RECORDS = 200;
