"use strict";

const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const { existsSync } = require("node:fs");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const fps = 120, count = 312;
const samples = new Set([0, 39, 66, 77, 79, 84, 87, 93, 101, 108, 132, 164, 175, 189, 208, 216, 236, 255, 311]);
const portabilitySamples = [101, 0, 189, 84, 311];
const themes = ["Dark", "Light"];
const root = __dirname;
const fontPath = process.env.RELEASE_FONT || path.join(process.env.WINDIR || "C:\\Windows", "Fonts", "GOTHICB.TTF");
const browser = [
    process.env.RELEASE_CHROME,
    path.join(process.env.ProgramFiles || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"),
].find(file => file && existsSync(file));

async function connectChrome(profile) {
    const portFile = path.join(profile, "DevToolsActivePort");
    for (let attempt = 0; attempt < 120; attempt++) {
        try {
            const [port] = (await fs.readFile(portFile, "utf8")).split(/\r?\n/);
            const response = await fetch(`http://127.0.0.1:${port}/json/list`);
            const pages = await response.json();
            const tab = pages.find(target => target.type === "page");
            if (tab) return new WebSocket(tab.webSocketDebuggerUrl);
        } catch (error) {
            if (error.code !== "ENOENT" && error.name !== "TypeError") throw error;
        }
        await delay(100);
    }
    throw new Error("Chromium did not publish a local DevTools endpoint");
}

async function client(socket) {
    await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", () => reject(new Error("Could not connect to Chromium")), { once: true });
    });
    let id = 0;
    const pending = new Map();
    socket.addEventListener("message", ({ data }) => {
        const reply = JSON.parse(data);
        const callback = pending.get(reply.id);
        if (!callback) return;
        pending.delete(reply.id);
        if (reply.error) callback.reject(new Error(reply.error.message));
        else callback.resolve(reply.result);
    });
    socket.addEventListener("close", () => {
        for (const callback of pending.values()) callback.reject(new Error("Chromium disconnected"));
        pending.clear();
    });
    return async expression => {
        const sequence = ++id;
        const reply = await new Promise((resolve, reject) => {
            pending.set(sequence, { resolve, reject });
            socket.send(JSON.stringify({
                id: sequence,
                method: "Runtime.evaluate",
                params: { expression, awaitPromise: true, returnByValue: true },
            }));
        });
        if (reply.exceptionDetails) {
            throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
        }
        return reply.result.value;
    };
}

function encode(theme, outputDirectory) {
    const videoPath = path.join(outputDirectory, `${theme.toLowerCase()}.webm`);
    const matrix = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int";
    const color = "setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709";
    return spawn("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-threads", "3",
        "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "pipe:0",
        "-map", "0:v:0", "-an", "-vf", `${matrix},format=yuv420p,${color}`,
        "-c:v", "libvpx-vp9", "-crf", "17", "-b:v", "0", "-deadline", "good",
        "-cpu-used", "4", "-row-mt", "1", "-tile-columns", "2", "-threads", "6",
        "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709",
        "-color_trc", "bt709", videoPath,
    ], { stdio: ["pipe", "inherit", "inherit"], windowsHide: true });
}

const digest = buffer => createHash("sha256").update(buffer).digest("hex");

async function renderTheme(evaluate, theme, outputDirectory, sampleDir) {
    const encoder = sampleDir ? null : encode(theme, outputDirectory);
    const checksums = new Map();
    const encodeDone = encoder && once(encoder, "close").then(([code]) => {
        if (code !== 0) throw new Error(`FFmpeg failed for ${theme} with exit code ${code}`);
    });
    // Keep early encoder failures handled while Chromium is drawing.
    encodeDone?.catch(() => {});
    encoder?.stdin.on("error", () => {});

    const frame = async index => Buffer.from(
        await evaluate(`window.renderRelease(${JSON.stringify(theme)}, ${index})`), "base64",
    );
    try {
        const indices = sampleDir ? [...samples] : Array.from({ length: count }, (_, index) => index);
        for (const index of indices) {
            const png = await frame(index);
            if (portabilitySamples.includes(index)) checksums.set(index, digest(png));
            if (sampleDir) {
                await fs.writeFile(path.join(sampleDir, `${theme}-${String(index).padStart(3, "0")}.png`), png);
            } else {
                await new Promise((resolve, reject) => encoder.stdin.write(png, error => error ? reject(error) : resolve()));
                if ((index + 1) % 48 === 0 || index + 1 === count) {
                    console.log(`${theme} ${index + 1}/${count} frames`);
                }
            }
        }
    } finally {
        encoder?.stdin.end();
    }
    for (const index of portabilitySamples) {
        if (digest(await frame(index)) !== checksums.get(index)) {
            throw new Error(`${theme} frame ${index} changed when rendered out of order`);
        }
    }
    await encodeDone;
    console.log(`${theme}: ${portabilitySamples.length} repeat renders matched byte for byte.`);
}

async function run() {
    if (!browser) throw new Error("Chrome or Edge is required. Set RELEASE_CHROME if installed elsewhere.");
    const [mode, sampleDirArg, ...rest] = process.argv.slice(2);
    if (rest.length || (mode && (mode !== "--samples" || !sampleDirArg))) {
        throw new Error("Run without arguments to encode, or pass --samples DIRECTORY.");
    }
    const sampleDir = sampleDirArg && path.resolve(sampleDirArg);
    const outputDirectory = path.resolve(root, "..", "build");
    await fs.mkdir(sampleDir || outputDirectory, { recursive: true });
    const [font, scene] = await Promise.all([fs.readFile(fontPath), fs.readFile(path.join(root, "scene.js"), "utf8")]);
    const temp = await fs.realpath(os.tmpdir());
    const profile = await fs.mkdtemp(path.join(temp, "antigravity-render-"));
    const chrome = spawn(browser, [
        "--headless=new", "--remote-debugging-port=0", "--disable-gpu", "--no-first-run",
        "--no-default-browser-check", "--disable-background-networking", "--no-proxy-server",
        `--user-data-dir=${profile}`, "about:blank",
    ], { stdio: "ignore", windowsHide: true });
    const stopped = once(chrome, "close");
    stopped.catch(() => {});
    let socket;
    try {
        socket = await Promise.race([
            connectChrome(profile),
            stopped.then(([code]) => { throw new Error(`Chromium exited before rendering with code ${code}`); }),
        ]);
        const evaluate = await client(socket);
        await evaluate(`(async () => {
            const face = new FontFace("Release Gothic", "url(data:font/ttf;base64,${font.toString("base64")})", { weight: "700" });
            document.fonts.add(await face.load());
        })()`);
        await evaluate(scene);
        for (const theme of themes) await renderTheme(evaluate, theme, outputDirectory, sampleDir);
    } finally {
        socket?.close();
        chrome.kill();
        await stopped.catch(() => {});
        const resolved = await fs.realpath(profile);
        if (path.dirname(resolved) !== temp || !path.basename(resolved).startsWith("antigravity-render-")) {
            throw new Error(`Unexpected Chromium profile directory: ${resolved}`);
        }
        await fs.rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
