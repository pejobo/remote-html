const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function createProgramGrid() {
   function element(tagName) {
      return {
         tagName, children: [], style: {}, dataset: {}, listeners: {},
         scrollLeft: 0, scrollTop: 0, clientWidth: 600,
         append(...children) { this.children.push(...children); },
         replaceChildren() { this.children = []; },
         setAttribute(name, value) { this[name] = value; },
         addEventListener(type, listener) { this.listeners[type] = listener; }
      };
   }
   const grid = element('div');
   const status = { textContent: '' };
   const channel = {
      name: 'Test TV', icon: 'test.png',
      epg: [{
         title: 'Test program',
         start: new Date(Date.now() - 600000),
         stop: new Date(Date.now() + 3600000)
      }]
   };
   const calls = [];
   const window = {
      tv: {
         connected: true,
         async switchChannel(id) { calls.push(id); }
      }
   };
   const context = vm.createContext({
      config: { channels: { Test: channel } },
      document: {
         getElementById(id) {
            if (id === 'program-grid') return grid;
            if (id === 'program-status') return status;
            return { open: false };
         },
         createElement: element,
         createDocumentFragment: () => element('fragment')
      },
      window, clearTimeout() {}, formatTime: () => '12:00'
   });
   const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
   const start = source.indexOf('let programHighlightTimer;');
   const end = source.indexOf('const programGrid =', start);
   assert.ok(start !== -1 && end > start);
   vm.runInContext(source.slice(start, end), context);
   context.renderProgram();
   const icon = grid.children[0].children[1].children[0];
   return { channel, calls, window, status, icon };
}

test('grid channel icon switches using the TV channel mapping available at click time', async () => {
   const { channel, calls, icon, status } = createProgramGrid();
   channel.channelId = 'tv-channel-42';
   status.textContent = 'Previous error';

   await icon.listeners.click();

   assert.deepEqual(calls, ['tv-channel-42']);
   assert.equal(status.textContent, '');
   assert.equal(icon.tagName, 'button');
   assert.equal(icon['aria-label'], 'Test TV einschalten');
});

test('grid channel icon reports a disconnected TV without sending a command', async () => {
   const { channel, calls, icon, status, window } = createProgramGrid();
   channel.channelId = 'tv-channel-42';
   window.tv = undefined;

   await icon.listeners.click();

   assert.equal(calls.length, 0);
   assert.equal(status.textContent, 'Keine Verbindung zum Fernseher.');
});

test('grid channel icon reports a missing TV channel mapping without sending a command', async () => {
   const { calls, icon, status } = createProgramGrid();

   await icon.listeners.click();

   assert.equal(calls.length, 0);
   assert.equal(status.textContent, 'Sender ist auf dem Fernseher nicht verfügbar.');
});

test('grid channel icon reports a failed TV channel switch', async () => {
   const { channel, icon, status, window } = createProgramGrid();
   channel.channelId = 'tv-channel-42';
   window.tv.switchChannel = async () => { throw new Error('TV request failed'); };

   await icon.listeners.click();

   assert.equal(status.textContent, 'Sender konnte nicht gewechselt werden.');
});
