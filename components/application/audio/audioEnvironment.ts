type NavigatorWithAudioSession=Navigator&{audioSession?:{type:"auto"|"ambient"|"playback"|"transient"|"transient-solo"|"play-and-record"}};
type NavigatorWithMobileHint=Navigator&{userAgentData?:{mobile?:boolean}};
export function configureAmbientAudioSession(){
 if(typeof navigator==="undefined")return;
 const session=(navigator as NavigatorWithAudioSession).audioSession;
 if(session)try{session.type="ambient";}catch{/* optional browser enhancement */}
}
export function isMobileAudioEnvironment(){
 if(typeof navigator==="undefined")return false;
 const nav=navigator as NavigatorWithMobileHint;
 return nav.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(nav.userAgent)||nav.platform==="MacIntel"&&nav.maxTouchPoints>1;
}
export function shouldSuspendAudioInBackground(){return typeof document!=="undefined"&&document.visibilityState==="hidden"&&isMobileAudioEnvironment();}
