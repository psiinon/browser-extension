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
import * as fs from 'fs';
import * as path from 'path';
import Browser from 'webextension-polyfill';

jest.mock('../../source/Popup/styles.scss', () => ({}));

jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    runtime: {
      sendMessage: jest.fn().mockResolvedValue(undefined),
      getURL: (page: string): string => `ext://id/${page}`,
      getManifest: (): unknown => ({incognito: 'split'}),
    },
    extension: {inIncognitoContext: true},
    tabs: {
      query: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      sendMessage: jest.fn(),
      remove: jest.fn(),
    },
    windows: {getCurrent: jest.fn(), update: jest.fn()},
    storage: {
      sync: {get: jest.fn(), set: jest.fn()},
      session: {get: jest.fn(), set: jest.fn()},
    },
  },
}));

const mocks = Browser as unknown as {
  tabs: {
    query: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    sendMessage: jest.Mock;
    remove: jest.Mock;
  };
  windows: {getCurrent: jest.Mock; update: jest.Mock};
  storage: {
    sync: {get: jest.Mock; set: jest.Mock};
    session: {get: jest.Mock; set: jest.Mock};
  };
};

const INCOGNITO_WINDOW = 9;

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

beforeAll(async () => {
  document.body.innerHTML = fs.readFileSync(
    path.join(__dirname, '..', '..', 'views', 'popup.html'),
    'utf8'
  );
  window.matchMedia = jest.fn().mockReturnValue({
    matches: false,
    addEventListener: jest.fn(),
  });
  window.close = jest.fn();
  // eslint-disable-next-line node/no-unsupported-features/es-syntax
  await import('../../source/Popup/index');
});

beforeEach(() => {
  jest.clearAllMocks();
  mocks.storage.sync.get.mockImplementation((defaults) =>
    Promise.resolve(defaults)
  );
  mocks.storage.sync.set.mockResolvedValue(undefined);
  mocks.storage.session.get.mockImplementation((defaults) =>
    Promise.resolve(defaults)
  );
  mocks.storage.session.set.mockResolvedValue(undefined);
  mocks.tabs.query.mockImplementation((query: {url?: string}) => {
    if (!query.url) {
      return Promise.resolve([{id: 1, windowId: INCOGNITO_WINDOW}]);
    }
    // The viewer of the normal windows
    return Promise.resolve([{id: 50, windowId: 1, incognito: false}]);
  });
  mocks.tabs.create.mockImplementation(
    (options: {url: string; windowId?: number}) =>
      Promise.resolve({id: 2, windowId: options.windowId, incognito: true})
  );
  mocks.tabs.remove.mockResolvedValue(undefined);
  mocks.tabs.update.mockResolvedValue({});
  mocks.tabs.sendMessage.mockResolvedValue(undefined);
  mocks.windows.getCurrent.mockResolvedValue({id: INCOGNITO_WINDOW});
  mocks.windows.update.mockResolvedValue({});
});

describe('starting a recording in incognito', () => {
  test('keeps the recording in the session storage', async () => {
    (document.getElementById('record-btn') as HTMLElement).click();
    await flush();
    await flush();

    expect(mocks.storage.session.set).toHaveBeenCalledWith({
      'incognito.zaprecordingactive': true,
    });
    expect(mocks.storage.sync.set).not.toHaveBeenCalled();
  });

  test('opens its own script viewer in the incognito window', async () => {
    (document.getElementById('record-btn') as HTMLElement).click();
    await flush();
    await flush();

    expect(mocks.tabs.create.mock.calls.map((c) => c[0])).toEqual([
      {url: 'script.html', active: false, windowId: INCOGNITO_WINDOW},
    ]);
    expect(mocks.tabs.remove).not.toHaveBeenCalled();
  });
});
