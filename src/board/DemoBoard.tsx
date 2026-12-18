"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BoardCanvas } from "./BoardCanvas";
import { sanitize } from "./draw";
import { sampleBoard } from "./sample";
import { MemoryStore } from "./store";
import { dataUrlUploader } from "./images";

const KEY = "tackboard.demo.v2";

/** A local-only board for trying the app without an account. Saved in this browser. */
export function DemoBoard() {
  const [ready, setReady] = useState(false);
  const store = useMemo(() => {
    let items = sampleBoard();
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) items = sanitize(JSON.parse(saved));
    } catch {}
    let meta = {};
    try {
      meta = JSON.parse(localStorage.getItem(KEY + ".meta") || "{}");
    } catch {}
    return new MemoryStore(items, meta);
  }, []);

  useEffect(() => {
    setReady(true);
    let t: ReturnType<typeof setTimeout>;
    const off = store.subscribe(() => {
      clearTimeout(t);
      t = setTimeout(() => {
        try {
          localStorage.setItem(KEY, JSON.stringify(store.list()));
          localStorage.setItem(KEY + ".meta", JSON.stringify(store.getMeta()));
        } catch {}
      }, 500);
    });
    return () => {
      off();
    };
  }, [store]);

  if (!ready) return null;
  return (
    <BoardCanvas
      store={store}
      name="Demo board"
      uploader={dataUrlUploader}
      right={
        <Link className="tb pri" href="/">
          Sign in to share
        </Link>
      }
    />
  );
}
