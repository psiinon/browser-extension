/**
 * @jest-environment jsdom
 */
/*
 * Zed Attack Proxy (ZAP) and its related source files.
 *
 * ZAP is an HTTP/HTTPS proxy for assessing web application security.
 *
 * Copyright 2023 The ZAP Development Team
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
import * as src from '../../source/Background/index';
import {
  DEFAULT_WINDOW_HANDLE,
  GET_ZEST_SCRIPT,
  RESET_ZEST_SCRIPT,
  STOP_RECORDING,
  ZAP_REGISTER_POPUP,
  ZEST_SCRIPT,
} from '../../source/utils/constants';

console.log(src);
console.log(TextEncoder);
console.log(TextDecoder);

jest.mock('webextension-polyfill');

// These lines must appear before the JSDOM import
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as typeof global.TextDecoder;

// eslint-disable-next-line import/order,import/first
import Browser from 'webextension-polyfill';

global.fetch = jest.fn().mockResolvedValue({ok: true});

test('Report storage', () => {
  // Given

  const setCookie = Browser.cookies.set({
    url: 'https://www.example.com/',
    name: 'ZAP',
    value: 'Proxy',
    domain: 'example.com',
    path: '/',
  });

  setCookie.then((newCookie) => {
    console.log(newCookie);
    // When
    const success = src.reportCookies(
      newCookie,
      'http://localhost:8080/',
      'secretKey'
    );
    // Then
    expect(success).toBe(true);
  });
});

describe('ZAP_REGISTER_POPUP handler', () => {
  // eslint-disable-next-line @typescript-eslint/ban-types
  let onMessageHandler: Function;

  // eslint-disable-next-line @typescript-eslint/ban-types
  let onRemovedHandler: Function;

  beforeAll(() => {
    const addListenerMock = Browser.runtime.onMessage.addListener as jest.Mock;
    [[onMessageHandler]] = addListenerMock.mock.calls;
    [[onRemovedHandler]] = (
      Browser.tabs.onRemoved.addListener as jest.Mock
    ).mock.calls;
  });

  async function statements(): Promise<Record<string, unknown>[]> {
    const {script} = await onMessageHandler({type: GET_ZEST_SCRIPT}, {});
    return JSON.parse(script).statements;
  }

  function register(tabId: number, url: unknown): Promise<string> {
    return onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url},
      {tab: {id: tabId}}
    );
  }

  beforeEach(async () => {
    (Browser.storage.sync.get as jest.Mock).mockResolvedValue({
      zapurl: 'http://zap/',
      zapkey: 'testkey',
      zapenable: false,
    });
    // Reset zest script state between tests (resets counter and popup map)
    await onMessageHandler({type: RESET_ZEST_SCRIPT}, {});
  });

  test('assigns a new window handle for a new popup tab', async () => {
    const result = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'https://example.com/popup'},
      {tab: {id: 42}}
    );
    expect(result).toBe('windowHandle2');
  });

  test('returns cached handle for the same popup tab on repeated calls', async () => {
    const first = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'https://example.com/popup'},
      {tab: {id: 99}}
    );
    const second = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'https://example.com/popup'},
      {tab: {id: 99}}
    );
    expect(first).toBe('windowHandle2');
    expect(second).toBe('windowHandle2');
  });

  test('assigns different handles for different popup tabs', async () => {
    const first = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'https://example.com/popup1'},
      {tab: {id: 10}}
    );
    const second = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'https://example.com/popup2'},
      {tab: {id: 20}}
    );
    expect(first).toBe('windowHandle2');
    expect(second).toBe('windowHandle3');
  });

  test('returns default handle when sender has no tab id', async () => {
    const result = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'https://example.com/popup'},
      {}
    );
    expect(result).toBe(DEFAULT_WINDOW_HANDLE);
  });

  test('adds a sleep then a window handle statement', async () => {
    await register(42, 'https://example.com/popup?state=abc');

    expect(await statements()).toEqual([
      {
        milliseconds: 10000,
        index: 1,
        enabled: true,
        elementType: 'ZestActionSleep',
      },
      {
        windowHandle: 'windowHandle2',
        url: '\\Qhttps://example.com/popup\\E.*',
        regex: true,
        index: 2,
        enabled: true,
        elementType: 'ZestClientWindowHandle',
      },
    ]);
  });

  test('matches the origin and path of the popup, quoted', async () => {
    await register(42, 'https://login.example.com:8443/x?y=1#z');

    expect((await statements())[1].url).toBe(
      '\\Qhttps://login.example.com:8443/x\\E.*'
    );
  });

  test('matches popups by their path but not their query', async () => {
    await register(10, 'https://example.com/a?state=1');
    await register(20, 'https://example.com/b?state=2');
    await register(30, 'https://example.com/a?state=3');

    expect(
      (await statements())
        .filter((s) => s.elementType === 'ZestClientWindowHandle')
        .map((s) => s.url)
    ).toEqual([
      '\\Qhttps://example.com/a\\E.*',
      '\\Qhttps://example.com/b\\E.*',
      '\\Qhttps://example.com/a\\E.*',
    ]);
  });

  test.each(['', 'not-a-valid-url', 123, null])(
    'matches any URL if the popup URL is %p',
    async (url) => {
      await register(42, url);

      expect((await statements())[1].url).toBe('.*');
    }
  );

  test.each([
    ['about:blank', '\\Qabout:blank\\E.*'],
    ['file:///tmp/a.html?x#y', '\\Qfile:///tmp/a.html\\E.*'],
  ])('matches the popup URL %p without an origin', async (url, pattern) => {
    await register(42, url);

    expect((await statements())[1].url).toBe(pattern);
  });

  test('adds no statements for a popup already registered', async () => {
    await register(99, 'https://example.com/popup');
    await register(99, 'https://example.com/popup/next');

    expect(await statements()).toHaveLength(2);
  });

  test('adds statements for each popup', async () => {
    await register(10, 'https://a.example.com/');
    await register(20, 'https://b.example.com/');

    expect(
      (await statements()).map((s) => [s.elementType, s.windowHandle])
    ).toEqual([
      ['ZestActionSleep', undefined],
      ['ZestClientWindowHandle', 'windowHandle2'],
      ['ZestActionSleep', undefined],
      ['ZestClientWindowHandle', 'windowHandle3'],
    ]);
  });

  test('closing a popup tab adds a window close statement', async () => {
    await register(42, 'https://example.com/popup');

    await onRemovedHandler(42);

    expect((await statements())[2]).toEqual({
      windowHandle: 'windowHandle2',
      index: 3,
      sleepInSeconds: 0,
      enabled: true,
      elementType: 'ZestClientWindowClose',
    });
  });

  test('closing a popup tab twice adds one statement', async () => {
    await register(42, 'https://example.com/popup');

    await onRemovedHandler(42);
    await onRemovedHandler(42);

    expect(await statements()).toHaveLength(3);
  });

  test('closing a popup tab waits for what the popup sent before closing', async () => {
    await register(42, 'https://example.com/popup');

    const closed = onRemovedHandler(42);
    // E.g. the click that closed the popup, which arrives after it closed
    await onMessageHandler(
      {
        type: 'zestScript',
        data: JSON.stringify({elementType: 'ZestClientElementClick'}),
      },
      {tab: {id: 42}}
    );
    await closed;

    expect((await statements()).map((s) => s.elementType)).toEqual([
      'ZestActionSleep',
      'ZestClientWindowHandle',
      'ZestClientElementClick',
      'ZestClientWindowClose',
    ]);
  });

  test('a popup closed just before the script is reset adds nothing', async () => {
    await register(42, 'https://example.com/popup');

    const closed = onRemovedHandler(42);
    await onMessageHandler({type: RESET_ZEST_SCRIPT}, {});
    await closed;

    expect(await statements()).toEqual([]);
  });

  test('closing a tab that is not a popup adds nothing', async () => {
    await register(42, 'https://example.com/popup');

    await onRemovedHandler(7);

    expect(await statements()).toHaveLength(2);
  });

  test('a closed popup that is opened again gets a new handle', async () => {
    await register(42, 'https://example.com/popup');
    await onRemovedHandler(42);

    expect(await register(42, 'https://example.com/popup')).toBe(
      'windowHandle3'
    );
  });

  test.each([RESET_ZEST_SCRIPT, STOP_RECORDING])(
    '%p starts the handles again',
    async (type) => {
      await register(10, 'https://example.com/popup');

      await onMessageHandler({type}, {});

      expect(await register(20, 'https://example.com/popup')).toBe(
        'windowHandle2'
      );
      // A popup from before is not known any more
      await onRemovedHandler(10);
      expect(
        (await statements()).filter(
          (s) =>
            s.elementType === 'ZestClientWindowClose' &&
            s.windowHandle === 'windowHandle2'
        )
      ).toHaveLength(0);
    }
  );

  describe('switching between windows', () => {
    const MAIN = 'https://example.com/app?x=1';
    const MAIN_PATTERN = '\\Qhttps://example.com/app\\E.*';
    const POPUP = 'https://example.com/popup?state=1';

    function script(
      tabId: number,
      url: string,
      statement: Record<string, unknown>
    ): Promise<unknown> {
      return onMessageHandler(
        {type: ZEST_SCRIPT, data: JSON.stringify(statement)},
        {tab: {id: tabId, url}}
      );
    }

    const click = (windowHandle = DEFAULT_WINDOW_HANDLE): object => ({
      elementType: 'ZestClientElementClick',
      windowHandle,
    });

    async function summary(): Promise<string[]> {
      return (await statements()).map((s) =>
        s.elementType === 'ZestClientWindowHandle'
          ? `find ${s.windowHandle} ${s.url}`
          : `${s.elementType} ${s.windowHandle ?? ''}`.trim()
      );
    }

    test('a popup that lost its opener keeps its window handle', async () => {
      await register(42, POPUP);
      // E.g. a page served with Cross-Origin-Opener-Policy
      await script(42, 'https://idp.example/', click());
      await script(1, MAIN, click());

      expect(await summary()).toEqual([
        'ZestActionSleep',
        'find windowHandle2 \\Qhttps://example.com/popup\\E.*',
        'ZestClientElementClick windowHandle2',
        `find windowHandle1 ${MAIN_PATTERN}`,
        'ZestClientElementClick windowHandle1',
      ]);
    });

    test('a closing popup that lost its opener keeps its window handle', async () => {
      await register(42, POPUP);

      const closed = onRemovedHandler(42);
      // E.g. the click that closed the popup, which arrives after it closed
      await script(42, 'https://idp.example/', click());
      await closed;

      expect(await summary()).toEqual([
        'ZestActionSleep',
        'find windowHandle2 \\Qhttps://example.com/popup\\E.*',
        'ZestClientElementClick windowHandle2',
        'ZestClientWindowClose windowHandle2',
      ]);
    });

    test('switches back to the main window', async () => {
      await script(1, MAIN, click());
      await register(42, POPUP);
      await script(42, POPUP, click('windowHandle2'));
      await script(1, MAIN, click());
      await script(1, MAIN, click());

      expect(await summary()).toEqual([
        'ZestClientElementClick windowHandle1',
        'ZestActionSleep',
        'find windowHandle2 \\Qhttps://example.com/popup\\E.*',
        'ZestClientElementClick windowHandle2',
        `find windowHandle1 ${MAIN_PATTERN}`,
        'ZestClientElementClick windowHandle1',
        'ZestClientElementClick windowHandle1',
      ]);
    });

    test('switches between popups with the URL they had', async () => {
      await register(42, 'https://example.com/a');
      await script(1, MAIN, click());
      await register(43, 'https://example.com/b');
      await script(42, 'https://example.com/a?next', click('windowHandle2'));
      await script(43, 'https://example.com/b', click('windowHandle3'));
      await script(42, 'https://example.com/a?next', click('windowHandle2'));

      expect((await summary()).filter((s) => s.startsWith('find'))).toEqual([
        'find windowHandle2 \\Qhttps://example.com/a\\E.*',
        `find windowHandle1 ${MAIN_PATTERN}`,
        'find windowHandle3 \\Qhttps://example.com/b\\E.*',
        'find windowHandle2 \\Qhttps://example.com/a\\E.*',
        'find windowHandle3 \\Qhttps://example.com/b\\E.*',
        'find windowHandle2 \\Qhttps://example.com/a\\E.*',
      ]);
    });

    test('switches to a popup before closing it', async () => {
      await register(42, POPUP);
      await script(1, MAIN, click());

      await onRemovedHandler(42);
      await script(1, MAIN, click());

      expect((await summary()).slice(2)).toEqual([
        `find windowHandle1 ${MAIN_PATTERN}`,
        'ZestClientElementClick windowHandle1',
        'find windowHandle2 \\Qhttps://example.com/popup\\E.*',
        'ZestClientWindowClose windowHandle2',
        `find windowHandle1 ${MAIN_PATTERN}`,
        'ZestClientElementClick windowHandle1',
      ]);
    });

    test('does not switch for a launch or statements with no window', async () => {
      await register(42, POPUP);
      await script(1, MAIN, {
        elementType: 'ZestClientLaunch',
        windowHandle: DEFAULT_WINDOW_HANDLE,
      });
      await script(1, MAIN, {elementType: 'ZestComment'});
      await script(1, MAIN, click());

      expect((await summary()).slice(2)).toEqual([
        'ZestClientLaunch windowHandle1',
        'ZestComment',
        'ZestClientElementClick windowHandle1',
      ]);
    });

    test.each([RESET_ZEST_SCRIPT, STOP_RECORDING])(
      '%p goes back to the main window',
      async (type) => {
        await register(42, POPUP);

        await onMessageHandler({type}, {});
        await onMessageHandler({type: RESET_ZEST_SCRIPT}, {});
        await script(1, MAIN, click());

        expect(await summary()).toEqual([
          'ZestClientElementClick windowHandle1',
        ]);
      }
    );

    test('stores the window state with the script', async () => {
      const set = Browser.storage.local.set as jest.Mock;
      set.mockClear();

      await register(42, POPUP);

      expect(set.mock.calls[set.mock.calls.length - 1][0]).toMatchObject({
        zestWindowState: {
          counter: 2,
          current: 'windowHandle2',
          popups: [[42, 'windowHandle2']],
          urls: [['windowHandle2', POPUP]],
        },
      });
    });
  });

  test('a reset while registering does not duplicate window handles', async () => {
    const get = Browser.storage.sync.get as jest.Mock;
    const settings = await get();
    let release: () => void = () => undefined;
    get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = (): void => resolve(settings);
        })
    );
    const registering = register(10, 'https://example.com/a');
    // Until the registration is waiting for the settings
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    // The reset waits for the registration, as messages are handled in the order they arrive
    const resetting = onMessageHandler({type: RESET_ZEST_SCRIPT}, {});
    release();
    await Promise.all([registering, resetting]);

    const next = await register(20, 'https://example.com/b');

    const handles = (await statements())
      .filter((s) => s.elementType === 'ZestClientWindowHandle')
      .map((s) => s.windowHandle);
    expect(new Set(handles).size).toBe(handles.length);
    expect(handles.filter((h) => h === next)).toHaveLength(1);
  });

  test('handles invalid popup URL gracefully', async () => {
    const result = await onMessageHandler(
      {type: ZAP_REGISTER_POPUP, url: 'not-a-valid-url'},
      {tab: {id: 55}}
    );
    expect(result).toBe('windowHandle2');
  });
});
