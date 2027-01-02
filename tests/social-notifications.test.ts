import test from "node:test";
import assert from "node:assert/strict";
import {enqueueSocialNotifications,isSocialNotificationRoute,MAX_PENDING_SOCIAL_NOTIFICATIONS,MAX_VISIBLE_SOCIAL_NOTIFICATIONS,notificationText,type SocialNotificationInput} from "../lib/social-notifications";
import {audioMix} from "../components/application/audio/AudioMixer";
import {normalizeAppSettings,restorePreferenceCategory} from "../lib/settings-preferences";
const message=(targetId:string,body="Hello"):SocialNotificationInput=>({kind:"message",targetId,sender:"Brawler",body});
test("groups repeated messages without replacing unrelated cards or changing queue order",()=>{
 const friend:SocialNotificationInput={kind:"friend",targetId:"a",sender:"Brawler"};
 const invite:SocialNotificationInput={kind:"invite",targetId:"a",sender:"Brawler",mode:"ranked"};
 const initial=enqueueSocialNotifications([],[message("a"),friend,invite]);
 const updated=enqueueSocialNotifications(initial,[message("a","New"),friend,invite]);
 assert.equal(updated.length,3);assert.equal(updated[0].count,2);assert.equal(updated[0].revision,1);
 assert.equal(notificationText(updated[0]).detail,"2 new messages");
 assert.deepEqual(updated.slice(1),initial.slice(1));
 assert.equal(initial[0].count,1);
});
test("retains visible cards and bounds a burst without growing the queue indefinitely",()=>{
 const initial=enqueueSocialNotifications([],[message("a"),message("b"),message("c")]);
 const result=enqueueSocialNotifications(initial,Array.from({length:100},(_,i)=>message("extra"+i)));
 assert.equal(result.length,MAX_VISIBLE_SOCIAL_NOTIFICATIONS+MAX_PENDING_SOCIAL_NOTIFICATIONS);
 assert.deepEqual(result.slice(0,3),initial);
 assert.equal(result.at(-1)?.targetId,"extra99");
});
test("suppresses immersive activity but not lobby or normal browsing",()=>{
 for(const route of ["/play/match","/play/match/","/admin/testing","/profile/records/a/replay/"])assert.equal(isSocialNotificationRoute(route),false);
 for(const route of ["/","/play/lobby","/decks","/compendium"])assert.equal(isSocialNotificationRoute(route),true);
});
test("notification preferences are independent, normalized and resettable",()=>{
 const settings=normalizeAppSettings({notificationSoundsEnabled:false,notificationSoundVolume:200,gameSoundVolume:42});
 assert.equal(settings.notificationSoundVolume,100);assert.equal(audioMix(settings).notification,0);
 assert.equal(audioMix(settings).alert,.42);
 assert.equal(audioMix({gameSoundsEnabled:false,uiSoundsEnabled:false}).notification,.55);
 assert.equal(restorePreferenceCategory(settings,"Audio").notificationSoundsEnabled,true);
 assert.equal(restorePreferenceCategory(settings,"Audio").notificationSoundVolume,55);
});
