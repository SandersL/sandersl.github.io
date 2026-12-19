'use strict';

(() => {
  const markdown = window.markdownit({ html: false, breaks: true }).disable('image');
  const render = (tokens, index, options, _env, self) => self.renderToken(tokens, index, options);
  markdown.validateLink = url => /^https?:\/\//i.test(url);
  markdown.renderer.rules.link_open = (tokens, index, ...args) => {
    tokens[index].attrSet('target', '_blank');
    tokens[index].attrSet('rel', 'noopener noreferrer');
    return render(tokens, index, ...args);
  };
  markdown.renderer.rules.table_open = (...args) => `<div class="markdown-table">${render(...args)}`;
  markdown.renderer.rules.table_close = (...args) => `${render(...args)}</div>`;
  for (const name of ['th_open', 'td_open']) {
    markdown.renderer.rules[name] = (tokens, index, ...args) => {
      const cell = tokens[index];
      const styleIndex = cell.attrIndex('style');
      if (styleIndex !== -1) {
        const align = cell.attrs.splice(styleIndex, 1)[0][1].match(/^text-align:(left|center|right)$/)?.[1];
        if (align) cell.attrJoin('class', `align-${align}`);
      }
      return render(tokens, index, ...args);
    };
  }
  window.renderTaskMarkdown = text => markdown.render(text);
})();
