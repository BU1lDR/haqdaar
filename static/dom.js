// h(tag, attrs, ...children): an element built from attributes and text, never from an HTML string, so nothing a person
// types or a document says can become markup. A function under a name that starts with "on" is a listener;
// false, null and undefined leave the attribute out. Children may be nested arrays; false and null are skipped.
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === false || value == null) continue;
    if (name.startsWith('on') && typeof value === 'function') el.addEventListener(name.slice(2), value);
    else el.setAttribute(name, value === true ? '' : value);
  }
  return fill(el, ...children);
}

// fill(el, ...children): what an element already on the page holds is replaced by the children, as h() takes them. Never call replaceChildren with a part
// that may be false or a list: it writes them out as words ("false", "[object HTMLElement]"). The element is given back.
export function fill(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
