function renderKodiPlot(container, text) {
   const colorTags = [];
   text = text.replace(/\[(?:color(?:=[^\[\]]*| [^\[\]]*)?|\/color)\]/gi, token => {
      if (/^\[\/color\]$/i.test(token)) {
         return colorTags.pop() === 'strip' ? '' : token;
      }
      const strip = /^\[color(?:=|\])/i.test(token);
      colorTags.push(strip ? 'strip' : 'kodi');
      return strip ? '' : token;
   });
   const styles = {
      B: ['fontWeight', 'bold'],
      I: ['fontStyle', 'italic'],
      LIGHT: ['fontWeight', '300'],
      UPPERCASE: ['textTransform', 'uppercase'],
      LOWERCASE: ['textTransform', 'lowercase'],
      CAPITALIZE: ['textTransform', 'capitalize']
   };
   const root = document.createDocumentFragment();
   const stack = [{ tag: null, element: root }];
   const tags = /\[TABS\]\d+\[\/TABS\]|\[[^\[\]]*\]/g;
   let previous = 0;
   let match;

   while ((match = tags.exec(text)) !== null) {
      const current = stack[stack.length - 1].element;
      current.append(document.createTextNode(text.slice(previous, match.index)));
      const token = match[0];
      const name = token.slice(1, -1);
      const tabs = /^\[TABS\](\d+)\[\/TABS\]$/.exec(token);
      const color = /^COLOR ([a-z]+|[0-9a-f]{8})$/i.exec(name);
      let colorValue;
      if (color) {
         const value = color[1];
         if (/^[0-9a-f]{8}$/i.test(value)) {
            colorValue = `#${value.slice(2)}${value.slice(0, 2)}`;
         } else if (CSS.supports('color', value)) {
            colorValue = value;
         }
      }

      if (name === 'CR') {
         current.append(document.createElement('br'));
      } else if (tabs && Number(tabs[1]) <= 1000) {
         current.append(document.createTextNode('\t'.repeat(Number(tabs[1]))));
      } else if (Object.prototype.hasOwnProperty.call(styles, name) || colorValue) {
         const element = document.createElement('span');
         const opening = document.createTextNode(token);
         element.append(opening);
         current.append(element);
         stack.push({ tag: colorValue ? 'COLOR' : name, element, opening, colorValue });
      } else if (name.startsWith('/') && stack.length > 1 && stack[stack.length - 1].tag === name.slice(1)) {
         const entry = stack.pop();
         entry.opening.remove();
         if (entry.tag === 'COLOR') {
            entry.element.style.color = entry.colorValue;
         } else {
            const [property, value] = styles[entry.tag];
            entry.element.style[property] = value;
         }
      } else {
         current.append(document.createTextNode(token));
      }
      previous = tags.lastIndex;
   }
   stack[stack.length - 1].element.append(document.createTextNode(text.slice(previous)));
   container.replaceChildren(root);
}
