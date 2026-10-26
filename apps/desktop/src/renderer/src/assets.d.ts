/** Images bundled by Vite: the import is the file's URL. */
declare module "*.webp" {
  const url: string;
  export default url;
}

/** An SVG as markup, to inline it (`?raw`). */
declare module "*.svg?raw" {
  const markup: string;
  export default markup;
}
