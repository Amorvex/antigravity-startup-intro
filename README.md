# Antigravity Startup Intro

A custom startup animation for Google Antigravity on Windows. Four colored trails converge into a small point of light. A thin ring expands as the Gemini-inspired spark emerges, then the Antigravity wordmark rises into place one letter at a time.

| Light | Dark |
| :---: | :---: |
| ![Light theme. Colored trails converge on an off-white background, followed by the spark and wordmark.](assets/light.gif) | ![Dark theme. Colored trails converge on a near-black background, followed by the spark and wordmark.](assets/dark.gif) |
| [Download light WebM](assets/light.webm?raw=true) | [Download dark WebM](assets/dark.webm?raw=true) |

The GIFs run at 25 fps. The bundled startup videos are **1920 × 1080**, **120 fps**, **312 frames**, and **2.60 seconds** each. Both are silent.

## Install on Windows

The integration was developed for **Antigravity 2.35.2** and tested with **Node.js 24**. Make sure `node` is on your Windows `PATH`.

1. Clone this repository or choose **Code → Download ZIP** on GitHub and extract the full folder.
2. Fully exit Antigravity, including any tray instance.
3. Run [`Install-Startup-Intro.cmd`](Install-Startup-Intro.cmd).
4. Start Antigravity normally. The intro follows the app's light or dark appearance. The main window takes over when the video ends and the app is ready.

The installer patches the loading overlay in the local `resources\app.asar` and stores a verified backup in `%LOCALAPPDATA%\AntigravityStartupIntro\Backups`. The default app directory is `%LOCALAPPDATA%\Programs\antigravity`.

## Repair after an update

An Antigravity update may replace the patched archive. If the stock startup returns, close the app and run [`Repair-Startup-Intro.cmd`](Repair-Startup-Intro.cmd). The script checks the new build's loading and theme code before applying the bundled light and dark videos. If those components have changed, the build needs a compatibility update.

## Restore the original startup

Close Antigravity and run [`Restore-Original-Startup.cmd`](Restore-Original-Startup.cmd). The script looks up the backup that matches the currently patched archive.

### Custom app directory

For a custom location, run the [management script](scripts/Manage-Startup-Intro.ps1) from PowerShell. Use `Install` to install or repair the intro and `Restore` to restore the backup.

```powershell
.\scripts\Manage-Startup-Intro.ps1 -Action Install -AppDirectory 'D:\Apps\Antigravity'
```

## Render from source

The [Canvas 2D scene](src/scene.js) takes an exact frame index and a theme. The [render script](src/render.cjs) drives a headless Chromium browser and sends each generated frame to FFmpeg.

Rendering uses Node.js 24, Chrome or Edge, and FFmpeg on `PATH` with the `libvpx-vp9` encoder. It reads Century Gothic Bold from the Windows Fonts folder. If you use a different font, set `RELEASE_FONT` to its TTF path first. Run the following command from the repository root.

```powershell
node src/render.cjs
```

This writes `build/light.webm` and `build/dark.webm`. Set `RELEASE_CHROME` to point to a Chromium executable in a custom location. To make changes to an installed intro, restore the original startup first, then replace the WebM files in `assets/` and run the installer.

## License

The project source code is available under the [MIT License](LICENSE). Google, Gemini, and Antigravity are names or marks of their respective owners. This is an unofficial community customization.
