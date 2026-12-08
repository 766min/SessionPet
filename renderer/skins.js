// The only place where LLM tools differ: which animal and which colors they wear.
// TOOLS holds each tool's default animal; users can pick any animal in ANIMALS per tool on the home screen.
// Everything else (finding sessions, resting, the basket, dragging, the bubble) is shared.
// Loaded by main.js (require) and by the renderer pages (<script>), so both read one table.
(function (root) {
  const TOOLS = {
    'claude-code': { name: 'Claude Code', animal: 'cat' },
    codex: { name: 'Codex', animal: 'hamster' },
    openbot: { name: 'OpenBot', animal: 'rabbit' },
    // proposed for the next LLMs; they get pets once a reader for them exists
    gemini: { name: 'Gemini CLI', animal: 'dog' },
    cursor: { name: 'Cursor', animal: 'monkey' },
  };
  // Palettes in the order new pets get them. W body, S shade, P main color, p dark main color.
  const ANIMALS = {
    cat: {
      name: '고양이', emoji: '🐱',
      palettes: {
        apricot: { label: '살구' },
        gray: { label: '회색', W: '#f4f3f6', S: '#dcd9e0', P: '#8e8b9b', p: '#6c697a', E: '#f2b9c0' },
        // black / tuxedo: golden eyes (Y) wherever the eye sits on dark fur (dark)
        black: { label: '검정', W: '#4a4552', S: '#393540', P: '#4a4552', p: '#393540', K: '#1c1820', E: '#e89aa8', Y: '#f2cf5b', dark: ['W', 'S', 'P', 'p', 'H'], pattern: 'solid' },
        tuxedo: { label: '턱시도', W: '#fffaf4', S: '#e9e2da', P: '#423d48', p: '#322e38', K: '#1c1820', E: '#e89aa8', Y: '#f2cf5b', dark: ['P', 'p'], pattern: 'tuxedo' },
        tabby: { label: '고등어', W: '#fbf0dc', S: '#b08e66', P: '#c9a57a', p: '#7a5d42', pattern: 'tabby' },
        rose: { label: '분홍', W: '#fff4f6', S: '#f6dbe1', P: '#f08fa8', p: '#d16a86' },
      },
    },
    hamster: {
      name: '햄스터', emoji: '🐹',
      palettes: {
        golden: { label: '골든', W: '#fff8ee', S: '#f1e2cf', P: '#e8a85a', p: '#c98a3e' },
        gray: { label: '회색', W: '#fbfaf8', S: '#e6e2dd', P: '#a9a3a0', p: '#86807d' },
        choco: { label: '초코', W: '#fff6ee', S: '#efdfd1', P: '#9b6b4a', p: '#7a523a' },
        cream: { label: '크림', W: '#fffaf2', S: '#f3e6d2', P: '#f0cf9c', p: '#d6b17c' },
        panda: { label: '판다', W: '#fffdfa', S: '#ebe6e2', P: '#3f3a44', p: '#2c2830' },
        sapphire: { label: '사파이어', W: '#f8f9fc', S: '#e1e4ec', P: '#8a97b0', p: '#6b7890' },
      },
    },
    // chick: the classic yellow, then patterns instead of odd colors.
    // pattern: shell = half an eggshell on the head, fluffy = scalloped down with a tuft,
    // quail = cream with brown crown and eye stripes, comb = white chick with a red comb
    chick: {
      name: '병아리', emoji: '🐥',
      palettes: {
        yellow: { label: '노랑', W: '#ffe680', S: '#f6cf4b', P: '#f2b93a', p: '#d99c22' },
        shell: { label: '알껍데기', W: '#ffe680', S: '#f6cf4b', P: '#f2b93a', p: '#d99c22', pattern: 'shell' },
        fluffy: { label: '솜털', W: '#fff0a0', S: '#f8d860', P: '#f5c842', p: '#dba52a', pattern: 'fluffy' },
        quail: { label: '메추리', W: '#f7e6c0', S: '#e8cf9a', P: '#9a6a42', p: '#6e4a2e', pattern: 'quail' },
        white: { label: '꼬꼬', W: '#ffffff', S: '#eceaf0', P: '#f4f2f6', p: '#cfcad6', pattern: 'comb' },
      },
    },
    // dog: coat P, white muzzle and chest W; tongue out while working.
    // pattern: spot = white coat with dark spots (P), patch = white coat with color patches (P),
    // fluffy = curly coat with a scalloped outline, a top-knot puff and a pom-pom tail
    dog: {
      name: '강아지', emoji: '🐶',
      palettes: {
        shiba: { label: '시바', W: '#fff4e4', S: '#f0dcc2', P: '#e8954f', p: '#c9763a' },
        husky: { label: '허스키', W: '#ffffff', S: '#e7eaee', P: '#7d8796', p: '#5f6878' },
        dalmatian: { label: '달마시안', W: '#ffffff', S: '#e9e6ea', P: '#3e3a44', p: '#2c2830', pattern: 'spot' },
        baduk: { label: '바둑이', W: '#fffaf3', S: '#efe6da', P: '#b9794a', p: '#955c34', pattern: 'patch' },
        bichon: { label: '비숑', W: '#ffffff', S: '#ece8e6', P: '#fbf7f2', p: '#ded4c8', pattern: 'fluffy' },
        poodle: { label: '푸들', W: '#fbe6cf', S: '#efcfae', P: '#e6a56c', p: '#c98650', pattern: 'fluffy' },
      },
    },
    // monkey: body P, big peach heart-shaped face W; jumps with arms up ("우끼끼") while working
    monkey: {
      name: '원숭이', emoji: '🐵',
      palettes: {
        brown: { label: '갈색', W: '#ffe6cc', S: '#f6d2b0', P: '#b07a52', p: '#8e5e3c' },
        choco: { label: '초코', W: '#fbe0c6', S: '#efcaa8', P: '#7a523a', p: '#5e3e2b' },
        golden: { label: '황금', W: '#fff0d8', S: '#f8dcb8', P: '#eaa850', p: '#cb8a36' },
        gray: { label: '회색', W: '#ffe4dc', S: '#f4cec4', P: '#9a96a2', p: '#7a7684' },
        snow: { label: '눈원숭이', W: '#ffc9c4', S: '#f5aea8', P: '#e4ddd6', p: '#c8beb4' },
        rose: { label: '분홍', W: '#fff0f0', S: '#fbd9dc', P: '#ec9cb0', p: '#d07a90' },
      },
    },
    // rabbit: long ears that bounce while working
    rabbit: {
      name: '토끼', emoji: '🐰',
      palettes: {
        white: { label: '흰토끼', W: '#ffffff', S: '#ece8ee', P: '#ffffff', p: '#e6e0e8', E: '#f7b7c4' },
        cream: { label: '크림', W: '#fff3dc', S: '#f3dfbe', P: '#fff3dc', p: '#e8cfa6', E: '#f7b7b4' },
        // patch = strawberry patch over one eye and one ear, spot = small dark spots and dark ears
        strawberry: { label: '딸기얼룩', W: '#ffffff', S: '#f1e9ee', P: '#f7b2c4', p: '#e591a8', E: '#f59cb4', pattern: 'patch' },
        spot: { label: '점박이', W: '#ffffff', S: '#ece8ee', P: '#7a6a72', p: '#5e5058', E: '#f7b7c4', pattern: 'spot' },
        dutch: { label: '더치', W: '#ffffff', S: '#ece8ee', P: '#5a5260', p: '#443e4a', E: '#f2b9c0', pattern: 'dutch' },
        choco: { label: '초코', W: '#b8896a', S: '#9c7052', P: '#b8896a', p: '#8a6046', E: '#f2b0a8' },
      },
    },
  };
  // Base colors every palette starts from (apricot cat = the base itself).
  const BASE = { W: '#fff6ea', S: '#f3dfca', P: '#f4a27c', p: '#d9805c' };
  const FALLBACK_TOOL = { animal: 'cat' };

  const tool = (id) => TOOLS[id] || { ...FALLBACK_TOOL, name: id || '' };
  const animalOf = (id) => tool(id).animal;
  // The animal the user picked for a tool on the home screen ({ [toolId]: animal });
  // no pick, or a pick that no longer exists, falls back to the default in TOOLS.
  const animalFor = (id, chosen) => {
    const a = chosen && Object.prototype.hasOwnProperty.call(chosen, id) ? chosen[id] : null;
    return a && Object.prototype.hasOwnProperty.call(ANIMALS, a) ? a : animalOf(id);
  };
  const paletteNames = (animal) => Object.keys((ANIMALS[animal] || ANIMALS.cat).palettes);
  // Full colors of one skin; unknown palette names fall back to the animal's first palette.
  function colors(animal, palette) {
    const set = (ANIMALS[animal] || ANIMALS.cat).palettes;
    return { ...BASE, ...(set[palette] || set[paletteNames(animal)[0]]) };
  }

  const Skins = { TOOLS, ANIMALS, tool, animalOf, animalFor, paletteNames, colors };
  if (typeof module === 'object' && module.exports) module.exports = Skins;
  else root.Skins = Skins;
})(typeof window !== 'undefined' ? window : globalThis);
