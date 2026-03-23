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

/*
  With the split incognito mode (Chrome) the incognito windows get their own
  background, so each has its own recording and script. The items of the
  recording of incognito are kept in the session storage, so that they are not
  synced nor kept once the browser is closed, and under other keys in case that
  storage is shared.
  With the spanning mode (Firefox) there is a single background, so a single
  recording and script.
*/

const PROFILE_KEYS = new Set([
  'zaprecordingactive',
  'initScript',
  'loginUrl',
  'startTime',
  'downloadScript',
  'zapscriptname',
  'zestStatements',
  'zestCurIndex',
  'zestWindowState',
]);

const INCOGNITO_PREFIX = 'incognito.';

const SESSION_AREA = 'session';

type Items = Record<string, unknown>;

type Changes = Record<string, Browser.Storage.StorageChange>;

let splitMode: boolean | undefined;

/**
 * Tells whether the extension is in the split incognito mode, in which the
 * normal and incognito windows each have their own recording and script.
 */
function isSplitMode(): boolean {
  if (splitMode === undefined) {
    try {
      splitMode =
        typeof Browser.runtime.getManifest === 'function' &&
        (Browser.runtime.getManifest() as {incognito?: string}).incognito ===
          'split';
    } catch {
      splitMode = false;
    }
  }
  return splitMode;
}

/**
 * Tells whether the caller is in the incognito profile of the split mode, which
 * has its own recording and script.
 */
function isSeparateProfile(): boolean {
  return isSplitMode() && Browser.extension?.inIncognitoContext === true;
}

/**
 * Splits the given items into the ones kept in the session storage (the items
 * of the recording of the separate profile, under their stored keys) and the
 * others.
 */
function splitItems(items: Items): {session: Items; others: Items} {
  const session: Items = {};
  const others: Items = {};
  const separate = isSeparateProfile();
  Object.entries(items).forEach(([k, v]) => {
    if (separate && PROFILE_KEYS.has(k)) {
      session[INCOGNITO_PREFIX + k] = v;
    } else {
      others[k] = v;
    }
  });
  return {session, others};
}

async function getSession(defaults: Items): Promise<Items> {
  try {
    return await Browser.storage.session.get(defaults);
  } catch (e) {
    console.log('ZAP could not read the session storage', e);
    return defaults;
  }
}

async function get(
  area: Browser.Storage.StorageArea,
  defaults: Items
): Promise<Items> {
  const {session, others} = splitItems(defaults);
  const [fromSession, fromArea] = await Promise.all([
    Object.keys(session).length > 0 ? getSession(session) : {},
    Object.keys(others).length > 0 ? area.get(others) : {},
  ]);
  const result: Items = {...fromArea};
  Object.entries(fromSession).forEach(([k, v]) => {
    result[k.substring(INCOGNITO_PREFIX.length)] = v;
  });
  return result;
}

async function set(
  area: Browser.Storage.StorageArea,
  items: Items
): Promise<void> {
  const {session, others} = splitItems(items);
  await Promise.all([
    Object.keys(session).length > 0 ? Browser.storage.session.set(session) : 0,
    Object.keys(others).length > 0 ? area.set(others) : 0,
  ]);
}

/**
 * Like storage.sync, but with the items of the recording kept per profile.
 */
const profileSync = {
  get: (defaults: Items): Promise<Items> => get(Browser.storage.sync, defaults),
  set: (items: Items): Promise<void> => set(Browser.storage.sync, items),
};

/**
 * Like storage.local, but with the items of the recording kept per profile.
 */
const profileLocal = {
  get: (defaults: Items): Promise<Items> =>
    get(Browser.storage.local, defaults),
  set: (items: Items): Promise<void> => set(Browser.storage.local, items),
};

/**
 * The changes to the items of the profile the caller is in, under their usual
 * keys. The changes to the items of the other profile are left out.
 */
function profileChanges(changes: Changes, areaName: string): Changes {
  const separate = isSeparateProfile();
  const result: Changes = {};
  Object.entries(changes).forEach(([stored, change]) => {
    if (areaName === SESSION_AREA) {
      const key = stored.substring(INCOGNITO_PREFIX.length);
      if (
        separate &&
        stored.startsWith(INCOGNITO_PREFIX) &&
        PROFILE_KEYS.has(key)
      ) {
        result[key] = change;
      }
    } else if (!separate || !PROFILE_KEYS.has(stored)) {
      result[stored] = change;
    }
  });
  return result;
}

export {
  profileSync,
  profileLocal,
  profileChanges,
  isSplitMode,
  isSeparateProfile,
};
