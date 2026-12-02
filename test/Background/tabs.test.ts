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
import Browser from 'webextension-polyfill';
import showOrCreateTab, {
  openInBackgroundIfClosed,
} from '../../source/utils/tabs';

jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    runtime: {getURL: jest.fn((page: string) => `ext://id/${page}`)},
    tabs: {
      query: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      remove: jest.fn(),
    },
    windows: {update: jest.fn()},
  },
}));

const mocks = Browser as unknown as {
  tabs: {
    query: jest.Mock;
    update: jest.Mock;
    create: jest.Mock;
    remove: jest.Mock;
  };
  windows: {update: jest.Mock};
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mocks.tabs.query.mockResolvedValue([]);
  mocks.tabs.update.mockImplementation((id: number) =>
    Promise.resolve({id, windowId: 5})
  );
  mocks.tabs.create.mockResolvedValue({id: 99});
  mocks.tabs.remove.mockResolvedValue(undefined);
  mocks.windows.update.mockResolvedValue({});
});

test('shows the tab that is already open', async () => {
  mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 5}]);

  const result = await showOrCreateTab('script.html');

  expect(mocks.tabs.query).toHaveBeenCalledWith({
    url: 'ext://id/script.html',
  });
  expect(mocks.tabs.update).toHaveBeenCalledWith(3, {active: true});
  expect(mocks.windows.update).toHaveBeenCalledWith(5, {focused: true});
  expect(mocks.tabs.create).not.toHaveBeenCalled();
  expect(result).toEqual({tab: {id: 3, windowId: 5}, existed: true});
});

test('opens a new tab if there is not one', async () => {
  const result = await showOrCreateTab('script.html');

  expect(mocks.tabs.create).toHaveBeenCalledWith({
    url: 'script.html',
    active: true,
  });
  expect(result).toEqual({tab: {id: 99}, existed: false});
});

test('opens a new tab if the browser cannot look for one', async () => {
  mocks.tabs.query.mockRejectedValue(new Error('Invalid url pattern'));

  const result = await showOrCreateTab('script.html');

  expect(mocks.tabs.create).toHaveBeenCalledTimes(1);
  expect(result.existed).toBe(false);
});

test('opens a new tab if the existing one cannot be shown', async () => {
  mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 5}]);
  mocks.tabs.update.mockRejectedValue(new Error('No tab with id: 3'));

  const result = await showOrCreateTab('script.html');

  expect(mocks.tabs.create).toHaveBeenCalledTimes(1);
  expect(result.existed).toBe(false);
});

test('a failure to focus the window does not open another tab', async () => {
  mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 5}]);
  mocks.windows.update.mockRejectedValue(new Error('No windows'));

  const result = await showOrCreateTab('script.html');

  expect(mocks.tabs.create).not.toHaveBeenCalled();
  expect(result.existed).toBe(true);
});

describe('opening a page in the background', () => {
  test('opens it behind the current tab if it is not open', async () => {
    await openInBackgroundIfClosed('script.html');

    expect(mocks.tabs.query).toHaveBeenCalledWith({
      url: 'ext://id/script.html',
    });
    expect(mocks.tabs.create).toHaveBeenCalledWith({
      url: 'script.html',
      active: false,
    });
  });

  test('never switches to a tab', async () => {
    await openInBackgroundIfClosed('script.html');

    expect(mocks.tabs.update).not.toHaveBeenCalled();
    expect(mocks.windows.update).not.toHaveBeenCalled();
  });

  test('leaves it alone if it is already open', async () => {
    mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 5}]);

    await openInBackgroundIfClosed('script.html');

    expect(mocks.tabs.create).not.toHaveBeenCalled();
    expect(mocks.tabs.update).not.toHaveBeenCalled();
    expect(mocks.windows.update).not.toHaveBeenCalled();
  });

  test('opens it if the browser cannot look for an open one', async () => {
    mocks.tabs.query.mockRejectedValue(new Error('Invalid url pattern'));

    await openInBackgroundIfClosed('script.html');

    expect(mocks.tabs.create).toHaveBeenCalledWith({
      url: 'script.html',
      active: false,
    });
  });

  test('reports a tab that cannot be opened', async () => {
    mocks.tabs.create.mockRejectedValue(new Error('No window'));

    await expect(openInBackgroundIfClosed('script.html')).rejects.toThrow(
      'No window'
    );
  });
});

