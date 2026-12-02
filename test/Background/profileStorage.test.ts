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

jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    runtime: {getManifest: jest.fn()},
    extension: {inIncognitoContext: false},
    storage: {
      sync: {get: jest.fn(), set: jest.fn()},
      local: {get: jest.fn(), set: jest.fn()},
      session: {get: jest.fn(), set: jest.fn()},
    },
  },
}));

type ProfileStorage = typeof import('../../source/utils/profileStorage');

const mocks = Browser as unknown as {
  runtime: {getManifest: jest.Mock};
  extension: {inIncognitoContext: boolean};
  storage: {
    sync: {get: jest.Mock; set: jest.Mock};
    local: {get: jest.Mock; set: jest.Mock};
    session: {get: jest.Mock; set: jest.Mock};
  };
};

/**
 * Loads the module in the given profile, as the profile is only checked once.
 */
function inProfile(
  incognito: string,
  inIncognitoContext: boolean
): ProfileStorage {
  mocks.runtime.getManifest.mockReturnValue({incognito});
  mocks.extension.inIncognitoContext = inIncognitoContext;
  let loaded: ProfileStorage | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line global-require
    loaded = require('../../source/utils/profileStorage');
  });
  return loaded as ProfileStorage;
}

beforeEach(() => {
  jest.clearAllMocks();
  mocks.runtime.getManifest.mockReset();
  Object.values(mocks.storage).forEach((area) => {
    area.get.mockImplementation((defaults) => Promise.resolve(defaults));
    area.set.mockResolvedValue(undefined);
  });
});

describe('with split mode in incognito', () => {
  let storage: ProfileStorage;
  beforeEach(() => {
    storage = inProfile('split', true);
  });

  test('keeps the items of the recording in the session storage', async () => {
    await storage.profileSync.set({
      zaprecordingactive: true,
      zapurl: 'http://zap/',
    });

    expect(mocks.storage.session.set).toHaveBeenCalledWith({
      'incognito.zaprecordingactive': true,
    });
    expect(mocks.storage.sync.set).toHaveBeenCalledWith({
      zapurl: 'http://zap/',
    });
  });

  test('does not use the other storage for the recording only', async () => {
    await storage.profileLocal.set({zestStatements: ['a'], zestCurIndex: 2});

    expect(mocks.storage.local.set).not.toHaveBeenCalled();
    expect(mocks.storage.session.set).toHaveBeenCalledWith({
      'incognito.zestStatements': ['a'],
      'incognito.zestCurIndex': 2,
    });
  });

  test('reads them under the usual keys', async () => {
    mocks.storage.session.get.mockResolvedValue({
      'incognito.zestStatements': ['a'],
      'incognito.zestCurIndex': 2,
    });

    const items = await storage.profileLocal.get({
      zestStatements: [],
      zestCurIndex: 1,
    });

    expect(mocks.storage.session.get).toHaveBeenCalledWith({
      'incognito.zestStatements': [],
      'incognito.zestCurIndex': 1,
    });
    expect(mocks.storage.local.get).not.toHaveBeenCalled();
    expect(items).toEqual({zestStatements: ['a'], zestCurIndex: 2});
  });

  test('reads the others from the usual storage', async () => {
    mocks.storage.sync.get.mockResolvedValue({zapurl: 'http://zap/'});
    mocks.storage.session.get.mockResolvedValue({
      'incognito.zaprecordingactive': true,
    });

    const items = await storage.profileSync.get({
      zapurl: '',
      zaprecordingactive: false,
    });

    expect(mocks.storage.sync.get).toHaveBeenCalledWith({zapurl: ''});
    expect(items).toEqual({zapurl: 'http://zap/', zaprecordingactive: true});
  });

  test('uses the defaults if the session storage can not be read', async () => {
    mocks.storage.session.get.mockRejectedValue(new Error('Access denied'));

    const items = await storage.profileSync.get({zaprecordingactive: false});

    expect(items).toEqual({zaprecordingactive: false});
  });

  test('only reports the changes of incognito', () => {
    expect(
      storage.profileChanges(
        {
          zaprecordingactive: {newValue: false},
          zapurl: {newValue: 'http://zap/'},
        },
        'sync'
      )
    ).toEqual({zapurl: {newValue: 'http://zap/'}});
    expect(
      storage.profileChanges(
        {'incognito.zaprecordingactive': {newValue: true}},
        'session'
      )
    ).toEqual({zaprecordingactive: {newValue: true}});
  });

  test('is a separate profile', () => {
    expect(storage.isSeparateProfile()).toBe(true);
  });
});

describe('with split mode not in incognito', () => {
  let storage: ProfileStorage;
  beforeEach(() => {
    storage = inProfile('split', false);
  });

  test('uses the usual storage and keys', async () => {
    await storage.profileSync.set({zaprecordingactive: true});
    await storage.profileLocal.set({zestStatements: ['a']});

    expect(mocks.storage.sync.set).toHaveBeenCalledWith({
      zaprecordingactive: true,
    });
    expect(mocks.storage.local.set).toHaveBeenCalledWith({
      zestStatements: ['a'],
    });
    expect(mocks.storage.session.set).not.toHaveBeenCalled();
  });

  test('ignores the changes of incognito', () => {
    expect(
      storage.profileChanges(
        {'incognito.zaprecordingactive': {newValue: true}},
        'session'
      )
    ).toEqual({});
    expect(
      storage.profileChanges({zaprecordingactive: {newValue: false}}, 'sync')
    ).toEqual({zaprecordingactive: {newValue: false}});
  });

  test('is not a separate profile', () => {
    expect(storage.isSeparateProfile()).toBe(false);
  });
});

describe('with spanning mode', () => {
  test('uses the usual storage and keys even in a private window', async () => {
    const storage = inProfile('spanning', true);

    await storage.profileSync.set({zaprecordingactive: true});
    const items = await storage.profileSync.get({zapscriptname: ''});

    expect(mocks.storage.sync.set).toHaveBeenCalledWith({
      zaprecordingactive: true,
    });
    expect(mocks.storage.sync.get).toHaveBeenCalledWith({zapscriptname: ''});
    expect(mocks.storage.session.set).not.toHaveBeenCalled();
    expect(items).toEqual({zapscriptname: ''});
  });

  test('reports the changes under the usual keys in a private window', () => {
    const storage = inProfile('spanning', true);

    expect(
      storage.profileChanges(
        {
          zaprecordingactive: {newValue: true},
          zestStatements: {newValue: ['a']},
        },
        'local'
      )
    ).toEqual({
      zaprecordingactive: {newValue: true},
      zestStatements: {newValue: ['a']},
    });
    expect(
      storage.profileChanges(
        {'incognito.zaprecordingactive': {newValue: true}},
        'session'
      )
    ).toEqual({});
  });

  test('uses the usual keys if the manifest is not available', async () => {
    mocks.extension.inIncognitoContext = true;
    let storage: ProfileStorage | undefined;
    mocks.runtime.getManifest.mockImplementation(() => {
      throw new Error('Not available');
    });
    jest.isolateModules(() => {
      // eslint-disable-next-line global-require
      storage = require('../../source/utils/profileStorage');
    });

    await storage?.profileSync.set({zaprecordingactive: true});

    expect(mocks.storage.sync.set).toHaveBeenCalledWith({
      zaprecordingactive: true,
    });
  });
});
