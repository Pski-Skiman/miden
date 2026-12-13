'use strict';

const MidenLanguage = (() => {
  const fallback = 'zh-CN';
  let language = fallback;

  function set(next) {
    language = Object.hasOwn(MidenMessages, next) ? next : fallback;
    return language;
  }

  function text(key, parameters = {}, otherwise = key) {
    const message = MidenMessages[language][key] ?? MidenMessages[fallback][key] ?? otherwise;
    return message.replace(/\{(\w+)\}/g, (field, name) =>
      Object.hasOwn(parameters, name) ? String(parameters[name]) : field);
  }

  return {set, text, current: () => language};
})();
