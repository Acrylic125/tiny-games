import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GameHost } from "@/components/game-host";
import { games, getGame } from "@/games/catalog";

export function generateStaticParams() {
  return games.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: PageProps<"/games/[slug]">): Promise<Metadata> {
  const game = getGame((await params).slug);
  return game ? { title: `${game.title} · Tiny Games`, description: game.description } : {};
}

export default async function GamePage({ params }: PageProps<"/games/[slug]">) {
  const game = getGame((await params).slug);
  if (!game) notFound();

  return (
    <main className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3">
        <div className="flex items-baseline gap-3">
          <Link href="/" className="text-sm text-neutral-400 hover:text-neutral-100">
            ← Tiny Games
          </Link>
          <h1 className="font-medium">{game.title}</h1>
        </div>
        {game.controls && <p className="text-xs text-neutral-500">{game.controls}</p>}
      </header>
      <div className="min-h-0 flex-1">
        <GameHost slug={game.slug} />
      </div>
    </main>
  );
}
