import type { Metadata } from "next";
import { CardCreator } from "../../../components/card-creator/CardCreator";

export const metadata: Metadata = { title: "Card Creator", description: "Design and download custom cards on your device." };

export default function CardCreatorPage() {
  return <CardCreator />;
}
