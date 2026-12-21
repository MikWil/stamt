// Alla stämningar. Tjockaste strängen först, siffran är oktaven (E2 är låga E på en gitarr).
// Fälten: id, namn, förklaring, toner och extra sökord. Ändra aldrig ett id, det sparas i mobilen.

const LIBRARY = [
  ['Standard', 'Standard', [
    ['standard', 'E standard', 'Den vanliga', 'E2 A2 D3 G3 B3 E4', 'vanlig normal'],
    ['half-down', 'E♭ standard', 'Halvton ner', 'E♭2 A♭2 D♭3 G♭3 B♭3 E♭4', 'd# ess'],
    ['whole-down', 'D standard', 'Helton ner', 'D2 G2 C3 F3 A3 D4'],
    ['std-cs', 'C♯ standard', '1½ ton ner', 'C♯2 F♯2 B2 E3 G♯3 C♯4', 'db'],
    ['std-c', 'C standard', '2 toner ner', 'C2 F2 A♯2 D♯3 G3 C4'],
    ['std-b', 'B standard', '2½ ton ner, baryton', 'B1 E2 A2 D3 F♯3 B3', 'h barytongitarr'],
    ['std-as', 'A♯ standard', '3 toner ner', 'A♯1 D♯2 G♯2 C♯3 F3 A♯3', 'bb'],
    ['std-a', 'A standard', '3½ ton ner, baryton', 'A1 D2 G2 C3 E3 A3', 'barytongitarr'],
    ['up-half', 'F standard', 'Halvton upp', 'F2 A♯2 D♯3 G♯3 C4 F4'],
  ]],
  ['Drop', 'Drop', [
    ['drop-d', 'Drop D', 'Bara tjockaste ner', 'D2 A2 D3 G3 B3 E4'],
    ['drop-cs', 'Drop C♯', '', 'C♯2 G♯2 C♯3 F♯3 A♯3 D♯4', 'db'],
    ['drop-c', 'Drop C', '', 'C2 G2 C3 F3 A3 D4'],
    ['drop-b', 'Drop B', '', 'B1 F♯2 B2 E3 G♯3 C♯4', 'h'],
    ['drop-as', 'Drop A♯', '', 'A♯1 F2 A♯2 D♯3 G3 C4', 'bb'],
    ['drop-a', 'Drop A', '', 'A1 E2 A2 D3 F♯3 B3'],
    ['drop-gs', 'Drop G♯', '', 'G♯1 D♯2 G♯2 C♯3 F3 A♯3', 'ab'],
    ['drop-g', 'Drop G', '', 'G1 D2 G2 C3 E3 A3'],
    ['double-drop-d', 'Dubbel drop D', 'Båda E till D', 'D2 A2 D3 G3 B3 D4', 'double'],
    ['low-c', 'Låg C', 'Bara tjockaste ner till C', 'C2 G2 D3 G3 B3 E4', 'low'],
  ]],
  ['Öppna stämningar', 'Öppna', [
    ['open-g', 'Öppen G', 'Slide, slack key', 'D2 G2 D3 G3 B3 D4', 'dur taro patch'],
    ['open-d', 'Öppen D', 'Slide', 'D2 A2 D3 F♯3 A3 D4', 'dur vestapol'],
    ['open-e', 'Öppen E', 'Slide', 'E2 B2 E3 G♯3 B3 E4', 'dur'],
    ['open-a', 'Öppen A', 'Slide', 'E2 A2 E3 A3 C♯4 E4', 'dur'],
    ['open-c', 'Öppen C', '', 'C2 G2 C3 G3 C4 E4', 'dur'],
    ['open-f', 'Öppen F', '', 'C2 F2 C3 F3 A3 C4', 'dur'],
    ['open-b', 'Öppen B', '', 'B1 F♯2 B2 F♯3 B3 D♯4', 'dur h'],
    ['open-gm', 'Öppen G-moll', '', 'D2 G2 D3 G3 B♭3 D4', 'gm minor'],
    ['open-dm', 'Öppen D-moll', '', 'D2 A2 D3 F3 A3 D4', 'dm minor'],
    ['open-em', 'Öppen E-moll', '', 'E2 B2 E3 G3 B3 E4', 'em minor'],
    ['open-am', 'Öppen A-moll', '', 'E2 A2 E3 A3 C4 E4', 'am minor'],
    ['open-cm', 'Öppen C-moll', '', 'C2 G2 C3 G3 C4 E♭4', 'cm minor'],
    ['open-c6', 'Öppen C6', '', 'C2 A2 C3 G3 C4 E4'],
    ['open-g6', 'Öppen G6', '', 'D2 G2 D3 G3 B3 E4'],
    ['open-d7', 'Öppen D7', '', 'D2 A2 D3 F♯3 A3 C4'],
    ['open-dmaj7', 'Öppen Dmaj7', '', 'D2 A2 D3 F♯3 A3 C♯4'],
    ['open-gmaj7', 'Öppen Gmaj7', 'G wahine', 'D2 G2 D3 F♯3 B3 D4', 'slack key'],
  ]],
  ['Folk, indie och fingerspel', 'Folk och indie', [
    ['dadgad', 'DADGAD', 'Dsus4, keltisk', 'D2 A2 D3 G3 A3 D4', 'modal celtic'],
    ['dadead', 'DADEAD', 'Dsus2', 'D2 A2 D3 E3 A3 D4', 'modal'],
    ['cgdgad', 'CGDGAD', '', 'C2 G2 D3 G3 A3 D4', 'modal keltisk'],
    ['cgdgcd', 'CGDGCD', 'Orkney', 'C2 G2 D3 G3 C4 D4', 'modal keltisk'],
    ['cgcgcd', 'CGCGCD', 'Csus2', 'C2 G2 C3 G3 C4 D4', 'modal keltisk'],
    ['dgdgcd', 'DGDGCD', 'Gsus4', 'D2 G2 D3 G3 C4 D4', 'modal sawmill'],
    ['eadeae', 'EADEAE', 'Asus4', 'E2 A2 D3 E3 A3 E4', 'modal'],
    ['cgcfce', 'CGCFCE', 'Nick Drake', 'C2 G2 C3 F3 C4 E4'],
    ['bebebe', 'BEBEBE', 'Nick Drake', 'B1 E2 B2 E3 B3 E4'],
    ['cgdfce', 'CGDFCE', 'Joni Mitchell', 'C2 G2 D3 F3 C4 E4'],
    ['facgce', 'FACGCE', 'American Football', 'F2 A2 C3 G3 C4 E4', 'emo math rock'],
    ['daeacse', 'DAEAC♯E', 'Midwest emo', 'D2 A2 E3 A3 C♯4 E4', 'math rock'],
    ['dadfsae', 'DADF♯AE', 'Dadd9, math rock', 'D2 A2 D3 F♯3 A3 E4', 'emo'],
  ]],
  ['Övriga', 'Övriga', [
    ['fourths', 'Bara kvarter', 'Samma avstånd överallt', 'E2 A2 D3 G3 C4 F4', 'all fourths'],
    ['thirds', 'Bara stora terser', 'Samma avstånd överallt', 'E2 G♯2 C3 E3 G♯3 C4', 'major thirds'],
    ['nst', 'Ny standard', 'Robert Fripp, kvinter', 'C2 G2 D3 A3 E4 G4', 'new standard nst fifths'],
    ['nashville', 'Nashville', 'Tunna strängar, oktav upp', 'E3 A3 D4 G4 B3 E4', 'high strung'],
    ['lute', 'Luta', 'Renässans', 'E2 A2 D3 F♯3 B3 E4', 'lute vihuela'],
    ['dobro-g', 'Dobro G', 'Resonatorgitarr', 'G2 B2 D3 G3 B3 D4', 'lap steel bluegrass'],
    ['lap-a', 'Lap steel A', '', 'A2 C♯3 E3 A3 C♯4 E4', 'dobro'],
    ['lap-c6', 'Lap steel C6', '', 'C3 E3 G3 A3 C4 E4', 'hawaii'],
  ]],
  ['7-strängad', '7-strängad', [
    ['7-std', '7-str. standard', 'B standard', 'B1 E2 A2 D3 G3 B3 E4', 'h'],
    ['7-half', '7-str. halvton ner', 'A♯ standard', 'A♯1 D♯2 G♯2 C♯3 F♯3 A♯3 D♯4', 'bb'],
    ['7-whole', '7-str. helton ner', 'A standard', 'A1 D2 G2 C3 F3 A3 D4'],
    ['7-drop-a', '7-str. drop A', '', 'A1 E2 A2 D3 G3 B3 E4'],
    ['7-drop-gs', '7-str. drop G♯', '', 'G♯1 D♯2 G♯2 C♯3 F♯3 A♯3 D♯4', 'ab'],
    ['7-drop-g', '7-str. drop G', '', 'G1 D2 G2 C3 F3 A3 D4'],
    ['7-low-c', '7-str. låg C', 'Choro', 'C2 E2 A2 D3 G3 B3 E4', 'brasiliansk'],
    ['7-russian', '7-str. rysk', 'Öppen G', 'D2 G2 B2 D3 G3 B3 D4', 'russian'],
  ]],
  ['8-strängad', '8-strängad', [
    ['8-std', '8-str. standard', 'F♯ standard', 'F♯1 B1 E2 A2 D3 G3 B3 E4', 'gb'],
    ['8-half', '8-str. halvton ner', 'F standard', 'F1 A♯1 D♯2 G♯2 C♯3 F♯3 A♯3 D♯4'],
    ['8-whole', '8-str. helton ner', 'E standard', 'E1 A1 D2 G2 C3 F3 A3 D4'],
    ['8-drop-e', '8-str. drop E', '', 'E1 B1 E2 A2 D3 G3 B3 E4'],
    ['8-drop-ds', '8-str. drop D♯', '', 'D♯1 A♯1 D♯2 G♯2 C♯3 F♯3 A♯3 D♯4', 'eb'],
  ]],
];

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const toMidi = (note) => {
  const sign = note.includes('♯') ? 1 : note.includes('♭') ? -1 : 0;
  return 12 * (Number(note.at(-1)) + 1) + STEPS[note[0]] + sign;
};

