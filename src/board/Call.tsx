"use client";

import type { Room } from "@liveblocks/client";
import { useEffect, useRef, useState } from "react";

/**
 * Audio/video calls inside a board, browser to browser (WebRTC). The board's live connection carries
 * the setup messages, so there's no extra service. Works best for small groups (up to about 6).
 * Set NEXT_PUBLIC_TURN_URL / _USERNAME / _CREDENTIAL to add a relay for strict company networks.
 */
type Msg = { t: "rtc-join" | "rtc-leave" } | { t: "rtc-offer" | "rtc-answer"; to: number; sdp: RTCSessionDescriptionInit } | { t: "rtc-ice"; to: number; cand: RTCIceCandidateInit };
type Peer = { name: string; stream: MediaStream | null };

const ICE: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ...(process.env.NEXT_PUBLIC_TURN_URL ? [{ urls: process.env.NEXT_PUBLIC_TURN_URL, username: process.env.NEXT_PUBLIC_TURN_USERNAME, credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL }] : []),
];
const MAX = 8;

export function CallDock({ room }: { room: Room }) {
  const [inCall, setInCall] = useState(false);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [peers, setPeers] = useState<Map<number, Peer>>(new Map());
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [others, setOthers] = useState<{ id: number; name: string; inCall: boolean }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const pcs = useRef(new Map<number, RTCPeerConnection>());
  const localRef = useRef<MediaStream | null>(null);
  const inCallRef = useRef(false);
  const names = useRef(new Map<number, string>());

  const me = () => (room as unknown as { getSelf(): { connectionId: number } | null }).getSelf()?.connectionId ?? -1;
  const send = (m: Msg) => (room as unknown as { broadcastEvent(e: unknown): void }).broadcastEvent(m);
  const setPeer = (id: number, p: Partial<Peer>) =>
    setPeers((cur) => {
      const n = new Map(cur);
      n.set(id, { name: names.current.get(id) ?? "Guest", stream: null, ...cur.get(id), ...p });
      return n;
    });
  const drop = (id: number) => {
    pcs.current.get(id)?.close();
    pcs.current.delete(id);
    setPeers((cur) => {
      const n = new Map(cur);
      n.delete(id);
      return n;
    });
  };
  const peer = (id: number) => {
    let pc = pcs.current.get(id);
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE });
    pcs.current.set(id, pc);
    localRef.current?.getTracks().forEach((t) => pc!.addTrack(t, localRef.current!));
    pc.ontrack = (e) => setPeer(id, { stream: e.streams[0] ?? new MediaStream([e.track]) });
    pc.onicecandidate = (e) => e.candidate && send({ t: "rtc-ice", to: id, cand: e.candidate.toJSON() });
    pc.onconnectionstatechange = () => {
      if (pc!.connectionState === "failed" || pc!.connectionState === "closed") drop(id);
    };
    setPeer(id, {});
    return pc;
  };

  useEffect(() => {
    const r = room as unknown as {
      subscribe(ev: "event", cb: (e: { connectionId: number; event: Msg }) => void): () => void;
      subscribe(ev: "others", cb: (o: readonly { connectionId: number; presence: { inCall?: boolean }; info?: { name?: string } }[]) => void): () => void;
    };
    const offEv = r.subscribe("event", async ({ connectionId: from, event: m }) => {
      if (!m || typeof m !== "object" || !String(m.t).startsWith("rtc-")) return;
      if ("to" in m && m.to !== me()) return;
      try {
        if (m.t === "rtc-join" && inCallRef.current) {
          if (pcs.current.size >= MAX - 1) return;
          const pc = peer(from);
          await pc.setLocalDescription(await pc.createOffer());
          send({ t: "rtc-offer", to: from, sdp: pc.localDescription!.toJSON() });
        } else if (m.t === "rtc-offer" && inCallRef.current) {
          const pc = peer(from);
          await pc.setRemoteDescription(m.sdp);
          await pc.setLocalDescription(await pc.createAnswer());
          send({ t: "rtc-answer", to: from, sdp: pc.localDescription!.toJSON() });
        } else if (m.t === "rtc-answer") await pcs.current.get(from)?.setRemoteDescription(m.sdp);
        else if (m.t === "rtc-ice") await pcs.current.get(from)?.addIceCandidate(m.cand).catch(() => {});
        else if (m.t === "rtc-leave") drop(from);
      } catch (e) {
        setErr((e as Error).message);
      }
    });
    const offOthers = r.subscribe("others", (list) => {
      for (const o of list) names.current.set(o.connectionId, o.info?.name ?? "Guest");
      setOthers(list.map((o) => ({ id: o.connectionId, name: o.info?.name ?? "Guest", inCall: !!o.presence?.inCall })));
      // someone left the board: end our connection to them
      for (const id of [...pcs.current.keys()]) if (!list.some((o) => o.connectionId === id)) drop(id);
    });
    return () => {
      offEv();
      offOthers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  const join = async (video: boolean) => {
    setErr(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { width: 640, height: 360 } : false });
      localRef.current = s;
      setLocal(s);
      setCam(video);
      setMic(true);
      inCallRef.current = true;
      setInCall(true);
      (room as unknown as { updatePresence(p: object): void }).updatePresence({ inCall: true });
      send({ t: "rtc-join" });
    } catch (e) {
      setErr((e as Error).name === "NotAllowedError" ? "Allow the microphone (and camera) in your browser to join." : (e as Error).message);
    }
  };
  const leave = () => {
    send({ t: "rtc-leave" });
    for (const id of [...pcs.current.keys()]) drop(id);
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    setLocal(null);
    inCallRef.current = false;
    setInCall(false);
    (room as unknown as { updatePresence(p: object): void }).updatePresence({ inCall: false });
  };
  useEffect(() => () => {
    if (inCallRef.current) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inCallOthers = others.filter((o) => o.inCall);
  if (!inCall)
    return (
      <div className="call-dock panel">
        <button className="tb" onClick={() => join(false)} title="Join with audio">
          📞 {inCallOthers.length ? `Join call (${inCallOthers.length})` : "Start call"}
        </button>
        <button className="tb" onClick={() => join(true)} title="Join with video">
          🎥
        </button>
        {err && <span className="err small">{err}</span>}
      </div>
    );
  return (
    <div className="call-dock panel in-call" aria-label="Call">
      <div className="tiles">
        <Tile stream={local} name="You" muted self video={cam} />
        {[...peers.entries()].map(([id, p]) => (
          <Tile key={id} stream={p.stream} name={p.name} />
        ))}
      </div>
      <div className="row">
        <button
          className={"ib sm" + (mic ? "" : " off")}
          aria-pressed={!mic}
          title={mic ? "Mute" : "Unmute"}
          aria-label={mic ? "Mute microphone" : "Unmute microphone"}
          onClick={() => {
            localRef.current?.getAudioTracks().forEach((t) => (t.enabled = !mic));
            setMic(!mic);
          }}
        >
          {mic ? "🎙️" : "🔇"}
        </button>
        <button
          className={"ib sm" + (cam ? "" : " off")}
          title={cam ? "Turn camera off" : "Turn camera on"}
          aria-label={cam ? "Turn camera off" : "Turn camera on"}
          disabled={!localRef.current?.getVideoTracks().length}
          onClick={() => {
            localRef.current?.getVideoTracks().forEach((t) => (t.enabled = !cam));
            setCam(!cam);
          }}
        >
          {cam ? "📷" : "🚫"}
        </button>
        <span className="small muted">{peers.size ? `${peers.size + 1} in call` : "Waiting for others…"}</span>
        <span className="sp" />
        <button className="btn sm danger" onClick={leave}>
          Leave
        </button>
      </div>
      {err && <p className="err small">{err}</p>}
    </div>
  );
}

function Tile({ stream, name, muted, self, video = true }: { stream: MediaStream | null; name: string; muted?: boolean; self?: boolean; video?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && stream) ref.current.srcObject = stream;
  }, [stream]);
  const hasVideo = video && !!stream?.getVideoTracks().length;
  return (
    <figure className={"tile" + (self ? " self" : "")}>
      <video ref={ref} autoPlay playsInline muted={muted} style={{ display: hasVideo ? "block" : "none" }} />
      {!hasVideo && <div className="tile-av">{name.slice(0, 1).toUpperCase()}</div>}
      <figcaption>{name}</figcaption>
    </figure>
  );
}
