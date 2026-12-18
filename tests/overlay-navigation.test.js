const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function createNavigation() {
   const pending = [];
   const windowListeners = {};
   const classes = new Set();
   function dialog(id) {
      const listeners = {};
      return {
         id, open: false, dataset: {},
         addEventListener(type, listener) { (listeners[type] ??= []).push(listener); },
         showModal() { this.open = true; },
         close() {
            if (!this.open) return;
            this.open = false;
            pending.push(() => listeners.close?.forEach(listener => listener()));
         },
         click() { listeners.click.forEach(listener => listener()); }
      };
   }
   const program = dialog('tv-program');
   const kodi = dialog('kodi-functions-dialog');
   const detail = dialog('epgdetail');
   const pages = [program, kodi];
   const elements = new Map([
      ...[program, kodi, detail].map(element => [element.id, element]),
      ['open-program', dialog('open-program')],
      ['kodi-functions', dialog('kodi-functions')]
   ]);
   const stack = [null];
   const history = {
      get state() { return stack[stack.length - 1]; },
      pushState(state) { stack.push(state); },
      back() {
         pending.push(() => {
            if (stack.length === 1) return;
            stack.pop();
            windowListeners.popstate.forEach(listener => listener());
         });
      }
   };
   const document = {
      body: { style: {} },
      documentElement: { classList: {
         add(name) { classes.add(name); },
         remove(name) { classes.delete(name); }
      } },
      getElementById(id) {
         if (!elements.has(id)) elements.set(id, { dataset: {} });
         return elements.get(id);
      },
      querySelectorAll(selector) {
         if (selector === '.page-overlay') return pages;
         if (selector === '.page-overlay[open]') return pages.filter(page => page.open);
         return [];
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0]; }
   };
   const context = vm.createContext({
      document, history,
      window: {
         addEventListener(type, listener) {
            (windowListeners[type] ??= []).push(listener);
         }
      },
      programGrid: { dataset: {} }, programHighlightTimer: null,
      clearTimeout() {}, renderProgram() {}, updateKodiSeekDefault() {},
      updateKodiSeekButton() {}, updateKodiState() {}, showBroadcast() {},
      tvheadend: null
   });
   const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
   function load(start, end) {
      const from = source.indexOf(start);
      const to = source.indexOf(end, from);
      assert.ok(from !== -1 && to > from);
      vm.runInContext(source.slice(from, to), context);
   }
   load('function showPageOverlay(', "document.querySelectorAll('[data-tv-button]')");
   load('function openBroadcast(', 'function sanitize(');
   load("var epgDialog = document.getElementById('epgdetail')",
      "document.getElementById('nextEpg').addEventListener");
   return {
      program, kodi, detail, history, document, classes,
      open(id) { document.getElementById(id).click(); },
      openDetail() { context.openBroadcast({}, 'Test'); },
      flush() {
         while (pending.length) pending.shift()();
      }
   };
}

for (const [button, name] of [['open-program', 'program'], ['kodi-functions', 'kodi']]) {
   test(`Back closes the ${name} overlay and unlocks page scrolling`, () => {
      const navigation = createNavigation();
      navigation.open(button);
      assert.equal(navigation[name].open, true);
      assert.equal(navigation.classes.has('page-overlay-open'), true);

      navigation.history.back();
      navigation.flush();

      assert.equal(navigation[name].open, false);
      assert.equal(navigation.classes.has('page-overlay-open'), false);
      assert.equal(navigation.history.state, null);
   });

   test(`closing the ${name} overlay consumes its history entry only once`, () => {
      const navigation = createNavigation();
      navigation.open(button);
      navigation[name].close();
      navigation.flush();
      navigation.open(button);
      navigation.history.back();
      navigation.flush();

      assert.equal(navigation[name].open, false);
      assert.equal(navigation.history.state, null);
   });
}

test('Back dismisses program details before the underlying grid', () => {
   const navigation = createNavigation();
   navigation.open('open-program');
   navigation.openDetail();

   navigation.history.back();
   navigation.flush();

   assert.equal(navigation.detail.open, false);
   assert.equal(navigation.program.open, true);
   assert.equal(navigation.classes.has('page-overlay-open'), true);

   navigation.history.back();
   navigation.flush();

   assert.equal(navigation.program.open, false);
   assert.equal(navigation.classes.has('page-overlay-open'), false);
   assert.equal(navigation.history.state, null);
});

test('closing program details leaves the grid history entry intact', () => {
   const navigation = createNavigation();
   navigation.open('open-program');
   navigation.openDetail();
   navigation.detail.close();
   navigation.flush();

   assert.equal(navigation.program.open, true);
   assert.equal(navigation.history.state.overlay, 'tv-program');
   navigation.history.back();
   navigation.flush();
   assert.equal(navigation.program.open, false);
});
