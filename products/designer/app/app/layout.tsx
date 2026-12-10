import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "@iron/designer/tokens.css";
import "@iron/designer/fonts.css";
import "@iron/designer/designer.css";
import "@iron/designer/mesh.css";

export const metadata: Metadata = {
  title: "3D designer — Design Engineering",
  description: "Standalone shell for the 3D designer",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="m-0 min-h-screen">{children}</body>
    </html>
  );
}
