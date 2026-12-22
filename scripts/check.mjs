/**
 * @file 对扩展源码执行轻量语法和清单校验
 */

import { readFile, readdir, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignoredDirectories = new Set([".analysis", ".playwright-cli", "node_modules"]);
const javascriptFiles = [];

async function walk(directory)
{
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries)
    {
        if (entry.name.startsWith(".") || ignoredDirectories.has(entry.name))
        {
            continue;
        }
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory())
        {
            await walk(fullPath);
        }
        else if (entry.isFile() && entry.name.endsWith(".js"))
        {
            javascriptFiles.push(fullPath);
        }
    }
}

async function checkJson(file)
{
    JSON.parse(await readFile(file, "utf8"));
}

await walk(root);
let failed = false;

for (const file of javascriptFiles)
{
    const result = spawnSync(process.execPath, ["--check", file], {
        stdio: "inherit"
    });
    if (result.status !== 0)
    {
        failed = true;
    }
}

for (const file of ["manifest.json", "_locales/zh_CN/messages.json", "package.json"])
{
    const fullPath = path.join(root, file);
    const info = await stat(fullPath);
    if (!info.isFile())
    {
        throw new Error(`缺少文件：${file}`);
    }
    await checkJson(fullPath);
}

if (failed)
{
    process.exitCode = 1;
}
else
{
    console.log(`检查通过：${javascriptFiles.length} 个 JavaScript 文件与 3 个 JSON 文件`);
}
