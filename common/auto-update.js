/**
 * @file 解压安装版本的浏览器内自动更新器
 */

const DB_NAME = "xieg-downloader-updater";
const DB_VERSION = 1;
const STORE_NAME = "handles";
const DIRECTORY_KEY = "source-directory";
const ROOT_FILES = new Set(["manifest.json", "background.js", "offscreen.html", "offscreen.js"]);
const ROOT_DIRECTORIES = new Set(["_locales", "assets", "common", "content", "imagePage", "options", "page", "popup", "ui", "update"]);

const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1)
{
    let value = index;
    for (let bit = 0; bit < 8; bit += 1)
    {
        value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
    }
    CRC_TABLE[index] = value >>> 0;
}

function updateError(code, message)
{
    const error = new Error(message);
    error.code = code;
    return error;
}

function crc32(bytes)
{
    let crc = 0xFFFFFFFF;
    for (let index = 0; index < bytes.length; index += 1)
    {
        crc = CRC_TABLE[(crc ^ bytes[index]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function openDatabase()
{
    return new Promise((resolve, reject) =>
    {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () =>
        {
            const database = request.result;
            if (!database.objectStoreNames.contains(STORE_NAME))
            {
                database.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("无法打开更新授权数据库"));
    });
}

async function readStoredHandle()
{
    const database = await openDatabase();
    try
    {
        return await new Promise((resolve, reject) =>
        {
            const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(DIRECTORY_KEY);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error || new Error("读取更新目录授权失败"));
        });
    }
    finally
    {
        database.close();
    }
}

/**
 * 持久化保存扩展源码目录句柄
 *
 * @param {FileSystemDirectoryHandle} handle 目录句柄
 * @returns {Promise<void>}
 */
export async function storeSourceDirectoryHandle(handle)
{
    const database = await openDatabase();
    try
    {
        await new Promise((resolve, reject) =>
        {
            const transaction = database.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).put(handle, DIRECTORY_KEY);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error || new Error("保存更新目录授权失败"));
            transaction.onabort = () => reject(transaction.error || new Error("保存更新目录授权已中止"));
        });
    }
    finally
    {
        database.close();
    }
}

/**
 * 删除已保存的目录授权
 *
 * @returns {Promise<void>}
 */
export async function clearSourceDirectoryHandle()
{
    const database = await openDatabase();
    try
    {
        await new Promise((resolve, reject) =>
        {
            const transaction = database.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).delete(DIRECTORY_KEY);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error || new Error("清除更新目录授权失败"));
        });
    }
    finally
    {
        database.close();
    }
}

async function validateSourceDirectory(handle)
{
    try
    {
        const fileHandle = await handle.getFileHandle("manifest.json");
        const file = await fileHandle.getFile();
        const manifest = JSON.parse(await file.text());
        return manifest?.name === "Xieg-Downloader" &&
            manifest?.manifest_version === 3 &&
            typeof manifest?.version === "string";
    }
    catch (error)
    {
        return false;
    }
}

/**
 * 获取拥有读写权限的扩展源码目录
 *
 * @param {{interactive?: boolean}} options 是否允许显示目录授权窗口
 * @returns {Promise<FileSystemDirectoryHandle>} 可写目录句柄
 */
export async function ensureSourceDirectoryHandle(options = {})
{
    let stored = null;
    try
    {
        stored = await readStoredHandle();
    }
    catch (error)
    {
        stored = null;
    }

    if (stored)
    {
        try
        {
            let permission = await stored.queryPermission({ mode: "readwrite" });
            if (permission === "prompt" && options.interactive)
            {
                permission = await stored.requestPermission({ mode: "readwrite" });
            }
            if (permission === "granted" && await validateSourceDirectory(stored))
            {
                return stored;
            }
        }
        catch (error)
        {
            // 目录被移动或权限失效时清除旧句柄
        }
        await clearSourceDirectoryHandle().catch(() => {});
    }

    if (!options.interactive)
    {
        throw updateError("DIRECTORY_ACCESS_REQUIRED", "首次自动更新需要授权一次扩展源码目录");
    }
    if (typeof globalThis.showDirectoryPicker !== "function")
    {
        throw updateError("DIRECTORY_PICKER_UNAVAILABLE", "当前浏览器不支持目录写入授权");
    }

    let handle;
    try
    {
        handle = await globalThis.showDirectoryPicker({
            id: "xieg-downloader-source",
            mode: "readwrite",
            startIn: "documents"
        });
    }
    catch (error)
    {
        if (error?.name === "AbortError")
        {
            throw updateError("DIRECTORY_SELECTION_CANCELLED", "已取消扩展目录授权");
        }
        throw updateError("DIRECTORY_PICKER_FAILED", error?.message || "无法打开目录授权窗口");
    }

    if (!await validateSourceDirectory(handle))
    {
        throw updateError("INVALID_SOURCE_DIRECTORY", "所选目录不是 Xieg-Downloader 扩展根目录, 请选择包含 manifest.json 的项目目录");
    }
    await storeSourceDirectoryHandle(handle);
    return handle;
}

