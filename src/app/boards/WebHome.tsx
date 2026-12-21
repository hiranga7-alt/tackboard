"use client";

import { useEffect, useMemo, useState } from "react";
import { serverUploader } from "@/board/images";
import { Bell } from "@/home/Bell";
import { Home, type HomeBackend } from "@/home/Home";
import { signOutAction } from "../actions";
import { createBoardWith, deleteTemplate, listBoards, listTemplates, moveBoard, removeBoard, saveTemplate, setBoardContent, starBoard } from "../home-actions";

export function WebHome({ user, admin }: { user: { name?: string | null; email?: string | null; image?: string | null }; admin?: boolean }) {
  const [ai, setAi] = useState(false);
  useEffect(() => {
    fetch("/api/ai")
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => setAi(!!s?.providers?.length), () => {});
  }, []);
  const backend = useMemo<HomeBackend>(
    () => ({
      user,
      shared: true,
      ai,
      list: () => listBoards(),
      create: (o) => createBoardWith(o),
      createThen: async (name, space, build) => {
        const id = await createBoardWith({ name, space });
        try {
          await setBoardContent(id, await build(serverUploader(id)));
        } catch (e) {
          await removeBoard(id).catch(() => {});
          throw e;
        }
        return id;
      },
      href: (id) => `/b/${id}`,
      star: (id, on) => starBoard(id, on),
      move: (id, sp) => moveBoard(id, sp),
      remove: (b) => removeBoard(b.id),
      uploader: serverUploader(""),
      templates: { list: () => listTemplates(), save: (n, items) => saveTemplate(n, items), remove: (id) => deleteTemplate(id) },
      actions: (
        <>
          <Bell />
          {admin && (
            <a className="btn" href="/admin">
              Admin
            </a>
          )}
          <a className="btn" href="/settings">
            Settings
          </a>
        <form action={signOutAction}>
          <button className="btn">Sign out</button>
        </form>
        </>
      ),
    }),
    [user, ai, admin],
  );
  return <Home backend={backend} />;
}
