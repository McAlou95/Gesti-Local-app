"use strict";

// Génération de PDF sans bibliothèque externe.
// Le texte est écrit directement dans le fichier (police Helvetica) : il reste net,
// le fichier est très léger et il ne peut pas sortir blanc.

const GestiPdf = (() => {
  const INK = "#14261f";
  const MUTED = "#5f7168";
  const SOFT = "#eef3f1";
  const RULE = "#dbe3df";
  const TONES = { ok: "#0b6b41", credit: "#7a5600", dep: "#9c2410" };

  // Largeurs des caractères Helvetica (de 32 à 126), en millièmes d'em
  const REGULAR = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
    278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
    278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
    334, 260, 334, 584
  ];
  const BOLD = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
    333, 333, 584, 584, 584, 611, 975,
    722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
    333, 278, 333, 584, 556, 333,
    556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500,
    389, 280, 389, 584
  ];
  const EXTRA = { "’": 222, "–": 556, "—": 1000, "·": 278, "×": 584, "°": 400, "«": 556, "»": 556, "œ": 944, "Œ": 1000, "€": 556, "…": 1000 };

  // Caractères hors Latin-1 présents dans l'encodage Windows (WinAnsi)
  const CP1252 = {
    "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94,
    "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "œ": 0x9c, "Œ": 0x8c
  };

  function clean(text) {
    return String(text == null ? "" : text).replace(/[\u202f\u00a0]/g, " ").replace(/\u2212/g, "-");
  }

  function charWidth(ch, bold) {
    const table = bold ? BOLD : REGULAR;
    const code = ch.charCodeAt(0);
    if (code < 32) return 0;
    if (code <= 126) return table[code - 32];
    if (EXTRA[ch] !== undefined) return EXTRA[ch];

    const base = ch.normalize("NFD").charCodeAt(0);
    if (base >= 32 && base <= 126) return table[base - 32];
    return bold ? 611 : 556;
  }

  function measure(text, size, bold) {
    let total = 0;
    for (const ch of clean(text)) total += charWidth(ch, bold);
    return total * size / 1000;
  }

  // Texte prêt à être écrit dans le fichier (caractères échappés)
  function encode(text) {
    return clean(text).split("").map(ch => {
      const code = ch.charCodeAt(0);
      let byte = code < 256 ? code : (CP1252[ch] || 63);
      if (byte < 32) byte = 32;
      const out = String.fromCharCode(byte);
      return out === "\\" || out === "(" || out === ")" ? "\\" + out : out;
    }).join("");
  }

  function wrap(text, size, bold, maxWidth) {
    const lines = [];

    clean(text).split("\n").forEach(paragraph => {
      let line = "";

      paragraph.split(" ").forEach(word => {
        const candidate = line ? line + " " + word : word;
        if (measure(candidate, size, bold) <= maxWidth) {
          line = candidate;
          return;
        }

        if (line) lines.push(line);
        line = "";

        while (measure(word, size, bold) > maxWidth && word.length > 1) {
          let cut = word.length - 1;
          while (cut > 1 && measure(word.slice(0, cut), size, bold) > maxWidth) cut--;
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        line = word;
      });

      lines.push(line);
    });

    return lines;
  }

  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => (v / 255).toFixed(3)).join(" ");
  }

  const num = n => String(Math.round(n * 100) / 100);

  // Page : les positions sont données depuis le haut, comme sur un écran
  function createDoc(width, height) {
    const pages = [[]];
    let ops = pages[0];

    return {
      width,
      height,
      pages,
      newPage() { ops = []; pages.push(ops); },

      rect(x, top, w, h, fill) {
        ops.push(`${rgb(fill)} rg ${num(x)} ${num(height - top - h)} ${num(w)} ${num(h)} re f`);
      },

      line(x1, x2, top, thickness, color, dashed) {
        const y = num(height - top);
        ops.push(`${rgb(color)} RG ${num(thickness)} w ${dashed ? "[2 2] 0 d" : "[] 0 d"} ${num(x1)} ${y} m ${num(x2)} ${y} l S [] 0 d`);
      },

      text(x, top, text, o = {}) {
        const size = o.size || 10;
        const bold = Boolean(o.bold);
        const width = measure(text, size, bold);
        let left = x;
        if (o.align === "right") left = x - width;
        if (o.align === "center") left = x - width / 2;

        ops.push(`BT ${rgb(o.color || INK)} rg /${bold ? "F2" : "F1"} ${size} Tf ${num(left)} ${num(height - top - size * 0.8)} Td (${encode(text)}) Tj ET`);
        return width;
      },

      image(x, top, w, h) {
        ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(height - top - h)} cm /Im1 Do Q`);
      }
    };
  }

  // Une ligne est un texte simple ou une suite de morceaux { t, bold, color }
  function prepareLines(lines, maxWidth, size) {
    const out = [];

    lines.filter(Boolean).forEach(line => {
      if (typeof line === "string") {
        wrap(line, size, false, maxWidth).forEach(part => out.push([{ t: part }]));
      } else if (Array.isArray(line)) {
        out.push(line);
      } else {
        wrap(line.t, size, line.bold, maxWidth).forEach(part => out.push([{ ...line, t: part }]));
      }
    });

    return out;
  }

  function drawRuns(doc, x, top, runs, size, color, align, area) {
    const total = runs.reduce((sum, r) => sum + measure(r.t, size, r.bold), 0);
    let left = x;
    if (align === "center") left = x - total / 2;
    if (align === "right") left = x - total;
    if (align === "center" && area) left = Math.max(area, left);

    runs.forEach(r => {
      left += doc.text(left, top, r.t, { size, bold: r.bold, color: r.color || color });
    });
  }

  function infoBox(doc, x, top, w, height, title, lines, accent, size) {
    doc.rect(x, top, w, height, SOFT);
    doc.text(x + 10, top + 9, title, { size: 8, bold: true, color: accent });
    lines.forEach((runs, i) => drawRuns(doc, x + 10, top + 25 + i * 13.5, runs, size, INK, "left"));
  }

  function boxHeight(lines) {
    return 25 + lines.length * 13.5 + 9;
  }

  // Tableau avec retour automatique à la ligne et saut de page
  function drawTable(doc, y, x, cols, rows, o) {
    const size = o.size || 9.5;
    const pad = 8;
    const lineHeight = size * 1.32;
    const total = cols.reduce((sum, c) => sum + c.width, 0);

    const header = () => {
      doc.rect(x, y, total, 22, o.accent);
      let left = x;
      cols.forEach(col => {
        const tx = col.align === "right" ? left + col.width - pad : left + pad;
        doc.text(tx, y + 7, col.title, { size: 8, bold: true, color: "#ffffff", align: col.align });
        left += col.width;
      });
      y += 22;
    };

    header();

    rows.forEach(row => {
      const cells = row.map((cell, i) => {
        const c = typeof cell === "object" && cell !== null ? cell : { t: cell };
        const wrapped = cols[i].align === "right"
          ? [clean(c.t)]
          : wrap(c.t, size, c.bold, cols[i].width - 2 * pad);
        return { ...c, lines: wrapped };
      });

      const rowHeight = Math.max(...cells.map(c => c.lines.length)) * lineHeight + 12;

      if (y + rowHeight > o.bottom) {
        doc.newPage();
        y = o.top;
        header();
      }

      let left = x;
      cells.forEach((cell, i) => {
        const col = cols[i];
        const tx = col.align === "right" ? left + col.width - pad : left + pad;
        cell.lines.forEach((part, k) => {
          doc.text(tx, y + 6 + k * lineHeight, part, { size, bold: cell.bold, color: cell.color || INK, align: col.align });
        });
        left += col.width;
      });

      y += rowHeight;
      doc.line(x, x + total, y, 0.5, RULE);
    });

    return y;
  }

  // ---------- Reçu A4 ----------
  const A4 = { w: 595.28, h: 841.89, m: 42 };

  function layoutA4(data, logo) {
    const doc = createDoc(A4.w, A4.h);
    const m = A4.m;
    const cw = A4.w - 2 * m;
    const accent = data.accent;
    let y = m;

    if (logo) doc.image(m, y, 150, 150 * logo.height / logo.width);
    else doc.text(m, y + 6, "GESTI-LOCAL", { size: 20, bold: true, color: accent });

    doc.text(A4.w - m, y + 2, data.title, { size: 22, bold: true, color: accent, align: "right" });
    doc.text(A4.w - m, y + 30, "N° " + data.numero, { size: 11, bold: true, align: "right" });

    y += 54;
    doc.rect(m, y, cw, 3, accent);
    y += 20;

    const bw = (cw - 12) / 2;
    const left = prepareLines(data.issuer, bw - 20, 9.5);
    const right = prepareLines(data.party, bw - 20, 9.5);
    const bh = Math.max(boxHeight(left), boxHeight(right));
    infoBox(doc, m, y, bw, bh, "ÉMETTEUR", left, accent, 9.5);
    infoBox(doc, m + bw + 12, y, bw, bh, data.partyTitle, right, accent, 9.5);
    y += bh + 18;

    y = drawTable(doc, y, m, [
      { title: "DÉSIGNATION", width: cw - 270 },
      { title: "QTÉ", width: 50, align: "right" },
      { title: "PRIX UNITAIRE", width: 105, align: "right" },
      { title: "MONTANT", width: 115, align: "right" }
    ], data.lines.map(l => [l.name, l.qty, l.unit, { t: l.total, bold: true }]), { accent, top: m, bottom: A4.h - 60 });

    y += 20;
    if (y + 200 > A4.h - 40) { doc.newPage(); y = m; }

    const payLines = prepareLines(data.pay, cw * 0.5, 8.5);
    doc.text(m, y, "MODALITÉS", { size: 8, bold: true, color: accent });
    payLines.forEach((runs, i) => drawRuns(doc, m, y + 15 + i * 12, runs, 8.5, MUTED, "left"));

    const bx = A4.w - m - 240;
    doc.rect(bx, y, 240, 38, accent);
    doc.text(bx + 14, y + 13, data.totalLabel, { size: 11, bold: true, color: "#ffffff" });
    doc.text(bx + 226, y + 11, data.totalValue, { size: 14, bold: true, color: "#ffffff", align: "right" });

    y += Math.max(38, 15 + payLines.length * 12) + 52;

    const sw = cw * 0.44;
    doc.line(m, m + sw, y, 0.7, RULE);
    doc.line(A4.w - m - sw, A4.w - m, y, 0.7, RULE);
    doc.text(m + sw / 2, y + 6, data.signLeft, { size: 8, color: MUTED, align: "center" });
    doc.text(A4.w - m - sw / 2, y + 6, data.signRight, { size: 8, color: MUTED, align: "center" });

    y += 40;
    data.footer.forEach((text, i) => doc.text(A4.w / 2, y + i * 13, text, { size: 9, color: MUTED, align: "center" }));

    return { doc };
  }

  // ---------- Ticket 80 mm ----------
  function layoutTicket(data, logo, height) {
    const W = 226.77;
    const m = 12;
    const cw = W - 2 * m;
    const doc = createDoc(W, height);
    const accent = data.accent;
    let y = 14;

    if (logo) {
      const lw = 110;
      const lh = lw * logo.height / logo.width;
      doc.image((W - lw) / 2, y, lw, lh);
      y += lh + 8;
    } else {
      doc.text(W / 2, y, "GESTI-LOCAL", { size: 14, bold: true, color: accent, align: "center" });
      y += 22;
    }

    doc.text(W / 2, y, data.title, { size: 13, bold: true, color: accent, align: "center" });
    doc.text(W / 2, y + 18, "N° " + data.numero, { size: 9, bold: true, align: "center" });
    y += 38;

    const section = lines => {
      doc.line(m, W - m, y, 0.6, MUTED, true);
      y += 8;
      lines.forEach(runs => { drawRuns(doc, m, y, runs, 8.5, INK, "left"); y += 12; });
      y += 4;
    };

    section(prepareLines(data.issuer, cw, 8.5));
    section(prepareLines(data.party, cw, 8.5));

    doc.line(m, W - m, y, 0.6, MUTED, true);
    y += 8;
    data.lines.forEach(l => {
      wrap(l.name, 9, true, cw).forEach(part => { doc.text(m, y, part, { size: 9, bold: true }); y += 12; });
      doc.text(m, y, `${l.qty} x ${l.unit}`, { size: 8.5, color: MUTED });
      doc.text(W - m, y, l.total, { size: 9, bold: true, align: "right" });
      y += 16;
    });

    doc.line(m, W - m, y, 0.6, MUTED, true);
    y += 10;
    doc.rect(m, y, cw, 30, accent);
    doc.text(m + 8, y + 9, data.totalLabel, { size: 9, bold: true, color: "#ffffff" });
    doc.text(W - m - 8, y + 8, data.totalValue, { size: 12, bold: true, color: "#ffffff", align: "right" });
    y += 42;

    prepareLines(data.pay, cw, 7.5).forEach(runs => { drawRuns(doc, m, y, runs, 7.5, MUTED, "left"); y += 10.5; });
    y += 8;
    data.footer.forEach(text => {
      wrap(text, 8, false, cw).forEach(part => { doc.text(W / 2, y, part, { size: 8, color: MUTED, align: "center" }); y += 11; });
    });

    return { doc, bottom: y };
  }

  // ---------- Clôture de caisse ----------
  function layoutClosing(data, logo) {
    const doc = createDoc(A4.w, A4.h);
    const m = A4.m;
    const cw = A4.w - 2 * m;
    const accent = "#0f5b44";
    let y = m;

    if (logo) doc.image(m, y, 150, 150 * logo.height / logo.width);
    else doc.text(m, y + 6, "GESTI-LOCAL", { size: 20, bold: true, color: accent });

    doc.text(A4.w - m, y + 2, "CLÔTURE DE CAISSE", { size: 20, bold: true, color: accent, align: "right" });
    doc.text(A4.w - m, y + 29, data.dateLong, { size: 10.5, bold: true, align: "right" });

    y += 54;
    doc.rect(m, y, cw, 3, accent);
    y += 20;

    const bw = (cw - 12) / 2;
    const left = prepareLines(data.business, bw - 20, 9.5);
    const right = prepareLines(data.summary, bw - 20, 9.5);
    const bh = Math.max(boxHeight(left), boxHeight(right));
    infoBox(doc, m, y, bw, bh, "COMMERCE", left, accent, 9.5);
    infoBox(doc, m + bw + 12, y, bw, bh, "RÉSUMÉ DU JOUR", right, accent, 9.5);
    y += bh + 18;

    const limit = { accent, top: m, bottom: A4.h - 60 };

    y = drawTable(doc, y, m, [
      { title: "MODE DE RÈGLEMENT", width: cw - 240 },
      { title: "RECETTES", width: 120, align: "right" },
      { title: "DÉPENSES", width: 120, align: "right" }
    ], data.modes.length ? data.modes : [[{ t: "Aucune opération aujourd'hui.", color: MUTED }, "", ""]], limit);

    y += 18;
    if (y + 60 > A4.h - 60) { doc.newPage(); y = m; }

    y = drawTable(doc, y, m, [
      { title: "HEURE", width: 48 },
      { title: "LIBELLÉ", width: cw - 48 - 72 - 92 - 105 },
      { title: "TYPE", width: 72 },
      { title: "MODE", width: 92 },
      { title: "MONTANT", width: 105, align: "right" }
    ], data.operations.length ? data.operations : [[{ t: "Aucune opération aujourd'hui.", color: MUTED }, "", "", "", ""]], limit);

    y += 40;
    if (y + 80 > A4.h - 30) { doc.newPage(); y = m + 20; }

    const sw = cw * 0.44;
    doc.line(m, m + sw, y, 0.7, RULE);
    doc.line(A4.w - m - sw, A4.w - m, y, 0.7, RULE);
    doc.text(m + sw / 2, y + 6, "SIGNATURE DU COMMERÇANT", { size: 8, color: MUTED, align: "center" });
    doc.text(A4.w - m - sw / 2, y + 6, "VISA / CONTRÔLE", { size: 8, color: MUTED, align: "center" });

    y += 36;
    doc.text(A4.w / 2, y, `Édité le ${data.printedAt}`, { size: 9, color: MUTED, align: "center" });
    doc.text(A4.w / 2, y + 13, "Gesti-Local · Solution de gestion commerciale & trésorerie", { size: 9, color: MUTED, align: "center" });

    return { doc };
  }

  // ---------- Assemblage du fichier ----------
  function toBytes(text) {
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 255;
    return bytes;
  }

  function assemble(doc, logo, title) {
    const chunks = [];
    const offsets = [];
    let length = 0;

    const push = chunk => {
      const bytes = typeof chunk === "string" ? toBytes(chunk) : chunk;
      chunks.push(bytes);
      length += bytes.length;
    };

    const object = (id, body) => {
      offsets[id] = length;
      push(`${id} 0 obj\n${body}\nendobj\n`);
    };

    const first = logo ? 7 : 6;
    const kids = doc.pages.map((_, i) => `${first + i * 2} 0 R`).join(" ");
    const resources = `<< /Font << /F1 3 0 R /F2 4 0 R >>${logo ? " /XObject << /Im1 6 0 R >>" : ""} >>`;
    const now = new Date();
    const stamp = now.getFullYear() + String(now.getMonth() + 1).padStart(2, "0") + String(now.getDate()).padStart(2, "0") +
      String(now.getHours()).padStart(2, "0") + String(now.getMinutes()).padStart(2, "0") + String(now.getSeconds()).padStart(2, "0");

    push("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(2, `<< /Type /Pages /Kids [${kids}] /Count ${doc.pages.length} >>`);
    object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    object(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    object(5, `<< /Title (${encode(title)}) /Author (Gesti-Local) /Creator (Gesti-Local) /Producer (Gesti-Local) /CreationDate (D:${stamp}) >>`);

    if (logo) {
      offsets[6] = length;
      push(`6 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.bytes.length} >>\nstream\n`);
      push(logo.bytes);
      push("\nendstream\nendobj\n");
    }

    doc.pages.forEach((ops, i) => {
      const pageId = first + i * 2;
      const stream = ops.join("\n");
      object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(doc.width)} ${num(doc.height)}] /Resources ${resources} /Contents ${pageId + 1} 0 R >>`);
      object(pageId + 1, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    });

    const count = first + doc.pages.length * 2;
    const xref = length;
    let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let id = 1; id < count; id++) table += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    push(`${table}trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const file = new Uint8Array(length);
    let position = 0;
    chunks.forEach(chunk => { file.set(chunk, position); position += chunk.length; });
    return file;
  }

  // data : textes déjà mis en forme par l'application ; logo : { bytes (JPEG), width, height } ou null
  function receipt(data, logo, format) {
    if (format === "ticket") {
      const probe = layoutTicket(data, logo, 4000);
      const final = layoutTicket(data, logo, Math.ceil(probe.bottom + 18));
      return assemble(final.doc, logo, data.numero);
    }
    return assemble(layoutA4(data, logo).doc, logo, data.numero);
  }

  function closing(data, logo) {
    return assemble(layoutClosing(data, logo).doc, logo, "Clôture de caisse " + data.dateLong);
  }

  return { receipt, closing, tones: TONES };
})();