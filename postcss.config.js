// v2.1: hover styles only for a real mouse. On a touch screen the browser keeps
// :hover on whatever was tapped last, so a button stayed tinted until the next
// tap. This wraps every :hover rule at build time, new ones included. Both
// halves are needed: some Samsung phones claim to hover.
const MOUSE = '(hover: hover) and (pointer: fine)';
const HOVER = /(?<!\\):hover/;
const hoverNeedsMouse = {
  postcssPlugin: 'hover-needs-mouse',
  OnceExit(root, { AtRule }) {
    root.walkAtRules('media', (m) => {
      m.params = m.params.replace(/\(hover:\s*hover\)(?!\s*and\s*\(pointer)/, MOUSE);
    });
    const rules = [];
    root.walkRules(HOVER, (rule) => { rules.push(rule); });
    for (const rule of rules) {
      let up = rule.parent;
      while (up && !(up.type === 'atrule' && up.name === 'media' && /\(hover:/.test(up.params))) up = up.parent;
      if (up) continue;
      const hover = rule.selectors.filter((s) => HOVER.test(s));
      const rest = rule.selectors.filter((s) => !HOVER.test(s));
      if (rest.length) rule.cloneBefore({ selectors: rest });
      const guard = new AtRule({ name: 'media', params: MOUSE, source: rule.source });
      rule.replaceWith(guard);
      guard.append(rule.clone({ selectors: hover }));
    }
  },
};

export default { plugins: [hoverNeedsMouse] };
