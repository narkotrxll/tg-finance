// Renders resources/icons/icon.svg to the PNG sizes the app and the installers use.
// Run with `npm run icons` after changing the SVG; the PNGs are committed.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const dir = fileURLToPath(new URL("../resources/icons/", import.meta.url));
const svg = readFileSync(`${dir}icon.svg`, "utf8");

for (const size of [512, 256]) {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
  const name = size === 512 ? "icon.png" : `icon-${size}.png`;
  writeFileSync(`${dir}${name}`, png);
  console.log(`${name}: ${png.length} bytes`);
}
