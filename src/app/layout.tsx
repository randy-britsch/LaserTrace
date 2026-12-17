import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
  src: "../../public/fonts/Montserrat-Regular.ttf",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const displayFont = localFont({
  src: "../../public/fonts/PlayfairDisplay-Regular.ttf",
  variable: "--font-display",
  weight: "400 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LaserTrace — Laser & Embroidery Design Studio",
  description: "Turn artwork into machine-ready laser engraving and embroidery designs, with a preview you can refine before export.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${displayFont.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
