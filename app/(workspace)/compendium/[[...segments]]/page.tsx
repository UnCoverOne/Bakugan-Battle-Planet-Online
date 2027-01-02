import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isCompendiumSection } from "../../../../lib/compendium-navigation";
import { CompendiumScreen } from "../../../../components/routes/CompendiumScreen";

export const metadata: Metadata = { title: "Card, BakuCore & Rules Compendium", description: "Browse the supplied card and BakuCore catalogue, advanced glossary, symbol reference, published rulings, and digital gameplay mechanics." };
export default async function CompendiumPage({ params }: { params: Promise<{ segments?: string[] }> }) {
  const { segments = [] } = await params;
  if (segments.length > 1 || (segments.length && (!isCompendiumSection(segments[0]) || segments[0] === "cards"))) notFound();
  return <CompendiumScreen segments={segments} />;
}
