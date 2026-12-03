import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import { Providers } from "@/components/layout/providers";
import "./globals.css";

// Built to keep I/l/1 and 0/O distinct: PR numbers, branch names and repo slugs are the main content here.
const sans = Atkinson_Hyperlegible_Next({ subsets: ["latin", "latin-ext"], variable: "--font-atkinson", display: "swap" });

export const metadata: Metadata = {
  title: "PR Command Centre",
  description: "Manage GitHub pull requests across repositories, organisations and accounts.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable} suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
