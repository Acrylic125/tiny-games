// Personal bests live in localStorage under `<slug>:best:<course id>` as "score:stars". Games write them and the
// home page reads them, so the format is shared here. Client-only: touches localStorage.

export function bestKey(slug: string, courseId: string) {
  return `${slug}:best:${courseId}`;
}

export function parseBest(raw: string | null) {
  const [score, stars] = (raw ?? "0:0").split(":").map(Number);
  if (Number.isFinite(score) && Number.isFinite(stars)) return { score, stars };
  return { score: 0, stars: 0 };
}
