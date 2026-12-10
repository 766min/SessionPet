// Choose the first unused skin in table order. If all are worn, reuse the least worn.
function pickSkin(skins, animal, visiblePets) {
  const counts = new Map(skins.map((palette) => [palette, 0]));
  for (const pet of visiblePets) {
    if (pet.animal === animal && counts.has(pet.palette)) {
      counts.set(pet.palette, counts.get(pet.palette) + 1);
    }
  }
  return skins.reduce((best, palette) => counts.get(palette) < counts.get(best) ? palette : best, skins[0]);
}

module.exports = { pickSkin };
