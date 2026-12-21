"use client";
import { getLang } from "@/i18n/i18n";

import { useEffect, useRef, useState } from "react";
import type { BoardEngine } from "./engine";
import type { Item } from "./types";

/** Uploads a recording and returns its address. */
export type MediaUploader = (blob: Blob, onProgress?: (pct: number) => void) => Promise<string>;

/**
 * Talktrack: records your screen (pick the board's tab or window) with your microphone,
 * then adds the recording to the board as a video card anyone can play.
 */
export function TalktrackRecorder({ eng, upload, uploadPoster, onDone, onError }: { eng: BoardEngine; upload: MediaUploader; uploadPoster: (b: Blob) => Promise<string>; onDone: () => void; onError: (m: string) => void }) {
  const [state, setState] = useState<"idle" | "rec" | "saving">("idle");
  const [secs, setSecs] = useState(0);
  const [pct, setPct] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const streams = useRef<MediaStream[]>([]);
  const started = useRef(0);

  const stopAll = () => streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  useEffect(() => () => stopAll(), []);
  useEffect(() => {
    if (state !== "rec") return;
    const i = setInterval(() => setSecs(Math.round((Date.now() - started.current) / 1000)), 500);
    return () => clearInterval(i);
  }, [state]);

  const start = async () => {
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 24 }, audio: false });
      streams.current = [screen];
      let mic: MediaStream | null = null;
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        streams.current.push(mic);
      } catch {
        // no microphone: record silent video
      }
      const tracks = [...screen.getVideoTracks(), ...(mic?.getAudioTracks() ?? [])];
      const stream = new MediaStream(tracks);
      const type = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const r = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 2_500_000 } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => finish(new Blob(chunks, { type: r.mimeType || "video/webm" }));
      screen.getVideoTracks()[0].addEventListener("ended", () => r.state === "recording" && r.stop());
      r.start(1000);
      rec.current = r;
      started.current = Date.now();
      setSecs(0);
      setState("rec");
    } catch (e) {
      stopAll();
      onError((e as Error).name === "NotAllowedError" ? "Screen recording was cancelled or not allowed." : "This browser can't record the screen.");
      onDone();
    }
  };

  const finish = async (blob: Blob) => {
    stopAll();
    setState("saving");
    try {
      const dur = (Date.now() - started.current) / 1000;
      const { poster, w, h } = await posterOf(blob);
      const [media, posterUrl] = await Promise.all([upload(blob, setPct), uploadPoster(poster)]);
      eng.addVideo(media, posterUrl, w, h, dur, `Talktrack · ${new Date().toLocaleDateString(getLang(), { month: "short", day: "numeric" })}`);
    } catch (e) {
      onError((e as Error).message || "Couldn't save the recording.");
    } finally {
      onDone();
    }
  };

  useEffect(() => {
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "idle") return null;
  return (
    <div className="chip-live rec" role="status">
      {state === "rec" ? (
        <>
          <i className="rec-dot" />
          <b>
            Recording {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
          </b>
          <button className="link" onClick={() => rec.current?.stop()}>
            Stop and add to board
          </button>
        </>
      ) : (
        <b>Saving recording… {pct ? `${pct}%` : ""}</b>
      )}
    </div>
  );
}

/** First frame of a video as a JPEG poster. */
async function posterOf(blob: Blob): Promise<{ poster: Blob; w: number; h: number }> {
  const v = document.createElement("video");
  v.muted = true;
  v.src = URL.createObjectURL(blob);
  await new Promise<void>((res) => {
    v.onloadeddata = () => res();
    v.onerror = () => res();
    setTimeout(res, 4000);
  });
  try {
    v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    await new Promise((r) => {
      v.onseeked = r;
      setTimeout(r, 1500);
    });
  } catch {}
  const w = v.videoWidth || 1280,
    h = v.videoHeight || 720;
  const c = document.createElement("canvas");
  const s = Math.min(1, 960 / w);
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  try {
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  } catch {}
  URL.revokeObjectURL(v.src);
  const poster = await new Promise<Blob>((r) => c.toBlob((b) => r(b ?? new Blob()), "image/jpeg", 0.8));
  return { poster, w, h };
}

/** Plays a video item in a dialog. */
export function VideoPlayer({ it, onClose }: { it: Item; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="ov" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box panel wide" role="dialog" aria-label={it.text || "Video"}>
        <h2>{it.text || "Talktrack"}</h2>
        {it.media ? <video src={it.media} poster={it.src} controls autoPlay style={{ width: "100%", borderRadius: 10, background: "#000" }} /> : <p className="muted">This recording isn't available.</p>}
        <div className="row">
          <span className="sp" />
          <button className="btn pri" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
