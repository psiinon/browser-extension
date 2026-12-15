/**
 * @jest-environment jsdom
 */
/*
 * Zed Attack Proxy (ZAP) and its related source files.
 *
 * ZAP is an HTTP/HTTPS proxy for assessing web application security.
 *
 * Copyright 2026 The ZAP Development Team
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import {TextEncoder, TextDecoder} from 'util';

jest.mock('webextension-polyfill');

global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as typeof global.TextDecoder;
global.fetch = jest.fn().mockResolvedValue({ok: true});

type Listener = (message: unknown, sender: unknown) => Promise<unknown>;

interface Background {
  message: Listener;
  removed: (tabId: number) => Promise<void>;
  stored: () => Record<string, unknown>;
}

const POPUP = 'https://example.com/popup?state=1';

const savedState = {
  counter: 2,
  main: 1,
  current: 'windowHandle2',
  popups: [[42, 'windowHandle2']],
  urls: [
    ['windowHandle1', 'https://example.com/app'],
    ['windowHandle2', POPUP],
  ],
};

/**
 * Starts the background as if it was restarted, with the given items stored.
 * @param goneTabs the tabs removed while the background was not running.
 */
function start(
  saved: Record<string, unknown>,
  goneTabs: number[] = []
): Background {
  let background: Background | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
    const Browser = require('webextension-polyfill').default;
    Browser.storage.local.set(saved);
    (Browser.storage.sync.get as jest.Mock).mockResolvedValue({
      zapurl: 'http://zap/',
      zapkey: 'testkey',
    });
    (Browser.tabs.get as jest.Mock).mockImplementation((tabId: number) =>
      goneTabs.includes(tabId)
        ? Promise.reject(new Error('No tab'))
        : Promise.resolve({id: tabId})
    );
    // eslint-disable-next-line global-require
    require('../../source/Background/index');
    const set = Browser.storage.local.set as jest.Mock;
    background = {
      message: (Browser.runtime.onMessage.addListener as jest.Mock).mock
        .calls[0][0],
      removed: (Browser.tabs.onRemoved.addListener as jest.Mock).mock
        .calls[0][0],
      stored: () => set.mock.calls[set.mock.calls.length - 1][0],
    };
  });
  return background as Background;
}

async function summary(background: Background): Promise<string[]> {
  const {script} = (await background.message({type: 'getZestScript'}, {})) as {
    script: string;
  };
  return JSON.parse(script).statements.map((s: Record<string, unknown>) =>
    `${s.elementType} ${s.windowHandle ?? ''}`.trim()
  );
}

const click = (windowHandle: string): string =>
  JSON.stringify({elementType: 'ZestClientElementClick', windowHandle});

describe('after a restart', () => {
  let background: Background;

  beforeEach(async () => {
    background = start({
      zestStatements: [],
      zestCurIndex: 1,
      zestWindowState: savedState,
    });
  });

  test('a new popup gets the next window handle', async () => {
    expect(
      await background.message(
        {type: 'zapRegisterPopup', url: 'https://example.com/other'},
        {tab: {id: 43}}
      )
    ).toBe('windowHandle3');
  });

  test('a popup from before keeps its window handle', async () => {
    expect(
      await background.message(
        {type: 'zapRegisterPopup', url: POPUP},
        {tab: {id: 42}}
      )
    ).toBe('windowHandle2');
    expect(await summary(background)).toEqual([]);
  });

  test('closing a popup from before is recorded', async () => {
    await background.removed(42);

    expect(await summary(background)).toEqual([
      'ZestClientWindowClose windowHandle2',
    ]);
  });

  test('still knows the window the replay is in', async () => {
    await background.message(
      {type: 'zestScript', data: click('windowHandle2')},
      {tab: {id: 42, url: POPUP}}
    );
    await background.message(
      {type: 'zestScript', data: click('windowHandle1')},
      {tab: {id: 1}}
    );

    expect(await summary(background)).toEqual([
      'ZestClientElementClick windowHandle2',
      'ZestClientWindowHandle windowHandle1',
      'ZestClientElementClick windowHandle1',
    ]);
    const {statements} = JSON.parse(
      (
        (await background.message({type: 'getZestScript'}, {})) as {
          script: string;
        }
      ).script
    );
    // With the URL the main window had before the restart
    expect(statements[1].url).toBe('\\Qhttps://example.com/app\\E.*');
  });

  test('the main window from before is not registered as a popup', async () => {
    expect(
      await background.message(
        {type: 'zapRegisterPopup', url: 'https://example.com/other'},
        {tab: {id: 1}}
      )
    ).toBe('windowHandle1');
    expect(await summary(background)).toEqual([]);
  });

  test('stores the updated window state', async () => {
    await background.message(
      {type: 'zapRegisterPopup', url: 'https://example.com/other'},
      {tab: {id: 43}}
    );

    expect(background.stored().zestWindowState).toEqual({
      counter: 3,
      main: 1,
      current: 'windowHandle3',
      popups: [
        [42, 'windowHandle2'],
        [43, 'windowHandle3'],
      ],
      closing: [],
      urls: [
        ...savedState.urls,
        ['windowHandle3', 'https://example.com/other'],
      ],
    });
  });
});