const plain = (text) => text.toLowerCase().replaceAll('♯', '#').replaceAll('♭', 'b').replace(/[^a-zåäö0-9#½]+/g, ' ').trim();

export const GROUPS = LIBRARY.map(([name, short, rows]) => ({
  name,
  short,
  tunings: rows.map(([id, title, hint, spec, extra = '']) => {
    const parts = spec.split(' ');
    const notes = parts.map((p) => p.slice(0, -1));
    const open = title.startsWith('Öppen') ? 'open' : '';
    return {
      id,
      name: title,
      hint,
      notes,
      midi: parts.map(toMidi),
      words: `${plain(title)} ${plain(hint)} ${plain(name)} ${plain(notes.join(''))} ${plain(extra)} ${open}`.split(' ').filter(Boolean),
    };
  }),
}));

export const TUNINGS = GROUPS.flatMap((group) => group.tunings);

/** Alla sökord måste passa början av något ord. Bäst namnträff först. Tonerna går att söka på: "dadgad", "e a d g b e". */
export function search(text) {
  const query = plain(text);
  const joined = query.replaceAll(' ', '');
  const asked = query.split(' ').filter(Boolean);
  const rank = (t) => {
    const name = plain(t.name);
    const notes = plain(t.notes.join(''));
    if (name === query || notes === joined) return 0;
    if (`${name} `.startsWith(`${query} `)) return 1;
    if (asked.every((w) => t.words.includes(w))) return 2;
    if (asked.every((w) => t.words.some((word) => word.startsWith(w)))) return 3;
    return joined.length > 3 && notes.startsWith(joined) ? 4 : 9;
  };
  return TUNINGS.map((t) => [rank(t), t]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
}
