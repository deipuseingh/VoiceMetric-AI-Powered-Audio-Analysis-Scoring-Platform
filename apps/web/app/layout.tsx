import type { ReactNode } from "react";
import "./styles.css";

export const metadata = {
  title: "VoiceScore",
  description: "Audio transcription, analysis, and scoring platform",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
