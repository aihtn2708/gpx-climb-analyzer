/** Poster wording (VI / EN) and auto-generated default texts. */

export const LABELS = {
  vi: {
    len: 'ĐỘ DÀI', up: 'LEO LÊN', down: 'ĐỔ XUỐNG', avg: 'DỐC TB',
    max: (w) => `${w} M “GẮT” NHẤT`,
    titleTop: (name) => `ĐOẠN “GẮT” NHẤT CỰ LY ${name}`,
    titleN: (n, name) => `CON DỐC #${n} · ${name}`,
    titleDown: (n, name) => `ĐOẠN ĐỔ DỐC #${n} · ${name}`,
    subWp: (d, wp, verb, gain, len) =>
      `${d < 0.15 ? 'Ngay' : d < 1 ? 'Gần 1 km' : `Khoảng ${d.toFixed(1)} km`} sau khi rời khỏi ${wp}, cung đường ${verb} ${gain} m chỉ trong ${len} km.`,
    subKm: (km, verb, gain, len) => `Từ km ${km}, cung đường ${verb} ${gain} m chỉ trong ${len} km.`,
    verbUp: 'đi lên', verbDown: 'đổ xuống',
  },
  en: {
    len: 'LENGTH', up: 'ELEVATION GAIN', down: 'ELEVATION LOSS', avg: 'AVG GRADE',
    max: (w) => `STEEPEST ${w} M`,
    titleTop: (name) => `THE TOUGHEST SECTION · ${name}`,
    titleN: (n, name) => `CLIMB #${n} · ${name}`,
    titleDown: (n, name) => `DESCENT #${n} · ${name}`,
    subWp: (d, wp, verb, gain, len) =>
      `${d < 0.15 ? 'Right' : `${d.toFixed(1)} km`} after leaving ${wp}, the trail ${verb} ${gain} m in just ${len} km.`,
    subKm: (km, verb, gain, len) => `From km ${km}, the trail ${verb} ${gain} m in just ${len} km.`,
    verbUp: 'climbs', verbDown: 'drops',
  },
};

export const labelsFor = (lang) => LABELS[lang] || LABELS.vi;

function title(L, analysis, seg) {
  const name = (analysis.name || 'GPX').toUpperCase();
  if (seg.type === 'descent') return L.titleDown(seg.rank || 1, name);
  if (seg.rank === 1) return L.titleTop(name);
  return seg.rank ? L.titleN(seg.rank, name) : name;
}

function heading(seg) {
  const a = Math.floor(seg.startKm), b = Math.ceil(seg.endKm);
  return `KM ${a} - ${b === a ? a + 1 : b}`;
}

function subtitle(L, analysis, seg) {
  const gain = Math.round(seg.gainAbs);
  const len = seg.lengthKm.toFixed(2);
  const verb = seg.type === 'descent' ? L.verbDown : L.verbUp;
  // last checkpoint before the segment (ignoring the start line)
  const before = (analysis.waypoints || []).filter(w => w.km <= seg.startKm + 0.05 && w.km > 0.05);
  const wp = before[before.length - 1];
  return wp
    ? L.subWp(seg.startKm - wp.km, wp.name, verb, gain, len)
    : L.subKm(seg.startKm.toFixed(2), verb, gain, len);
}

/** Default editable texts for a segment: { title, heading, subtitle }. */
export function defaultTexts(analysis, seg, lang) {
  const L = labelsFor(lang);
  return { title: title(L, analysis, seg), heading: heading(seg), subtitle: subtitle(L, analysis, seg) };
}
