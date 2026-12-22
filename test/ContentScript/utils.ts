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
import http from 'http';
import fs, {readdirSync} from 'fs';
import path from 'path';
import {By, until, WebDriver, WebElement} from 'selenium-webdriver';
import {ZapServer} from './ZapServer';
import {BaseDriver} from '../drivers/BaseDriver';

const TIMEOUT = 2000;

function streamResponse(
  filePath: string,
  response: http.ServerResponse<http.IncomingMessage>,
  headers: http.OutgoingHttpHeaders = {}
): void {
  const fileStream = fs.createReadStream(filePath);
  response.writeHead(200, {'Content-Type': 'text/html', ...headers});
  fileStream.pipe(response);
}

export function getStaticHttpServer(): http.Server {
  return http.createServer((request, response) => {
    const baseUrl = new URL(`http://localhost${request.url}`);
    const url = baseUrl.pathname;

    if (url.startsWith('/redirect/')) {
      response.writeHead(302, {Location: '/webpages/interactions.html'});
      response.end();
      return;
    }

    const filePath = path.join(__dirname, url);

    fs.promises
      .access(filePath, fs.constants.F_OK)
      .then(() => {
        let delay = 0;
        if (baseUrl.searchParams.has('delay')) {
          delay = Number(baseUrl.searchParams.get('delay')) || 1000;
        }
        // Severs the page from the window that opened it
        const headers: http.OutgoingHttpHeaders = baseUrl.searchParams.has(
          'coop'
        )
          ? {'Cross-Origin-Opener-Policy': 'same-origin'}
          : {};
        setTimeout((): void => {
          streamResponse(filePath, response, headers);
        }, delay);
      })
      .catch((err: NodeJS.ErrnoException | null) => {
        response.writeHead(404, {'Content-Type': 'text/plain'});
        response.end(`Error : ${err}`);
      });
  });
}

export function reportEvent(eventName: string, url: string): object {
  const data = {
    action: {action: 'reportEvent'},
    body: {
      eventJson: {
        timestamp: 'TIMESTAMP',
        eventName,
        url,
        count: 1,
      },
      apikey: 'not set',
    },
  };
  return data;
}

export function reportObject(
  type: string,
  tagName: string,
  id: string,
  nodeName: string,
  url: string,
  href: string | undefined,
  text: string,
  extras?: {
    tagType?: string;
    interactable?: {visible: boolean; enabled: boolean; pointer: boolean};
    elementLocator?: {type: string; element: string};
  }
): object {
  const data = {
    action: {action: 'reportObject'},
    body: {
      objectJson: {
        timestamp: 'TIMESTAMP',
        type,
        tagName,
        id,
        nodeName,
        url,
        href,
        text,
        tagType: extras?.tagType,
        formId: extras?.formId,
        interactable: extras?.interactable,
        elementLocator: extras?.elementLocator,
      },
      apikey: 'not set',
    },
  };
  if (href === undefined) {
    delete data.body.objectJson.href;
  }
  if (extras?.tagType === undefined) {
    delete data.body.objectJson.tagType;
  }
  if (extras?.interactable === undefined) {
    delete data.body.objectJson.interactable;
  }
  if (extras?.elementLocator === undefined) {
    delete data.body.objectJson.elementLocator;
  }
  if (extras?.formId === undefined) {
    delete data.body.objectJson.formId;
  }
  return data;
}

export function reportZestStatementComment(): object {
  const data = {
    action: {
      action: 'reportZestStatement',
    },
    body: {
      statementJson: {
        index: 1,
        enabled: true,
        elementType: 'ZestComment',
        comment: 'Recorded by comment',
      },
      apikey: 'not set',
    },
  };
  return data;
}

export function reportZestStatementLaunch(url: string): object {
  const data = {
    action: {action: 'reportZestStatement'},
    body: {
      statementJson: {
        windowHandle: 'windowHandle1',
        browserType: 'browser',
        url,
        capabilities: '',
        headless: false,
        index: 2,
        enabled: true,
        elementType: 'ZestClientLaunch',
      },
      apikey: 'not set',
    },
  };
  return data;
}

export function reportZestStatementClose(
  index: number,
  windowHandle = 'windowHandle1'
): object {
  const data = {
    action: {action: 'reportZestStatement'},
    body: {
      statementJson: {
        windowHandle,
        index,
        sleepInSeconds: 0,
        enabled: true,
        elementType: 'ZestClientWindowClose',
      },
      apikey: 'not set',
    },
  };
  return data;
}

