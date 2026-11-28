/**
 * characterCard.ts
 *
 * Ultima V's own character cards: the portable SVG portrait (transfer.ts) and the party image the page puts on the
 * clipboard or saves as a PNG (ui/pageHooks.ts). The game-neutral files reach these through a re-export / the page's
 * image hooks; only this module reaches into Ultima V's save, appearance and party figures.
 */

import type { Game } from './game.ts';
import type { GameCore } from './gameCore.ts';
import { DEFAULT_APPEARANCE, FIGURES, SKIN, addressedAsLady, validAppearance, type Appearance } from './appearance.ts';
import { fromBase64 } from './saveCodec.ts';
import { Save } from './save.ts';
import { avatarName, parseSave } from './ultima5Saves.ts';
import { partyFigures } from './world.ts';
import type { Screen } from '../ui/screen.ts';

const xml = (value: string): string => value.replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&apos;' })[c]!);
const hex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;

/** A portable character card: an SVG portrait and labels, with the complete JSON save in base64 metadata. */
export function characterImage(text: string, when = new Date()): string {
  const save = parseSave(text);
  const look: Appearance = save.appearance ?? DEFAULT_APPEARANCE;
  const name = avatarName(save) || 'The nameless';
  const figure = FIGURES[look.figure]?.name ?? FIGURES[0].name;
  const skin = SKIN[look.skin] ?? SKIN[DEFAULT_APPEARANCE.skin];
  const savedAt = new Date(save.written || when.getTime()).toLocaleString();
  const encoded = btoa(unescape(encodeURIComponent(text)));
  const face = hex(skin[0]);
  const shade = hex(skin[2]);
  const clothes = ['#344e86', '#6b3d91', '#3c7a55', '#8a3d3d', '#78602c'][look.figure] ?? '#344e86';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><metadata id="ultima5-save" data-format="ultima5-json-base64">${encoded}</metadata><rect width="640" height="480" fill="#171522"/><rect x="24" y="24" width="592" height="432" rx="16" fill="#29243b" stroke="#d7b56d" stroke-width="4"/><text x="320" y="72" fill="#f4d99b" font-family="sans-serif" font-size="34" text-anchor="middle" font-weight="bold">${xml(name)}</text><text x="320" y="108" fill="#c8bfd8" font-family="sans-serif" font-size="20" text-anchor="middle">${xml(figure)}</text><g shape-rendering="crispEdges"><path fill="${clothes}" d="M220 395v-95h55v-55h90v55h55v95z"/><rect fill="${face}" x="270" y="150" width="100" height="105"/><path fill="${shade}" d="M270 215h100v40H270z"/><path fill="#211b24" d="M260 145h120v28H260zM275 130h90v20h-90z"/><rect fill="#171522" x="290" y="190" width="14" height="14"/><rect fill="#171522" x="336" y="190" width="14" height="14"/><rect fill="#d7b56d" x="306" y="225" width="28" height="8"/><rect fill="#d7b56d" x="310" y="300" width="20" height="80"/></g><text x="320" y="430" fill="#c8bfd8" font-family="sans-serif" font-size="18" text-anchor="middle">Saved ${xml(savedAt)}</text></svg>`;
}

function pngCrc(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Add an uncompressed UTF-8 iTXt chunk after IHDR so the PNG remains a normal viewable image. */
async function pngWithSave(pngUrl: string, text: string): Promise<Blob> {
  const source = new Uint8Array(await (await fetch(pngUrl)).arrayBuffer());
  const encoder = new TextEncoder();
  const keyword = encoder.encode('Ultima5Save');
  const payload = new Uint8Array(keyword.length + 5 + encoder.encode(text).length);
  payload.set(keyword, 0);
  payload[keyword.length] = 0; // keyword terminator
  payload[keyword.length + 1] = 0; // uncompressed
  payload[keyword.length + 2] = 0; // compression method
  payload[keyword.length + 3] = 0; // language tag terminator
  payload[keyword.length + 4] = 0; // translated keyword terminator
  payload.set(encoder.encode(text), keyword.length + 5);
  const type = encoder.encode('iTXt');
  const chunk = new Uint8Array(12 + payload.length);
  new DataView(chunk.buffer).setUint32(0, payload.length);
  chunk.set(type, 4);
  chunk.set(payload, 8);
  new DataView(chunk.buffer).setUint32(8 + payload.length, pngCrc(new Uint8Array(chunk.buffer, 4, 4 + payload.length)));
  // PNG signature (8) + IHDR (4 length, 4 type, 13 data, 4 CRC).
  const out = new Uint8Array(source.length + chunk.length);
  out.set(source.subarray(0, 33), 0);
  out.set(chunk, 33);
  out.set(source.subarray(33), 33 + chunk.length);
  return new Blob([out], { type: 'image/png' });
}

/** Render the active party with the engine's StandardArt figures into a portable PNG. */
export async function engineCharacterImage(g: GameCore, screen: Screen, text: string): Promise<Blob> {
  const art = screen.characterArt;
  if (!art) throw new Error('Character image export requires the game character art to be loaded');
  const save = parseSave(text);
  const label = avatarName(save) || 'The nameless';
  // The page's hooks are shared, but a character card is Ultima V's own: the game behind them is its Game.
  const imageGame = Object.create(g) as Game;
  imageGame.s = new Save(fromBase64(save.save));
  imageGame.appearance = validAppearance(save.appearance);
  imageGame.companionLooks = new Map(Object.entries(save.companions ?? {}));
  const classNames: Record<string, string> = {
    A: 'Avatar',
    M: 'Mage',
    B: 'Bard',
    F: 'Fighter',
    D: 'Druid',
    T: 'Tinker',
    P: 'Paladin',
    R: 'Ranger',
    S: 'Shepherd',
  };
  const members = partyFigures(imageGame, false, true);
  const saveMembers = imageGame.s.members.slice(0, imageGame.s.partySize);
  const memberNames = saveMembers.map((member, i) => member.name?.trim() || (i === 0 ? label : 'Unnamed'));
  const card = document.createElement('canvas');
  card.width = 800;
  card.height = 600;
  const ctx = card.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#171522';
  ctx.fillRect(0, 0, card.width, card.height);
  ctx.strokeStyle = '#d7b56d';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, card.width - 36, card.height - 36);
  ctx.fillStyle = '#f4d99b';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 400, 72);
  ctx.fillStyle = '#c8bfd8';
  ctx.font = '24px sans-serif';
  ctx.fillText(`${members.length} party members`, 400, 108);
  ctx.imageSmoothingEnabled = false;
  const cell = document.createElement('canvas');
  const pixelsSide = Math.sqrt(art.figure(0).length);
  cell.width = pixelsSide;
  cell.height = pixelsSide;
  const cellCtx = cell.getContext('2d') as CanvasRenderingContext2D;
  const columns = members.length <= 3 ? Math.max(1, members.length) : members.length === 4 ? 2 : 3;
  const rows = Math.ceil(members.length / columns);
  const columnWidth = card.width / columns;
  const rowTop = (row: number): number => (rows === 1 ? 170 : 130 + row * 200);
  const fitCentered = (value: string, center: number, y: number, maxWidth: number, font: string): void => {
    ctx.font = font;
    let size = Number(font.match(/\d+/)?.[0] ?? 14);
    while (ctx.measureText(value).width > maxWidth && size > 10) {
      size--;
      ctx.font = `${size}px sans-serif`;
    }
    ctx.fillText(value, center, y);
  };
  try {
    g.draw.avatar?.(imageGame.appearance, addressedAsLady(imageGame));
    members.forEach((member, i) => {
      screen.draw.dressAs?.(member.dress ?? null);
      const pixels = art.figure(member.tile);
      screen.draw.dressAs?.(null);
      cellCtx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), pixelsSide, pixelsSide), 0, 0);
      const column = i % columns;
      const row = Math.floor(i / columns);
      const center = (column + 0.5) * columnWidth;
      const y = rowTop(row);
      ctx.drawImage(cell, center - 64, y, 128, 128);
      ctx.fillStyle = '#c8bfd8';
      fitCentered(memberNames[i] ?? `Member ${i + 1}`, center, y + 154, columnWidth - 20, '18px sans-serif');
      const saveMember = saveMembers[i];
      const cls = classNames[String.fromCharCode(saveMember?.cls ?? 0)] ?? 'Unknown';
      ctx.fillStyle = '#d7b56d';
      fitCentered(`${cls} · Level ${saveMember?.level ?? '?'}`, center, y + 174, columnWidth - 20, '14px sans-serif');
    });
    const savedAt = new Date(save.written).toLocaleString();
    ctx.fillText(`Saved ${savedAt}`, 400, 560);
    const png = card.toDataURL('image/png');
    return pngWithSave(png, text);
  } finally {
    screen.draw.dressAs?.(null);
    g.draw.avatar?.(g.appearance, addressedAsLady(g as Game));
  }
}
