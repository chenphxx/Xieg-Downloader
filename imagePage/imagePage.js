/**
 * @file 完整资源扫描页入口
 */

import { mountScanner } from "../ui/scanner.js";

mountScanner({
    mode: "full",
    container: document.getElementById("app")
}).catch((error) =>
{
    document.getElementById("app").textContent = `加载失败：${error.message || error}`;
});
