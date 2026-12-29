'use strict';

(() => {
  const markdown = window.markdownit({ html: false, breaks: true });
  const web = /^https?:\/\//i;
  const privateImage = /^task-image:[\w-]+\/[a-f0-9-]{36}$/;
  const inlineImage = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;
  const escape = markdown.utils.escapeHtml;
  const render = (tokens, index, options, _env, self) => self.renderToken(tokens, index, options);
  markdown.validateLink = url => web.test(url) || privateImage.test(url) || inlineImage.test(url);
  markdown.renderer.rules.image = (tokens, index, options, env, self) => {
    const token = tokens[index];
    const src = token.attrGet('src');
    const alt = escape(self.renderInlineAsText(token.children, options, env) || 'Generated image');
    // Never contact a third party when a task or document is opened.
    if (web.test(src)) return `<a href="${escape(src)}" target="_blank" rel="noopener noreferrer">${alt}</a>`;
    if (!env.images || !(privateImage.test(src) || inlineImage.test(src))) return alt;
    return `<span class="result-image" data-image="${escape(src)}">${alt}</span>`;
  };
  markdown.renderer.rules.link_open = (tokens, index, ...args) => {
    if (!web.test(tokens[index].attrGet('href'))) return '<a>';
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
  window.renderTaskMarkdown = (text, options = {}) => markdown.render(text, options);
})();
