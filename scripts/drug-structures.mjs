import initRDKit from "@rdkit/rdkit";
import { readFile } from "node:fs/promises";

const svgNamespace = "http://www.w3.org/2000/svg";
const escapeXml = value => value.replace(/[&<>]/g, key => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[key]);

function draw(rdkit, smiles, width, height, label) {
  if (typeof smiles !== "string" || !smiles) throw new Error(`Missing SMILES for ${label}`);
  const molecule = rdkit.get_mol(smiles);
  try {
    if (!molecule?.is_valid()) throw new Error(`Invalid SMILES for ${label}`);
    return molecule.get_svg(width, height).replace(/^<\?xml[^?]*\?>\s*/, "");
  } finally {
    molecule?.delete();
  }
}

function drawMixture(rdkit, drug) {
  const cellWidth = 280;
  const cellHeight = 155;
  const width = 560;
  const headerHeight = drug.structure_note ? 66 : 42;
  const height = headerHeight + Math.ceil(drug.components.length / 2) * cellHeight + 8;
  const cells = drug.components.map(({ name, smiles }, index) => {
    const lastSingle = index === drug.components.length - 1 && index % 2 === 0;
    const x = lastSingle ? cellWidth / 2 : (index % 2) * cellWidth;
    const y = headerHeight + Math.floor(index / 2) * cellHeight;
    return `<g transform="translate(${x} ${y})">
      <g transform="translate(10 4)">${draw(rdkit, smiles, 260, 116, name)}</g>
      <text x="140" y="141" font-size="17">${escapeXml(name)}</text>
    </g>`;
  });
  const note = drug.structure_note
    ? `<text x="280" y="51" font-size="15" fill="#475569">${escapeXml(drug.structure_note)}</text>`
    : "";
  return `<svg xmlns="${svgNamespace}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="white"/>
    <g text-anchor="middle" font-family="system-ui, sans-serif" fill="#0f172a">
      <text x="280" y="29" font-size="22" font-weight="600">${escapeXml(drug.structure_title ?? drug.brand)}</text>
      ${note}
      ${cells.join("\n")}
    </g>
  </svg>\n`;
}

export async function generateDrugStructures(catalogPath) {
  const drugs = JSON.parse(await readFile(catalogPath, "utf8"));
  const entries = drugs.filter(drug => drug.pubchem_cid || drug.smiles || drug.components);
  if (!entries.length) return new Map();
  const rdkit = await initRDKit();
  const images = new Map();
  for (const drug of entries) {
    const name = `drug-${drug.id}.svg`;
    if (!Number.isSafeInteger(drug.id) || drug.id < 1 || images.has(name)) throw new Error(`Invalid structure ID: ${drug.id}`);
    if (drug.components && (!Array.isArray(drug.components) || drug.components.length < 2)) {
      throw new Error(`Expected multiple components for ${drug.brand}`);
    }
    images.set(name, drug.components
      ? drawMixture(rdkit, drug)
      : draw(rdkit, drug.smiles, 440, 280, drug.brand));
  }
  return images;
}
