import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";
import { Shell } from "./shell";
import { APP_NAME } from "@/lib/brand";

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Food, swimming and the gym — one plan that adapts.",
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#05070a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Android offers its install box once, often before React is up. Keep it for the walkthrough. */
const INSTALL_SCRIPT = `addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.laneInstall=e;dispatchEvent(new Event('lane-install'));});`;

/** Sets the area colour before first paint, so a reload never flashes the wrong light. */
const AREA_SCRIPT = `(function(){try{var p=location.pathname;var a=p.indexOf('/swim')===0?'swim':p.indexOf('/gym')===0?'gym':p.indexOf('/season')===0?'season':p.indexOf('/me')===0?'setup':'nutrition';document.body.dataset.area=a;}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={archivo.variable}>
      <body data-area="nutrition">
        <script dangerouslySetInnerHTML={{ __html: AREA_SCRIPT + INSTALL_SCRIPT }} />
        <div className="sky" aria-hidden="true">
          <div className="motif" />
        </div>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
