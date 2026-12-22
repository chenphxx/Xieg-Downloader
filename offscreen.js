/**
 * @file offscreen 提示音播放器
 */

let currentAudio = null;

chrome.runtime.onMessage.addListener((message) =>
{
    if (message?.target !== "offscreen" || message.type !== "PLAY_SOUND" || !message.url)
    {
        return false;
    }

    try
    {
        if (currentAudio)
        {
            currentAudio.pause();
        }
        currentAudio = new Audio(message.url);
        currentAudio.volume = 0.65;
        currentAudio.play().catch(() => {});
    }
    catch (error)
    {
        // 提示音不可用不应影响下载流程
    }
    return false;
});
