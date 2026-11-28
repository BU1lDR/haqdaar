// The extras (counter sheet link, gathering list, case copilot, voice control) are pieces of their own: each a custom element in its own folder, which the
// server serves only while that extra works. The page loads the ones /api/features says are on; one that will not load counts as off, and the page goes on without it.
export const TAG = { counter_sheet: 'counter-sheet-link', gather: 'gather-list', copilot: 'case-copilot', voice: 'voice-input' };

// Gives back the features as they are once the files are in. A name that is not in TAG (the what-if panel is not on the page yet) is left alone.
export async function loadExtras(features) {
  const now = { ...features };
  await Promise.all(Object.entries(TAG).filter(([name]) => features[name]).map(async ([name, tag]) => {
    const folder = `/static/extras/${name}/${tag}`;
    try {
      document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${folder}.css` }));
      await import(`${folder}.js`);
    } catch {
      now[name] = false;
    }
  }));
  return now;
}
