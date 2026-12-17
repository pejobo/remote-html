const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

class Node {
   constructor(tag, text = '') {
      this.tag = tag;
      this.text = text;
      this.children = [];
      this.style = {};
   }
   append(child) {
      child.parent = this;
      this.children.push(child);
   }
   remove() {
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
   }
   replaceChildren(child) {
      this.children = child.children;
   }
   get textContent() {
      return this.text + this.children.map(child => child.textContent).join('');
   }
}

const document = {
   createDocumentFragment: () => new Node('fragment'),
   createTextNode: text => new Node('text', text),
   createElement: tag => new Node(tag)
};
const CSS = { supports: (property, value) => property === 'color' && value === 'red' };
const source = fs.readFileSync(path.join(__dirname, '..', 'kodi-format.js'), 'utf8');
const renderKodiPlot = vm.runInNewContext(`${source}\nrenderKodiPlot`, { document, CSS });

test('renders nested styles, line breaks, tabs and both named and ARGB colors', () => {
   const container = new Node('container');

   renderKodiPlot(container, '[B]bold [I]italic[/I][/B][CR][COLOR red]red[/COLOR][COLOR 80ff0000]alpha[/COLOR][TABS]2[/TABS]end');

   const bold = container.children.find(child => child.style.fontWeight === 'bold');
   assert.equal(bold.textContent, 'bold italic');
   assert.equal(bold.children.find(child => child.style.fontStyle === 'italic').textContent, 'italic');
   assert.equal(container.children.find(child => child.tag === 'br').tag, 'br');
   assert.equal(container.children.find(child => child.style.color === 'red').textContent, 'red');
   assert.equal(container.children.find(child => child.style.color === '#ff000080').textContent, 'alpha');
   assert.equal(container.textContent, 'bold italicredalpha\t\tend');
});

test('renders light and case formatting', () => {
   const container = new Node('container');

   renderKodiPlot(container, '[LIGHT]light[/LIGHT][UPPERCASE]upper[/UPPERCASE][LOWERCASE]LOWER[/LOWERCASE][CAPITALIZE]words[/CAPITALIZE]');

   const styled = container.children.filter(child => child.tag === 'span');
   assert.deepEqual(styled.map(child => Object.values(child.style)[0]), ['300', 'uppercase', 'lowercase', 'capitalize']);
});

test('keeps repeated nested styles active until the outer tag closes', () => {
   const container = new Node('container');

   renderKodiPlot(container, '[B]outer [B]inner[/B] still outer[/B]');

   const outer = container.children.find(child => child.style.fontWeight === 'bold');
   assert.equal(outer.textContent, 'outer inner still outer');
   assert.equal(outer.children.find(child => child.style.fontWeight === 'bold').textContent, 'inner');
});

test('preserves unknown, invalid and unmatched markup and treats HTML as text', () => {
   const container = new Node('container');
   const input = '<img src=x onerror=alert(1)> [UNKNOWN]x[/UNKNOWN] [COLOR evil]x[/COLOR] [B]unfinished [TABS]1001[/TABS]';

   renderKodiPlot(container, input);

   assert.equal(container.textContent, input);
   assert.equal(container.children.some(child => child.tag === 'img'), false);
});

test('preserves mismatched closing tags and replaces the previous plot', () => {
   const container = new Node('container');
   renderKodiPlot(container, 'old');

   renderKodiPlot(container, '[B]bold[/I][/B]');

   assert.equal(container.textContent, 'bold[/I]');
});
