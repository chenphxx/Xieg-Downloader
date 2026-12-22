/**
 * @file 工具栏弹窗入口
 */

import { mountScanner } from "../ui/scanner.js";

mountScanner({
    mode: "popup",
    container: document.getElementById("app")
}).catch((error) =>
{
    document.getElementById("app").textContent = `加载失败：${error.message || error}`;
});
