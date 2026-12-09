const Skins = require('../core/skins');
const { takenAnimals } = require('../core/animal-pick');

function createHomeSettings({ settings, providerIds, hookProviders, demo, configureHook, saveSettings, refresh, setOpenAtLogin }) {
  function commit(changes) {
    if (!saveSettings({ ...settings, ...changes })) return '앱 설정을 저장하지 못했어요. 쓰기 권한을 확인해 주세요.';
    Object.assign(settings, changes);
    refresh();
    return null;
  }

  return (key, value) => {
    if (typeof key !== 'string') return null;
    if (key.startsWith('provider:')) {
      const id = key.slice(9);
      if (!providerIds.includes(id)) return null;
      if (!Object.hasOwn(hookProviders, id)) {
        return commit({ providers: { ...settings.providers, [id]: !!value } });
      }
      if (demo) return '데모에서는 실제 도구 설정을 바꿀 수 없어요.';
      try { configureHook(id, !!value); } catch {
        return '연결 설정을 저장하지 못했어요. 설정 파일 형식과 쓰기 권한을 확인해 주세요.';
      }
      refresh();
    } else if (key.startsWith('animal:')) {
      const id = key.slice(7);
      if (!providerIds.includes(id) || !Object.hasOwn(Skins.ANIMALS, value)) return null;
      const owner = takenAnimals(providerIds, settings.animals, id).get(value);
      if (owner) return `${Skins.ANIMALS[value].name}은(는) 이미 ${Skins.tool(owner).name}이(가) 쓰고 있어요.`;
      const animals = { ...settings.animals };
      // The newest explicit pick must be last so startup can resolve old duplicates.
      delete animals[id];
      if (value !== Skins.animalOf(id)) animals[id] = value;
      return commit({ animals });
    } else if (key === 'openAtLogin') {
      setOpenAtLogin(!!value);
    }
    return null;
  };
}

module.exports = { createHomeSettings };
