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
import 'emoji-log';
import Browser, {Cookies, Runtime} from 'webextension-polyfill';
import {isSeparateProfile, profileLocal} from '../utils/profileStorage';
import {quoteRegex, sleep} from '../utils/util';
import {ReportedStorage} from '../types/ReportedModel';
import {ZestScript, ZestScriptMessage} from '../types/zestScript/ZestScript';
import {
  ZestStatementActionSleep,
  ZestStatementWindowClose,
  ZestStatementWindowHandle,
} from '../types/zestScript/ZestStatement';
import {
  DEFAULT_WINDOW_HANDLE,
  GET_ZEST_SCRIPT,
  IS_FULL_EXTENSION,
  LOCAL_STORAGE,
  REPORT_EVENT,
  REPORT_OBJECT,
  RESET_ZEST_SCRIPT,
  SESSION_STORAGE,
  SET_ZEST_STATEMENTS,
  STOP_RECORDING,
  ZAP_REGISTER_POPUP,
  ZEST_CLIENT_LAUNCH,
  ZEST_CLIENT_WINDOW_HANDLE,
  ZEST_SCRIPT,
} from '../utils/constants';

console.log('ZAP Service Worker 👋');

let windowHandleCounter = 1;
const popupTabHandles = new Map<number, string>();
// The tab the recording started in, never a popup even if it has an opener
let mainTabId: number | undefined;
// The window the replay is in, undefined if it was closed
let currentWindowHandle: string | undefined = DEFAULT_WINDOW_HANDLE;
// The last URL of each window, to be able to switch back to it
const windowHandleUrls = new Map<string, string>();
// Changed when the script is reset, so that a popup from before is ignored
let popupGeneration = 0;

const POPUP_WINDOW_SLEEP_MS = 10000;
// A statement sent by a popup just before it closed, e.g. for the click that
// closed it, can arrive after the tab has been removed
const POPUP_CLOSE_DELAY_MS = 500;

interface RegisterPopupMessage {
  type: string;
  url?: string;
}

function isRegisterPopupMessage(
  message: unknown
): message is RegisterPopupMessage {
  return (message as RegisterPopupMessage)?.type === ZAP_REGISTER_POPUP;
}

// Kept with the script, so that it is not lost if the background is restarted
interface WindowState {
  counter: number;
  main: number | null;
  current: string | null;
  popups: [number, string][];
  urls: [string, string][];
}

const DEFAULT_WINDOW_STATE: WindowState = {
  counter: 1,
  main: null,
  current: DEFAULT_WINDOW_HANDLE,
  popups: [],
  urls: [],
};

