import type { Metadata } from "next";
import "./foundation.css";
import "./design-system.css";
import "./site-motion.css";
import { AccountHistorySync } from "../components/application/AccountHistorySync";
import { LobbyChatProvider } from "../components/application/LobbyChatProvider";
import { LobbySessionProvider } from "../components/application/LobbySessionProvider";
import { AppProvider } from "../components/application/AppProvider";
import { AppShell } from "../components/application/AppShell";
import {ConfirmationProvider} from "../components/application/ConfirmationProvider";
import { GuestExperienceController } from "../components/application/GuestExperienceController";
import { AssetFreshness } from "../components/AssetFreshness";
import { WebVitalsReporter } from "../components/WebVitalsReporter";

const SILENT_STYLESHEET_URL = "/silent-ui.css";

export const metadata: Metadata = {
  title: {
    default: "Bakugan Battle Planet Online",
    template: "%s | Bakugan Battle Planet Online",
  },
  description: "Build a Battle Planet deck, construct the Hide Matrix, and play a rules-guided online Bakugan TCG match.",
  icons: {
    icon: { url: "/assets/branding/logo.png", type: "image/png" },
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        {/* Stable, separately served CSS allows cosmetic rollouts without replacing compiled chunks. */}
        <link rel="stylesheet" href={SILENT_STYLESHEET_URL} />
      </head>
      <body>
        <AssetFreshness />
        <WebVitalsReporter />
        <AppProvider>
          <AccountHistorySync />
          <GuestExperienceController />
          <LobbySessionProvider><LobbyChatProvider><ConfirmationProvider><AppShell>{children}</AppShell></ConfirmationProvider></LobbyChatProvider></LobbySessionProvider>
        </AppProvider>
      </body>
    </html>
  );
}

