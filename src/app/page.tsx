import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CourseBest } from "@/components/course-best";
import { WebGPUStatus } from "@/components/webgpu-status";
import { games } from "@/games/catalog";

export default function Home() {
  return (
    <main className="relative flex-1">
      <header className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-4 sm:px-8 sm:py-6">
        <h1 className="font-display text-base font-semibold tracking-tight">Tiny Games</h1>
        <WebGPUStatus />
      </header>

      {games.map((game, gameIndex) => (
        <section
          key={game.slug}
          aria-labelledby={`${game.slug}-title`}
          className="relative flex min-h-svh flex-col lg:block lg:h-svh lg:min-h-[40rem]"
        >
          {/* On wide screens the title sits over the course art; pointer-events-none lets clicks reach the panels. */}
          <div className="pointer-events-none relative z-10 flex flex-col gap-4 px-4 pt-24 pb-8 sm:px-8 lg:absolute lg:inset-x-0 lg:bottom-0 lg:flex-row lg:items-end lg:justify-between lg:gap-12 lg:pt-0 lg:pb-4">
            <h2
              id={`${game.slug}-title`}
              className="-ml-[0.06em] pb-[0.18em] font-display text-[clamp(6rem,28vw,17rem)] leading-[0.78] font-bold tracking-[-0.07em]"
            >
              {game.title}
            </h2>
            <div className="max-w-sm lg:pb-3 lg:text-right">
              <p className="text-lg text-foreground/90">{game.description}</p>
              {game.controls && <p className="mt-2 text-sm text-muted pointer-coarse:hidden">{game.controls}</p>}
            </div>
          </div>

          <ul className="group/courses flex flex-1 flex-col gap-1 lg:absolute lg:inset-0 lg:flex-row">
            {game.courses.map((course) => (
              <li
                key={course.id}
                className="flex min-h-[60svh] flex-1 transition-[flex-grow] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none lg:min-h-0 lg:hover:grow-[1.7] lg:has-focus-visible:grow-[1.7]"
              >
                <Link
                  href={`/games/${game.slug}?course=${course.id}`}
                  style={{ "--accent": course.accent, background: course.card } as CSSProperties}
                  className="group/course relative isolate flex w-full flex-col justify-end overflow-hidden p-4 outline-none sm:p-8 lg:justify-start lg:pt-24"
                >
                  {course.preview && (
                    <Image
                      src={course.preview}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) max(65vw, 178svh), max(100vw, 107svh)"
                      loading={gameIndex === 0 ? "eager" : "lazy"}
                      fetchPriority={gameIndex === 0 ? "high" : "auto"}
                      className="-z-20 animate-settle object-cover transition-[opacity,scale] duration-700 group-hover/course:scale-105 motion-reduce:animate-none motion-reduce:transition-none lg:group-hover/courses:opacity-55 lg:group-hover/course:opacity-100"
                    />
                  )}
                  <div
                    aria-hidden
                    className="absolute inset-0 -z-10 bg-linear-to-t from-background/90 via-background/20 to-transparent lg:bg-linear-to-b lg:from-background/80 lg:via-transparent lg:via-35% lg:to-background lg:to-95%"
                  />
                  <div
                    aria-hidden
                    className="absolute inset-0 ring-(--accent) transition-shadow ring-inset group-focus-visible/course:ring-4"
                  />

                  <h3 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{course.name}</h3>
                  <p className="mt-2 max-w-sm text-foreground/80">{course.tagline}</p>
                  <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                    <span className="rounded-full bg-(--accent) px-5 py-2.5 font-medium text-background transition-transform group-hover/course:-translate-y-0.5 motion-reduce:transition-none">
                      {game.cta} {course.name}
                    </span>
                    <CourseBest slug={game.slug} courseId={course.id} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