/*
  We check the storage on every page, so need to record which storage events we have reported to ZAP here so that we dont keep sending the same events.
*/
const reportedStorage = new Set<string>();
const zestScript = new ZestScript();
if (isSeparateProfile()) {
  // Allow incognito to record to the session
  const session = Browser.storage.session as unknown as {
    setAccessLevel?: (options: {accessLevel: string}) => Promise<void>;
  };
  session
    .setAccessLevel?.({accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS'})
    .catch((e: unknown) =>
      console.log('ZAP could not share the session storage', e)
    );
}
function resetWindowState(): void {
  windowHandleCounter = 1;
  popupTabHandles.clear();
  mainTabId = undefined;
  currentWindowHandle = DEFAULT_WINDOW_HANDLE;
  windowHandleUrls.clear();
}

function getWindowState(): WindowState {
  return {
    counter: windowHandleCounter,
    main: mainTabId ?? null,
    current: currentWindowHandle ?? null,
    popups: Array.from(popupTabHandles.entries()),
    urls: Array.from(windowHandleUrls.entries()),
  };
}

function restoreWindowState(state: WindowState): void {
  resetWindowState();
  windowHandleCounter = state.counter;
  mainTabId = state.main ?? undefined;
  currentWindowHandle = state.current ?? undefined;
  state.popups.forEach(([tabId, handle]) => popupTabHandles.set(tabId, handle));
  state.urls.forEach(([handle, url]) => windowHandleUrls.set(handle, url));
}

const restorePromise = profileLocal
  .get({
    zestStatements: [],
    zestCurIndex: 1,
    zestWindowState: DEFAULT_WINDOW_STATE,
  })
  .then((saved) => {
    zestScript.restoreStatements(
      saved.zestStatements as string[],
      saved.zestCurIndex as number
    );
    restoreWindowState({
      ...DEFAULT_WINDOW_STATE,
      ...(saved.zestWindowState as WindowState),
    });
  });

/*
  A callback URL will only be available if the browser has been launched from ZAP, otherwise call the individual endpoints
*/

function zapApiUrl(zapurl: string, action: string): string {
  if (zapurl.indexOf('/zapCallBackUrl/') > 0) {
    return zapurl;
  }
  return `${zapurl}JSON/client/action/${action}/`;
}

function getUrlFromCookieDomain(domain: string): string {
  return domain.startsWith('.')
    ? `http://${domain.substring(1)}`
    : `http://${domain}`;
}

function getCookieTabUrl(cookie: Cookies.Cookie): Promise<string> {
  const getAllTabs = Browser.tabs.query({
    currentWindow: true,
  });
  return new Promise((resolve, reject) => {
    getAllTabs
      .then((allTabs) => {
        for (const tab of allTabs) {
          if (tab.url) {
            const getAllCookiesForTab = Browser.cookies.getAll({url: tab.url});
            getAllCookiesForTab.then((cookies) => {
              for (const c of cookies) {
                if (
                  c.name === cookie.name &&
                  c.value === cookie.value &&
                  c.domain === cookie.domain &&
                  c.storeId === cookie.storeId
                ) {
                  resolve(
                    tab.url ? tab.url : getUrlFromCookieDomain(cookie.domain)
                  );
                }
              }
            });
          }
        }
      })
      .catch((error) => {
        console.error(`Could not fetch tabs: ${error.message}`);
        reject(getUrlFromCookieDomain(cookie.domain));
      });
  });
}

function reportCookies(
  cookie: Cookies.Cookie,
  zapurl: string,
  zapkey: string
): boolean {
  let cookieString = `${cookie.name}=${cookie.value}; path=${cookie.path}; domain=${cookie.domain}`;
  if (cookie.expirationDate) {
    cookieString = cookieString.concat(
      `; expires=${new Date(cookie.expirationDate * 1000).toUTCString()}`
    );
  }
  if (cookie.secure) {
    cookieString = cookieString.concat(`; secure`);
  }
  if (cookie.sameSite === 'lax' || cookie.sameSite === 'strict') {
    cookieString = cookieString.concat(`; SameSite=${cookie.sameSite}`);
  }
  if (cookie.httpOnly) {
    cookieString = cookieString.concat(`; HttpOnly`);
  }

  getCookieTabUrl(cookie)
    .then((cookieUrl) => {
      const repStorage = new ReportedStorage(
        'Cookies',
        '',
        cookie.name,
        '',
        cookieString,
        cookieUrl
      );
      const repStorStr: string = repStorage.toShortString();
      if (
        !reportedStorage.has(repStorStr) &&
        repStorage.url.startsWith('http')
      ) {
        const body = `objectJson=${encodeURIComponent(
          repStorage.toString()
        )}&apikey=${encodeURIComponent(zapkey)}`;

        fetch(zapApiUrl(zapurl, REPORT_OBJECT), {
          method: 'POST',
          body,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        });

        reportedStorage.add(repStorStr);
      }
    })
    .catch((error) => {
      console.log(error);
      return false;
    });

  return true;
}

function sendZestScriptToZAP(
  data: string,
  zapkey: string,
  zapurl: string
): void {
  if (IS_FULL_EXTENSION) {
    const body = `statementJson=${encodeURIComponent(
      data
    )}&apikey=${encodeURIComponent(zapkey)}`;
    console.log(`body = ${body}`);
    fetch(zapApiUrl(zapurl, 'reportZestStatement'), {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
  }
}

/*
  Everything that changes the script goes through this queue, so that each change and its write to storage finish before the next one starts.
  Otherwise, for example, saving edited statements could overwrite statements recorded while the save was being stored.
*/
let scriptChanges: Promise<unknown> = Promise.resolve();

function inOrder<T>(change: () => Promise<T> | T): Promise<T> {
  const result = scriptChanges.then(change);
  scriptChanges = result.catch(() => undefined);
  return result;
}

/**
 * The pattern that matches the window with the given URL: the URL without the
 * query and fragment, quoted, so that those, which change between sessions
 * (nonce, state, etc.), don't break the match.
 */
function windowUrlPattern(url?: string): string {
  try {
    const parsed = new URL(url ?? '');
    parsed.search = '';
    parsed.hash = '';
    return `${quoteRegex(parsed.href)}.*`;
  } catch {
    // Empty or invalid, match any window
    return '.*';
  }
}

function storeScript(): Promise<void> {
  return profileLocal
    .set({
      zestStatements: zestScript.getStatements(),
      zestCurIndex: zestScript.getCurIndex(),
      zestWindowState: getWindowState(),
    })
    .catch((error) => console.error(`Failed to store the script: ${error}`));
}

/**
 * Sets the window handle of a statement from a popup tab to the handle of that
 * tab. The page only knows it is in a popup if it has window.opener set, which
 * a later page in the popup might not have (e.g. it was severed with
 * Cross-Origin-Opener-Policy).
 */
function withTabWindowHandle(statement: string, tabId?: number): string {
  const handle = tabId === undefined ? undefined : popupTabHandles.get(tabId);
  if (handle === undefined) {
    return statement;
  }
  const json = JSON.parse(statement);
  if (typeof json.windowHandle !== 'string' || json.windowHandle === handle) {
    return statement;
  }
  return JSON.stringify({...json, windowHandle: handle});
}

/**
 * Adds the statement to the script and sends it to ZAP. If the statement is for
 * a different window than the one the replay is in then it first adds a window
 * handle statement to switch to that window, as ZAP replays all the windows
 * with the same browser. Must be called in order.
 * @param url the URL of the window the statement is from, if known.
 */
function addWithSwitch(
  statement: string,
  zapkey: string,
  zapurl: string,
  url?: string
): string {
  const {elementType, windowHandle} = JSON.parse(statement);
  if (typeof windowHandle === 'string') {
    if (
      elementType === ZEST_CLIENT_LAUNCH ||
      elementType === ZEST_CLIENT_WINDOW_HANDLE
    ) {
      currentWindowHandle = windowHandle;
    } else if (windowHandle !== currentWindowHandle) {
      const switchStmt = new ZestStatementWindowHandle(
        windowHandle,
        windowUrlPattern(url ?? windowHandleUrls.get(windowHandle)),
        true
      );
      sendZestScriptToZAP(
        zestScript.addStatement(switchStmt.toJSON()),
        zapkey,
        zapurl
      );
      currentWindowHandle = windowHandle;
    }
    if (url) {
      windowHandleUrls.set(windowHandle, url);
    }
  }
  const data = zestScript.addStatement(statement);
  sendZestScriptToZAP(data, zapkey, zapurl);
  return data;
}

async function handleMessage(
  request: MessageEvent,
  zapurl: string,
  zapkey: string,
  sender: Runtime.MessageSender = {}
): Promise<boolean | ZestScriptMessage> {
  await restorePromise;
  console.log(`ZAP Service worker calling ZAP on ${zapurl}`);
  console.log(zapApiUrl(zapurl, REPORT_OBJECT));
  console.log(encodeURIComponent(zapkey));
  console.log(`Type: ${request.type}`);
  console.log(`Data: ${request.data}`);
  switch (request.type) {
    case REPORT_OBJECT: {
      const repObj = JSON.parse(request.data);
      if (repObj.type === LOCAL_STORAGE || repObj.type === SESSION_STORAGE) {
        const repStorage = new ReportedStorage('', '', '', '', '', '');
        Object.assign(repStorage, repObj);
        const repStorStr = repStorage.toShortString();
        if (reportedStorage.has(repStorStr)) {
          return true;
        }
        reportedStorage.add(repStorStr);
      }
      const repObjBody = `objectJson=${encodeURIComponent(
        request.data
      )}&apikey=${encodeURIComponent(zapkey)}`;
      console.log(`body = ${repObjBody}`);
      fetch(zapApiUrl(zapurl, REPORT_OBJECT), {
        method: 'POST',
        body: repObjBody,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      break;
    }

    case REPORT_EVENT: {
      const eventBody = `eventJson=${encodeURIComponent(
        request.data
      )}&apikey=${encodeURIComponent(zapkey)}`;
      console.log(`body = ${eventBody}`);
      fetch(zapApiUrl(zapurl, REPORT_EVENT), {
        method: 'POST',
        body: eventBody,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      break;
    }

    case ZEST_SCRIPT:
      await inOrder(async () => {
        if (
          sender.tab?.id !== undefined &&
          JSON.parse(request.data).elementType === ZEST_CLIENT_LAUNCH
        ) {
          mainTabId = sender.tab.id;
        }
        addWithSwitch(
          withTabWindowHandle(request.data, sender.tab?.id),
          zapkey,
          zapurl,
          sender.tab?.url
        );
        await storeScript();
      });
      break;

    case GET_ZEST_SCRIPT:
      return inOrder(() => zestScript.getZestScript());

    case SET_ZEST_STATEMENTS:
      await inOrder(async () => {
        // Only change the script once the new one has been stored, so that if
        // storing fails the script and what is stored stay the same
        const prepared = zestScript.prepareStatements(request.data);
        await profileLocal.set({
          zestStatements: prepared.statements,
          zestCurIndex: prepared.curIndex,
        });
        zestScript.restoreStatements(prepared.statements, prepared.curIndex);
      });
      break;

    case RESET_ZEST_SCRIPT:
      await inOrder(async () => {
        zestScript.reset();
        resetWindowState();
        popupGeneration += 1;
        await storeScript();
      });
      break;

    case STOP_RECORDING:
      await inOrder(async () => {
        if (zestScript.getZestStatementCount() > 0) {
          const {zapclosewindowhandle} = await Browser.storage.sync.get({
            zapclosewindowhandle: false,
          });
          if (zapclosewindowhandle) {
            const stmt = new ZestStatementWindowClose(0);
            addWithSwitch(stmt.toJSON(), zapkey, zapurl);
          }
          resetWindowState();
          popupGeneration += 1;
          await storeScript();
        }
      });
      break;

    default:
      // Handle unknown request type
      break;
  }

  return true;
}

async function onMessageHandler(
  message: unknown,
  sender: Runtime.MessageSender
): Promise<number | ZestScriptMessage | string> {
  if (isRegisterPopupMessage(message)) {
    // Called by the content script when it detects window.opener !== null.
    // Assign a new window handle for this popup tab if not already registered.
    const tabId = sender.tab?.id;
    if (tabId === undefined) {
      return DEFAULT_WINDOW_HANDLE;
    }
    await restorePromise;
    // Answered straight away, as the page waits for it to start recording
    const known = popupTabHandles.get(tabId);
    if (known !== undefined) {
      return known;
    }
    const popupUrl = typeof message.url === 'string' ? message.url : '';
    const items = await Browser.storage.sync.get({
      zapurl: 'http://zap/',
      zapkey: 'not set',
    });
    // In order with the statements recorded in the pages and with resets
    return inOrder(async () => {
      // Registered while waiting, e.g. by a reload
      const cached = popupTabHandles.get(tabId);
      if (cached !== undefined) {
        return cached;
      }
      // A later page of the window the recording started in, e.g. a redirect
      if (tabId === mainTabId) {
        return DEFAULT_WINDOW_HANDLE;
      }
      windowHandleCounter += 1;
      const handle = `windowHandle${windowHandleCounter}`;
      popupTabHandles.set(tabId, handle);
      if (popupUrl) {
        windowHandleUrls.set(handle, popupUrl);
      }

      // Sleep first, to give the popup time to open, then ZestClientWindowHandle
      // so that ZAP can find the popup by its URL, and switch to it, before
      // replaying its interactions.
      const sleepStmt = new ZestStatementActionSleep(POPUP_WINDOW_SLEEP_MS);
      const sleepStmtData = zestScript.addStatement(sleepStmt.toJSON());
      const stmt = new ZestStatementWindowHandle(
        handle,
        windowUrlPattern(popupUrl),
        true
      );
      const stmtData = zestScript.addStatement(stmt.toJSON());
      // Finding the window also switches to it
      currentWindowHandle = handle;
      sendZestScriptToZAP(
        sleepStmtData,
        items.zapkey as string,
        items.zapurl as string
      );
      sendZestScriptToZAP(
        stmtData,
        items.zapkey as string,
        items.zapurl as string
      );
      await storeScript();
      return handle;
    });
  }
  const msg = message as MessageEvent;
  let val: number | ZestScriptMessage = 2;
  const items = await Browser.storage.sync.get({
    zapurl: 'http://zap/',
    zapkey: 'not set',
  });
  const result = await handleMessage(
    msg,
    items.zapurl as string,
    items.zapkey as string,
    sender
  );
  if (!(typeof result === 'boolean')) {
    val = result;
  }
  return Promise.resolve(val);
}

function cookieChangeHandler(
  changeInfo: Cookies.OnChangedChangeInfoType
): void {
  Browser.storage.sync
    .get({
      zapurl: 'http://zap/',
      zapkey: 'not set',
    })
    .then((items) => {
      reportCookies(
        changeInfo.cookie,
        items.zapurl as string,
        items.zapkey as string
      );
    });
}

Browser.runtime.onMessage.addListener(onMessageHandler);

Browser.tabs.onRemoved.addListener(async (tabId) => {
  await restorePromise;
  const handle = popupTabHandles.get(tabId);
  if (!handle) return;

  const generation = popupGeneration;
  await sleep(POPUP_CLOSE_DELAY_MS);
  if (generation !== popupGeneration) {
    return;
  }
  const items = await Browser.storage.sync.get({
    zapurl: 'http://zap/',
    zapkey: 'not set',
  });
  await inOrder(async () => {
    // Kept until now, for the statements the popup sent before closing
    if (popupTabHandles.get(tabId) !== handle) {
      return;
    }
    popupTabHandles.delete(tabId);
    const stmt = new ZestStatementWindowClose(0, handle);
    // ZAP closes the window it is in, so it might need to switch to it first
    addWithSwitch(
      stmt.toJSON(),
      items.zapkey as string,
      items.zapurl as string
    );
    currentWindowHandle = undefined;
    windowHandleUrls.delete(handle);
    await storeScript();
  });
});

if (IS_FULL_EXTENSION) {
  Browser.action.onClicked.addListener((_tab: Browser.Tabs.Tab) => {
    Browser.runtime.openOptionsPage();
  });

  Browser.cookies.onChanged.addListener(cookieChangeHandler);

  Browser.runtime.onInstalled.addListener((): void => {
    console.emoji('🦄', 'extension installed');
  });
}

export {reportCookies};
