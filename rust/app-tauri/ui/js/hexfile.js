/* GravéoCraft - formats de fichiers et sommes de contrôle. */
(function () {
  const hex2 = b => b.toString(16).toUpperCase().padStart(2, '0');

  /** Intel HEX → tableau de `size` octets (FF par défaut). Renvoie { data, used, max }. */
  function parseIntelHex(text, size) {
    const out = new Uint8Array(size).fill(0xff);
    let base = 0, max = 0, used = 0;
    for (const raw of text.split(/\r?\n/)) {
      const l = raw.trim();
      if (!l.startsWith(':')) continue;
      const b = l.slice(1).match(/../g).map(h => parseInt(h, 16));
      const n = b[0], addr = (b[1] << 8) | b[2], type = b[3];
      if (type === 0) {
        for (let i = 0; i < n; i++) {
          const a = base + addr + i;
          max = Math.max(max, a + 1);
          if (a < size) { out[a] = b[4 + i]; used++; }
        }
      } else if (type === 2) base = ((b[4] << 8) | b[5]) << 4;
      else if (type === 4) base = ((b[4] << 8) | b[5]) << 16;
      else if (type === 1) break;
    }
    return { data: out, used, max };
  }

  /** Tableau d'octets → Intel HEX (enregistrements de 16 octets). */
  function toIntelHex(data, base = 0) {
    const lines = [];
    const rec = (type, addr, bytes) => {
      const r = [bytes.length, (addr >> 8) & 255, addr & 255, type, ...bytes];
      const sum = (256 - (r.reduce((s, v) => s + v, 0) & 255)) & 255;
      lines.push(':' + [...r, sum].map(hex2).join(''));
    };
    let up = 0;   // 64 Ko courants (enregistrement de type 04 quand on en change)
    for (let i = 0; i < data.length; i += 16) {
      const a = base + i, u = a >>> 16;
      if (u !== up) { rec(4, 0, [(u >> 8) & 255, u & 255]); up = u; }
      rec(0, a & 0xffff, Array.from(data.slice(i, i + 16)));
    }
    rec(1, 0, []);
    return lines.join('\r\n') + '\r\n';
  }

  /* ---------- JEDEC (.jed) : fusibles des GAL, le fusible 0 dans le bit 0 du premier octet ---------- */
  const JEDEC = { 275: { fuses: 2194, pins: 20, width: 32 }, 339: { fuses: 2706, pins: 24, width: 40 } };
  const jedecSize = size => size in JEDEC;
  /** Met à 0 les bits du dernier octet qui ne sont pas des fusibles ; sans effet sur une mémoire. */
  const trim = d => { const g = JEDEC[d.length]; if (g) d[d.length - 1] &= (1 << (g.fuses & 7)) - 1; return d; };
  /** Contenu d'une puce vierge. */
  const blank = size => trim(new Uint8Array(size).fill(0xff));
  const hex4 = v => v.toString(16).toUpperCase().padStart(4, '0');
  function toJed(data, name) {
    const g = JEDEC[data.length], l = [`\x02GraveoCraft - ${name}*`, `QP${g.pins}*`, `QF${g.fuses}*`, 'G0*', 'F0*'];
    // la matrice, puis polarités, signature, AC1, termes actifs, SYN et AC0
    const parts = [...Array(64).fill(g.width), 8, 64, 8, 64, 1, 1];
    let f = 0;
    for (const n of parts) { let s = ''; for (let k = 0; k < n; k++, f++) s += data[f >> 3] >> (f & 7) & 1; l.push(`L${String(f - n).padStart(4, '0')} ${s}*`); }
    const text = l.join('\r\n') + `\r\nC${hex4(checksum(data))}*\r\n\x03`;
    return text + hex4([...text].reduce((s, c) => s + c.charCodeAt(0), 0) & 0xffff);
  }
  function parseJed(text, size) {
    const g = JEDEC[size]; if (!g) throw new Error('un fichier .jed ne va que dans une GAL');
    const fields = text.split('*').map(x => x.trim()), get = re => fields.map(x => re.exec(x)).find(Boolean)?.[1];
    const qf = get(/^QF(\d+)$/), sum = get(/^C([0-9A-F]{4})$/i), data = new Uint8Array(size);
    if (qf && +qf !== g.fuses) throw new Error(`${qf} fusibles, la puce choisie en a ${g.fuses}`);
    if (get(/^F([01])$/) === '1') for (let f = 0; f < g.fuses; f++) data[f >> 3] |= 1 << (f & 7);
    let used = 0;
    for (const x of fields) {
      const m = /^L(\d+)\s+([01\s]+)$/.exec(x); if (!m) continue;
      let f = +m[1];
      for (const c of m[2].replace(/\s/g, '')) {
        if (f >= g.fuses) throw new Error(`fusible ${f} en trop, la puce choisie en a ${g.fuses}`);
        data[f >> 3] = data[f >> 3] & ~(1 << (f & 7)) | (c === '1' ? 1 << (f & 7) : 0); f++; used++;
      }
    }
    if (!used) throw new Error('aucun fusible dans ce fichier');
    // TopWin6 ne compte que les lignes complètes de 32 fusibles
    if (sum && ![data, data.subarray(0, (g.fuses >> 5) * 4)].some(d => checksum(d) === parseInt(sum, 16))) throw new Error('somme de contrôle incorrecte, fichier abîmé ?');
    return { data, used, total: size };
  }

  /** Charge un fichier (.hex, .jed ou binaire) dans un tampon de `size` octets. */
  function loadImage(name, bytes, size) {
    if (/\.(hex|ihx)$/i.test(name)) {
      const r = parseIntelHex(new TextDecoder().decode(bytes), size);
      return { data: r.data, used: r.used, total: r.max };
    }
    if (/\.jed$/i.test(name)) return parseJed(new TextDecoder().decode(bytes), size);
    const data = new Uint8Array(size).fill(0xff);
    data.set(bytes.slice(0, size));
    return { data: trim(data), used: Math.min(bytes.length, size), total: bytes.length };
  }

  /** Somme 16 bits, comme le « Sum » de TopWin6. */
  const checksum = d => { let s = 0; for (let i = 0; i < d.length; i++) s = (s + d[i]) & 0xffff; return s; };

  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(d) { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC_T[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  /* Image GravéoCraft (.gci, anciennement .gcimg) : JSON lisible avec les infos de puce et de programmateur + données en base 64. */
  function b64(d) { let s = ''; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const t = atob(s), d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i); return d; }
  function makeImage(meta, data) {
    return JSON.stringify({ format: 'graveocraft-image', version: 1, created: new Date().toISOString(), ...meta,
      buffer: { size: data.length, sum: checksum(data), crc32: crc32(data) }, data: b64(data) }, null, 2) + '\n';
  }
  function parseImage(text) {
    const j = JSON.parse(text);
    if (j.format !== 'graveocraft-image') throw new Error('pas une image GravéoCraft');
    if (j.version > 1) throw new Error(`format ${j.version} trop récent : mets GravéoCraft à jour`);
    const { data, ...meta } = j; return { meta, data: unb64(data || '') };
  }

  /* ---------- sommes de contrôle ---------- */
  const sum8 = d => { let s = 0; for (let i = 0; i < d.length; i++) s = (s + d[i]) & 0xff; return s; };
  /** CRC-16/CCITT-FALSE (poly 1021, départ FFFF), le plus répandu en électronique. */
  function crc16(d) { let c = 0xffff; for (let i = 0; i < d.length; i++) { c ^= d[i] << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; }
  /** MD5 (RFC 1321). */
  function md5(d) {
    const K = new Uint32Array(64), R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
    const n = d.length, len = ((n + 8) >> 6) + 1 << 6, m = new Uint8Array(len); m.set(d); m[n] = 0x80;
    const bits = n * 8; for (let i = 0; i < 8; i++) m[len - 8 + i] = Math.floor(bits / 2 ** (8 * i)) & 255;
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476; const W = new Uint32Array(16);
    for (let o = 0; o < len; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = m[o + i * 4] | m[o + i * 4 + 1] << 8 | m[o + i * 4 + 2] << 16 | m[o + i * 4 + 3] << 24;
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g; const q = i >> 4;
        if (q === 0) { F = (B & C) | (~B & D); g = i; } else if (q === 1) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
        else if (q === 2) { F = B ^ C ^ D; g = (3 * i + 5) & 15; } else { F = C ^ (B | ~D); g = (7 * i) & 15; }
        F = (F + A + K[i] + W[g]) >>> 0; A = D; D = C; C = B; const r = R[q * 4 + (i & 3)]; B = (B + ((F << r) | (F >>> (32 - r)))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    return [a0, b0, c0, d0].map(v => [0, 8, 16, 24].map(s => hex2((v >>> s) & 255)).join('')).join('');
  }
  const SUMS = {
    sum8: ['Somme 8 bits', d => hex2(sum8(d))],
    sum16: ['Somme 16 bits', d => checksum(d).toString(16).toUpperCase().padStart(4, '0')],
    crc16: ['CRC-16', d => crc16(d).toString(16).toUpperCase().padStart(4, '0')],
    crc32: ['CRC-32', d => crc32(d).toString(16).toUpperCase().padStart(8, '0')],
    md5: ['MD5', md5],
  };
  /** Valeur affichable de la somme `kind` (somme 16 bits si inconnue). */
  const digest = (kind, d) => (SUMS[kind] || SUMS.sum16)[1](d);

  /* ---------- entropie : 0 (constant) à 8 bits/octet (aléatoire) ---------- */
  function entropy(d, a, b) {
    const n = b - a; if (n <= 0) return 0; const h = new Uint32Array(256); for (let i = a; i < b; i++) h[d[i]]++;
    let e = 0; for (let i = 0; i < 256; i++) if (h[i]) { const p = h[i] / n; e -= p * Math.log2(p); } return e;
  }

  /* ---------- copier / coller ---------- */
  function format(kind, d, base = 0) {
    if (kind === 'c') { const l = []; for (let i = 0; i < d.length; i += 16) l.push('  ' + Array.from(d.subarray(i, i + 16), v => '0x' + hex2(v)).join(', ')); return `/* ${d.length} octets à partir de 0x${base.toString(16).toUpperCase()} */\nconst unsigned char data[${d.length}] = {\n${l.join(',\n')}\n};\n`; }
    if (kind === 'b64') return b64(d);
    if (kind === 'ascii') return Array.from(d, v => v >= 32 && v < 127 ? String.fromCharCode(v) : '.').join('');
    const l = []; for (let i = 0; i < d.length; i += 16) l.push(Array.from(d.subarray(i, i + 16), hex2).join(' ')); return l.join('\r\n');
  }
  /** Texte collé → octets : « DE AD BE EF », « 0x12, 0x34 » (tableau C), "texte entre guillemets", ou Base64. */
  function parseBytes(t) {
    t = String(t || '').trim(); if (!t) return null;
    if (/^".*"$/s.test(t)) return new TextEncoder().encode(t.slice(1, -1));
    if (/0x[0-9a-f]{1,2}/i.test(t)) return Uint8Array.from((t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[^{]*\{|\}[^}]*$/g, '').match(/0x[0-9a-f]{1,2}/gi) || []).map(x => parseInt(x, 16)));
    const h = t.replace(/[\s,;:-]+/g, ''); if (/^([0-9a-f]{2})+$/i.test(h)) return Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
    if (/^[A-Za-z0-9+/]+=*$/.test(t.replace(/\s+/g, '')) && t.length % 4 === 0) { try { return unb64(t.replace(/\s+/g, '')); } catch (e) { /* pas du Base64 */ } }
    return null;
  }

  /* ---------- projet GravéoCraft (.gcp) : puce + fichier + options, sans recopier les données ---------- */
  function makeProject(p) { return JSON.stringify({ format: 'graveocraft-project', version: 1, saved: new Date().toISOString(), ...p }, null, 2) + '\n'; }
  function parseProject(text) {
    const j = JSON.parse(text);
    if (j.format !== 'graveocraft-project') throw new Error('pas un projet GravéoCraft');
    if (j.version > 1) throw new Error(`format ${j.version} trop récent : mets GravéoCraft à jour`);
    if (j.data) j.bytes = unb64(j.data);
    return j;
  }

  window.GCFile = { parseIntelHex, toIntelHex, toJed, jedecSize, trim, blank, loadImage, checksum, crc32, crc16, md5, sum8, SUMS, digest, entropy, format, parseBytes, b64, makeImage, parseImage, makeProject, parseProject };
})();
