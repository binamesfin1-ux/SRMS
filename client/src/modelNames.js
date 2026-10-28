const DISPLAY_NAMES = [
  { match: /^phi3/i, label: 'BnexusAI-5.0-beta' },
  { match: /^gemma/i, label: 'BnexusAI-5.6-beta4' }
];

export function displayModelName(tag) {
  const t = String(tag || '');
  for (const d of DISPLAY_NAMES) {
    if (d.match.test(t)) return d.label;
  }
  return t;
}