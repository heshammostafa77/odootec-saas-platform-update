// Streams a GitHub tarball and leaves out store marketing files: anything over 100 KiB in <module>/static/description
// (videos, GIFs, screenshots), except the module icon. Odoo does not need them to run. Used only when a repository is
// over the build's archive limit (builds.mjs packageSource), so other builds keep their exact archive.
import { createGunzip, createGzip } from 'node:zlib';
import { Readable } from 'node:stream';

export const maxDownloadBytes = 1024 ** 3;
const maxDescriptionFile = 100 * 1024;
const field = (header, start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0[\s\S]*$/, '');
const marketing = (path, size) => size > maxDescriptionFile && /\/static\/description\//.test('/' + path) && !/\/static\/description\/icon\.(png|svg)$/.test('/' + path);

// body: async iterable of compressed chunks. Returns { archive, files, bytes } (files/bytes left out).
export async function trimArchive(body, maxBytes) {
  const counted = async function* () {
    let size = 0;
    for await (const chunk of body) {
      size += chunk.length;
      if (size > maxDownloadBytes) throw Error('The repository is larger than 1 GiB.');
      yield chunk;
    }
  };
  // pipe() does not forward a failed download to the decompressor; without this the build would wait forever.
  const source = Readable.from(counted());
  const input = source.pipe(createGunzip());
  source.on('error', error => input.destroy(error));
  const gzip = createGzip({ level: 9 });
  const out = []; let outSize = 0;
  gzip.on('data', chunk => { outSize += chunk.length; if (outSize <= maxBytes) out.push(chunk); });
  const finished = new Promise((resolve, reject) => gzip.on('end', resolve).on('error', reject));
  finished.catch(() => {});
  const write = block => gzip.write(block) ? undefined : new Promise(resolve => gzip.once('drain', resolve));
  let pending = [], long = null, pax = null;          // extension headers kept or dropped with the file they describe
  let entry = null, held = [], heldSize = 0;           // held: body of the current extension header
  let files = 0, bytes = 0, rest = Buffer.alloc(0), ended = false;
  for await (const chunk of input) {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (!ended) {
      if (!entry) {
        if (rest.length < 512) break;
        const header = Buffer.from(rest.subarray(0, 512)); rest = rest.subarray(512);
        if (header.every(byte => byte === 0)) { ended = true; break; }
        const size = parseInt(field(header, 124, 12).trim() || '0', 8);
        if (!Number.isSafeInteger(size) || size < 0) throw Error('Unreadable repository archive');
        const type = field(header, 156, 1) || '0';
        const extension = ['x', 'L', 'K'].includes(type);
        let keep = true;
        if (!extension && type !== 'g') {
          const prefix = field(header, 345, 155);
          const path = pax || long || (prefix ? prefix + '/' : '') + field(header, 0, 100);
          keep = !marketing(path, size);
          if (!keep) { files++; bytes += size; } else for (const block of pending) await write(block);
          pending = []; pax = long = null;
        }
        entry = { left: Math.ceil(size / 512) * 512, size, type, extension, keep };
        if (extension) { held = [header]; heldSize = 0; } else if (keep) await write(header);
      }
      if (entry.left) {
        if (!rest.length) break;
        const part = rest.subarray(0, entry.left); rest = rest.subarray(part.length); entry.left -= part.length;
        if (entry.extension) {
          heldSize += part.length;
          if (heldSize > 1024 * 1024) throw Error('Unreadable repository archive');
          held.push(Buffer.from(part));
        } else if (entry.keep) await write(Buffer.from(part));
      }
      if (entry.left) break;
      if (entry.extension) {
        const text = Buffer.concat(held.slice(1)).subarray(0, entry.size).toString('utf8');
        if (entry.type === 'x') pax = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(text)?.[1] || null;
        if (entry.type === 'L') long = text.replace(/\0[\s\S]*$/, '');
        pending.push(...held); held = [];
      }
      entry = null;
    }
  }
  if (!ended || entry) throw Error('Unreadable repository archive');
  gzip.end(Buffer.alloc(1024));
  await finished;
  return { archive: outSize > maxBytes ? null : Buffer.concat(out), files, bytes };
}
