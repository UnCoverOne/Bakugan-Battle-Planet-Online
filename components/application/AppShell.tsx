"use client";
import {useConfirmation} from "./ConfirmationProvider";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { VERSION_MISMATCH_EVENT } from "../AssetFreshness";
import { SystemState, VersionMismatchScreen } from "./SystemState";
import { LoadingScreen } from "./LoadingScreen";
import { AccountAccessModal, GuestAccountPrompt } from "./AccountAccessModal";
import { isAccountRequiredPage } from "../../lib/account-intent";
import { useAppFields } from "./AppProvider";
import { SocialProvider } from "../social/SocialProvider";
import {SocialNotifications} from "../social/SocialNotifications";
import { SocialDrawer } from "../social/SocialMenu";
import { SiteNavigation } from "./SiteNavigation";
import { MusicLayer } from "./MusicLayer";
import { SettingsMenuProvider } from "./SettingsMenuProvider";
import { AudioProvider } from "./audio/AudioProvider";

export function AppShell({ children }:React.PropsWithChildren) {
  const pathname = usePathname();
  const confirmAction=useConfirmation();
  const {
    ready, authChecking, authUser, accountDataReady, authError, identityReloadRequired,
    retryCloudLoad, signOutAccount, accountPrompt, dismissAccountPrompt,
    accountAccessMode, requestAccountAccess, closeAccountAccess, toast, storageHealth,
  } = useAppFields([
    "ready", "authChecking", "authUser", "accountDataReady", "authError", "identityReloadRequired",
    "retryCloudLoad", "signOutAccount", "accountPrompt", "dismissAccountPrompt",
    "accountAccessMode", "requestAccountAccess", "closeAccountAccess", "toast", "storageHealth",
  ]);
  const [versionMismatch, setVersionMismatch] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  useEffect(() => {
    const show = () => setVersionMismatch(true);
    window.addEventListener(VERSION_MISMATCH_EVENT, show);
    return () => window.removeEventListener(VERSION_MISMATCH_EVENT, show);
  }, []);
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const logout = async () => {
    if (await signOutAccount()) return;
    if (await confirmAction({title:"Sign Out",consequence:"Cloud save or Training checkpoint recovery could not finish. Sign out anyway? Unsaved account data is retained for recovery where possible; unconfirmed Training progress may be lost.",confirmLabel:"Sign Out"})) {
      await signOutAccount({ retainUnsynced: true });
    }
  };
  if(identityReloadRequired)return <main><SystemState variant="viewport" tone="error" title="Account session changed" description="Your login changed in another tab. Refresh to continue with the current identity." actions={<button className="bb-button bb-button--primary" onClick={()=>window.location.reload()}>Refresh</button>}/></main>;
  if (!ready || authChecking) return <main><LoadingScreen variant="viewport" branded/></main>;
  if (authUser && !accountDataReady) return (
    <main>
      {authError?<SystemState variant="viewport" tone="error" title="Account data unavailable" description={authError+" Your guest data remains separate."} actions={<><button className="bb-button bb-button--primary" onClick={()=>void retryCloudLoad()}>Retry</button><button className="bb-button bb-button--quiet" onClick={()=>void logout()}>Sign Out</button></>}/>:<LoadingScreen variant="viewport" label="Loading account data…"/>}
    </main>
  );
  const immersiveMatch = pathname === "/play/match" || pathname === "/admin/testing" || pathname === "/admin/testing/" || Boolean(authUser && /^\/profile\/records\/[^/]+\/replay\/?$/.test(pathname));
  const cardCreator = /^\/card-creator\/?$/.test(pathname);
  return (
    <AudioProvider key={authUser?.id ?? "guest"}>
      <SocialProvider key={authUser?.id ?? "guest"}>
      <SettingsMenuProvider>
      <MusicLayer />
      <div className={immersiveMatch ? "blank-shell immersive-shell" : cardCreator ? "blank-shell card-creator-shell" : "blank-shell"}>
        <a className="skip-link" href="#main-content">Skip to content</a>
        {!immersiveMatch && <SiteNavigation onLogout={logout} />}
        {!isOnline && <p role="status">Offline: network features are unavailable.</p>}
        {!authUser && storageHealth.status === "error" && <p role="alert">Browser data could not be saved. {storageHealth.message} Export your data from Settings before leaving.</p>}
        <main id="main-content">{children}</main>
        {accountPrompt && !(pathname==="/play/match"&&accountPrompt==="match-complete") && !authUser && !isAccountRequiredPage(pathname) && <GuestAccountPrompt reason={accountPrompt}
          onLogin={() => requestAccountAccess("login", true)}
          onRegister={() => requestAccountAccess("signup", true)}
          onDismiss={dismissAccountPrompt} />}
        {accountAccessMode && !authUser && <AccountAccessModal
          mode={accountAccessMode} onClose={closeAccountAccess} />}
        {toast && <p role="status">{toast}</p>}
        {versionMismatch && <VersionMismatchScreen onRefresh={() => window.location.reload()} />}
        {!immersiveMatch && <SocialNotifications/>}
        <SocialDrawer />
      </div>
      </SettingsMenuProvider>
      </SocialProvider>
    </AudioProvider>
  );
}