test('the window the recording started in is not registered as a popup', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});
  await background.message(
    {
      type: 'zestScript',
      data: JSON.stringify({
        elementType: 'ZestClientLaunch',
        windowHandle: 'windowHandle1',
        url: 'https://example.com/redirect',
      }),
    },
    {tab: {id: 7, url: 'https://example.com/redirect'}}
  );

  // The page it redirected to still has an opener
  expect(
    await background.message(
      {type: 'zapRegisterPopup', url: 'https://example.com/app'},
      {tab: {id: 7}}
    )
  ).toBe('windowHandle1');
  expect(await summary(background)).toEqual(['ZestClientLaunch windowHandle1']);
  expect(background.stored().zestWindowState).toMatchObject({main: 7});
});

test('with no window state stored the defaults are used', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});

  expect(
    await background.message(
      {type: 'zapRegisterPopup', url: POPUP},
      {tab: {id: 42}}
    )
  ).toBe('windowHandle2');
  await background.message(
    {type: 'zestScript', data: click('windowHandle1')},
    {tab: {id: 1, url: 'https://example.com/'}}
  );
  expect(await summary(background)).toEqual([
    'ZestActionSleep',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientWindowHandle windowHandle1',
    'ZestClientElementClick windowHandle1',
  ]);
});

test('closing a popup is recorded before what happens next in another window', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});
  await background.message(
    {type: 'zapRegisterPopup', url: POPUP},
    {tab: {id: 42}}
  );

  // Before the close is recorded, which waits for the popup's last statements
  const removed = background.removed(42);
  await background.message(
    {type: 'zestScript', data: click('windowHandle1')},
    {tab: {id: 1, url: 'https://example.com/'}}
  );
  await removed;

  expect(await summary(background)).toEqual([
    'ZestActionSleep',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientWindowClose windowHandle2',
    'ZestClientWindowHandle windowHandle1',
    'ZestClientElementClick windowHandle1',
  ]);
});

test('a statement from a closing popup is recorded before its close', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});
  await background.message(
    {type: 'zapRegisterPopup', url: POPUP},
    {tab: {id: 42}}
  );

  const removed = background.removed(42);
  await background.message(
    {type: 'zestScript', data: click('windowHandle2')},
    {tab: {id: 42, url: POPUP}}
  );
  await removed;

  expect(await summary(background)).toEqual([
    'ZestActionSleep',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientElementClick windowHandle2',
    'ZestClientWindowClose windowHandle2',
  ]);
});

test('a statement sent just before a popup closed is recorded before its close', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});
  await background.message(
    {type: 'zapRegisterPopup', url: POPUP},
    {tab: {id: 42}}
  );

  // E.g. the click on a button of the main page that closes the popup
  const clicked = background.message(
    {type: 'zestScript', data: click('windowHandle1')},
    {tab: {id: 1, url: 'https://example.com/'}}
  );
  const removed = background.removed(42);
  await Promise.all([clicked, removed]);

  expect(await summary(background)).toEqual([
    'ZestActionSleep',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientWindowHandle windowHandle1',
    'ZestClientElementClick windowHandle1',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientWindowClose windowHandle2',
  ]);
});

test('a statement from a popup after its close was recorded is dropped', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});
  await background.message(
    {type: 'zapRegisterPopup', url: POPUP},
    {tab: {id: 42}}
  );

  const removed = background.removed(42);
  await background.message(
    {type: 'zestScript', data: click('windowHandle1')},
    {tab: {id: 1, url: 'https://example.com/'}}
  );
  await background.message(
    {type: 'zestScript', data: click('windowHandle2')},
    {tab: {id: 42, url: POPUP}}
  );
  await removed;

  expect(await summary(background)).toEqual([
    'ZestActionSleep',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientWindowClose windowHandle2',
    'ZestClientWindowHandle windowHandle1',
    'ZestClientElementClick windowHandle1',
  ]);
});

test('stopping the recording records the close of a popup waiting for it', async () => {
  const background = start({zestStatements: [], zestCurIndex: 1});
  await background.message(
    {type: 'zapRegisterPopup', url: POPUP},
    {tab: {id: 42}}
  );

  const removed = background.removed(42);
  await background.message({type: 'stopRecording'}, {});
  await removed;

  expect(await summary(background)).toEqual([
    'ZestActionSleep',
    'ZestClientWindowHandle windowHandle2',
    'ZestClientWindowClose windowHandle2',
  ]);
});