function reportZestStatement(
  index: number,
  elementType: string,
  element: string,
  value: string | undefined = undefined,
  statementType = 'id',
  wait = 5000,
  windowHandle = 'windowHandle1',
  shadowPath: string[] = []
): object {
  const data = {
    action: {action: 'reportZestStatement'},
    body: {
      statementJson: {
        windowHandle,
        type: statementType,
        element,
        index,
        waitForMsec: wait,
        enabled: true,
        elementType,
        value,
        ...(shadowPath.length > 0 && {shadowPath}),
      },
      apikey: 'not set',
    },
  };
  if (value === undefined) {
    delete data.body.statementJson.value;
  }
  return data;
}

export function reportZestStatementScrollTo(
  index: number,
  element: string,
  statementType = 'id',
  wait = 5000,
  windowHandle = 'windowHandle1',
  shadowPath: string[] = []
): object {
  return reportZestStatement(
    index,
    'ZestClientElementScrollTo',
    element,
    undefined,
    statementType,
    wait,
    windowHandle,
    shadowPath
  );
}

export function reportZestStatementClick(
  index: number,
  element: string,
  statementType = 'id',
  wait = 5000,
  windowHandle = 'windowHandle1',
  shadowPath: string[] = []
): object {
  return reportZestStatement(
    index,
    'ZestClientElementClick',
    element,
    undefined,
    statementType,
    wait,
    windowHandle,
    shadowPath
  );
}

export function reportZestStatementClear(
  index: number,
  element: string,
  statementType = 'id',
  windowHandle = 'windowHandle1'
): object {
  return {
    action: {action: 'reportZestStatement'},
    body: {
      statementJson: {
        windowHandle,
        type: statementType,
        element,
        index,
        enabled: true,
        elementType: 'ZestClientElementClear',
      },
      apikey: 'not set',
    },
  };
}

export function reportZestStatementSubmit(
  index: number,
  element: string,
  statementType = 'id',
  wait = 5000,
  windowHandle = 'windowHandle1',
  shadowPath: string[] = []
): object {
  return reportZestStatement(
    index,
    'ZestClientElementSubmit',
    element,
    undefined,
    statementType,
    wait,
    windowHandle,
    shadowPath
  );
}

export function reportZestStatementSendKeys(
  index: number,
  element: string,
  value: string,
  statementType = 'id',
  wait = 5000,
  windowHandle = 'windowHandle1',
  shadowPath: string[] = []
): object {
  return reportZestStatement(
    index,
    'ZestClientElementSendKeys',
    element,
    value,
    statementType,
    wait,
    windowHandle,
    shadowPath
  );
}

export function reportZestStatementSwitchToFrame(
  index: number,
  frameIndex: number,
  frameName: string,
  windowHandle = 'windowHandle1'
): object {
  const data = {
    action: {
      action: 'reportZestStatement',
    },
    body: {
      statementJson: {
        windowHandle,
        frameIndex,
        frameName,
        parent: frameIndex === -1 && frameName === '',
        index,
        enabled: true,
        elementType: 'ZestClientSwitchToFrame',
      },
      apikey: 'not set',
    },
  };
  return data;
}

export function reportZestStatementSleep(
  index: number,
  milliseconds = 10000
): object {
  return {
    action: {action: 'reportZestStatement'},
    body: {
      statementJson: {
        milliseconds,
        index,
        enabled: true,
        elementType: 'ZestActionSleep',
      },
      apikey: 'not set',
    },
  };
}

export function reportZestStatementWindowHandle(
  index: number,
  windowHandle: string,
  url: string,
  regex = true
): object {
  return {
    action: {action: 'reportZestStatement'},
    body: {
      statementJson: {
        windowHandle,
        url,
        regex,
        index,
        enabled: true,
        elementType: 'ZestClientWindowHandle',
      },
      apikey: 'not set',
    },
  };
}

/**
 * Waits for a window that is not one of the known ones, e.g. a popup opened
 * by the page, and switches to it once it has loaded.
 * @returns the handle of the new window.
 */
export async function switchToNewWindow(
  wd: WebDriver,
  knownHandles: string[]
): Promise<string> {
  let handle = '';
  await wd.wait(async () => {
    const found = (await wd.getAllWindowHandles()).find(
      (h) => !knownHandles.includes(h)
    );
    handle = found ?? '';
    return found !== undefined;
  }, 10000);
  await wd.switchTo().window(handle);
  await wd.wait(
    () => wd.executeScript('return document.readyState == "complete"'),
    TIMEOUT
  );
  return handle;
}

