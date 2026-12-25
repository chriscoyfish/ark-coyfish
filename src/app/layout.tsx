import type { Metadata } from "next";
import { Cinzel, Crimson_Pro, IM_Fell_English_SC, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const cinzel = Cinzel({
  subsets: ["latin"],
  variable: "--font-cinzel",
  weight: ["500", "600", "700"],
});

const imFell = IM_Fell_English_SC({
  subsets: ["latin"],
  variable: "--font-fell",
  weight: ["400"],
});

const crimsonPro = Crimson_Pro({
  subsets: ["latin"],
  variable: "--font-crimson",
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Arkham Online — Arkham Horror: The Card Game | arkham.coyfish.tech",
  description:
    "Play 2-handed solo Arkham Horror: The Card Game through Night of the Zealot and The Dunwich Legacy using live ArkhamDB decks.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${cinzel.variable} ${imFell.variable} ${crimsonPro.variable} ${jetbrainsMono.variable} h-full dark antialiased`}
    >
      <body className="min-h-full bg-[#090807] text-[#ede4d1] selection:bg-[#c9a24b]/35 selection:text-amber-50">
        {children}
      </body>
    </html>
  );
}