describe('closing popups across a restart', () => {
  // Longer than the delay before recording the close of a popup
  const closeRecorded = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 700);
    });

  test('the close of a popup that was waiting for it is stored', async () => {
    const background = start({zestStatements: [], zestCurIndex: 1});
    await background.message(
      {type: 'zapRegisterPopup', url: POPUP},
      {tab: {id: 42}}
    );

    const removed = background.removed(42);
    // Only stored once the background got to it
    await background.message({type: 'getZestScript'}, {});
    expect(background.stored().zestWindowState).toMatchObject({
      closing: [[42, expect.any(Number)]],
    });
    await removed;
    expect(background.stored().zestWindowState).toMatchObject({
      popups: [],
      closing: [],
    });
  });

  test('a close that was waiting before the restart is recorded', async () => {
    const background = start({
      zestStatements: [],
      zestCurIndex: 1,
      zestWindowState: {...savedState, closing: [[42, Date.now()]]},
    });

    await closeRecorded();

    expect(await summary(background)).toEqual([
      'ZestClientWindowClose windowHandle2',
    ]);
    expect(background.stored().zestWindowState).toMatchObject({
      popups: [],
      closing: [],
    });
  });

  test('a popup whose tab was removed before the restart is closed', async () => {
    const background = start(
      {zestStatements: [], zestCurIndex: 1, zestWindowState: savedState},
      [42]
    );

    await closeRecorded();

    expect(await summary(background)).toEqual([
      'ZestClientWindowClose windowHandle2',
    ]);
  });

  test('a popup whose tab is still open after the restart is kept', async () => {
    const background = start({
      zestStatements: [],
      zestCurIndex: 1,
      zestWindowState: savedState,
    });

    await closeRecorded();

    expect(await summary(background)).toEqual([]);
  });

  test('a statement from another window is still recorded after a resumed close', async () => {
    const background = start({
      zestStatements: [],
      zestCurIndex: 1,
      zestWindowState: {...savedState, closing: [[42, Date.now()]]},
    });

    await background.message(
      {type: 'zestScript', data: click('windowHandle1')},
      {tab: {id: 1, url: 'https://example.com/app'}}
    );
    await closeRecorded();

    expect(await summary(background)).toEqual([
      'ZestClientWindowClose windowHandle2',
      'ZestClientWindowHandle windowHandle1',
      'ZestClientElementClick windowHandle1',
    ]);
  });

  test('a statement from a popup closed before the restart is dropped', async () => {
    const background = start({
      zestStatements: [],
      zestCurIndex: 1,
      zestWindowState: {...savedState, popups: [], current: null},
    });

    await background.message(
      {type: 'zestScript', data: click('windowHandle2')},
      {tab: {id: 42, url: POPUP}}
    );

    expect(await summary(background)).toEqual([]);
  });
});

describe('statements sent with when they were sent', () => {
  async function closing(): Promise<{
    background: Background;
    removed: Promise<void>;
  }> {
    const background = start({zestStatements: [], zestCurIndex: 1});
    await background.message(
      {type: 'zapRegisterPopup', url: POPUP},
      {tab: {id: 42}}
    );
    const removed = background.removed(42);
    // Once the popup is waiting to be closed
    await background.message({type: 'getZestScript'}, {});
    return {background, removed};
  }

  test('one sent before the popup was removed is recorded before its close', async () => {
    const {background, removed} = await closing();

    // E.g. the click that closed the popup, which arrived late
    await background.message(
      {type: 'zestScript', data: click('windowHandle1'), time: 0},
      {tab: {id: 1, url: 'https://example.com/'}}
    );
    await removed;

    expect(await summary(background)).toEqual([
      'ZestActionSleep',
      'ZestClientWindowHandle windowHandle2',
      'ZestClientWindowHandle windowHandle1',
      'ZestClientElementClick windowHandle1',
      'ZestClientWindowHandle windowHandle2',
      'ZestClientWindowClose windowHandle2',
    ]);
  });

  test('one sent after the popup was removed is recorded after its close', async () => {
    const {background, removed} = await closing();

    await background.message(
      {
        type: 'zestScript',
        data: click('windowHandle1'),
        time: Date.now() + 1,
      },
      {tab: {id: 1, url: 'https://example.com/'}}
    );
    await removed;

    expect(await summary(background)).toEqual([
      'ZestActionSleep',
      'ZestClientWindowHandle windowHandle2',
      'ZestClientWindowClose windowHandle2',
      'ZestClientWindowHandle windowHandle1',
      'ZestClientElementClick windowHandle1',
    ]);
  });
});
