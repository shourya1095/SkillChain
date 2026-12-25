import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";
import { Gate } from "@/components/Gate";
import { Nav } from "@/components/ui";

export const metadata: Metadata = {
  title: "SkillChain",
  description: "Freelance work paid through on-chain escrow, with juror-based dispute resolution",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Nav />
          <main>
            <Gate>{children}</Gate>
          </main>
        </Providers>
      </body>
    </html>
  );
}
