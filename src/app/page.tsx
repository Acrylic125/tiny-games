import Link from "next/link";
import { games } from "@/games/catalog";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Tiny Games</h1>
      <p className="mt-2 text-neutral-400">Small games for the browser, rendered with WebGPU.</p>

      <ul className="mt-10 grid gap-4 sm:grid-cols-2">
        {games.map((game) => (
          <li key={game.slug}>
            <Link
              href={`/games/${game.slug}`}
              className="block rounded-lg border border-white/10 p-5 transition-colors hover:border-white/30 hover:bg-white/5"
            >
              <h2 className="font-medium">{game.title}</h2>
              <p className="mt-1 text-sm text-neutral-400">{game.description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
