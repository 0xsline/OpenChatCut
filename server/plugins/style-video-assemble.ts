import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { uploadDir } from "../media-dir.ts";
import { ffmpegBin, ffprobeBin } from "../media-binaries.ts";
import { spawnMediaProcess } from "../media-process.ts";

/**
 * POST /generate/style-assemble
 * Ghép cac canh video (da sinh boi /generate/video) thanh 1 MP4 duy nhat,
 * long giong doc (TTS) cua tung canh vao dung vi tri theo thoi luong canh.
 * Input scenes: [{ video: "/media/uploads/..." | "https://...", audio?: "/media/uploads/..." }]
 * Output luu vao thu muc uploads cua tenant, tra { url, durationSeconds }.
 */
function send(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64_384) throw new Error("request body too large");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid JSON body");
  return parsed as Record<string, unknown>;
}

function runBin(bin: string, args: string[]): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawnMediaProcess(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on("error", rejectPromise);
    child.on("close", (code: number | null) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${basename(bin)} exited with code ${code}: ${stderr.slice(-500)}`));
    });
  });
}

function probeDurationSeconds(file: string): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      ffprobeBin(),
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
      { timeout: 30_000 },
      (error, stdout) => {
        if (error) { rejectPromise(error); return; }
        const value = Number.parseFloat(String(stdout).trim());
        if (!Number.isFinite(value) || value <= 0) rejectPromise(new Error("ffprobe returned no duration"));
        else resolvePromise(value);
      },
    );
  });
}

function probeDimensions(file: string): Promise<{ width: number; height: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      ffprobeBin(),
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file],
      { timeout: 30_000 },
      (error, stdout) => {
        if (error) { rejectPromise(error); return; }
        const parts = String(stdout).trim().split(",").map((part) => Number.parseInt(part, 10));
        const width = parts[0];
        const height = parts[1];
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
          rejectPromise(new Error("ffprobe returned no dimensions"));
        } else {
          const even = (value: number) => Math.max(16, Math.round(value / 2) * 2);
          const scale = Math.min(1, 1920 / Math.max(width, height));
          resolvePromise({ width: even(width * scale), height: even(height * scale) });
        }
      },
    );
  });
}

async function resolveSceneFile(ref: string, destDir: string, tag: string): Promise<string> {
  // Local editor media (saved generation outputs) is read straight from the
  // tenant uploads dir — an HTTP fetch back into this same server would 401
  // without the browser session cookie.
  const localName = ref.includes("/media/uploads/") ? basename(ref) : "";
  if (localName) {
    const dir = uploadDir();
    const file = join(dir, localName);
    if (!file.startsWith(dir)) throw new Error("scene file outside uploads");
    await stat(file);
    return file;
  }
  if (/^https:\/\//.test(ref)) {
    const response = await fetch(ref, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`scene download failed (${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error("scene download empty");
    if (bytes.length > 256 * 1024 * 1024) throw new Error("scene file too large");
    const ext = tag.startsWith("audio") ? ".mp3" : ".mp4";
    const dest = join(destDir, `${tag}${ext}`);
    await writeFile(dest, bytes);
    return dest;
  }
  throw new Error("unsupported scene reference");
}

export function styleVideoAssemblePlugin(): Plugin {
  return {
    name: "openchatcut-style-video-assemble",
    configureServer(server) {
      server.middlewares.use("/generate/style-assemble", async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== "POST") { send(res, 405, { error: "method_not_allowed" }); return; }
        let workDir = "";
        try {
          const body = await readJsonBody(req);
          const rawScenes = Array.isArray(body.scenes) ? body.scenes : [];
          if (rawScenes.length < 1 || rawScenes.length > 6) {
            send(res, 400, { error: "scenes must contain 1-6 items" });
            return;
          }
          type Scene = { video: string; audio?: string };
          const scenes: Scene[] = [];
          for (const item of rawScenes as Array<Record<string, unknown>>) {
            const video = typeof item.video === "string" ? item.video : "";
            const audio = typeof item.audio === "string" && item.audio ? item.audio : undefined;
            if (!video) { send(res, 400, { error: "each scene requires a video" }); return; }
            scenes.push({ video, audio });
          }

          workDir = await mkdtemp(join(tmpdir(), "occ-style-"));
          const durations: number[] = [];
          const segmentFiles: string[] = [];
          let canvasW = 1280;
          let canvasH = 720;
          const audioFiles: Array<{ index: number; file: string; offsetSeconds: number }> = [];

          for (let i = 0; i < scenes.length; i++) {
            const scene = scenes[i];
            const videoFile = await resolveSceneFile(scene.video, workDir, `video-${i}`);
            const duration = await probeDurationSeconds(videoFile);
            if (i === 0) {
              try {
                const dims = await probeDimensions(videoFile);
                canvasW = dims.width;
                canvasH = dims.height;
              } catch { /* keep default 1280x720 canvas */ }
            }
            durations.push(duration);
            const offsetSeconds = durations.slice(0, i).reduce((sum, value) => sum + value, 0);
            if (scene.audio) {
              const audioFile = await resolveSceneFile(scene.audio, workDir, `audio-${i}`);
              audioFiles.push({ index: i, file: audioFile, offsetSeconds });
            }
            const segment = join(workDir, `seg-${i}.mp4`);
            await runBin(ffmpegBin(), [
              "-nostdin", "-hide_banner", "-y",
              "-i", videoFile,
              "-vf", `fps=30,scale=${canvasW}:${canvasH}:force_original_aspect_ratio=decrease,pad=${canvasW}:${canvasH}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
              "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
              segment,
            ]);
            segmentFiles.push(segment);
          }

          const listFile = join(workDir, "concat.txt");
          await writeFile(listFile, segmentFiles.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join("\n"));
          const joined = join(workDir, "joined.mp4");
          await runBin(ffmpegBin(), [
            "-nostdin", "-hide_banner", "-y",
            "-f", "concat", "-safe", "0", "-i", listFile,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            joined,
          ]);

          const totalSeconds = durations.reduce((sum, value) => sum + value, 0);
          let finalFile = joined;
          if (audioFiles.length > 0) {
            const mixed = join(workDir, "mixed.mp4");
            const args: string[] = ["-nostdin", "-hide_banner", "-y", "-i", joined];
            for (const audio of audioFiles) args.push("-i", audio.file);
            const filters: string[] = [];
            audioFiles.forEach((audio, position) => {
              const delayMs = Math.round(audio.offsetSeconds * 1000);
              filters.push(`[${position + 1}:a]adelay=${delayMs}|${delayMs},apad[a${position}]`);
            });
            const labels = audioFiles.map((_, position) => `[a${position}]`).join("");
            filters.push(`${labels}amix=inputs=${audioFiles.length}:duration=longest:normalize=0[aout]`);
            args.push("-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[aout]",
              "-t", totalSeconds.toFixed(3),
              "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", mixed);
            await runBin(ffmpegBin(), args);
            finalFile = mixed;
          }

          const dir = uploadDir();
          await mkdir(dir, { recursive: true });
          const filename = `${randomUUID()}.mp4`;
          const dest = join(dir, filename);
          await writeFile(dest, await readFile(finalFile), { flag: "wx" });
          send(res, 200, {
            url: `/media/uploads/${filename}`,
            filename,
            durationSeconds: Math.round(totalSeconds * 10) / 10,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[style-assemble] ${message.slice(0, 300)}`);
          if (!res.headersSent) send(res, 502, { error: "style_assemble_failed", detail: message.slice(0, 200) });
        } finally {
          if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => {});
        }
      });
    },
  };
}
