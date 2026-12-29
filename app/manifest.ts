import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/brand";

/** What a phone needs to keep this on the home screen as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    start_url: "/",
    display: "standalone",
    background_color: "#05070a",
    theme_color: "#05070a",
    icons: [192, 512].flatMap((n) => (["any", "maskable"] as const).map((purpose) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose }))),
  };
}
