// Both the original site URL and existing ?v=5 bookmarks open the current UI.
export function isClassic(search = location.search) {
  return new URLSearchParams(search).get('v') === '4';
}
