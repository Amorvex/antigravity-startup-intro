"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { Script } = require("node:vm");

const loaderName = "dist/loadingOverlay.js";
const patchMarker = "/* Local Gemini startup animation */";
const supportedLoader = "a4b2cc2ae9e73c81fcec511dee72d60f0d8cb1ba1f02a6170896bb595267bb1f";
const supportedUtils = "2caca4881cf1ea461bc67fbdde0d88240ae308a39c8e1744a9f6db1207ab8def";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function parseArchive(bytes) {
    if (bytes.length < 16 || bytes.readUInt32LE(0) !== 4) {
        throw new Error("Invalid ASAR size header.");
    }
    const headerSize = bytes.readUInt32LE(4);
    const jsonSize = bytes.readUInt32LE(12);
    if (headerSize < 8 || 8 + headerSize > bytes.length || jsonSize > headerSize - 8 ||
        bytes.readUInt32LE(8) !== headerSize - 4) {
        throw new Error("Invalid ASAR file header.");
    }
    return {
        header: JSON.parse(bytes.toString("utf8", 16, 16 + jsonSize)),
        payload: bytes.subarray(8 + headerSize),
    };
}

function member(archive, name) {
    const entry = name.split("/").reduce((node, piece) => node?.files?.[piece], archive.header);
    const offset = Number(entry?.offset), size = entry?.size;
    if (!entry || entry.unpacked || !Number.isSafeInteger(offset) || !Number.isSafeInteger(size) ||
        offset < 0 || size < 0 || offset + size > archive.payload.length) {
        throw new Error(`Missing or invalid packed file: ${name}`);
    }
    return { entry, bytes: archive.payload.subarray(offset, offset + size) };
}

function appendReplacement(archive, entry, replacement) {
    entry.offset = String(archive.payload.length);
    entry.size = replacement.length;
    if (entry.integrity) {
        const { algorithm, blockSize } = entry.integrity;
        if (algorithm !== "SHA256" || !Number.isSafeInteger(blockSize) || blockSize <= 0) {
            throw new Error("Unsupported ASAR integrity metadata.");
        }
        const blocks = [];
        for (let offset = 0; offset < replacement.length; offset += blockSize) {
            blocks.push(sha256(replacement.subarray(offset, offset + blockSize)));
        }
        entry.integrity = { algorithm, blockSize, hash: sha256(replacement), blocks };
    }

    // ASAR offsets are relative to the payload. Appending leaves every other offset intact.
    const json = Buffer.from(JSON.stringify(archive.header), "utf8");
    const padding = (4 - json.length % 4) % 4;
    const headerSize = 8 + json.length + padding;
    const prefix = Buffer.alloc(16);
    prefix.writeUInt32LE(4, 0);
    prefix.writeUInt32LE(headerSize, 4);
    prefix.writeUInt32LE(headerSize - 4, 8);
    prefix.writeUInt32LE(json.length, 12);
    return Buffer.concat([prefix, json, Buffer.alloc(padding), archive.payload, replacement]);
}

function checkBuild(executable) {
    const executableBytes = fs.readFileSync(executable);
    const fuseSentinel = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
    const found = executableBytes.indexOf(fuseSentinel);
    const wire = found + fuseSentinel.length;
    const validationIndex = 4;
    if (found < 0 || executableBytes[wire] !== 1 || executableBytes[wire + 1] <= validationIndex ||
        executableBytes[wire + 2 + validationIndex] !== 0x30) {
        throw new Error("This Antigravity executable does not support the startup patch.");
    }
}

function build(archivePath, executable, stagedPath) {
    const original = fs.readFileSync(archivePath);
    const archive = parseArchive(original);
    const { version } = JSON.parse(member(archive, "package.json").bytes);
    if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
        throw new Error("Unable to identify the Antigravity version.");
    }
    const loader = member(archive, loaderName);
    const originalLoader = loader.bytes.toString("utf8");
    const root = path.resolve(__dirname, "..");
    const video = theme => "data:video/webm;base64," +
        fs.readFileSync(path.join(root, "assets", `${theme}.webm`)).toString("base64");
    const patch = fs.readFileSync(path.join(root, "src", "loading-overlay.js"), "utf8")
        .replace(/\r\n/g, "\n")
        .replace("__INTRO_LIGHT_WEBM__", video("light"))
        .replace("__INTRO_DARK_WEBM__", video("dark"));

    if (originalLoader.replace(/\r\n/g, "\n").trimEnd().endsWith(patch.trimEnd())) {
        return { version, state: "AlreadyInstalled" };
    }
    if (originalLoader.includes(patchMarker)) {
        throw new Error("A different startup intro is installed. Restore its original archive before installing this one.");
    }
    if (sha256(loader.bytes) !== supportedLoader || sha256(member(archive, "dist/utils.js").bytes) !== supportedUtils) {
        throw new Error("This Antigravity loading layer is incompatible with the current patch.");
    }
    checkBuild(executable);

    const source = originalLoader.trimEnd() + "\n\n" + patch;
    new Script(source, { filename: loaderName });
    const replacement = Buffer.from(source, "utf8");
    const result = appendReplacement(archive, loader.entry, replacement);
    const verified = parseArchive(result);
    if (!verified.payload.subarray(0, archive.payload.length).equals(archive.payload) ||
        !member(verified, loaderName).bytes.equals(replacement)) {
        throw new Error("The built archive did not pass verification.");
    }
    fs.writeFileSync(stagedPath, result, { flag: "wx" });
    return { version, state: "Ready", originalSha256: sha256(original), patchedSha256: sha256(result) };
}

try {
    const args = process.argv.slice(2);
    if (args.length !== 3) throw new Error("Expected the archive, executable, and staging path.");
    process.stdout.write(JSON.stringify(build(...args)) + "\n");
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
