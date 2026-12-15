const { DISPLAY_DEFAULTS, validDisplaySetting } = require('../core/display-settings');
const Skins = require('../core/skins');
const { takenAnimals, claimAnimal } = require('../core/animal-pick');

const AUTO_UPDATE_DEFAULT = true;

// activeIds() lists the LLMs that are switched on and found: only those hold an animal.
function createHomeSettings({
  settings, providerIds, activeIds = () => providerIds, hookProviders, demo, configureHook,
  saveSettings, refresh, setOpenAtLogin, setHookPrompts, clearHookLogs,
  setUpdateEnabled = () => {}, checkUpdateNow = () => null,
}) {
  function commit(changes) {
    if (!saveSettings({ ...settings, ...changes })) return '앱 설정을 저장하지 못했어요. 쓰기 권한을 확인해 주세요.';
    const previousUpdateCheck = settings.autoUpdateCheck;
    Object.assign(settings, changes);
    if (settings.autoUpdateCheck !== previousUpdateCheck) setUpdateEnabled(settings.autoUpdateCheck);
    refresh();
    return null;
  }

  // a switched-on LLM whose animal was taken while it was off moves to a free one
  function claim(id) {
    const animals = claimAnimal(activeIds(), settings.animals, id);
    return animals === settings.animals ? null : commit({ animals });
  }

  return (key, value) => {
    if (typeof key !== 'string') return null;
    if (key === 'resetSettings') {
      return value === true ? commit({ ...DISPLAY_DEFAULTS, autoUpdateCheck: AUTO_UPDATE_DEFAULT }) : null;
    }
    if (key === 'autoUpdateCheck') {
      if (typeof value !== 'boolean') return '설정값이 올바르지 않아요.';
      return settings[key] === value ? null : commit({ [key]: value });
    }
    if (key === 'checkUpdateNow') return value === true ? checkUpdateNow() : null;
    if (Object.hasOwn(DISPLAY_DEFAULTS, key)) {
      if (!validDisplaySetting(key, value)) return '설정값이 올바르지 않아요.';
      return settings[key] === value ? null : commit({ [key]: value });
    }
    if (key.startsWith('provider:')) {
      const id = key.slice(9);
      if (!providerIds.includes(id)) return null;
      if (!Object.hasOwn(hookProviders, id)) {
        return commit({ providers: { ...settings.providers, [id]: !!value } }) || (value ? claim(id) : null);
      }
      if (demo) return '데모에서는 실제 도구 설정을 바꿀 수 없어요.';
      try { configureHook(id, !!value); } catch {
        return '연결 설정을 저장하지 못했어요. 설정 파일 형식과 쓰기 권한을 확인해 주세요.';
      }
      refresh();
      if (value) return claim(id);
    } else if (key.startsWith('animal:')) {
      const id = key.slice(7);
      if (!providerIds.includes(id) || !Object.hasOwn(Skins.ANIMALS, value)) return null;
      if (!activeIds().includes(id)) return '꺼져 있는 LLM은 켠 다음에 동물을 고를 수 있어요.';
      const owner = takenAnimals(activeIds(), settings.animals, id).get(value);
      if (owner) return `${Skins.ANIMALS[value].name}은(는) 이미 ${Skins.tool(owner).name}이(가) 쓰고 있어요.`;
      const animals = { ...settings.animals };
      // The newest explicit pick must be last so startup can resolve old duplicates.
      delete animals[id];
      if (value !== Skins.animalOf(id)) animals[id] = value;
      return commit({ animals });
    } else if (key === 'openAtLogin') {
      setOpenAtLogin(!!value);
    } else if (key === 'hookPrompts' || key === 'clearHookLogs') {
      if (demo) return '데모에서는 훅 기록을 바꿀 수 없어요.';
      try {
        if (key === 'hookPrompts' && typeof value === 'boolean') setHookPrompts(value);
        if (key === 'clearHookLogs' && value === true) clearHookLogs();
      } catch {
        refresh();
        return '훅 기록 설정이나 정리를 완료하지 못했어요. 쓰기 권한을 확인한 뒤 다시 시도해 주세요.';
      }
      refresh();
    }
    return null;
  };
}

module.exports = { AUTO_UPDATE_DEFAULT, createHomeSettings };
