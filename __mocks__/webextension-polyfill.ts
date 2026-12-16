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
const mockStorageSyncGet = jest.fn().mockImplementation(() => {
  return Promise.resolve({zapenable: false});
});

const localStore: Record<string, unknown> = {};

const mockStorageLocalGet = jest
  .fn()
  .mockImplementation((defaults: Record<string, unknown>) => {
    const result: Record<string, unknown> = {...defaults};
    for (const key of Object.keys(defaults)) {
      if (key in localStore) result[key] = localStore[key];
    }
    return Promise.resolve(result);
  });

const mockStorageLocalSet = jest
  .fn()
  .mockImplementation((items: Record<string, unknown>) => {
    Object.assign(localStore, items);
    return Promise.resolve();
  });

const Browser = {
  runtime: {
    sendMessage: jest.fn(),
    onMessage: {
      addListener: jest.fn(),
    },
    onInstalled: {
      addListener: jest.fn(),
    },
  },
  storage: {
    sync: {
      get: mockStorageSyncGet,
      set: jest.fn(),
    },
    local: {
      get: mockStorageLocalGet,
      set: mockStorageLocalSet,
    },
  },
  cookies: {
    onChanged: {
      addListener: jest.fn(),
    },
    set: jest.fn().mockImplementation(() =>
      Promise.resolve({
        name: 'ZAP',
        value: 'Proxy',
        path: '/',
        domain: 'example.com',
      })
    ),
  },
  action: {
    onClicked: {
      addListener: jest.fn(),
    },
  },
  tabs: {
    get: jest.fn().mockResolvedValue({}),
    query: jest.fn(),
    sendMessage: jest.fn(),
    onCreated: {
      addListener: jest.fn(),
    },
    onUpdated: {
      addListener: jest.fn(),
    },
    onRemoved: {
      addListener: jest.fn(),
    },
  },
};

export default Browser;
