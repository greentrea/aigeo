import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hydro CH — Schweizer Gewässer live",
  description: "Interaktive ArcGIS-Karte mit aktuellen Abflüssen, Pegeln, Wassertemperaturen und Zeitreihen von Bund und Kantonen in der Schweiz.",
  openGraph: {
    title: "Hydro CH — Schweizer Gewässer live",
    description: "Aktuelle Abflüsse und Pegelstände auf einer interaktiven Schweizer Karte.",
    type: "website",
    images: ["https://hydro-ch-live.stefan-grafen.chatgpt.site/og.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Hydro CH — Schweizer Gewässer live",
    description: "Aktuelle Abflüsse und Pegelstände auf einer interaktiven Schweizer Karte.",
    images: ["https://hydro-ch-live.stefan-grafen.chatgpt.site/og.png"],
  },
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de">
      <head><link rel="stylesheet" href="https://js.arcgis.com/5.1/esri/themes/light/main.css" /></head>
      <body className="calcite-mode-dark">{children}</body>
    </html>
  );
}
