// Which skin a new pet wears. Pure rule: no Electron, no files.
//   skins  - the animal's skin names in table order (Skins.paletteNames(animal))
//   animal - the animal this session wears now
//   saved  - the session's earlier { animal, palette }, if any
//   others - { animal, palette } of every other recent session, resting ones included
// A session keeps its saved skin while it wears the same animal ("gray" names a cat, a hamster and a monkey skin).
// Otherwise it gets the least-worn skin in table order: unused skins first, then the round starts again from skin 1.
function pickSkin(skins, animal, saved, others) {
  if (saved && saved.animal === animal && skins.includes(saved.palette)) return saved.palette;
  const worn = new Map(skins.map((name) => [name, 0]));
  for (const skin of others) {
    if (skin && skin.animal === animal && worn.has(skin.palette)) worn.set(skin.palette, worn.get(skin.palette) + 1);
  }
  return skins.reduce((best, name) => (worn.get(name) < worn.get(best) ? name : best), skins[0]);
}

module.exports = { pickSkin };
