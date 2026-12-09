// Which skin a new pet wears. Pure rule: no Electron, no files.
//   skins  - the animal's skin names in table order (Skins.paletteNames(animal))
//   animal - the animal this session wears now
//   saved  - the session's earlier { animal, palette }, if any
//   others - { animal, palette } of every other recent session, resting ones included
// Continue after the last assignment. Skip skins in use until every skin is worn.
function pickSkin(skins, animal, saved, others, previous) {
  const worn = new Set();
  for (const skin of others) {
    if (skin?.animal === animal && skins.includes(skin.palette)) worn.add(skin.palette);
  }
  if (saved?.animal === animal && skins.includes(saved.palette) && (!worn.has(saved.palette) || worn.size === skins.length)) {
    return saved.palette;
  }
  const next = skins.indexOf(previous) + 1;
  const ordered = [...skins.slice(next), ...skins.slice(0, next)];
  return ordered.find((name) => !worn.has(name)) ?? ordered[0];
}

module.exports = { pickSkin };
