// What is checked: every part is a window of its own.
const M = 'b042-4A1C22E0';
const VIPER = { mouse: 'demo-viper' };
/** In the page: how the agent has a mouse set now, and what it was asked for last. */
const helpers = () => {
  window.setup = (id = get().mouse) => agent.state.config.devices[id];
  window.asked = (cmd) => agent.asked.filter((r) => r.cmd === cmd).pop();
  window.row = (id) => document.querySelector(`.layer:not(.old) [data-id="${id}"]`);
  window.clicks = (a) => (a.type === 'mouse' ? a.button : a.id.replace('-click', '')) === 'right';
  window.text = (css) => document.querySelector(css)?.textContent ?? '';
  window.versions = () => [...document.querySelectorAll('.points h2')].map((h) => /[\d.]+/.exec(h.textContent)[0]);
};
const with_ = (f) => async (t) => (await t.run(helpers), f(t));

export const parts = {
  start: { how: { keep: null }, run: with_(async (t) => {
    await t.is('says hello, and then who it is', () => stage.word === 'Desk mouse');
    await t.is('all buttons are there', () => get().at === 'home' && get().met && !document.querySelector('.wait') && column.ids().join() === 'left,right,wheel,mode,gesture,forward,back,pad,thumb');
    await t.is('and the words below', () => [...document.querySelectorAll('.tab')].map((x) => x.textContent).join() === 'Buttons,Pointer,Scrolling,Computers,Haptics,About' && !first.meets);
    await t.is('and it is told what to do', () => /Press a button/.test(text('.hint.on')));
    await t.page.reload();
    await t.page.waitForFunction(() => window.ready);
    await t.is('the next time they know each other', () => get().at === 'home' && column.exists && !first.makes);
  }) },

  /** The first time, what works behind the window is only starting itself. */
  late: { how: { keep: null, url: 'late' }, run: with_(async (t) => {
    await t.is('it says hello before anybody has answered', () => get().at === 'learn' && stage.word === 'Hello' && !get().version);
    await t.run(() => agent.comes());
    await t.is('and then who it is', () => get().at === 'home' && stage.word === 'Desk mouse' && column.ids().length === 9);
  }) },

  /** While the list comes out of the mouse much is told that has nothing to do with it. */
  rain: { how: { keep: null }, run: with_(async (t) => {
    await t.go(2000);
    await t.is('the first lines fall', () => get().at === 'home' && first.makes && !!document.querySelector('.row.come') && !!document.querySelector('.row.wait'));
    await t.run(() => { set({ lights: get().lights + 1 }), (agent.state.devices[0].battery = { percent: 61, charging: false }), agent.push(); });
    await t.is('and nothing that is told ends that', () => agent.state.devices[0].battery.percent === 61 && first.makes && !!document.querySelector('.row.wait'));
    await t.go(700);
    await t.is('until all are there', () => !first.makes && !document.querySelector('.wait') && column.ids().length === 9);
    await t.is('and the words below', () => document.querySelectorAll('.tab').length === 6);
  }) },

  asked: { how: { keep: null, url: 'news=1.1.0&show=news' }, run: with_(async (t) => {
    await t.is('they meet first', () => get().at === 'learn');
    await t.go(4000);
    await t.is('and then comes what was asked for', () => get().at === 'news' && !first.meets);
    await t.page.reload();
    await t.page.waitForFunction(() => window.ready);
    await t.is('and the next time at once', () => get().at === 'news');
  }) },

  /** Nothing waits for the light, which the system may need seconds for the first time. Here it takes one and a half, and nothing is painted. */
  dark: { how: { real: true, before: () => {
    const [P, late] = [WebGL2RenderingContext.prototype, performance.now() + 1500];
    const ask = P.getProgramParameter;
    P.getProgramParameter = function (id, what) { return what === 0x91b1 && performance.now() < late ? false : ask.call(this, id, what); };
    for (const draw of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) P[draw] = () => {};
  } }, async run(t) {
    const here = await t.run(() => ({ blind: glass.blind, asleep: glass.asleep, dark: document.documentElement.classList.contains('dark'), rows: document.querySelectorAll('.col.there .row').length, word: document.querySelector('.word').textContent }));
    // A computer that has nothing to draw with never waits.
    if (here.blind) return;
    if (!here.asleep || !here.dark || here.rows < 9 || here.word !== 'Desk mouse') throw new Error(`It waited: ${JSON.stringify(here)}`);
    await t.page.click('.row[data-id=back]');
    await t.page.waitForFunction(() => get().open === 'back');
    await t.page.waitForFunction(() => !glass.asleep && !document.documentElement.classList.contains('dark'), null, { timeout: 30000 });
  } },

  buttons: { run: with_(async (t) => {
    await t.is('what each of them does', () => /Mission Control/.test(row('gesture').textContent) && /Copy and 3 more/.test(row('pad').textContent) && /⇧⌘D/.test(row('wheel').textContent) && /Scroll sideways/.test(row('thumb').textContent));
    await t.at('.row[data-id=back]');
    await t.is('over a line', () => stage.word === 'Back');
    await t.to(330, 300), await t.press('back');
    await t.is('the real button opens it', () => get().at === 'part' && get().open === 'back' && document.querySelector('.act.now').dataset.id === 'back');
    await t.tap('.act[data-id=copy]');
    await t.is('copy', () => stage.word === 'Copy' && setup().bindings.buttons.back.id === 'copy' && document.querySelector('.act.now').dataset.id === 'copy');
    await t.key('Meta+z');
    await t.is('taken back', () => setup().bindings.buttons.back?.id !== 'copy' && document.querySelector('.act.now').dataset.id === 'back');
    await t.key('Meta+Shift+z');
    await t.is('and not', () => setup().bindings.buttons.back.id === 'copy');
    await t.type('volu');
    await t.is('looked for', () => document.querySelectorAll('.layer:not(.old) .act').length < 6 && !!row('volume-up'));
    await t.key('Enter');
    await t.is('found', () => setup().bindings.buttons.back.id === 'volume-up');
    await t.key('ControlOrMeta+a'), await t.key('Backspace'), await t.tap('.act[data-id=text]'), await t.type('Best, B'), await t.key('Enter');
    await t.is('types a text', () => setup().bindings.buttons.back.type === 'text' && setup().bindings.buttons.back.text === 'Best, B' && /Best, B/.test(stage.word));
    await t.tap('.act[data-id=keys]'), await t.key('Meta+Shift+K');
    await t.is('presses keys', () => { const b = setup().bindings.buttons.back; return b.type === 'keys' && b.display === '⇧⌘K' && b.keyCode === 40 && stage.word === '⇧⌘K'; });
    await t.tap('.act[data-id=command]'), await t.type('say hi'), await t.key('Enter');
    await t.is('runs a command', () => setup().bindings.buttons.back.command === 'say hi');
    await t.tap('.act[data-id=shortcut]');
    await t.is('knows the shortcuts', () => /Start focus/.test(text('.menu')));
    await t.tap('.menu button:nth-of-type(1)');
    await t.is('runs one', () => setup().bindings.buttons.back.name === 'Start focus');
    await t.tap('.act[data-id=open]');
    await t.is('knows the apps', () => document.querySelectorAll('.menu button').length > 10);
    await t.type('fig'), await t.key('Enter');
    await t.is('opens one', () => setup().bindings.buttons.back.type === 'open' && setup().bindings.buttons.back.target === 'com.figma.Desktop' && /Figma/.test(stage.word));
    await t.key('Escape');
    await t.is('back at all of them', () => get().at === 'home' && /Figma/.test(row('back').textContent));
  }) },

  moves: { how: { keep: VIPER, url: 'mice=demo-viper' }, run: with_(async (t) => {
    await t.tap('.row[data-id=right]');
    await t.is('a click and four ways', () => document.querySelector('.act.now').dataset.id === 'right-click');
    await t.tap('.seg button:nth-of-type(2)');
    await t.is('the four', () => /New tab/.test(row('up').textContent) && /Close tab/.test(row('down').textContent) && /Previous tab/.test(row('left').textContent) && /Next tab/.test(row('right').textContent));
    await t.tap('.row[data-id=left]'), await t.tap('.act[data-id=undo]');
    await t.is('one of them', () => setup().bindings.buttons.right.left.id === 'undo' && clicks(setup().bindings.buttons.right.click) && stage.word === 'Undo');
    await t.key('Escape'), await t.tap('.chip[data-id=music]');
    await t.is('all of them', () => { const b = setup().bindings.buttons.right; return b.up.id === 'volume-up' && b.right.id === 'next-track' && clicks(b.click); });
    await t.tap('.chip[data-id=page]');
    await t.is('the page goes along', () => setup().bindings.buttons.right.mode === 'pan' && !!row('drag') && !row('left'));
    await t.tap('.chip[data-id=none]');
    await t.is('nothing', () => setup().bindings.buttons.right?.type !== 'gestures');
    await t.key('Escape'), await t.to(330, 300);
    await t.down('forward'), await t.to(230, 300), await t.go(60), await t.up('forward'), await t.go(500);
    await t.is('held and pushed', () => get().at === 'part' && get().open === 'forward' && get().way === 'moves');
  }) },

  several: { run: with_(async (t) => {
    await t.tap('.row[data-id=back]'), await t.tap('.act[data-id=several]');
    await t.is('nothing yet', () => get().many && /What comes first/.test(text('.bead.next')));
    await t.tap('.act[data-id=copy]'), await t.tap('.act[data-id=wait]'), await t.tap('.act[data-id=paste]');
    await t.is('three of them', () => { const b = setup().bindings.buttons.back; return b.type === 'macro' && b.steps.length === 3 && b.steps[0].id === 'copy' && b.steps[1].step === 'delay' && b.steps[2].id === 'paste'; });
    await t.key('Escape'), await t.key('Escape');
    await t.is('all in one line', () => get().at === 'home' && /Copy, Paste|Copy and/.test(row('back').textContent));
  }) },

  apps: { how: { keep: VIPER, url: 'mice=demo-viper' }, run: with_(async (t) => {
    await t.tap('.app.plus');
    await t.is('the apps of this computer', () => document.querySelectorAll('.menu button').length === 10);
    await t.type('fig'), await t.key('Enter');
    await t.is('one has a setup of its own', () => setup().profiles.length === 1 && setup().profiles[0].apps[0] === 'com.figma.Desktop' && stage.word === 'Figma' && /as everywhere/.test(text('.hint.on')));
    await t.tap('.hint button');
    await t.is('set up in one go', () => { const b = setup().profiles[0].bindings.buttons; return b.back.id === 'undo' && b.forward.id === 'redo' && /buttons do something else in Figma/.test(text('.hint.on')) && !!row('back').querySelector('.only'); });
    await t.is('and everywhere else it stays', () => !setup().bindings.buttons.back);
    await t.tap('.row[data-id=back]'), await t.tap('.act[data-id=copy]');
    await t.is('only there', () => setup().profiles[0].bindings.buttons.back.id === 'copy' && !setup().bindings.buttons.back && !!row('same'));
    await t.tap('.same');
    await t.is('the same again', () => !setup().profiles[0].bindings.buttons.back);
    await t.key('Escape'), await t.tap('.more'), await t.tap('.menu button:nth-of-type(1)');
    await t.is('turned off', () => setup().profiles[0].enabled === false && /Turned off/.test(text('.hint.on')));
    await t.tap('.hint button');
    await t.is('and on', () => setup().profiles[0].enabled !== false);
    await t.tap('.more'), await t.tap('.menu button:last-of-type');
    await t.is('removed', () => !setup().profiles.length && get().app === 'all');
  }) },

  mice: { how: { keep: VIPER }, run: with_(async (t) => {
    await t.tap('.now');
    await t.is('all of them', () => picker.open && document.querySelectorAll('.one').length === 7);
    await t.at('.one[data-id=demo-dozen]');
    await t.is('its glass', () => glass.coming.shape.key.includes('dozen') && get().mouse === 'demo-viper');
    await t.tap('.one[data-id=demo-dozen]');
    await t.is('its buttons', () => get().mouse === 'demo-dozen' && !picker.open && stage.word === 'Naga V2 Pro' && column.ids().length === 15 && !document.querySelector('.wait'));
    await t.is('what they do', () => /Copy/.test(row('k3').textContent) && /Undo/.test(row('k5').textContent));
    await t.tap('.now'), await t.key('Escape');
    await t.is('nothing chosen', () => !picker.open && get().mouse === 'demo-dozen' && column.exists);
    await t.run(() => { agent.state.devices.find((d) => d.id === get().mouse).online = false; agent.push(); });
    await t.is('it is gone', () => /is not here now/.test(text('.hint.on')) && /Not connected/.test(text('.now')) && !document.querySelector('.row.wait'));
    await t.run(() => { const d = structuredClone(agent.state.devices.find((x) => x.id === 'demo-viper')); agent.state.devices.push({ ...d, id: 'new', name: 'Pulsar X2' }); agent.state.config.devices.new = { settings: {}, bindings: { buttons: {} }, profiles: [] }; agent.push(); });
    await t.is('another one comes by itself', () => get().mouse === 'new' && stage.word === 'Pulsar X2');
    await t.run(() => agent.tell({ event: 'button', device: 'demo-viper', control: 'back', pressed: true }));
    await t.is('one is taken in the hand', () => get().mouse === 'demo-viper');
    await t.run(() => { agent.state.devices.find((d) => d.id === 'demo-viper').controls.push({ key: 'button-6', name: 'Button 6', gestures: true }); agent.push(); });
    await t.is('and shows one button more', () => !!row('k1') || column.ids().length === 6);
  }) },

  pages: { run: with_(async (t) => {
    await t.tap('.tab[data-id=pointer]');
    await t.is('the pointer', () => get().at === 'pointer' && stage.word === '1,000');
    await t.at('[data-id=speed]'), await t.key('Tab');
    await t.run(() => row('speed').focus()), await t.key('ArrowRight');
    await t.is('faster', () => setup().settings.dpi > 1000 && agent.state.devices[0].state.dpi === setup().settings.dpi);
    await t.tap('.chip.plus');
    await t.is('one speed more', () => setup().settings.dpiPresets.length === 4);
    await t.tap(".chip[data-id='1600']");
    await t.is('that speed', () => setup().settings.dpi === 1600 && stage.word === '1,600');
    await t.tap('.tab[data-id=scrolling]'), await t.tap('[data-id=smooth]');
    await t.is('in steps', () => setup().settings.smoothScroll === false && stage.word === 'In steps');
    await t.tap('[data-id=way] button:nth-of-type(2)');
    await t.is('the classic way', () => setup().settings.scrollDirection === 'standard' || setup().settings.scrollDirection === 'traditional');
    await t.tap('.tab[data-id=haptics]'), await t.tap('.chip[data-id]');
    await t.is('it taps', () => asked('play-haptic')?.device === get().mouse);
    await t.tap('[data-id=haptics]');
    await t.is('quiet', () => setup().settings.haptics === false && stage.word === 'Quiet');
    await t.tap('.tab[data-id=computers]');
    await t.is('its computers', () => document.querySelectorAll('.host').length === 3);
    await t.tap('[data-id=host-1] .pen'), await t.key('ControlOrMeta+a'), await t.type('Studio 2'), await t.key('Enter');
    await t.is('called something else', () => asked('set-host-name')?.name === 'Studio 2' && /Studio 2/.test(row('host-1').textContent));
    await t.tap('[data-id=host-1] .whole'), await t.tap('.ask .strong');
    await t.is('it goes there', () => asked('switch-host')?.host === 1 && /with Studio 2|brings it back/.test(text('.hint.on')));
  }) },

  about: { how: { keep: VIPER }, run: with_(async (t) => {
    await t.at('.naming button');
    await t.is('its name can be written', () => /another name/.test(text('.hint.on')));
    await t.tap('.naming button'), await t.key('ControlOrMeta+a'), await t.type('Fury 1');
    await t.is('in light', () => stage.word === 'Fury 1' && text('.now b') === 'Fury 1');
    await t.key('Enter');
    await t.is('and is kept', () => setup().title === 'Fury 1');
    await t.tap('.tab[data-id=about]');
    await t.is('what there is to know', () => /Razer/.test(row('maker').textContent) && /64%/.test(row('battery').textContent) && stage.word === '64%');
    await t.tap('.chip.look[data-id=upright]');
    await t.is('looks like another one', () => setup().look === 'upright' && glass.coming.shape.key.includes('upright'));
    await t.tap('[data-id=renew]'), await t.tap('.ask .strong');
    await t.is('as in the beginning', () => asked('reset-device') && !setup().look && !setup().title);
  }) },

  settings: { how: { url: 'ready' }, run: with_(async (t) => {
    await t.is('the next one is ready', () => /Mouse Master 9.0 is here/.test(text('.hint.on')) && !!document.querySelector('.tune.shines'));
    await t.tap('.tune');
    await t.is('all of them', () => get().at === 'settings' && stage.word === 'Mouse Master' && !!row('update'));
    await t.tap('[data-id=on]');
    await t.is('off', () => agent.state.config.general.paused && stage.word === 'Off');
    await t.tap('[data-id=on]'), await t.tap('[data-id=start]');
    await t.is('on, but not at login', () => !agent.state.config.general.paused && asked('set-start').flag === false);
    for (const [id, key] of [['menu', 'showMenuBarIcon'], ['level', 'showBatteryInMenuBar'], ['newer', 'checkForUpdates'], ['screen', 'osd'], ['low', 'notifications'], ['each', 'appProfiles']]) {
      const was = await t.run((k) => agent.state.config.general[k], key);
      await t.tap(`[data-id=${id}]`);
      await t.is(id, ([k, w]) => JSON.stringify(agent.state.config.general[k]) !== JSON.stringify(w), [key, was]);
    }
    await t.tap('[data-id=check]');
    await t.is('it looks for one', () => /newest/.test(row('check').textContent));
    await t.tap('[data-id=maker]');
    await t.is('who has made it', () => asked('open-url').name === 'https://bgnresearch.com');
    await t.tap('[data-id=update] .small');
    await t.is('and takes over', () => !!asked('install-update'));
    await t.key('Escape');
    await t.is('back', () => get().at === 'home');
  }) },

  news: { how: { url: 'news=1.1.0' }, run: with_(async (t) => {
    await t.is('there is something new', () => /This is Mouse Master/.test(text('.hint.on')));
    await t.tap('.hint button');
    await t.is('what is new', () => get().at === 'news' && document.querySelectorAll('.points span').length > 5);
    await t.is('since the last one', () => versions().length > 0 && versions().every((v) => parseInt(v) > 1));
    await t.tap('[data-id=older]');
    await t.is('and before', () => versions().includes('1.1.0'));
    await t.key('Escape');
    await t.is('has been read', () => get().at === 'settings' && agent.state.news === null && !document.querySelector('.tune.shines'));
  }) },

  /** Only the other system has got something in this version. */
  same: { how: { url: 'news=999' }, run: with_(async (t) => {
    await t.is('nothing is new here, so nobody says so', () => get().version && !get().news && !/This is Mouse Master/.test(text('.hint')) && !document.querySelector('.tune.shines'));
    await t.is('and the agent knows', () => !!asked('seen-news') && agent.state.news === null);
  }) },

  locked: { how: { keep: null, url: 'locked' }, run: with_(async (t) => {
    await t.is('it has to be allowed', () => get().at === 'home' && !first.makes && !!row('hears') && !!row('presses') && column.ids().length === 9);
    await t.tap('[data-id=hears] .small');
    await t.is('the first', () => asked('allow').name === 'hear' && !row('hears') && !!row('presses'));
    await t.tap('[data-id=presses] .small');
    await t.is('both', () => !row('presses') && !row('locked') && column.ids().length === 9 && !document.querySelector('.old'));
  }) },

  nobody: { how: { url: 'mice=none' }, run: with_(async (t) => {
    await t.is('nobody is home', () => /Nobody is home/.test(text('.layer')) && stage.word === 'No mouse here' && !!document.querySelector('.now:disabled'));
    await t.run(() => { agent.state.devices.push({ id: 'one', name: 'Some Mouse', plain: true, online: true, kind: 'mouse', connection: { transport: 'usb' }, battery: null, controls: ['right', 'middle', 'back', 'forward'].map((key) => ({ key, name: key, gestures: true })), state: { hosts: [] }, capabilities: { pointerSpeed: true, scrollSpeed: true } }); agent.push(); });
    await t.is('somebody comes', () => stage.word === 'Some Mouse' && column.ids().length === 5 && !/Nobody/.test(text('.layer:not(.old)')) && document.querySelectorAll('.tab').length === 4);
    await t.run(() => { agent.state.devices.length = 0; agent.push(); });
    await t.is('and goes', () => /Nobody is home/.test(text('.layer:not(.old)')));
  }) },

  agent: { run: with_(async (t) => {
    const told = (control, pressed) => t.run(([c, p]) => agent.tell({ event: 'button', device: get().mouse, control: c, pressed: p }), [control, pressed]);
    await t.to(330, 300);
    await told('gesture', true), await t.go(60), await told('gesture', false);
    await t.is('a button that only the agent hears', () => get().open === 'gesture' && get().way === 'press');
    await t.key('Escape'), await told('forward', true), await t.go(40);
    await t.run(() => { for (let i = 0; i < 12; i++) agent.tell({ event: 'motion', device: get().mouse, dx: -30, dy: 0 }); });
    await told('forward', false);
    await t.is('held and pulled', () => get().open === 'forward' && get().way === 'moves');
    await t.key('Escape');
    await t.run(() => { agent.state.devices[0].state.dpi = 1200; agent.push(); });
    await t.is('faster on the mouse itself', () => /1,200 dpi/.test(text('.osd')));
    await t.run(() => agent.tell({ event: 'gone' }));
    await t.is('nobody answers', () => /is starting/.test(text('.hint.on')) && get().lost);
    await t.run(() => agent.push());
    await t.is('somebody does again', () => !get().lost);
    await t.run(() => agent.tell({ event: 'show', name: 'settings' }));
    await t.is('it shows the settings', () => get().at === 'settings');
    await t.run(() => agent.tell({ event: 'show', name: 'demo-magic' }));
    await t.is('and one of the mice', () => get().mouse === 'demo-magic' && get().at === 'home');
  }) },

  linux: { how: { url: 'os=linux', keep: { os: 'linux' } }, run: with_(async (t) => {
    await t.is('its own words', () => get().os === 'linux' && /Overview/.test(row('gesture').textContent) && /Ctrl\+Shift\+D/.test(row('wheel').textContent));
    await t.tap('.row[data-id=back]'), await t.tap('.act[data-id=keys]'), await t.key('Control+Shift+K');
    await t.is('its own keys', () => { const b = setup().bindings.buttons.back; return b.display === 'Ctrl+Shift+K' && b.keys.at(-1) === 'KEY_K' && b.keys.length === 3; });
    await t.is('and nothing that is only on a Mac', () => !row('shortcut'));
    await t.key('Escape'), await t.tap('.app[data-id]:not([data-id=all])');
    await t.run(() => ((agent.state.followsApps = false), agent.push()));
    await t.is('no apps where nobody knows which one is in front', () => get().app === 'all' && !document.querySelector('.apps'));
    await t.run(() => set({ at: 'settings', open: null }));
    await t.is('and it says so', () => /Not on this desktop/.test(row('each').textContent));
  }) },

  same: { run: with_(async (t) => {
    // What goes through the window and is not touched comes back as it was.
    const all = await t.run(async () => {
      const [{ jobOf, actionOf }, { setup: laid, turned }, { ALL, MOVES }] = await Promise.all(['action', 'setup', 'mice'].map((x) => import(`/src/data/${x}.ts`)));
      const wrong = [];
      const line = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
      const eq = (a, b) => line(a) === line(b);
      const samples = [
        { type: 'none' }, { type: 'builtin', id: 'copy' }, { type: 'builtin', id: 'something-newer' }, { type: 'mouse', button: 'middle' }, { type: 'mouse', button: 'back' },
        { type: 'keys', keyCode: 40, modifiers: 3, display: '⇧⌘K' }, { type: 'keys', keys: ['KEY_LEFTCTRL', 'KEY_C'], display: 'Ctrl+C' }, { type: 'open', target: '/Applications/Safari.app' }, { type: 'open', target: 'https://bgnresearch.com' },
        { type: 'shortcut', name: 'A | B' }, { type: 'command', command: 'echo "a|b" | wc' }, { type: 'text', text: 'Hi, | there' }, { type: 'set-dpi', dpi: 1600 }, { type: 'switch-host', host: 2 },
        { type: 'macro', steps: [{ step: 'builtin', id: 'copy' }, { step: 'delay', ms: 250 }, { step: 'keys', keyCode: 9, modifiers: 1, display: '⌘V' }, { step: 'text', text: 'a, b | c' }, { step: 'click', button: 'back' }, { step: 'something-newer', x: 1 }] },
        { type: 'something-newer', deep: { a: [1, 2] } },
      ];
      for (const a of samples) { const b = actionOf(jobOf(a), 400); if (!eq(a, b)) wrong.push([a, jobOf(a), b]); }
      const s = get();
      for (const m of s.mice) {
        const c = s.sets[m.id];
        const { all, apps } = laid(m, c);
        // Setting what is set already changes nothing.
        for (const [app, knobs] of [[null, all], ...Object.entries(apps)])
          for (const k of m.controls) {
            const had = knobs[k.id];
            if (!had) continue;
            const again = turned(c, m, app, k.id, { binds: { ...had.binds } });
            const [x, y] = [laid(m, again), laid(m, c)];
            if (!eq(app ? x.apps[app]?.[k.id] : x.all[k.id], app ? y.apps[app]?.[k.id] : y.all[k.id])) wrong.push([m.name, app, k.id, app ? y.apps[app]?.[k.id] : y.all[k.id], app ? x.apps[app]?.[k.id] : x.all[k.id]]);
          }
      }
      return wrong;
    });
    if (all.length) throw new Error(all.map((x) => JSON.stringify(x)).join("\n"));
  }) },

  calm: { how: { calm: true, keep: null }, run: with_(async (t) => {
    await t.is('it is there', () => get().at === 'home' && column.exists && !document.querySelector('.wait') && column.ids().length === 9);
    await t.tap('.row[data-id=back]'), await t.tap('.act[data-id=copy]');
    await t.is('and does the same', () => setup().bindings.buttons.back.id === 'copy' && stage.word === 'Copy');
  }) },

  ...Object.fromEntries([[560, 620], [820, 1100], [1240, 800]].map((size) => [size.join('x'), { how: { size }, run: with_(async (t) => {
    const fits = () => {
      const [W, H] = [innerWidth, innerHeight];
      const out = [...document.querySelectorAll('.col.there, .tabs, .picker .now, .tune')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1); });
      const cut = [...document.querySelectorAll('.layer:not(.old) .words b, .layer:not(.old) .value, .title h1')].filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth);
      return !out.length && !cut.length;
    };
    await t.is('home', fits);
    for (const at of ['pointer', 'scrolling', 'computers', 'haptics', 'about', 'settings', 'news']) await t.run((x) => set({ at: x, open: null }), at), await t.is(at, fits);
    await t.run(() => set({ at: 'part', open: 'back', way: 'press' })), await t.is('a button', fits);
  }) }])),
};