function bytesToHex(bytes)
{
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function downloadVerifiedPackage(result, onProgress)
{
    const allowedPrefix = "https://github.com/chenphxx/Xieg-Downloader/releases/download/";
    if (!String(result.downloadUrl || "").startsWith(allowedPrefix) ||
        !String(result.checksumUrl || "").startsWith(allowedPrefix))
    {
        throw updateError("INVALID_RELEASE_URL", "更新包或校验文件地址无效");
    }

    const checksumResponse = await fetch(result.checksumUrl, { cache: "no-store" });
    if (!checksumResponse.ok)
    {
        throw updateError("CHECKSUM_DOWNLOAD_FAILED", `校验文件下载失败: HTTP ${checksumResponse.status}`);
    }
    const checksumText = await checksumResponse.text();
    const expectedHash = (checksumText.trim().split(/\s+/)[0] || "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedHash))
    {
        throw updateError("INVALID_CHECKSUM", "Release 校验文件格式无效");
    }

    const response = await fetch(result.downloadUrl, {
        cache: "no-store",
        redirect: "follow"
    });
    if (!response.ok)
    {
        throw updateError("PACKAGE_DOWNLOAD_FAILED", `更新包下载失败: HTTP ${response.status}`);
    }
    const headerTotal = Number(response.headers.get("content-length")) || 0;
    const total = Number(result.assetSize) || headerTotal;
    const chunks = [];
    let loaded = 0;
    if (response.body)
    {
        const reader = response.body.getReader();
        while (true)
        {
            const { done, value } = await reader.read();
            if (done)
            {
                break;
            }
            chunks.push(value);
            loaded += value.length;
            onProgress({
                phase: "downloading",
                loaded,
                total,
                percent: total > 0 ? Math.min(100, Math.round(loaded / total * 100)) : 0
            });
        }
    }
    else
    {
        const buffer = new Uint8Array(await response.arrayBuffer());
        chunks.push(buffer);
        loaded = buffer.length;
    }

    const output = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks)
    {
        output.set(chunk, offset);
        offset += chunk.length;
    }
    onProgress({
        phase: "verifying",
        loaded,
        total: total || loaded,
        percent: 100
    });
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", output));
    const actualHash = bytesToHex(digest);
    if (actualHash !== expectedHash)
    {
        throw updateError("CHECKSUM_MISMATCH", "更新包 SHA-256 校验失败, 已停止写入");
    }
    return output;
}

function findEndOfCentralDirectory(view)
{
    const minimum = Math.max(0, view.byteLength - 65557);
    for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1)
    {
        if (view.getUint32(offset, true) === 0x06054B50)
        {
            return offset;
        }
    }
    throw updateError("INVALID_ZIP", "更新包不是有效的 ZIP 文件");
}

async function inflateRaw(bytes)
{
    if (typeof DecompressionStream !== "function")
    {
        throw updateError("DECOMPRESSION_UNAVAILABLE", "当前浏览器不支持 deflate-raw 解压");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * 在内存中安全解压 ZIP 并校验文件大小与 CRC
 *
 * @param {Uint8Array} bytes ZIP 数据
 * @returns {Promise<Array<{name: string, data: Uint8Array}>>} 文件条目
 */
export async function extractZipEntries(bytes)
{
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eocd = findEndOfCentralDirectory(view);
    const entryCount = view.getUint16(eocd + 10, true);
    const centralOffset = view.getUint32(eocd + 16, true);
    if (entryCount === 0xFFFF || centralOffset === 0xFFFFFFFF)
    {
        throw updateError("ZIP64_UNSUPPORTED", "暂不支持 ZIP64 更新包");
    }
    const decoder = new TextDecoder("utf-8");
    const files = [];
    let offset = centralOffset;
    for (let index = 0; index < entryCount; index += 1)
    {
        if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014B50)
        {
            throw updateError("INVALID_ZIP", "ZIP 中央目录损坏");
        }
        const flags = view.getUint16(offset + 8, true);
        const method = view.getUint16(offset + 10, true);
        const expectedCrc = view.getUint32(offset + 16, true);
        const compressedSize = view.getUint32(offset + 20, true);
        const uncompressedSize = view.getUint32(offset + 24, true);
        const nameLength = view.getUint16(offset + 28, true);
        const extraLength = view.getUint16(offset + 30, true);
        const commentLength = view.getUint16(offset + 32, true);
        const localOffset = view.getUint32(offset + 42, true);
        const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLength)).replace(/\\/g, "/");
        offset += 46 + nameLength + extraLength + commentLength;
        if (!name || name.endsWith("/"))
        {
            continue;
        }
        if ((flags & 1) !== 0)
        {
            throw updateError("ENCRYPTED_ZIP", "更新包包含不支持的加密条目");
        }
        if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034B50)
        {
            throw updateError("INVALID_ZIP", `ZIP 本地文件头损坏: ${name}`);
        }
        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > bytes.length)
        {
            throw updateError("INVALID_ZIP", `ZIP 条目数据不完整: ${name}`);
        }
        const compressed = bytes.slice(dataStart, dataEnd);
        let data;
        if (method === 0)
        {
            data = compressed;
        }
        else if (method === 8)
        {
            data = await inflateRaw(compressed);
        }
        else
        {
            throw updateError("UNSUPPORTED_COMPRESSION", `不支持的 ZIP 压缩方式 ${method}: ${name}`);
        }
        if (data.length !== uncompressedSize || crc32(data) !== expectedCrc)
        {
            throw updateError("ZIP_INTEGRITY_ERROR", `更新包条目校验失败: ${name}`);
        }
        files.push({ name, data });
    }
    return files;
}

