export function openHomeSignInPreview() {
  const params = new URLSearchParams({ scene: 'login', lang: document.documentElement.lang })
  if (new URLSearchParams(location.search).get('region') === 'global') params.set('region', 'global')
  location.assign('/platform-preview.html?' + params)
}
