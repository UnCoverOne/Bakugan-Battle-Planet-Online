import Link from "next/link";
import {SystemState} from "../../components/application/SystemState";
export const metadata={title:"Offline | Bakugan Battle Planet Online",description:"Reconnect to continue playing."};
export default function OfflinePage(){return <SystemState tone="offline" title="You are offline" description="Reconnect to the server to continue. Your saved personal decks and drafts remain on this device." actions={<><Link className="bb-button bb-button--primary" href="/">Try Again</Link><Link className="bb-button bb-button--secondary" href="/decks">My Decks</Link></>}/>;}