describe('in a given window', () => {
  test('shows the tab open in that window', async () => {
    mocks.tabs.query.mockResolvedValue([
      {id: 3, windowId: 5},
      {id: 4, windowId: 7},
    ]);

    const result = await showOrCreateTab('script.html', 7);

    expect(mocks.tabs.update).toHaveBeenCalledWith(4, {active: true});
    expect(mocks.windows.update).toHaveBeenCalledWith(7, {focused: true});
    expect(mocks.tabs.create).not.toHaveBeenCalled();
    expect(result.existed).toBe(true);
  });

  test('shows the one in another window instead of opening another', async () => {
    mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 5}]);

    const result = await showOrCreateTab('script.html', 7);

    expect(mocks.tabs.update).toHaveBeenCalledWith(3, {active: true});
    expect(mocks.windows.update).toHaveBeenCalledWith(5, {focused: true});
    expect(mocks.tabs.create).not.toHaveBeenCalled();
    expect(result.existed).toBe(true);
  });

  test('does not open another if open in another window', async () => {
    mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 5}]);

    await openInBackgroundIfClosed('script.html', 7);

    expect(mocks.tabs.create).not.toHaveBeenCalled();
  });

  test('leaves it alone if already open in that window', async () => {
    mocks.tabs.query.mockResolvedValue([{id: 3, windowId: 7}]);

    await openInBackgroundIfClosed('script.html', 7);

    expect(mocks.tabs.create).not.toHaveBeenCalled();
  });

  test('opens it in that window if not open', async () => {
    mocks.tabs.create.mockResolvedValue({id: 99, windowId: 7});

    await openInBackgroundIfClosed('script.html', 7);

    expect(mocks.tabs.create).toHaveBeenCalledWith({
      url: 'script.html',
      active: false,
      windowId: 7,
    });
  });

  test('opens it anywhere if the browser refuses that window', async () => {
    mocks.tabs.create
      .mockRejectedValueOnce(new Error('Incognito'))
      .mockResolvedValue({id: 99, windowId: 5});

    await openInBackgroundIfClosed('script.html', 7);

    expect(mocks.tabs.create).toHaveBeenLastCalledWith({
      url: 'script.html',
      active: false,
    });
  });
});

describe('with split mode', () => {
  type Tabs = typeof import('../../source/utils/tabs');

  const browser = Browser as unknown as {
    runtime: {getManifest?: () => unknown};
    extension?: {inIncognitoContext: boolean};
  };

  function loadInProfile(inIncognitoContext = true): Tabs {
    browser.runtime.getManifest = (): unknown => ({incognito: 'split'});
    browser.extension = {inIncognitoContext};
    let loaded: Tabs | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line global-require
      loaded = require('../../source/utils/tabs');
    });
    return loaded as Tabs;
  }

  afterEach(() => {
    delete browser.runtime.getManifest;
    delete browser.extension;
  });

  test('in incognito ignores the viewer of the normal windows', async () => {
    const tabs = loadInProfile();
    mocks.tabs.query.mockResolvedValue([
      {id: 3, windowId: 5, incognito: false},
    ]);
    mocks.tabs.create.mockResolvedValue({id: 99, windowId: 5});

    const result = await tabs.default('script.html', 7);

    expect(mocks.tabs.remove).not.toHaveBeenCalled();
    expect(mocks.tabs.update).not.toHaveBeenCalledWith(3, {active: true});
    expect(result).toEqual({tab: {id: 99, windowId: 5}, existed: false});
  });

  test('in incognito shows the viewer of the incognito windows', async () => {
    const tabs = loadInProfile();
    mocks.tabs.query.mockResolvedValue([
      {id: 3, windowId: 5, incognito: false},
      {id: 4, windowId: 7, incognito: true},
    ]);

    const result = await tabs.default('script.html', 7);

    expect(mocks.tabs.update).toHaveBeenCalledWith(4, {active: true});
    expect(mocks.tabs.create).not.toHaveBeenCalled();
    expect(result.existed).toBe(true);
  });

  test('in normal windows ignores the viewer of incognito', async () => {
    const tabs = loadInProfile(false);
    mocks.tabs.query.mockResolvedValue([{id: 4, windowId: 7, incognito: true}]);
    mocks.tabs.create.mockResolvedValue({id: 99, windowId: 5});

    await tabs.openInBackgroundIfClosed('script.html', 5);

    expect(mocks.tabs.create).toHaveBeenCalledWith({
      url: 'script.html',
      active: false,
      windowId: 5,
    });
  });
});
