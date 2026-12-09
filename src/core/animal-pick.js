// One animal per LLM on the home screen. Pure rule: no Electron, no files.
//   tools  - ids of the LLMs that are switched on and found on this computer;
//            an LLM that is off or missing holds no animal, so others may wear it
//   chosen - settings.animals ({ [toolId]: animal }); key order = pick order, the latest pick last
const Skins = require('./skins');

// animal -> tool id, for every tool except `self`
function takenAnimals(tools, chosen, self) {
  const taken = new Map();
  for (const id of tools) if (id !== self) taken.set(Skins.animalFor(id, chosen), id);
  return taken;
}

// Settle old duplicates: the latest pick keeps its animal, a tool that clashes goes back to its
// default animal, or the first free one when that is taken too. Returns a new settings.animals.
function settleAnimals(tools, chosen) {
  const picked = Object.keys(chosen).filter((id) => tools.includes(id)).reverse();
  const order = [...picked, ...tools.filter((id) => !picked.includes(id))];
  const used = new Set(), final = new Map();
  for (const id of order) {
    let animal = Skins.animalFor(id, chosen);
    if (used.has(animal)) {
      const free = [Skins.animalOf(id), ...Object.keys(Skins.ANIMALS)].find((a) => !used.has(a));
      if (free) animal = free;
    }
    used.add(animal);
    final.set(id, animal);
  }
  const out = {};
  for (const id of Object.keys(chosen)) {
    if (!final.has(id)) out[id] = chosen[id]; // switched off: its pick waits until it is back on
    else if (final.get(id) !== Skins.animalOf(id)) out[id] = final.get(id);
  }
  for (const [id, animal] of final) if (!(id in out) && animal !== Skins.animalOf(id)) out[id] = animal;
  return out;
}

// An LLM that is switched back on keeps its animal when nobody else wears it now; otherwise it
// goes back to its default animal, or the first free one. Returns a new settings.animals.
function claimAnimal(tools, chosen, id) {
  const taken = takenAnimals(tools, chosen, id);
  if (!taken.has(Skins.animalFor(id, chosen))) return chosen;
  const free = [Skins.animalOf(id), ...Object.keys(Skins.ANIMALS)].find((a) => !taken.has(a));
  const out = { ...chosen };
  delete out[id];
  if (free && free !== Skins.animalOf(id)) out[id] = free;
  return out;
}

module.exports = { takenAnimals, settleAnimals, claimAnimal };
