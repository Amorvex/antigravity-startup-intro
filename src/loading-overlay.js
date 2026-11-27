/* Local Gemini startup animation */
const attachOriginalLoadingOverlay = exports.attachLoadingOverlay;
const geminiIntroThemes = {
    light: { surface: "#fafaf9", media: "__INTRO_LIGHT_WEBM__" },
    dark: { surface: "#0a0b0f", media: "__INTRO_DARK_WEBM__" },
};
let geminiIntroClaimed = false;

function geminiIntroHtml(themeName = "light") {
    const { surface, media } = geminiIntroThemes[themeName];
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
  body { background: ${surface}; color-scheme: ${themeName}; -webkit-app-region: drag; user-select: none; }
  video { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
</style>
</head>
<body>
<video id="antigravity-gemini-intro" muted playsinline preload="auto" src="${media}"></video>
<script>
  const video = document.querySelector('video');
  let started = false;
  let resolveFinished;
  const finished = new Promise(resolve => { resolveFinished = resolve; });
  const complete = () => resolveFinished();
  video.addEventListener('ended', complete, { once: true });
  video.addEventListener('error', complete, { once: true });

  window.playGeminiIntro = () => {
    if (started) return;
    started = true;
    void video.play().catch(complete);
  };

  window.finishGeminiIntro = () => {
    // An ended video keeps its final frame while the hub loads.
    window.playGeminiIntro();
    return finished;
  };
</script>
</body>
</html>`;
}

exports.attachLoadingOverlay = function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
    if (geminiIntroClaimed) {
        return attachOriginalLoadingOverlay(win, foregroundColor, backgroundColor);
    }
    geminiIntroClaimed = true;
    // The host resolves its saved theme and any system preference before calling this hook.
    const themeName = backgroundColor.toLowerCase() === "#131313" ? "dark" : "light";

    const view = new electron_1.WebContentsView({
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    const contents = view.webContents;
    const hub = (0, utils_1.getHubWebContents)(win) ?? win.webContents;
    const contentView = win.contentView;
    let removed = false;
    let played = false;
    let hubReady = false;
    let finishing = false;
    let mediaTimeout;

    const updateBounds = () => {
        if (removed || win.isDestroyed()) return;
        const [width, height] = win.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
    };
    const cleanup = () => {
        if (removed) return;
        removed = true;
        clearTimeout(mediaTimeout);
        hub?.off('did-finish-load', onHubReady);
        hub?.off('did-fail-load', onHubFailed);
        win.off('resize', updateBounds);
        win.off('show', updatePlayback);
        win.off('closed', cleanup);
        contentView.off?.('bounds-changed', updateBounds);
        if (!win.isDestroyed()) contentView.removeChildView(view);
        if (!contents.isDestroyed()) contents.close();
    };
    const onHubReady = () => {
        hubReady = true;
        updatePlayback();
    };
    const onHubFailed = (_event, code, _description, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) cleanup();
    };
    const updatePlayback = () => {
        if (removed || finishing || !win.isVisible()) return;
        if (hubReady) {
            finishing = true;
            mediaTimeout = setTimeout(cleanup, 6500);
            void loaded.then(() => {
                if (!removed) return contents.executeJavaScript('window.finishGeminiIntro()');
            }).then(cleanup, cleanup);
        } else if (!played) {
            played = true;
            void loaded.then(() => {
                if (!removed) return contents.executeJavaScript('window.playGeminiIntro()');
            }).catch(cleanup);
        }
    };

    view.setBackgroundColor(geminiIntroThemes[themeName].surface);
    contents.once('render-process-gone', cleanup);
    const loaded = contents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(geminiIntroHtml(themeName))}`);
    void loaded.catch(cleanup);
    contentView.addChildView(view);
    updateBounds();
    contentView.on?.('bounds-changed', updateBounds);
    win.on('resize', updateBounds);
    win.on('show', updatePlayback);
    win.once('closed', cleanup);
    hub?.once('did-finish-load', onHubReady);
    hub?.on('did-fail-load', onHubFailed);
    updatePlayback();
};