function normalizeRuntimeFiles(entries, targetVersion)
{
    const names = entries.map((entry) => entry.name);
    const root = names[0]?.includes("/") ? names[0].split("/")[0] : "";
    const hasSingleRoot = root && names.every((name) => name.startsWith(`${root}/`));
    const files = [];
    for (const entry of entries)
    {
        let relative = hasSingleRoot ? entry.name.slice(root.length + 1) : entry.name;
        relative = relative.replace(/^\/+/, "");
        const parts = relative.split("/");
        if (!relative || parts.some((part) => !part || part === "." || part === "..") ||
            relative.includes(":") || relative.startsWith("."))
        {
            continue;
        }
        const allowed = parts.length === 1 ? ROOT_FILES.has(relative) : ROOT_DIRECTORIES.has(parts[0]);
        if (allowed)
        {
            files.push({ name: relative, data: entry.data });
        }
    }
    const manifestFile = files.find((entry) => entry.name === "manifest.json");
    if (!manifestFile)
    {
        throw updateError("MANIFEST_MISSING", "更新包缺少 manifest.json");
    }
    let manifest;
    try
    {
        manifest = JSON.parse(new TextDecoder().decode(manifestFile.data));
    }
    catch (error)
    {
        throw updateError("MANIFEST_INVALID", "更新包 manifest.json 格式无效");
    }
    if (manifest.name !== "Xieg-Downloader" || manifest.version !== targetVersion)
    {
        throw updateError("VERSION_MISMATCH", `更新包版本不匹配: ${manifest.name} ${manifest.version}`);
    }
    files.sort((a, b) =>
    {
        if (a.name === "manifest.json")
        {
            return 1;
        }
        if (b.name === "manifest.json")
        {
            return -1;
        }
        return a.name.localeCompare(b.name);
    });
    return files;
}

async function writeRuntimeFiles(directoryHandle, files, onProgress)
{
    let written = 0;
    let bytesWritten = 0;
    for (const entry of files)
    {
        const parts = entry.name.split("/");
        const filename = parts.pop();
        let directory = directoryHandle;
        for (const part of parts)
        {
            directory = await directory.getDirectoryHandle(part, { create: true });
        }
        const fileHandle = await directory.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable({ keepExistingData: false });
        try
        {
            await writable.write(entry.data);
            await writable.close();
        }
        catch (error)
        {
            await writable.abort().catch(() => {});
            throw error;
        }
        written += 1;
        bytesWritten += entry.data.length;
        onProgress({
            phase: "writing",
            written,
            total: files.length,
            percent: Math.round(written / files.length * 100),
            bytesWritten
        });
    }
    return {
        filesWritten: written,
        bytesWritten
    };
}

/**
 * 下载、校验并自动写入 Release 中的运行文件
 *
 * @param {object} release update:check 返回的 Release 信息
 * @param {{interactive?: boolean, directoryHandle?: FileSystemDirectoryHandle, onProgress?: Function}} options 选项
 * @returns {Promise<object>} 写入结果
 */
export async function downloadAndApplyReleaseUpdate(release, options = {})
{
    const progress = typeof options.onProgress === "function" ? options.onProgress : () => {};
    const directory = options.directoryHandle || await ensureSourceDirectoryHandle({
        interactive: Boolean(options.interactive)
    });
    progress({ phase: "downloading", loaded: 0, total: Number(release.assetSize) || 0, percent: 0 });
    const zipBytes = await downloadVerifiedPackage(release, progress);
    progress({ phase: "extracting", percent: 0 });
    const entries = await extractZipEntries(zipBytes);
    const files = normalizeRuntimeFiles(entries, String(release.latestVersion || ""));
    progress({ phase: "writing", written: 0, total: files.length, percent: 0, bytesWritten: 0 });
    const result = await writeRuntimeFiles(directory, files, progress);
    return {
        ok: true,
        version: release.latestVersion,
        directoryName: directory.name,
        packageBytes: zipBytes.length,
        ...result
    };
}
