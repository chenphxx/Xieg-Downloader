/**
 * @file 无压缩 ZIP 打包工具，不依赖第三方库
 */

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

function crc32(bytes)
{
    let crc = 0xFFFFFFFF;
    for (let index = 0; index < bytes.length; index += 1)
    {
        crc = CRC_TABLE[(crc ^ bytes[index]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function writeUint16(view, offset, value)
{
    view.setUint16(offset, value, true);
}

function writeUint32(view, offset, value)
{
    view.setUint32(offset, value >>> 0, true);
}

function getDosDateTime(date)
{
    const year = Math.max(1980, date.getFullYear());
    return {
        time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
        date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
    };
}

/**
 * 创建 Store 模式的 ZIP Blob
 *
 * @param {Array<{name:string,data:Uint8Array}>} entries ZIP 条目
 * @param {Date} date 文件时间
 * @returns {Blob} ZIP 二进制
 */
export function createZipBlob(entries, date = new Date())
{
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    const dos = getDosDateTime(date);
    let offset = 0;

    for (const entry of entries)
    {
        const nameBytes = encoder.encode(entry.name);
        const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
        const crc = crc32(data);

        const localHeader = new ArrayBuffer(30);
        const localView = new DataView(localHeader);
        writeUint32(localView, 0, 0x04034B50);
        writeUint16(localView, 4, 20);
        writeUint16(localView, 6, 0x0800);
        writeUint16(localView, 8, 0);
        writeUint16(localView, 10, dos.time);
        writeUint16(localView, 12, dos.date);
        writeUint32(localView, 14, crc);
        writeUint32(localView, 18, data.length);
        writeUint32(localView, 22, data.length);
        writeUint16(localView, 26, nameBytes.length);
        writeUint16(localView, 28, 0);
        localParts.push(new Uint8Array(localHeader), nameBytes, data);

        const centralHeader = new ArrayBuffer(46);
        const centralView = new DataView(centralHeader);
        writeUint32(centralView, 0, 0x02014B50);
        writeUint16(centralView, 4, 20);
        writeUint16(centralView, 6, 20);
        writeUint16(centralView, 8, 0x0800);
        writeUint16(centralView, 10, 0);
        writeUint16(centralView, 12, dos.time);
        writeUint16(centralView, 14, dos.date);
        writeUint32(centralView, 16, crc);
        writeUint32(centralView, 20, data.length);
        writeUint32(centralView, 24, data.length);
        writeUint16(centralView, 28, nameBytes.length);
        writeUint16(centralView, 30, 0);
        writeUint16(centralView, 32, 0);
        writeUint16(centralView, 34, 0);
        writeUint16(centralView, 36, 0);
        writeUint32(centralView, 38, 0);
        writeUint32(centralView, 42, offset);
        centralParts.push(new Uint8Array(centralHeader), nameBytes);

        offset += 30 + nameBytes.length + data.length;
    }

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = new ArrayBuffer(22);
    const endView = new DataView(end);
    writeUint32(endView, 0, 0x06054B50);
    writeUint16(endView, 4, 0);
    writeUint16(endView, 6, 0);
    writeUint16(endView, 8, entries.length);
    writeUint16(endView, 10, entries.length);
    writeUint32(endView, 12, centralSize);
    writeUint32(endView, 16, offset);
    writeUint16(endView, 20, 0);

    return new Blob([...localParts, ...centralParts, new Uint8Array(end)], {
        type: "application/zip"
    });
}
