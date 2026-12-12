// A blocked or full browser store should only forget navigation preferences.
export const preferences = {
  getItem(key:string) { try {return localStorage.getItem(key);} catch {return null;} },
  setItem(key:string,value:string) { try {localStorage.setItem(key,value);} catch { /* optional */ } }
};