/**
 * Waits for a replay started from the script view to finish.
 * @returns the classes of the statement rows, which show how each one ran.
 */
export async function replayFinished(
  wd: WebDriver,
  timeout = 90000
): Promise<string[]> {
  await wd.wait(async () => {
    const message = await wd.findElement(By.id('script-message')).getText();
    return (
      message === 'Script completed successfully' || message === 'Script failed'
    );
  }, timeout);
  const rows = await wd.findElements(By.css('#script-body tr'));
  return Promise.all(rows.map((row) => row.getAttribute('class')));
}

export async function eventsProcessed(delay = TIMEOUT): Promise<void> {
  return new Promise((f) => {
    setTimeout(f, delay);
  });
}

export async function pageLoaded(
  wd: WebDriver,
  timeout = TIMEOUT
): Promise<void> {
  await wd.wait(
    () => wd.executeScript('return document.readyState == "complete"'),
    timeout
  );
}

export async function focus(wd: WebDriver, element: WebElement): Promise<void> {
  await wd.executeScript('arguments[0].focus();', element);
}

export async function enableZapEvents(
  server: ZapServer,
  driver: BaseDriver
): Promise<void> {
  server.setRecordZapEvents(true);
  await driver.setEnable(true);
}

export async function closeServer(_server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    _server.close();
    _server.closeAllConnections();
    resolve();
  });
}

export function downloadScriptName(dir: string): string {
  return readdirSync(dir, {withFileTypes: true}).filter(
    (item) => !item.isDirectory()
  )[0].name;
}

export function readDownloadedScript(dir: string): string {
  return fs.readFileSync(path.join(dir, downloadScriptName(dir)), 'utf8');
}

/**
 * Sorts reports into a stable order so they can be compared regardless of the
 * order they arrived in. The extension sends each object/event report as its
 * own request without waiting for the previous one, so they can reach the
 * server in any order.
 */
export function inAnyOrder(reports: object[]): object[] {
  // Sort by the JSON with the keys sorted, so that the order does not depend on the order the keys
  // were added in, which differs between the reports sent and the expected ones.
  const sortKey = (report: object): string =>
    JSON.stringify(report, (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
          )
        : value
    );
  return [...reports].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

/**
 * Runs the assertion after the events have had the usual time to be processed,
 * then keeps retrying it until it passes or the timeout is reached, to allow
 * for slow machines (e.g. CI). It never runs earlier than a plain
 * eventsProcessed() would, so that tests that check something is not reported
 * still give it the time to be reported.
 */
export async function expectEventually(
  assertion: () => void | Promise<void>,
  timeout = 15000,
  minWait = TIMEOUT
): Promise<void> {
  const start = Date.now();
  await eventsProcessed(minWait);
  for (;;) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await assertion();
      return;
    } catch (e) {
      if (Date.now() - start >= timeout) {
        throw e;
      }
    }
    // eslint-disable-next-line no-await-in-loop
    await eventsProcessed(100);
  }
}

/**
 * Waits for the script name typed in the popup to be stored, by reading it in
 * another popup. The popup stores it as it is typed, so leaving the popup
 * straight away could lose the last characters.
 */
export async function waitForStoredScriptName(
  driver: BaseDriver,
  name: string
): Promise<void> {
  const wd = await driver.getWebDriver();
  const original = await wd.getWindowHandle();
  const popupUrl = await driver.getPopupURL();
  await wd.wait(async () => {
    await wd.switchTo().newWindow('tab');
    try {
      await wd.get(popupUrl);
      await pageLoaded(wd);
      // The popup fills in the name once it has read it
      await eventsProcessed(100);
      const input = await wd.findElement(By.id('script-name-input'));
      return (await input.getAttribute('value')) === name;
    } finally {
      await wd.close();
      await wd.switchTo().window(original);
    }
  }, 10000);
}

/**
 * Waits for the page to be loaded and for the extension to start recording in
 * it, which happens after the page has loaded: interacting with the page before
 * that would not be recorded.
 */
export async function recordingStarted(
  wd: WebDriver,
  timeout = 10000
): Promise<void> {
  await pageLoaded(wd, timeout);
  // Added once the listeners that record the interactions are in place
  await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')), timeout);
}
