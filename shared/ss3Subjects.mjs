// Only explicit aliases. In particular, CHS and Livestock Farming are separate courses.
const names = new Map([
  ['Agricultural Science', ['agric', 'agric science', 'agricultural science']],
  ['Civic Education', ['civic', 'civic education']],
  ['Christian Religious Studies', ['crs', 'c r s', 'christian religious studies', 'christian religious studies crs', 'christian religious studies c r s']]
]);
const normalized = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const aliases = new Map([...names].flatMap(([name, list]) => list.map(key => [key, name])));
export const ss3SubjectNames = [...names.keys()];
export function ss3Subject(classId, name) {
  if (classId !== 'ss-3') return undefined;
  return aliases.get(normalized(name));
}
export function subjectSearchMatches(name, query) {
  const title = ss3Subject('ss-3', name);
  const q = normalized(query);
  return normalized(name).includes(q) || Boolean(title && names.get(title).some(alias => alias.includes(q)));
}
