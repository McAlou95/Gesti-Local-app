"use strict";

// Graphiques dessinés en SVG, sans bibliothèque externe.

const Charts = (() => {
  const COLORS = { recette: "#1f9d63", depense: "#d9381e" };

  const escape = text => String(text == null ? "" : text).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[c]);

  // 1 250 000 devient « 1,3 M » ; 18 000 devient « 18 k »
  function compact(value) {
    const n = Math.abs(value);
    const sign = value < 0 ? "-" : "";
    const trim = x => String(Math.round(x * 10) / 10).replace(".", ",");

    if (n >= 1e9) return sign + trim(n / 1e9) + " Md";
    if (n >= 1e6) return sign + trim(n / 1e6) + " M";
    if (n >= 1e3) return sign + trim(n / 1e3) + " k";
    return sign + Math.round(n);
  }

  function niceMax(value) {
    if (value <= 0) return 1000;
    const power = Math.pow(10, Math.floor(Math.log10(value)));
    const n = value / power;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return step * power;
  }

  function empty(target, text) {
    target.innerHTML = `<p class="chart-empty">${escape(text || "Aucune donnée sur cette période.")}</p>`;
  }

  // Barres groupées : recettes et dépenses par jour ou par mois
  // rows : [{ label, title, recettes, depenses }]
  function bars(target, rows) {
    const max = Math.max(0, ...rows.flatMap(r => [r.recettes, r.depenses]));
    if (!rows.length || max <= 0) {
      empty(target);
      return;
    }

    // La largeur suit celle du bloc, pour que les textes restent lisibles sur téléphone
    const W = Math.max(300, Math.min(720, target.clientWidth || 720));
    const H = W < 480 ? 240 : 280;
    const left = 46, right = 6, top = 12, bottom = 30;
    const top_value = niceMax(max);
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const group = plotW / rows.length;
    const barW = Math.max(2, Math.min(20, group * 0.36));
    const y = v => top + plotH - (v / top_value) * plotH;
    const every = Math.ceil(rows.length / Math.max(4, Math.floor(plotW / 46)));

    let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Recettes et dépenses">`;

    for (let i = 0; i <= 4; i++) {
      const value = (top_value / 4) * i;
      svg += `<line x1="${left}" x2="${W - right}" y1="${y(value)}" y2="${y(value)}" class="chart-grid"/>`;
      svg += `<text x="${left - 8}" y="${y(value) + 4}" text-anchor="end" class="chart-axis">${compact(value)}</text>`;
    }

    rows.forEach((row, i) => {
      const cx = left + group * i + group / 2;
      const tip = `${row.title || row.label} : recettes ${money(row.recettes)}, dépenses ${money(row.depenses)}`;

      svg += `<g><title>${escape(tip)}</title>`;
      svg += `<rect x="${cx - barW - 1}" y="${y(row.recettes)}" width="${barW}" height="${top + plotH - y(row.recettes)}" rx="3" fill="${COLORS.recette}"/>`;
      svg += `<rect x="${cx + 1}" y="${y(row.depenses)}" width="${barW}" height="${top + plotH - y(row.depenses)}" rx="3" fill="${COLORS.depense}"/>`;
      svg += `</g>`;

      if (i % every === 0) {
        svg += `<text x="${cx}" y="${H - 10}" text-anchor="middle" class="chart-axis">${escape(row.label)}</text>`;
      }
    });

    svg += `</svg>`;
    svg += `<div class="chart-legend"><span><i style="background:${COLORS.recette}"></i>Recettes</span><span><i style="background:${COLORS.depense}"></i>Dépenses</span></div>`;
    target.innerHTML = svg;
  }

  // Anneau avec légende. items : [{ label, value, color }]
  function donut(target, items, centerLabel) {
    const list = items.filter(item => item.value > 0);
    const total = list.reduce((sum, item) => sum + item.value, 0);

    if (!list.length) {
      empty(target);
      return;
    }

    const R = 62, C = 2 * Math.PI * R;
    let offset = 0;
    let svg = `<svg viewBox="0 0 180 180" class="donut-svg" role="img" aria-label="${escape(centerLabel || "Répartition")}">`;

    list.forEach(item => {
      const length = (item.value / total) * C;
      svg += `<circle cx="90" cy="90" r="${R}" fill="none" stroke="${item.color}" stroke-width="26" stroke-dasharray="${length} ${C - length}" stroke-dashoffset="${-offset}" transform="rotate(-90 90 90)"><title>${escape(item.label)} : ${money(item.value)}</title></circle>`;
      offset += length;
    });

    svg += `<text x="90" y="86" text-anchor="middle" class="donut-total">${compact(total)}</text>`;
    svg += `<text x="90" y="104" text-anchor="middle" class="chart-axis">${escape(centerLabel || "Total")}</text></svg>`;

    const legend = list.map(item => `
      <li><i style="background:${item.color}"></i><span>${escape(item.label)}</span>
      <b>${money(item.value)}</b><small>${Math.round((item.value / total) * 100)} %</small></li>
    `).join("");

    target.innerHTML = `<div class="donut">${svg}<ul class="donut-legend">${legend}</ul></div>`;
  }

  // Barres horizontales. items : [{ label, value, note }]
  function hbars(target, items, color) {
    const list = items.filter(item => item.value > 0);
    if (!list.length) {
      empty(target);
      return;
    }

    const max = Math.max(...list.map(item => item.value));
    target.innerHTML = `<ul class="hbars">${list.map(item => `
      <li>
        <div class="hbar-head"><span>${escape(item.label)}</span><b>${money(item.value)}</b></div>
        <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(3, (item.value / max) * 100)}%;background:${color || COLORS.recette}"></div></div>
        ${item.note ? `<small>${escape(item.note)}</small>` : ""}
      </li>`).join("")}</ul>`;
  }

  return { bars, donut, hbars, compact, empty };
})();