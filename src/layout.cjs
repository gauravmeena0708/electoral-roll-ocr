// Detect ruled card grids from rendered pixels, independent of PDF text encoding.
// Accept partial final rows, but require cells consistent with the chosen layout.
function detectCards(pixels, width, height, columns) {
  const dark = (x, y) => pixels[y * width + x] < 180;
  const centres = values => {
    const groups = [];
    for (const value of values) {
      const last = groups.at(-1);
      if (last && value - last.at(-1) <= 3) last.push(value); else groups.push([value]);
    }
    return groups.map(group => Math.round(group.reduce((a, b) => a + b, 0) / group.length));
  };
  const horizontal = [];
  for (let y = 0; y < height; y++) {
    let run = 0, longest = 0;
    for (let x = 0; x < width; x++) {
      run = dark(x, y) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    if (longest > width * .2) horizontal.push(y);
  }
  const lines = centres(horizontal), cards = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const top = lines[i], bottom = lines[i + 1], span = bottom - top;
    if (span < height * .035 || span > height * .18) continue;
    const vertical = [];
    for (let x = 0; x < width; x++) {
      let count = 0, samples = 0;
      for (let y = top + 4; y < bottom - 3; y += 2) { samples++; if (dark(x, y)) count++; }
      if (count > samples * .87) vertical.push(x);
    }
    const borders = centres(vertical);
    if (borders.length < 2 || borders.length > columns + 1) continue;
    const widths = borders.slice(1).map((x, col) => x - borders[col]);
    if (Math.max(...widths) > Math.min(...widths) * 1.25 || Math.min(...widths) < width / columns * .65 || Math.max(...widths) > width / columns * 1.15) continue;
    for (let col = 0; col < borders.length - 1; col++) cards.push({ left: borders[col] + 3, top: top + 3,
      width: borders[col + 1] - borders[col] - 5, height: span - 5, column: col + 1 });
  }
  // One header table can resemble a row. Require a repeated card layout.
  return cards.length >= Math.max(2, columns) ? cards : [];
}
module.exports = { detectCards };
