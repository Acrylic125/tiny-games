// Course metadata without three.js imports, so the home page can list courses from the server bundle.
// The level defs in `levels/` spread these in; keep `courses` in the same order as `levels`.

export const moonBaseCourse = {
  id: "moon-base",
  name: "Moon Base",
  tagline: "Dive through the orbital station and race the giant wheel above the lunar rift",
  accent: "#9cc9ff",
  card: "linear-gradient(160deg, #05070d 0%, #1b2233 55%, #6d6a66 100%)",
  preview: "/games/glide/previews/moon-base.webp",
};

export const mythrilMineCourse = {
  id: "mythril-mine",
  name: "Mythril Mine",
  tagline: "Weave past falling stone and ore carts to the eye of the Underworld",
  accent: "#79ffeb",
  card: "linear-gradient(150deg, #150e32, #324087, #33baba)",
  preview: "/games/glide/previews/mythril-mine.webp",
};

export const underworldCourse = {
  id: "underworld",
  name: "Underworld",
  tagline: "Outfly the lava worm in a spiralling climb around the caldera",
  accent: "#ff925c",
  card: "linear-gradient(155deg, #10091e, #731535, #ff692b)",
  preview: "/games/glide/previews/underworld.webp",
};

export const towerCourse = {
  id: "tower",
  name: "Tower",
  tagline: "Dodge three waves of attacks, double back for cover, then launch over the crown",
  accent: "#ffa3d6",
  card: "linear-gradient(155deg, #160e1c, #46354e, #a66091)",
  preview: "/games/glide/previews/tower.webp",
};

export const courses = [moonBaseCourse, mythrilMineCourse, underworldCourse, towerCourse];
