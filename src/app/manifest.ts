import type { MetadataRoute } from "next";

/** Lets people install Tackboard on a phone, tablet or computer from the browser. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tackboard",
    short_name: "Tackboard",
    description: "Online whiteboard for sticky notes, diagrams and live collaboration.",
    start_url: "/boards",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f7f7f5",
    theme_color: "#ffe066",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
