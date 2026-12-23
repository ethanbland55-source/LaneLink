import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionUser } from "./lib/auth";

/**
 * Everything is behind the door except the door itself.
 *
 * Without a live session: API calls get a 401; pages go to the lock screen if
 * this device has been trusted before (it'll ask for the pattern), or to the
 * sign-in page if not. The device check itself happens in /api/auth/unlock —
 * the edge can't reach the database, and a cookie being present proves nothing.
 */
export async function middleware(req: NextRequest) {
  const user = await sessionUser(req.cookies.get(SESSION_COOKIE)?.value);
  if (user != null) return NextResponse.next();

  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const url = req.nextUrl.clone();
  url.pathname = req.cookies.get("lane_device")?.value ? "/unlock" : "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Open: the sign-in and unlock pages, the auth routes, the Shortcut's
    // token-checked ingest route, the version check, and static assets
    // (ocr/ is the photo reader's public model files).
    "/((?!login|unlock|api/auth|api/ingest|api/version|_next/static|_next/image|ocr/|favicon.ico|icon|apple-icon|manifest).*)",
  ],
};
