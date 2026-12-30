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
import * as http from 'http';
import {By, Key, until, WebDriver, WebElement} from 'selenium-webdriver';
import {dir, DirectoryResult, setGracefulCleanup} from 'tmp-promise';
import {HTTPPORT, JSONPORT, BROWSERNAME} from './constants';
import {ZapServer} from './ZapServer';
import {BaseDriver} from '../drivers/BaseDriver';
import {ChromeDriver} from '../drivers/ChromeDriver';
import {EdgeDriver} from '../drivers/EdgeDriver';
import {FirefoxDriver} from '../drivers/FirefoxDriver';
import {
  closeServer,
  getStaticHttpServer,
  reportEvent,
  reportObject,
  reportZestStatementClear,
  reportZestStatementClick,
  reportZestStatementClose,
  reportZestStatementComment,
  reportZestStatementLaunch,
  reportZestStatementScrollTo,
  reportZestStatementSendKeys,
  reportZestStatementSubmit,
  reportZestStatementSwitchToFrame,
  reportZestStatementSleep,
  reportZestStatementWindowHandle,
  replayFinished,
  switchToNewWindow,
  eventsProcessed,
  enableZapEvents,
  pageLoaded,
  focus,
  downloadScriptName,
  readDownloadedScript,
  inAnyOrder,
  expectEventually,
  waitForStoredScriptName,
  recordingStarted,
} from './utils';
import {DEFAULT_STATEMENT_DELAY} from '../../source/types/zestScript/ZestScript';

const testif = (condition: boolean): jest.It => (condition ? it : it.skip);

function integrationTests(
  browserName: string,
  _HTTPPORT: number,
  _JSONPORT: number
): void {
  let downloadsDir: DirectoryResult;
  let server: ZapServer;
  let httpServer: http.Server;
  const actualData = new Array<object>();
  let driver: BaseDriver;

  beforeEach(async () => {
    setGracefulCleanup();
    downloadsDir = await dir({
      prefix: 'zap-browser-extension',
      unsafeCleanup: true,
    });
    const downloadsDirPath = downloadsDir.path;

    actualData.length = 0;
    if (browserName === BROWSERNAME.FIREFOX) {
      driver = new FirefoxDriver(downloadsDirPath);
    } else if (browserName === BROWSERNAME.CHROME) {
      driver = new ChromeDriver(downloadsDirPath);
    } else {
      driver = new EdgeDriver(downloadsDirPath);
    }
    httpServer = getStaticHttpServer();
    httpServer.listen(_HTTPPORT, () => {});
    server = new ZapServer(actualData, _JSONPORT);
    await driver.configureExtension(_JSONPORT);
    // The first start of the browser (and its driver) can be slow in CI
  }, 120000);

  afterEach(async () => {
    await Promise.allSettled([
      driver?.close(),
      server?.close(),
      closeServer(httpServer),
    ]);
    await downloadsDir?.cleanup();
  });

  test('Should load extension into browser', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/integrationTest.html`);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual(
        // Firefox and Chrome get some events in different order.
        expect.arrayContaining([
          reportEvent(
            'pageLoad',
            'http://localhost:1801/webpages/integrationTest.html'
          ),
          reportObject(
            'nodeAdded',
            'A',
            '',
            'A',
            'http://localhost:1801/webpages/integrationTest.html',
            'http://localhost:1801/webpages/integrationTest.html#test',
            'Link',
            {
              elementLocator: {type: 'cssSelector', element: 'body > a'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportObject(
            'localStorage',
            '',
            'localzapurl',
            '',
            'http://localhost:1801/webpages/integrationTest.html',
            undefined,
            'http://localhost:8080/'
          ),
          reportObject(
            'localStorage',
            '',
            'localzapenable',
            '',
            'http://localhost:1801/webpages/integrationTest.html',
            undefined,
            'true'
          ),
        ])
      );
    });
  });

  describe('Should Report elementLocator', () => {
    test('for form in order by name > index', async () => {
      // Given
      await enableZapEvents(server, driver);
      const wd = await driver.getWebDriver();
      const pageUrl = `http://localhost:${_HTTPPORT}/webpages/locators/form.html`;
      // When
      await wd.get(pageUrl);
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual(
          expect.arrayContaining([
            reportObject(
              'nodeAdded',
              'FORM',
              '',
              'FORM',
              pageUrl,
              undefined,
              '',
              {
                formId: 0,
                elementLocator: {type: 'xpath', element: "//form[@name='A']"},
                interactable: {visible: true, enabled: true, pointer: false},
              }
            ),
            reportObject(
              'nodeAdded',
              'FORM',
              '',
              'FORM',
              pageUrl,
              undefined,
              '',
              {
                formId: 1,
                elementLocator: {type: 'xpath', element: '//form[2]'},
                interactable: {visible: true, enabled: true, pointer: false},
              }
            ),
          ])
        );
      });
    });

    test('for input in order by label > default', async () => {
      // Given
      await enableZapEvents(server, driver);
      const wd = await driver.getWebDriver();
      const pageUrl = `http://localhost:${_HTTPPORT}/webpages/locators/input.html`;
      // When
      await wd.get(pageUrl);
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual(
          expect.arrayContaining([
            reportObject(
              'nodeAdded',
              'INPUT',
              'id',
              'INPUT',
              pageUrl,
              undefined,
              '1',
              {
                elementLocator: {
                  type: 'xpath',
                  element: "//input[@id=//label[text()='Label']/@for]",
                },
                interactable: {visible: true, enabled: true, pointer: false},
                tagType: 'text',
              }
            ),
          ])
        );
      });
    });

    test('for a in order by default > xpath text > default xpath', async () => {
      // Given
      await enableZapEvents(server, driver);
      const wd = await driver.getWebDriver();
      const pageUrl = `http://localhost:${_HTTPPORT}/webpages/locators/a.html`;
      // When
      await wd.get(pageUrl);
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual(
          expect.arrayContaining([
            reportObject(
              'nodeAdded',
              'A',
              '',
              'A',
              pageUrl,
              `${pageUrl}#1`,
              'By text',
              {
                elementLocator: {
                  type: 'xpath',
                  element: "//a[text()='By text']",
                },
                interactable: {visible: true, enabled: true, pointer: true},
              }
            ),
          ])
        );
      });
    });

    test('by default in order by id > className > cssSelector > xpath', async () => {
      // Given
      await enableZapEvents(server, driver);
      const wd = await driver.getWebDriver();
      const pageUrl = `http://localhost:${_HTTPPORT}/webpages/locators/default.html`;
      // When
      await wd.get(pageUrl);
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual(
          expect.arrayContaining([
            reportObject(
              'nodeAdded',
              'DIV',
              'by-id',
              'DIV',
              pageUrl,
              undefined,
              'By ID',
              {
                elementLocator: {type: 'id', element: 'by-id'},
                interactable: {visible: true, enabled: true, pointer: true},
              }
            ),
            reportObject(
              'nodeAdded',
              'DIV',
              '',
              'DIV',
              pageUrl,
              undefined,
              'By class',
              {
                elementLocator: {type: 'className', element: 'unique-class'},
                interactable: {visible: true, enabled: true, pointer: true},
              }
            ),
            reportObject(
              'nodeAdded',
              'DIV',
              '',
              'DIV',
              pageUrl,
              undefined,
              'By css',
              {
                elementLocator: {
                  type: 'cssSelector',
                  element: 'body > div > div',
                },
                interactable: {visible: true, enabled: true, pointer: true},
              }
            ),
            reportObject(
              'nodeAdded',
              'DIV',
              '',
              'DIV',
              pageUrl,
              undefined,
              'By xpath',
              {
                elementLocator: {
                  type: 'xpath',
                  element: '/html/body/div[4]',
                },
                interactable: {visible: true, enabled: true, pointer: true},
              }
            ),
          ])
        );
      });
    });
  });

  test.skip('Should init script for page accessed before starting recorder', async () => {
    // Given / When
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/linkedpage3.html`);
    await driver.toggleRecording();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/linkedpage3.html'
        ),
      ]);
    });
  });

  test('Should init script once for several opened pages', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/linkedpage1.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('click')).click();
    await wd.wait(until.urlContains('linkedpage2.html'));
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/linkedpage1.html'
        ),
        reportZestStatementScrollTo(3, 'click'),
        reportZestStatementClick(4, 'click'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should Disable Extension', async () => {
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    // Then
    await expectEventually(() => {
      expect(actualData).toStrictEqual([]);
    });
  });

  test('Should miss redirection', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/redirect/`);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
      ]);
    });
  });

  test('Should record login URL', async () => {
    // Given / When
    await driver.toggleRecording(
      `http://localhost:${_HTTPPORT}/webpages/interactions.html`
    );
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
      ]);
    });
  });

  test('Should record login URL even if redirection', async () => {
    // Given / When
    await driver.toggleRecording(`http://localhost:${_HTTPPORT}/redirect/`);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch('http://localhost:1801/redirect/'),
      ]);
    });
  });

  test('Should record click', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'click'),
        reportZestStatementClick(4, 'click'),
      ]);
    });
  });

  /**
   * Stops the recording and runs it in the Script View, in a new window or tab. Returns the state
   * of the rows and the result read in the window of the replayed page.
   */
  async function replayRecording(
    mode: string,
    pageUrl: string,
    readResult: (wd: WebDriver) => Promise<string>,
    timeout?: number
  ): Promise<{rows: string[]; result: string}> {
    const wd = await driver.getWebDriver();
    await driver.toggleRecording();
    await eventsProcessed(500);
    // So that the replay can only use the windows it opens
    const recorded = await wd.getAllWindowHandles();
    await wd.switchTo().newWindow('tab');
    const scriptView = await wd.getWindowHandle();
    for (const handle of recorded) {
      await wd.switchTo().window(handle);
      await wd.close();
    }
    await wd.switchTo().window(scriptView);
    await wd.get(await driver.getScriptViewURL());
    await wd.wait(
      until.elementIsEnabled(wd.findElement(By.id('run-btn'))),
      10000
    );
    await wd.findElement(By.css(`#run-mode option[value="${mode}"]`)).click();
    await wd.findElement(By.id('run-btn')).click();
    const rows = await replayFinished(wd, timeout);
    let result = '';
    for (const handle of await wd.getAllWindowHandles()) {
      await wd.switchTo().window(handle);
      if ((await wd.getCurrentUrl()) === pageUrl) {
        result = await readResult(wd);
      }
    }
    return {rows, result};
  }

  /** The state of the rows of the Script View. */
  function states(rows: string[]): string[] {
    return rows.map(
      (row) =>
        ['ok', 'skipped', 'failed'].find((s) => row.split(' ').includes(s)) ??
        row
    );
  }

  /** The statements of the elements with the given ids in the shadow path, or in the document. */
  function inShadow(shadowPath: string[]): {
    scrollTo(index: number, id: string): object;
    click(index: number, id: string): object;
    sendKeys(index: number, id: string, value: string): object;
    submit(index: number, id: string): object;
  } {
    const inRoot = shadowPath.length > 0;
    const type = inRoot ? 'cssSelector' : 'id';
    const el = (id: string): string => (inRoot ? `#${id}` : id);
    return {
      scrollTo: (i, id) =>
        reportZestStatementScrollTo(
          i,
          el(id),
          type,
          5000,
          'windowHandle1',
          shadowPath
        ),
      click: (i, id) =>
        reportZestStatementClick(
          i,
          el(id),
          type,
          5000,
          'windowHandle1',
          shadowPath
        ),
      sendKeys: (i, id, value) =>
        reportZestStatementSendKeys(
          i,
          el(id),
          value,
          type,
          5000,
          'windowHandle1',
          shadowPath
        ),
      submit: (i, id) =>
        reportZestStatementSubmit(
          i,
          el(id),
          type,
          5000,
          'windowHandle1',
          shadowPath
        ),
    };
  }

  /** Starts recording and opens the page, once the recorder is ready. */
  async function recordPage(pageUrl: string): Promise<WebDriver> {
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(pageUrl);
    await recordingStarted(wd);
    return wd;
  }

  /** Expects the statements recorded after the launch of the page. */
  async function expectRecorded(
    pageUrl: string,
    statements: object[]
  ): Promise<void> {
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(pageUrl),
        ...statements,
      ]);
    });
  }

  /** Waits for the host to have (at least) the given height, its roots are populated. */
  async function hostWithHeight(
    wd: WebDriver,
    id: string,
    height: number
  ): Promise<WebElement> {
    const host = await wd.wait(until.elementLocated(By.id(id)), 10000);
    await wd.wait(async () => (await host.getRect()).height >= height, 10000);
    return host;
  }

  // The interactions with the shadow DOM test pages, shared by the tests that record and replay
  // them. The elements in closed roots are not reachable, the pointer or the keyboard is used.

  /**
   * Types in the input in the top half of a host and clicks the button in the bottom half of the
   * same or another host.
   */
  async function typeAndClick(
    wd: WebDriver,
    inputHostId = 'host0',
    buttonHostId = inputHostId
  ): Promise<void> {
    const inputHost = await hostWithHeight(wd, inputHostId, 60);
    const buttonHost = await hostWithHeight(wd, buttonHostId, 60);
    await wd
      .actions()
      .move({origin: inputHost, x: 0, y: -15})
      .click()
      .sendKeys('testinput')
      .move({origin: buttonHost, x: 0, y: 15})
      .click()
      .perform();
  }

  /** Clicks the centre of the host. */
  async function clickHost(wd: WebDriver, id: string): Promise<void> {
    const host = await hostWithHeight(wd, id, 30);
    await wd.actions().move({origin: host}).click().perform();
  }

  /** Selects an option, the select with the keyboard not to open its list, checks and radio. */
  async function selectCheckAndRadio(wd: WebDriver): Promise<void> {
    // The select, the checkbox and the radio, from top to bottom.
    const host = await hostWithHeight(wd, 'host0', 90);
    await wd
      .actions()
      .sendKeys(Key.TAB, 'Audi')
      .move({origin: host, x: 0, y: 0})
      .click()
      .move({origin: host, x: 0, y: 30})
      .click()
      .perform();
  }

  /** Types in the first input, reached with the keyboard, and submits it with the return key. */
  async function typeAndSubmit(wd: WebDriver): Promise<void> {
    await hostWithHeight(wd, 'host0', 60);
    await wd.actions().sendKeys(Key.TAB, 'testinput', Key.ENTER).perform();
  }

  /** Types in the form associated custom element and clicks the submit button of its form. */
  async function typeInFaceAndSubmit(wd: WebDriver): Promise<void> {
    await clickHost(wd, 'face');
    await wd.actions().sendKeys('testinput').perform();
    await wd.findElement(By.id('submit')).click();
  }

  /** Clicks the second of the repeated custom elements. */
  async function clickSecondItem(wd: WebDriver): Promise<void> {
    await wd.findElement(By.css('x-item:nth-of-type(2)')).click();
  }

  /** Clicks the host three times, its root re-rendered after the first and replaced after the second. */
  async function clickRerendered(wd: WebDriver): Promise<void> {
    await clickHost(wd, 'host0');
    await wd.wait(until.titleIs('rendered:1'), 10000);
    await clickHost(wd, 'host0');
    await wd.wait(until.titleIs('replaced:2'), 10000);
    await clickHost(wd, 'host0');
  }

  /** Clicks the label in the top half of the host that delegates the focus and types. */
  async function clickLabelAndType(wd: WebDriver): Promise<void> {
    const host = await hostWithHeight(wd, 'host0', 60);
    await wd
      .actions()
      .move({origin: host, x: 0, y: -15})
      .click()
      .sendKeys('testinput', Key.TAB)
      .perform();
  }

  /** Focuses the host that delegates the focus and types, keyboard only. */
  async function focusHostAndType(wd: WebDriver): Promise<void> {
    const host = await hostWithHeight(wd, 'host0', 60);
    await wd.executeScript('arguments[0].focus()', host);
    await wd.actions().sendKeys('testinput', Key.TAB).perform();
  }

  /** Types in the input of the root attached later, reached with the keyboard. */
  async function typeInLateRoot(wd: WebDriver): Promise<void> {
    await wd.wait(until.titleIs('attached'), 10000);
    await wd.actions().sendKeys(Key.TAB, 'testinput', Key.TAB).perform();
  }

  /** Types in the slotted input and clicks the slotted button. */
  async function typeInSlottedAndClick(wd: WebDriver): Promise<void> {
    await wd.findElement(By.id('lightfield')).sendKeys('testinput');
    await wd.findElement(By.id('light')).click();
  }

  /** Types and clicks in the roots in the frame, then clicks in the root of the top document. */
  async function typeAndClickInFrameThenTop(wd: WebDriver): Promise<void> {
    await wd.switchTo().frame(wd.findElement(By.id('frame')));
    await typeAndClick(wd);
    await wd.switchTo().defaultContent();
    await clickHost(wd, 'top');
  }

  /** The titles of the document of the frame and of the top document. */
  async function frameAndTopTitles(wd: WebDriver): Promise<string> {
    await wd.switchTo().frame(wd.findElement(By.id('frame')));
    const frameTitle = await wd.executeScript('return document.title');
    await wd.switchTo().defaultContent();
    return `${frameTitle}|${await wd.getTitle()}`;
  }

  describe('Should record elements in shadow DOM', () => {
    const MODES = [
      ['open'],
      ['closed'],
      ['open', 'open'],
      ['closed', 'closed'],
      ['open', 'closed'],
      ['closed', 'open'],
    ];
    const CASES = [
      {name: 'before load', query: ''},
      {name: 'after load', query: '&delay=500'},
      {
        name: 'detached, added to the document later',
        query: '&detached=true',
      },
    ];

    MODES.forEach((modes) => {
      CASES.forEach(({name, query}) => {
        test(`${modes.join(' > ')} created ${name}`, async () => {
          // Given
          const shadow = inShadow(modes.map((_, i) => `#host${i}`));
          const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDom.html?modes=${modes.join(',')}${query}`;
          const wd = await recordPage(pageUrl);
          // When
          await typeAndClick(wd);
          // Then
          await expectRecorded(pageUrl, [
            shadow.scrollTo(3, 'field'),
            shadow.click(4, 'field'),
            shadow.scrollTo(5, 'field'),
            shadow.sendKeys(6, 'field', 'testinput'),
            shadow.scrollTo(7, 'button'),
            shadow.click(8, 'button'),
          ]);
          expect(await wd.getTitle()).toBe('clicked:testinput');
        });
      });
    });
  });

  describe('Should record elements in declarative shadow DOM', () => {
    [
      {host: 'host0', name: 'open root', path: ['#host0']},
      {host: 'host1', name: 'closed root', path: ['#host1']},
      {host: 'host2', name: 'closed root added after load', path: ['#host2']},
      {
        host: 'host3',
        name: 'closed root nested in open root',
        path: ['#host3', '#inner'],
      },
    ].forEach(({host, name, path}) => {
      test(name, async () => {
        // Given
        const shadow = inShadow(path);
        const pageUrl = `http://localhost:${_HTTPPORT}/webpages/declarativeShadow.html`;
        const wd = await recordPage(pageUrl);
        // When
        await clickHost(wd, host);
        // Then
        await expectRecorded(pageUrl, [
          shadow.scrollTo(3, 'button'),
          shadow.click(4, 'button'),
        ]);
        expect(await wd.getTitle()).toBe(`clicked:${host}`);
      });
    });
  });

  describe('Should record form controls in shadow DOM', () => {
    const pageUrl = (testCase: string, mode: string): string =>
      `http://localhost:${_HTTPPORT}/webpages/shadowDomControls.html?case=${testCase}&mode=${mode}`;

    // In the document (none) the same statements are expected, with other locators.
    ['none', 'open', 'closed'].forEach((mode) => {
      const shadow = inShadow(mode === 'none' ? [] : ['#host0']);

      test(`select, checkbox and radio (${mode})`, async () => {
        // Given
        const url = pageUrl('controls', mode);
        const wd = await recordPage(url);
        // When
        await selectCheckAndRadio(wd);
        // Then
        await expectRecorded(url, [
          shadow.scrollTo(3, 'cars'),
          shadow.sendKeys(4, 'cars', 'Audi'),
          shadow.scrollTo(5, 'check'),
          shadow.click(6, 'check'),
          // The change is replayed by the click, as in the document.
          shadow.scrollTo(7, 'radio'),
          shadow.click(8, 'radio'),
        ]);
        expect(await wd.getTitle()).toBe('changed:Audi:true:true');
      });

      test(`form submitted with the return key (${mode})`, async () => {
        // Given
        const url = pageUrl('form', mode);
        const wd = await recordPage(url);
        // When
        await typeAndSubmit(wd);
        // Then: not the click on the submit button that the browser does
        await expectRecorded(url, [
          shadow.scrollTo(3, 'field'),
          shadow.sendKeys(4, 'field', 'testinput'),
          shadow.scrollTo(5, 'field'),
          shadow.submit(6, 'field'),
        ]);
        expect(await wd.getTitle()).toBe('submitted:testinput');
      });
    });

    ['open', 'closed'].forEach((mode) => {
      test(`form associated custom element with ${mode} root`, async () => {
        // Given
        const shadow = inShadow(['#face']);
        const url = pageUrl('face', mode);
        const wd = await recordPage(url);
        // When
        await typeInFaceAndSubmit(wd);
        // Then
        await expectRecorded(url, [
          shadow.scrollTo(3, 'field'),
          shadow.click(4, 'field'),
          shadow.scrollTo(5, 'field'),
          shadow.sendKeys(6, 'field', 'testinput'),
          reportZestStatementScrollTo(7, 'submit'),
          reportZestStatementClick(8, 'submit'),
        ]);
        expect(await wd.getTitle()).toBe('submitted:testinput');
      });
    });
  });

  describe('Should record edge cases of shadow DOM', () => {
    const casesUrl = (testCase: string, mode: string): string =>
      `http://localhost:${_HTTPPORT}/webpages/shadowDomCases.html?case=${testCase}&mode=${mode}`;

    test('records elements in a closed root in a frame', async () => {
      // Given
      const shadow = inShadow(['#host0']);
      const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDomInFrame.html`;
      const wd = await recordPage(pageUrl);
      await wd.switchTo().frame(wd.findElement(By.id('frame')));
      // When
      await typeAndClick(wd);
      // Then
      await expectRecorded(pageUrl, [
        reportZestStatementSwitchToFrame(3, 0, ''),
        shadow.scrollTo(4, 'field'),
        shadow.click(5, 'field'),
        shadow.scrollTo(6, 'field'),
        shadow.sendKeys(7, 'field', 'testinput'),
        shadow.scrollTo(8, 'button'),
        shadow.click(9, 'button'),
      ]);
      // The title of the frame's document, not of the top one.
      expect(await wd.executeScript('return document.title')).toBe(
        'clicked:testinput'
      );
    });

    test('records elements in nested roots in a frame and then in a root of the top document', async () => {
      // Given
      const inFrame = inShadow(['#host0', '#host1']);
      const inTop = inShadow(['#top']);
      const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDomInFrame.html?modes=open,closed`;
      const wd = await recordPage(pageUrl);
      // When
      await typeAndClickInFrameThenTop(wd);
      // Then
      await expectRecorded(pageUrl, [
        reportZestStatementSwitchToFrame(3, 0, ''),
        inFrame.scrollTo(4, 'field'),
        inFrame.click(5, 'field'),
        inFrame.scrollTo(6, 'field'),
        inFrame.sendKeys(7, 'field', 'testinput'),
        inFrame.scrollTo(8, 'button'),
        inFrame.click(9, 'button'),
        reportZestStatementSwitchToFrame(10, -1, ''),
        inTop.scrollTo(11, 'button'),
        inTop.click(12, 'button'),
      ]);
      expect(await frameAndTopTitles(wd)).toBe('clicked:testinput|clicked:top');
    });

    ['open', 'closed'].forEach((mode) => {
      test(`keys typed in ${mode} root attached later are recorded`, async () => {
        // Given
        const shadow = inShadow(['#host0']);
        const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDomEdgeCases.html?case=late&mode=${mode}`;
        const wd = await recordPage(pageUrl);
        // When: reached with the keyboard, no click to find the root
        await typeInLateRoot(wd);
        // Then
        await expectRecorded(pageUrl, [
          shadow.scrollTo(3, 'field'),
          shadow.sendKeys(4, 'field', 'testinput'),
        ]);
        expect(await wd.getTitle()).toBe('changed:testinput');
      });
    });

    test('selects only the top level elements of a shadow root with :not(* > *)', async () => {
      // Given
      const wd = await driver.getWebDriver();
      await wd.get(
        `http://localhost:${_HTTPPORT}/webpages/shadowDomEdgeCases.html`
      );
      await pageLoaded(wd);
      // When
      const result = await wd.executeScript(`
        const root = document.createElement('div').attachShadow({mode: 'open'});
        root.innerHTML = '<div><div></div></div><p><span></span></p>';
        const tops = Array.from(root.querySelectorAll(':not(* > *)'));
        return tops.length === root.children.length
          && tops.every((el, i) => el === root.children[i]);
      `);
      // Then
      expect(result).toBe(true);
    });

    ['open', 'closed'].forEach((mode) => {
      test(`click on slotted content in ${mode} root is recorded once`, async () => {
        // Given
        const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDomEdgeCases.html?case=slotted&mode=${mode}`;
        const wd = await recordPage(pageUrl);
        // When
        await wd.findElement(By.id('light')).click();
        // Then
        await expectRecorded(pageUrl, [
          reportZestStatementScrollTo(3, 'light'),
          reportZestStatementClick(4, 'light'),
        ]);
        expect(await wd.getTitle()).toBe('clicked');
      });

      test(`keys typed in slotted input in ${mode} root are recorded once, in the document`, async () => {
        // Given
        const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDomEdgeCases.html?case=slotted&mode=${mode}`;
        const wd = await recordPage(pageUrl);
        // When
        await typeInSlottedAndClick(wd);
        // Then
        await expectRecorded(pageUrl, [
          reportZestStatementScrollTo(3, 'lightfield'),
          reportZestStatementSendKeys(4, 'lightfield', 'testinput'),
          reportZestStatementScrollTo(5, 'light'),
          reportZestStatementClick(6, 'light'),
        ]);
      });

      test(`click on host with ${mode} root is recorded`, async () => {
        // Given
        const pageUrl = `http://localhost:${_HTTPPORT}/webpages/shadowDomEdgeCases.html?case=host&mode=${mode}`;
        const wd = await recordPage(pageUrl);
        // When
        // The centre of the host is not covered by the content of the root.
        await wd.findElement(By.id('host0')).click();
        // Then
        await expectRecorded(pageUrl, [
          reportZestStatementScrollTo(3, 'host0'),
          reportZestStatementClick(4, 'host0'),
        ]);
        expect(await wd.getTitle()).toBe('host-clicked');
      });

      test(`click in ${mode} root of repeated custom elements with no id`, async () => {
        // Given
        const pageUrl = casesUrl('repeated', mode);
        const wd = await recordPage(pageUrl);
        // When
        await clickSecondItem(wd);
        // Then: the shortest selector that finds it
        const hostSelector = 'x-item:nth-of-type(2)';
        const shadow = inShadow([hostSelector]);
        await expectRecorded(pageUrl, [
          shadow.scrollTo(3, 'button'),
          shadow.click(4, 'button'),
        ]);
        expect(await wd.getTitle()).toBe('clicked:1');
        // The selector finds the host clicked, not the first one.
        expect(
          await wd.executeScript(
            'return document.querySelector(arguments[0]) === arguments[1]',
            hostSelector,
            await wd.findElement(By.css('x-item:nth-of-type(2)'))
          )
        ).toBe(true);
      });

      test(`elements with the same id in different ${mode} roots`, async () => {
        // Given
        const host0 = inShadow(['#host0']);
        const host1 = inShadow(['#host1']);
        const pageUrl = casesUrl('sameid', mode);
        const wd = await recordPage(pageUrl);
        // When: typed in the second root, clicked in the first
        await typeAndClick(wd, 'host1', 'host0');
        // Then
        await expectRecorded(pageUrl, [
          host1.scrollTo(3, 'field'),
          host1.click(4, 'field'),
          host1.scrollTo(5, 'field'),
          host1.sendKeys(6, 'field', 'testinput'),
          host0.scrollTo(7, 'button'),
          host0.click(8, 'button'),
        ]);
        expect(await wd.getTitle()).toBe('clicked:host0:,testinput');
      });

      test(`clicks in ${mode} root re-rendered and with the host replaced`, async () => {
        // Given
        const shadow = inShadow(['#host0']);
        const pageUrl = casesUrl('rerender', mode);
        const wd = await recordPage(pageUrl);
        // When
        await clickRerendered(wd);
        // Then
        await expectRecorded(pageUrl, [
          shadow.scrollTo(3, 'button'),
          shadow.click(4, 'button'),
          shadow.scrollTo(5, 'button'),
          shadow.click(6, 'button'),
          shadow.scrollTo(7, 'button'),
          shadow.click(8, 'button'),
        ]);
        expect(await wd.getTitle()).toBe('clicked:3');
      });

      test(`keys typed after click on ${mode} root that delegates the focus`, async () => {
        // Given
        const shadow = inShadow(['#host0']);
        const pageUrl = casesUrl('delegates', mode);
        const wd = await recordPage(pageUrl);
        // When: the label, not focusable, is the top half of the host, the input the bottom
        await clickLabelAndType(wd);
        // Then
        await expectRecorded(pageUrl, [
          shadow.scrollTo(3, 'label'),
          shadow.click(4, 'label'),
          shadow.scrollTo(5, 'field'),
          shadow.sendKeys(6, 'field', 'testinput'),
        ]);
        expect(await wd.getTitle()).toBe('changed:testinput');
      });

      test(`keys typed after focus of the host of ${mode} root that delegates the focus`, async () => {
        // Given
        const shadow = inShadow(['#host0']);
        const pageUrl = casesUrl('delegates', mode);
        const wd = await recordPage(pageUrl);
        // When: keyboard only
        await focusHostAndType(wd);
        // Then
        await expectRecorded(pageUrl, [
          shadow.scrollTo(3, 'field'),
          shadow.sendKeys(4, 'field', 'testinput'),
        ]);
        expect(await wd.getTitle()).toBe('changed:testinput');
      });
    });
  });

  describe('Should replay shadow DOM recordings', () => {
    const url = (page: string, query = ''): string =>
      `http://localhost:${_HTTPPORT}/webpages/${page}${query && `?${query}`}`;
    const title = (wd: WebDriver): Promise<string> => wd.getTitle();
    const MODES = ['open', 'closed'];

    const REPLAYS: {
      name: string;
      pageUrl: string;
      act: (wd: WebDriver) => Promise<void>;
      result: string;
      read?: (wd: WebDriver) => Promise<string>;
    }[] = [
      ...['open,closed', 'closed,open'].map((modes) => ({
        name: `nested ${modes.replace(',', ' > ')} roots`,
        pageUrl: url('shadowDom.html', `modes=${modes}`),
        act: (wd: WebDriver): Promise<void> => typeAndClick(wd),
        result: 'clicked:testinput',
      })),
      {
        name: 'nested declarative roots',
        pageUrl: url('declarativeShadow.html'),
        act: (wd: WebDriver): Promise<void> => clickHost(wd, 'host3'),
        result: 'clicked:host3',
      },
      // In the document (none) as the reference.
      ...['none', ...MODES].map((mode) => ({
        name: `select, checkbox and radio (${mode})`,
        pageUrl: url('shadowDomControls.html', `case=controls&mode=${mode}`),
        act: selectCheckAndRadio,
        result: 'changed:Audi:true:true',
      })),
      ...MODES.flatMap((mode) => [
        {
          name: `form submitted with the return key in ${mode} root`,
          pageUrl: url('shadowDomControls.html', `case=form&mode=${mode}`),
          act: typeAndSubmit,
          result: 'submitted:testinput',
        },
        {
          name: `form associated custom element with ${mode} root`,
          pageUrl: url('shadowDomControls.html', `case=face&mode=${mode}`),
          act: typeInFaceAndSubmit,
          result: 'submitted:testinput',
        },
        {
          name: `${mode} root of repeated custom elements with no id`,
          pageUrl: url('shadowDomCases.html', `case=repeated&mode=${mode}`),
          act: clickSecondItem,
          result: 'clicked:1',
        },
        {
          name: `elements with the same id in different ${mode} roots`,
          pageUrl: url('shadowDomCases.html', `case=sameid&mode=${mode}`),
          act: (wd: WebDriver): Promise<void> =>
            typeAndClick(wd, 'host1', 'host0'),
          result: 'clicked:host0:,testinput',
        },
        {
          name: `${mode} root re-rendered and with the host replaced`,
          pageUrl: url('shadowDomCases.html', `case=rerender&mode=${mode}`),
          act: clickRerendered,
          result: 'clicked:3',
        },
        {
          name: `${mode} root that delegates the focus`,
          pageUrl: url('shadowDomCases.html', `case=delegates&mode=${mode}`),
          act: focusHostAndType,
          result: 'changed:testinput',
        },
        {
          name: `${mode} root attached later`,
          pageUrl: url('shadowDomEdgeCases.html', `case=late&mode=${mode}`),
          act: typeInLateRoot,
          result: 'changed:testinput',
        },
        {
          name: `slotted content in ${mode} root`,
          pageUrl: url('shadowDomEdgeCases.html', `case=slotted&mode=${mode}`),
          act: typeInSlottedAndClick,
          result: 'clicked:testinput',
          read: async (wd: WebDriver): Promise<string> =>
            `${await wd.getTitle()}:${await wd
              .findElement(By.id('lightfield'))
              .getAttribute('value')}`,
        },
      ]),
      {
        name: 'nested roots in a frame and then a root of the top document',
        pageUrl: url('shadowDomInFrame.html', 'modes=open,closed'),
        act: typeAndClickInFrameThenTop,
        result: 'clicked:testinput|clicked:top',
        read: frameAndTopTitles,
      },
    ];

    REPLAYS.forEach(({name, pageUrl, act, result, read = title}) => {
      test(
        name,
        async () => {
          // Given
          const wd = await recordPage(pageUrl);
          await act(wd);
          await wd.switchTo().defaultContent();
          await expectEventually(async () => {
            expect(await read(wd)).toBe(result);
          });
          // When
          const replay = await replayRecording('tab', pageUrl, read);
          // Then
          expect(states(replay.rows).filter((s) => s === 'failed')).toEqual([]);
          expect(replay.result).toBe(result);
        },
        120000
      );
    });
  });

  describe('Should handle form controls shadowing form properties', () => {
    // The props used when recording and replaying, the others are covered by the reports.
    const REPLAY_PROPS = [
      'tagName',
      'nodeType',
      'parentNode',
      'ownerDocument',
      'getRootNode',
      'disabled',
      'offsetWidth',
      'offsetHeight',
      'getBoundingClientRect',
      'contains',
      'className',
      'shadowRoot',
      'openOrClosedShadowRoot',
      'requestSubmit',
      'scrollIntoView',
      'focus',
      'click',
      'dispatchEvent',
      'matches',
      'querySelectorAll',
    ];
    // The forms whose fields added after load are recorded, besides the last form, which is not
    // if any other stops the processing of the changes.
    const ADDED_PROPS = ['nodeType', 'querySelectorAll'];

    /** The props that the controls of the forms shadow, in the document and in the root. */
    async function readProps(
      wd: WebDriver
    ): Promise<{props: string[]; shadowProps: string[]}> {
      const [props, shadowProps] = (await wd.executeScript(
        'const {props, shadowProps} = document.documentElement.dataset; return [props, shadowProps];'
      )) as string[];
      return {props: props.split(','), shadowProps: shadowProps.split(',')};
    }

    const url = (query = ''): string =>
      `http://localhost:${_HTTPPORT}/webpages/formClobbering.html${query}`;

    /** The elements reported, independent of the page URL and of the reference controls. */
    function reportedElements(pageUrl: string): string[] {
      const reports = actualData
        .filter(
          (data) =>
            (data as {body?: {objectJson?: {type?: string}}}).body?.objectJson
              ?.type === 'nodeAdded'
        )
        .map((data) =>
          JSON.stringify(data).split(pageUrl).join('').split('ref-').join('')
        );
      return Array.from(new Set(reports)).sort();
    }

    async function loadAndAddFields(
      wd: WebDriver,
      pageUrl: string
    ): Promise<void> {
      await wd.get(pageUrl);
      const {props} = await readProps(wd);
      const reported = (text: string): boolean =>
        reportedElements(pageUrl).some((r) => r.includes(`"${text}"`));
      await expectEventually(() => {
        expect(reported(`Pointer ${props.length - 1}`)).toBe(true);
      });
      await wd.findElement(By.id('add-fields')).click();
      await expectEventually(() => {
        expect(reported(`Added ${props.length - 1}`)).toBe(true);
      });
    }

    test('reported', async () => {
      // Given
      await enableZapEvents(server, driver);
      const wd = await driver.getWebDriver();
      await loadAndAddFields(wd, url('?ref'));
      await eventsProcessed();
      const expected = reportedElements(url('?ref'));
      actualData.length = 0;
      // When
      await loadAndAddFields(wd, url());
      // Then
      await expectEventually(() => {
        expect(reportedElements(url())).toEqual(expected);
      });
    }, 60000);

    // WebDriver's element commands hang with some inRoot properties (e.g. parentNode), so
    // just scripts, with the DOM's own methods, and the mouse and keyboard are used.
    const FORM = `const [name, inRoot] = arguments;
      const root = inRoot ? document.getElementById('host').shadowRoot : document;
      const form = root.querySelector('form[name="' + name + '"]');`;

    async function clickForm(
      wd: WebDriver,
      name: string,
      inRoot: boolean
    ): Promise<void> {
      // Once the form stops moving, Firefox might still be scrolling to the previous input.
      const {x, y} = (await wd.executeAsyncScript(
        `${FORM}
        const done = arguments[arguments.length - 1];
        Element.prototype.scrollIntoView.call(form, {block: 'center', behavior: 'instant'});
        let top = NaN;
        const settled = () => {
          const rect = Element.prototype.getBoundingClientRect.call(form);
          if (rect.top !== top) {
            top = rect.top;
            Element.prototype.scrollIntoView.call(form, {block: 'center', behavior: 'instant'});
            requestAnimationFrame(() => requestAnimationFrame(settled));
            return;
          }
          // In the left padding, which no child overflows, to click the form itself.
          done({
            x: Math.round(rect.left + 3),
            y: Math.round(rect.top + rect.height / 2),
          });
        };
        settled();`,
        name,
        inRoot
      )) as {x: number; y: number};
      await wd.actions().move({x, y}).click().perform();
    }

    async function typeInFormAndSubmit(
      wd: WebDriver,
      name: string,
      value: string,
      inRoot: boolean
    ): Promise<void> {
      // The last, which is the one added, if any.
      await wd.executeScript(
        `${FORM}
        const inputs = Element.prototype.querySelectorAll.call(form, 'input[type=text]');
        inputs[inputs.length - 1].focus({preventScroll: true});`,
        name,
        inRoot
      );
      await wd.actions().sendKeys(value, Key.ENTER).perform();
    }

    const readLog = async (wd: WebDriver): Promise<string> =>
      String(
        await wd.executeScript('return document.documentElement.dataset.log')
      );

    test('recorded and replayed', async () => {
      // Given
      // Many statements, replayed without delay.
      await driver.setStatementDelay(0);
      const wd = await recordPage(url());
      const {props, shadowProps} = await readProps(wd);
      expect(props).toEqual(expect.arrayContaining(REPLAY_PROPS));
      const expected: string[] = [];
      const forms = [
        ...REPLAY_PROPS.map((prop) => ({name: `f-${prop}`, inRoot: false})),
        ...shadowProps.map((prop) => ({name: `s-${prop}`, inRoot: true})),
      ];
      for (const {name, inRoot} of forms) {
        await clickForm(wd, name, inRoot);
        await typeInFormAndSubmit(wd, name, `v-${name}`, inRoot);
        expected.push(`clicked:${name}`, `submitted:${name}:v-${name}`);
      }
      await wd.findElement(By.id('add-fields')).click();
      for (const prop of [...ADDED_PROPS, props[props.length - 1]]) {
        const name = `f-${prop}`;
        await typeInFormAndSubmit(wd, name, `a-${name}`, false);
        expected.push(`submitted:${name}:a-${name}`);
      }
      await expectEventually(async () => {
        expect(await readLog(wd)).toBe(expected.join(','));
      });
      // When
      // Firefox takes about a second for each statement, even without delay.
      const replay = await replayRecording('tab', url(), readLog, 300000);
      // Then
      expect(states(replay.rows).filter((s) => s === 'failed')).toEqual([]);
      expect(replay.result).toBe(expected.join(','));
    }, 450000);
  });

  test('Should record click that does not bubble', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click-no-bubble')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'click-no-bubble'),
        reportZestStatementClick(4, 'click-no-bubble'),
      ]);
    });
  });

  test('Should record click with start URL delay', async () => {
    // Given / When
    await driver.toggleRecording(
      `http://localhost:${_HTTPPORT}/webpages/interactions.html?delay=5000`
    );
    const wd = await driver.getWebDriver();
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')), 12000);
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html?delay=5000'
        ),
        reportZestStatementScrollTo(3, 'click', 'id', 10000),
        reportZestStatementClick(4, 'click', 'id', 10000),
      ]);
    });
  });

  test('Should record send keys', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('input-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-1'),
        reportZestStatementSendKeys(4, 'input-1', 'testinput'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should record send keys waiting enough', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    await eventsProcessed(5000);
    await wd.findElement(By.id('input-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'click'),
        reportZestStatementClick(4, 'click'),
        reportZestStatementScrollTo(5, 'input-1', 'id', 10000),
        reportZestStatementSendKeys(6, 'input-1', 'testinput', 'id', 10000),
        reportZestStatementScrollTo(7, 'click'),
        reportZestStatementClick(8, 'click'),
      ]);
    });
  });

  test('Should record appending existing input text', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('input-3-filled')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-3-filled'),
        reportZestStatementClear(4, 'input-3-filled'),
        reportZestStatementSendKeys(
          5,
          'input-3-filled',
          'Existing texttestinput'
        ),
        reportZestStatementScrollTo(6, 'click'),
        reportZestStatementClick(7, 'click'),
      ]);
    });
  });

  test('Should record inserting before existing input text', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    const inputElement = await wd.findElement(By.id('input-3-filled'));
    await focus(wd, inputElement);
    await inputElement.sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-3-filled'),
        reportZestStatementClear(4, 'input-3-filled'),
        reportZestStatementSendKeys(
          5,
          'input-3-filled',
          'testinputExisting text'
        ),
        reportZestStatementScrollTo(6, 'click'),
        reportZestStatementClick(7, 'click'),
      ]);
    });
  });

  test('Should record appending existing input textarea', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('textarea-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'textarea-1'),
        reportZestStatementClear(4, 'textarea-1'),
        reportZestStatementSendKeys(5, 'textarea-1', 'Existing texttestinput'),
        reportZestStatementScrollTo(6, 'click'),
        reportZestStatementClick(7, 'click'),
      ]);
    });
  });

  test('Should record inserting before existing input textarea', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    const inputElement = await wd.findElement(By.id('textarea-1'));
    await focus(wd, inputElement);
    await inputElement.sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'textarea-1'),
        reportZestStatementClear(4, 'textarea-1'),
        reportZestStatementSendKeys(5, 'textarea-1', 'testinputExisting text'),
        reportZestStatementScrollTo(6, 'click'),
        reportZestStatementClick(7, 'click'),
      ]);
    });
  });

  test('Should record clear before send keys for input with existing value', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('input-3-filled')).sendKeys('new');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-3-filled'),
        reportZestStatementClear(4, 'input-3-filled'),
        reportZestStatementSendKeys(5, 'input-3-filled', 'Existing textnew'),
        reportZestStatementScrollTo(6, 'click'),
        reportZestStatementClick(7, 'click'),
      ]);
    });
  });

  test('Should not record clear for empty input', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('input-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-1'),
        reportZestStatementSendKeys(4, 'input-1', 'testinput'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should record clear before send keys for dynamically set input value', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/dynamic-fill.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('fill-button')).click();
    const inputElement = await wd.findElement(By.id('dynamic-input'));
    await inputElement.click();
    await inputElement.sendKeys(Key.END, ' + new text');
    await wd.findElement(By.id('submit')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/dynamic-fill.html`
        ),
        reportZestStatementScrollTo(3, 'fill-button'),
        reportZestStatementClick(4, 'fill-button'),
        reportZestStatementScrollTo(5, 'dynamic-input'),
        reportZestStatementClick(6, 'dynamic-input'),
        reportZestStatementScrollTo(7, 'dynamic-input'),
        reportZestStatementClear(8, 'dynamic-input'),
        reportZestStatementSendKeys(
          9,
          'dynamic-input',
          'filled by button + new text'
        ),
        reportZestStatementScrollTo(10, 'submit'),
        reportZestStatementClick(11, 'submit'),
      ]);
    });
  });

  test('Should record input set by script without native change event', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/scripted-mask.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('masked-input')).sendKeys('12345');
    await wd.findElement(By.id('submit')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/scripted-mask.html`
        ),
        reportZestStatementScrollTo(3, 'masked-input'),
        reportZestStatementSendKeys(4, 'masked-input', '12345'),
        reportZestStatementScrollTo(5, 'submit'),
        reportZestStatementClick(6, 'submit'),
      ]);
    });
  });

  test('Should not record value set by script without user edit', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/scripted-update.html`);
    await recordingStarted(wd);
    const input = await wd.findElement(By.id('auto-input'));
    await input.click();
    await wd.wait(
      async () => (await input.getAttribute('value')) === 'set by script',
      5000
    );
    await input.sendKeys(Key.TAB);
    await wd.findElement(By.id('submit')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/scripted-update.html`
        ),
        reportZestStatementScrollTo(3, 'auto-input'),
        reportZestStatementClick(4, 'auto-input'),
        reportZestStatementScrollTo(5, 'submit'),
        reportZestStatementClick(6, 'submit'),
      ]);
    });
  });

  test('Should record final value after script handled deletion', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/scripted-update.html`);
    await recordingStarted(wd);
    await wd
      .findElement(By.id('masked-input'))
      .sendKeys('123', Key.BACK_SPACE, '4');
    await wd.findElement(By.id('submit')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/scripted-update.html`
        ),
        reportZestStatementScrollTo(3, 'masked-input'),
        reportZestStatementSendKeys(4, 'masked-input', '124'),
        reportZestStatementScrollTo(5, 'submit'),
        reportZestStatementClick(6, 'submit'),
      ]);
    });
  });

  test('Should not record scripted input when only focus moves', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/scripted-update.html`);
    await recordingStarted(wd);
    const input = await wd.findElement(By.id('masked-input'));
    await input.click();
    await input.sendKeys(Key.TAB);
    await wd.findElement(By.id('submit')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/scripted-update.html`
        ),
        reportZestStatementScrollTo(3, 'masked-input'),
        reportZestStatementClick(4, 'masked-input'),
        reportZestStatementScrollTo(5, 'submit'),
        reportZestStatementClick(6, 'submit'),
      ]);
    });
  });

  test('Should not record clear on automatically reset input', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/chat.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('chat-input')).sendKeys('hello');
    await wd.findElement(By.id('chat-send')).click();
    await wd.findElement(By.id('chat-input')).sendKeys('world');
    await wd.findElement(By.id('chat-send')).click();
    await wd.findElement(By.id('chat-input')).sendKeys('bye');
    await wd.findElement(By.id('chat-send')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch('http://localhost:1801/webpages/chat.html'),
        reportZestStatementScrollTo(3, 'chat-input'),
        reportZestStatementSendKeys(4, 'chat-input', 'hello'),
        reportZestStatementScrollTo(5, 'chat-send'),
        reportZestStatementClick(6, 'chat-send'),
        reportZestStatementScrollTo(7, 'chat-input'),
        reportZestStatementSendKeys(8, 'chat-input', 'world'),
        reportZestStatementScrollTo(9, 'chat-send'),
        reportZestStatementClick(10, 'chat-send'),
        reportZestStatementScrollTo(11, 'chat-input'),
        reportZestStatementSendKeys(12, 'chat-input', 'bye'),
        reportZestStatementScrollTo(13, 'chat-send'),
        reportZestStatementClick(14, 'chat-send'),
      ]);
    });
  });

  test('Should record option select', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('cars')).sendKeys('audi');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'cars'),
        reportZestStatementSendKeys(4, 'cars', 'Audi'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should record long select with option near the bottom', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('longlist')).sendKeys('Spinach');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'longlist'),
        reportZestStatementSendKeys(4, 'longlist', 'Spinach'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should record return key', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    const input1 = await wd.findElement(By.id('input-1'));
    await input1.sendKeys('testinput');
    await input1.sendKeys(Key.ENTER);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-1'),
        reportZestStatementSendKeys(4, 'input-1', 'testinput'),
        reportZestStatementScrollTo(5, 'input-1'),
        reportZestStatementSubmit(6, 'input-1'),
      ]);
    });
  });

  test('Should stop recording', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    // When
    await driver.toggleRecording();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await wd.findElement(By.id('input-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toStrictEqual([]);
    });
  });

  test('Should download the script', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('script-name-input')).sendKeys('recordedScript');
    await waitForStoredScriptName(driver, 'recordedScript');
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('save-script')).click();
    // When
    // Then
    await expectEventually(() => {
      expect(downloadScriptName(downloadsDir.path)).toBe('recordedScript.zst');
    });
  });

  test('Should download script with default statement delay option', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('script-name-input')).sendKeys('recordedScript');
    await waitForStoredScriptName(driver, 'recordedScript');
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('save-script')).click();
    // When
    // Then
    await expectEventually(() => {
      expect(
        JSON.parse(readDownloadedScript(downloadsDir.path)).options
      ).toEqual({statementDelay: String(DEFAULT_STATEMENT_DELAY)});
    });
  });

  test('Should download script with no options when statement delay is 0', async () => {
    // Given
    await driver.setStatementDelay(0);
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('script-name-input')).sendKeys('recordedScript');
    await waitForStoredScriptName(driver, 'recordedScript');
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('save-script')).click();
    // When
    // Then
    await expectEventually(() => {
      expect(
        JSON.parse(readDownloadedScript(downloadsDir.path)).options
      ).toBeUndefined();
    });
  });

  test('Should download script with custom statement delay option', async () => {
    // Given
    await driver.setStatementDelay(5000);
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('script-name-input')).sendKeys('recordedScript');
    await waitForStoredScriptName(driver, 'recordedScript');
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('save-script')).click();
    // When
    // Then
    await expectEventually(() => {
      expect(
        JSON.parse(readDownloadedScript(downloadsDir.path)).options
      ).toEqual({statementDelay: '5000'});
    });
  });

  test('Should preserve recorded statements after period of inactivity', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('script-name-input')).sendKeys('inactivity');
    await waitForStoredScriptName(driver, 'inactivity');
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await eventsProcessed();

    // When
    await wd.findElement(By.id('input-1')).sendKeys('inactivity');
    // Inactivity…
    await eventsProcessed(35000);
    await wd.findElement(By.id('click')).click();
    await eventsProcessed();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('save-script')).click();
    await eventsProcessed();

    // Then
    const script = JSON.parse(readDownloadedScript(downloadsDir.path));
    const types: string[] = script.statements.map(
      (s: {elementType: string}) => s.elementType
    );
    expect(types).toEqual([
      'ZestComment',
      'ZestClientLaunch',
      'ZestClientElementScrollTo',
      'ZestClientElementSendKeys',
      'ZestClientElementScrollTo',
      'ZestClientElementClick',
      'ZestClientWindowClose',
    ]);
  }, 60000);

  test('Should send window handle close script when enabled', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('input-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // When
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('record-btn')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-1'),
        reportZestStatementSendKeys(4, 'input-1', 'testinput'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
        reportZestStatementClose(7),
      ]);
    });
  });

  test('Should send window handle close script when directly pressed save script', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('input-1')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // When
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('save-script')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementScrollTo(3, 'input-1'),
        reportZestStatementSendKeys(4, 'input-1', 'testinput'),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
        reportZestStatementClose(7),
      ]);
    });
  });

  test('Should configure downloaded script name', async () => {
    // Given
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('click')).click();
    await eventsProcessed();
    await wd.get(await driver.getPopupURL());
    await wd.findElement(By.id('script-name-input')).sendKeys('test-name');
    await waitForStoredScriptName(driver, 'test-name');
    await wd.findElement(By.id('save-script')).click();
    // When
    // Then
    await expectEventually(() => {
      expect(downloadScriptName(downloadsDir.path)).toBe('test-name.zst');
    });
  });

  test('Should record frame switches', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await recordingStarted(wd);
    await wd.switchTo().frame('frame1');
    wd.findElement(By.id('test-btn')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementSwitchToFrame(3, -1, 'frame1'),
        reportZestStatementScrollTo(4, 'test-btn'),
        reportZestStatementClick(5, 'test-btn'),
      ]);
    });
  });

  test('Should record frame switches by index if the frame name is not unique', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/frameNames.html`);
    await recordingStarted(wd);
    await wd.wait(until.ableToSwitchToFrame(1));
    await wd.wait(until.elementLocated(By.id('test-btn'))).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/frameNames.html'
        ),
        reportZestStatementSwitchToFrame(3, 1, ''),
        reportZestStatementScrollTo(4, 'test-btn'),
        reportZestStatementClick(5, 'test-btn'),
      ]);
    });
  });

  test('Should record frame submitted elements', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/frameset.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.switchTo().frame(0);
    await wd.findElement(By.id('btn')).click();
    const inputA = await wd.findElement(By.xpath('/html/body/div[2]/input'));
    await inputA.sendKeys('value');
    await inputA.sendKeys(Key.ENTER);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/frameset.html'
        ),
        reportZestStatementSwitchToFrame(3, 0, ''),
        reportZestStatementScrollTo(4, 'btn'),
        reportZestStatementClick(5, 'btn'),
        reportZestStatementScrollTo(6, 'body > div > input', 'cssSelector'),
        reportZestStatementSendKeys(
          7,
          'body > div > input',
          'value',
          'cssSelector'
        ),
        reportZestStatementScrollTo(8, 'body > div > input', 'cssSelector'),
        reportZestStatementSubmit(9, 'body > div > input', 'cssSelector'),
      ]);
    });
  });

  test('Should record frame interactions on delayed loaded frame', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/framesetDelay.html`);
    await recordingStarted(wd);
    await wd.wait(until.ableToSwitchToFrame(0));
    await wd.wait(until.elementLocated(By.id('btn'))).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/framesetDelay.html'
        ),
        reportZestStatementSwitchToFrame(3, 0, ''),
        reportZestStatementScrollTo(4, 'btn'),
        reportZestStatementClick(5, 'btn'),
      ]);
    });
  });

  test('Should record frame interactions on replaced frame', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/framesetReplace.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.wait(until.ableToSwitchToFrame(0));
    await wd.wait(until.elementLocated(By.id('btn'))).click();
    await wd.wait(until.elementLocated(By.id('click'))).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/framesetReplace.html'
        ),
        reportZestStatementSwitchToFrame(3, 0, ''),
        reportZestStatementScrollTo(4, 'btn'),
        reportZestStatementClick(5, 'btn'),
        reportZestStatementScrollTo(6, 'click'),
        reportZestStatementClick(7, 'click'),
      ]);
    });
  });

  test('Should record interactions in same-origin frame after cross-origin frame', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/crossOriginFrame.html`
    );
    await wd.wait(until.ableToSwitchToFrame(1));
    wd.findElement(By.id('test-btn')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/crossOriginFrame.html`
        ),
        reportZestStatementSwitchToFrame(3, -1, 'frame1'),
        reportZestStatementScrollTo(4, 'test-btn'),
        reportZestStatementClick(5, 'test-btn'),
      ]);
    });
  });

  test('Should record interactions in same-origin frame added after timeout with cross-origin frame', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/crossOriginFrameDelay.html`
    );
    await wd.wait(until.ableToSwitchToFrame(1));
    wd.findElement(By.id('test-btn')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/crossOriginFrameDelay.html`
        ),
        reportZestStatementSwitchToFrame(3, -1, 'frame1'),
        reportZestStatementScrollTo(4, 'test-btn'),
        reportZestStatementClick(5, 'test-btn'),
      ]);
    });
  });

  test('Should record interactions in same-origin no-src frame added after timeout with cross-origin frame', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/crossOriginNoSrcFrameDelay.html`
    );
    await wd.wait(until.ableToSwitchToFrame(1));
    wd.findElement(By.id('test-btn')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          `http://localhost:${_HTTPPORT}/webpages/crossOriginNoSrcFrameDelay.html`
        ),
        reportZestStatementSwitchToFrame(3, 1, ''),
        reportZestStatementScrollTo(4, 'test-btn'),
        reportZestStatementClick(5, 'test-btn'),
      ]);
    });
  });

  test('Should not record interactions on floating container', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    await wd.findElement(By.id('ZapfloatingDiv')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/interactions.html'
        ),
        reportZestStatementClose(3),
      ]);
    });
  });

  test('Should not record interactions on hidden element', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/hiddenElement.html`);
    await recordingStarted(wd);
    await eventsProcessed();
    await wd.findElement(By.id('visibleButton')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/hiddenElement.html'
        ),
        reportZestStatementScrollTo(3, 'visibleButton'),
        reportZestStatementClick(4, 'visibleButton'),
      ]);
    });
  });

  test('Should record click on label of invisible custom radio', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/customRadio.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('tripOneway')).click();
    // Then
    expect(await wd.findElement(By.id('tripOneway')).isSelected()).toBe(true);
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/customRadio.html'
        ),
        reportZestStatementScrollTo(
          3,
          'label[for="tripOneway"]',
          'cssSelector'
        ),
        reportZestStatementClick(4, 'label[for="tripOneway"]', 'cssSelector'),
      ]);
    });
  });

  test('Should record single click on label of invisible custom radio', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/customRadio.html`);
    await recordingStarted(wd);
    await wd.findElement(By.css('label[for="tripOneway"]')).click();
    // Then
    expect(await wd.findElement(By.id('tripOneway')).isSelected()).toBe(true);
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/customRadio.html'
        ),
        reportZestStatementScrollTo(
          3,
          'label[for="tripOneway"]',
          'cssSelector'
        ),
        reportZestStatementClick(4, 'label[for="tripOneway"]', 'cssSelector'),
      ]);
    });
  });

  test('Should record single click on label of checkbox', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/formControls.html`);
    await recordingStarted(wd);
    await wd.findElement(By.css('label[for="terms"]')).click();
    // Then
    expect(await wd.findElement(By.id('terms')).isSelected()).toBe(true);
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/formControls.html'
        ),
        reportZestStatementScrollTo(3, 'label[for="terms"]', 'cssSelector'),
        reportZestStatementClick(4, 'label[for="terms"]', 'cssSelector'),
      ]);
    });
  });

  test('Should record click on checkbox without send keys', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/formControls.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('terms')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/formControls.html'
        ),
        reportZestStatementScrollTo(
          3,
          "//input[@id=//label[text()='Accept terms']/@for]",
          'xpath'
        ),
        reportZestStatementClick(
          4,
          "//input[@id=//label[text()='Accept terms']/@for]",
          'xpath'
        ),
      ]);
    });
  });

  test('Should record single click on label of radio', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/formControls.html`);
    await recordingStarted(wd);
    await wd.findElement(By.css('label[for="large"]')).click();
    // Then
    expect(await wd.findElement(By.id('large')).isSelected()).toBe(true);
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/formControls.html'
        ),
        reportZestStatementScrollTo(3, 'label[for="large"]', 'cssSelector'),
        reportZestStatementClick(4, 'label[for="large"]', 'cssSelector'),
      ]);
    });
  });

  test('Should record checkbox toggled with keyboard as click', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/formControls.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('terms')).sendKeys(Key.SPACE);
    // Then
    expect(await wd.findElement(By.id('terms')).isSelected()).toBe(true);
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/formControls.html'
        ),
        reportZestStatementScrollTo(
          3,
          "//input[@id=//label[text()='Accept terms']/@for]",
          'xpath'
        ),
        reportZestStatementClick(
          4,
          "//input[@id=//label[text()='Accept terms']/@for]",
          'xpath'
        ),
      ]);
    });
  });

  test('Should record option select on transparent select', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/formControls.html`);
    await recordingStarted(wd);
    await wd.findElement(By.id('hiddenCars')).sendKeys('audi');
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/formControls.html'
        ),
        reportZestStatementScrollTo(3, 'hiddenCars'),
        reportZestStatementSendKeys(4, 'hiddenCars', 'Audi'),
      ]);
    });
  });

  test('Should not record click before submit', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/submitClick.html`);
    await recordingStarted(wd);
    const input = await wd.findElement(By.id('input'));
    await input.sendKeys('value');
    await input.sendKeys(Key.ENTER);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/submitClick.html'
        ),
        reportZestStatementScrollTo(3, 'input'),
        reportZestStatementSendKeys(4, 'input', 'value'),
        reportZestStatementScrollTo(5, 'input'),
        reportZestStatementSubmit(6, 'input'),
      ]);
    });
  });

  test('Should record click re-fired by site', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/clickHijack.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('hijacked')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/clickHijack.html'
        ),
        reportZestStatementScrollTo(3, 'hijacked'),
        reportZestStatementClick(4, 'hijacked'),
      ]);
    });
  });

  test('Should record both clicks when site adds extra click without suppressing real one', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/clickHijack.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('extra-click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/clickHijack.html'
        ),
        reportZestStatementScrollTo(3, 'extra-click'),
        reportZestStatementClick(4, 'extra-click'),
      ]);
    });
  });

  test('Should record two clicks when user clicks same button twice', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/clickHijack.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    const btn = await wd.findElement(By.id('normal'));
    await btn.click();
    await btn.click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/clickHijack.html'
        ),
        reportZestStatementScrollTo(3, 'normal'),
        reportZestStatementClick(4, 'normal'),
        reportZestStatementScrollTo(5, 'normal'),
        reportZestStatementClick(6, 'normal'),
      ]);
    });
  });

  test('Should not record programmatic click without user interaction', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/clickHijack.html`);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    // Fire a click with no preceding mousedown — purely programmatic
    await wd.executeScript(() => {
      (document.getElementById('programmatic') as HTMLButtonElement).click();
    });
    // Then — no click recorded: detail=0 with no recent mousedown on this target
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/clickHijack.html'
        ),
      ]);
    });
  });

  test('Should record set localStorage', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/localStorage.html`);
    // Then
    await expectEventually(() => {
      expect(actualData).toContainEqual(
        reportObject(
          'localStorage',
          '',
          'test',
          '',
          'http://localhost:1801/webpages/localStorage.html',
          undefined,
          'localData'
        )
      );
    });
  });

  test('Should record set sessionStorage', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/sessionStorage.html`);
    // Then
    await expectEventually(() => {
      expect(actualData).toContainEqual(
        reportObject(
          'sessionStorage',
          '',
          'test',
          '',
          'http://localhost:1801/webpages/sessionStorage.html',
          undefined,
          'sessionData'
        )
      );
    });
  });

  test('Should record set localStorage with page open', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/localStorageDelay.html`
    );
    // Then
    await expectEventually(() => {
      expect(actualData).toContainEqual(
        reportObject(
          'localStorage',
          '',
          'test',
          '',
          'http://localhost:1801/webpages/localStorageDelay.html',
          undefined,
          'localData'
        )
      );
    });
  });

  test('Should record set sessionStorage with page open', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/sessionStorageDelay.html`
    );
    // Then
    await expectEventually(() => {
      expect(actualData).toContainEqual(
        reportObject(
          'sessionStorage',
          '',
          'test',
          '',
          'http://localhost:1801/webpages/sessionStorageDelay.html',
          undefined,
          'sessionData'
        )
      );
    });
  });

  test('Should record dup added link once', async () => {
    // Given
    await enableZapEvents(server, driver);
    server.setRecordZapEvents(false);
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/integrationTest.html`);
    await pageLoaded(wd);
    // Wait for extension to finish initializing and report initial page events
    await wd.wait(() => actualData.length >= 2, 5000);
    // When
    await wd.executeScript(() => {
      const addLink = (): void => {
        const aTag = document.createElement('a');
        aTag.innerHTML = 'Test link';
        aTag.href = 'https://www.example.com';
        aTag.title = 'Test link';
        document.body.appendChild(aTag);
      };
      addLink();
      addLink();
    });
    await wd.wait(until.elementLocated(By.xpath('//a[3]')));
    // Then
    await expectEventually(() => {
      expect(inAnyOrder(actualData)).toEqual(
        inAnyOrder([
          reportEvent(
            'pageLoad',
            'http://localhost:1801/webpages/integrationTest.html'
          ),
          reportObject(
            'nodeAdded',
            'A',
            '',
            'A',
            'http://localhost:1801/webpages/integrationTest.html',
            'http://localhost:1801/webpages/integrationTest.html#test',
            'Link',
            {
              elementLocator: {type: 'cssSelector', element: 'body > a'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportEvent(
            'domMutation',
            'http://localhost:1801/webpages/integrationTest.html'
          ),
          reportObject(
            'nodeAdded',
            'A',
            '',
            'A',
            'http://localhost:1801/webpages/integrationTest.html',
            'https://www.example.com/',
            'Test link',
            {
              elementLocator: {type: 'xpath', element: '/html/body/a[2]'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
        ])
      );
    });
  });

  describe('Should report links', () => {
    const page = (name: string): string =>
      `http://localhost:${_HTTPPORT}/webpages/${name}`;
    const linkedPage = (name: string): string =>
      `http://localhost:1801/webpages/${name}`;
    const visibleLink = {visible: true, enabled: true, pointer: true};

    async function load(name: string): Promise<WebDriver> {
      await enableZapEvents(server, driver);
      server.setRecordZapEvents(false);
      const wd = await driver.getWebDriver();
      await wd.get(page(name));
      await pageLoaded(wd);
      return wd;
    }

    async function expectReported(expected: object[]): Promise<void> {
      await expectEventually(() => {
        expect(inAnyOrder(actualData)).toEqual(inAnyOrder(expected));
      });
    }

    test('of SVG A and AREA elements with full URLs', async () => {
      // Given / When
      await load('linksSvgArea.html');
      // Then
      const pageUrl = linkedPage('linksSvgArea.html');
      await expectReported([
        reportEvent('pageLoad', pageUrl),
        reportObject(
          'nodeAdded',
          'a',
          'svg1',
          'a',
          pageUrl,
          linkedPage('linkedpage1.html'),
          'SVG',
          {
            elementLocator: {type: 'id', element: 'svg1'},
            interactable: visibleLink,
          }
        ),
        reportObject(
          'nodeAdded',
          'a',
          'svg2',
          'a',
          pageUrl,
          linkedPage('linkedpage2.html'),
          'XLink',
          {
            elementLocator: {type: 'id', element: 'svg2'},
            interactable: visibleLink,
          }
        ),
        reportObject(
          'nodeAdded',
          'AREA',
          'area1',
          'AREA',
          pageUrl,
          linkedPage('linkedpage3.html'),
          '',
          {
            elementLocator: {type: 'id', element: 'area1'},
            // An area has no box of its own
            interactable: {visible: false, enabled: true, pointer: true},
          }
        ),
      ]);
    });

    test('in NOSCRIPT elements, not to be clicked', async () => {
      // Given / When
      await load('linksNoscript.html');
      // Then
      const pageUrl = linkedPage('linksNoscript.html');
      await expectReported([
        reportEvent('pageLoad', pageUrl),
        reportObject(
          'nodeAdded',
          'A',
          '',
          'A',
          pageUrl,
          linkedPage('linkedpage1.html'),
          'No JS',
          {interactable: {visible: false, enabled: false, pointer: false}}
        ),
      ]);
    });

    test('in NOSCRIPT elements again after the URL changes', async () => {
      // Given
      const wd = await load('linksNoscript.html');
      await expectEventually(() => {
        expect(actualData.length).toBeGreaterThan(1);
      });
      // When
      await wd.executeScript(
        "history.pushState({}, '', 'sub/page.html'); document.body.appendChild(document.createElement('div'));"
      );
      // Then
      const notToBeClicked = {
        interactable: {visible: false, enabled: false, pointer: false},
      };
      await expectEventually(() => {
        expect(
          inAnyOrder(
            actualData.filter(
              (data) =>
                (data as {action: {action: string}}).action.action ===
                'reportObject'
            )
          )
        ).toEqual(
          inAnyOrder([
            reportObject(
              'nodeAdded',
              'A',
              '',
              'A',
              linkedPage('linksNoscript.html'),
              linkedPage('linkedpage1.html'),
              'No JS',
              notToBeClicked
            ),
            reportObject(
              'nodeAdded',
              'A',
              '',
              'A',
              linkedPage('sub/page.html'),
              linkedPage('sub/linkedpage1.html'),
              'No JS',
              notToBeClicked
            ),
          ])
        );
      });
    });

    test('in the page, also if already in NOSCRIPT elements', async () => {
      // Given
      const wd = await load('linksNoscript.html');
      await expectEventually(() => {
        expect(actualData.length).toBeGreaterThan(1);
      });
      // When: the same link as in the NOSCRIPT element
      await wd.executeScript(() => {
        const a = document.createElement('a');
        a.href = 'linkedpage1.html';
        a.textContent = 'No JS';
        document.body.appendChild(a);
      });
      // Then
      const pageUrl = linkedPage('linksNoscript.html');
      await expectEventually(() => {
        expect(
          inAnyOrder(
            actualData.filter(
              (data) =>
                (data as {action: {action: string}}).action.action ===
                'reportObject'
            )
          )
        ).toEqual(
          inAnyOrder([
            reportObject(
              'nodeAdded',
              'A',
              '',
              'A',
              pageUrl,
              linkedPage('linkedpage1.html'),
              'No JS',
              {interactable: {visible: false, enabled: false, pointer: false}}
            ),
            reportObject(
              'nodeAdded',
              'A',
              '',
              'A',
              pageUrl,
              linkedPage('linkedpage1.html'),
              'No JS',
              {
                elementLocator: {type: 'cssSelector', element: 'body > a'},
                interactable: visibleLink,
              }
            ),
          ])
        );
      });
    });

    test('of SVG elements with XPath locators that locate them', async () => {
      // Given / When
      const wd = await load('linksSvgXPath.html');
      // Then
      const pageUrl = linkedPage('linksSvgXPath.html');
      const pointer = {visible: true, enabled: true, pointer: true};
      await expectReported([
        reportEvent('pageLoad', pageUrl),
        reportObject(
          'nodeAdded',
          'a',
          '',
          'a',
          pageUrl,
          linkedPage('linkedpage1.html'),
          'One',
          {
            elementLocator: {
              type: 'xpath',
              element:
                "/html/body/*[local-name()='svg']/*[local-name()='a'][1]",
            },
            interactable: visibleLink,
          }
        ),
        reportObject(
          'nodeAdded',
          'a',
          '',
          'a',
          pageUrl,
          linkedPage('linkedpage2.html'),
          'Two',
          {
            elementLocator: {
              type: 'xpath',
              element:
                "/html/body/*[local-name()='svg']/*[local-name()='a'][2]",
            },
            interactable: visibleLink,
          }
        ),
        // An SVG A without a link is not a link, so reported as a pointer element, as its children.
        reportObject(
          'nodeAdded',
          'a',
          'nolink',
          'a',
          pageUrl,
          undefined,
          'None',
          {
            elementLocator: {type: 'id', element: 'nolink'},
            interactable: pointer,
          }
        ),
        reportObject(
          'nodeAdded',
          'text',
          'nolinktext',
          'text',
          pageUrl,
          undefined,
          'None',
          {
            elementLocator: {type: 'id', element: 'nolinktext'},
            interactable: pointer,
          }
        ),
      ]);
      const links = await wd.findElements(
        By.xpath("/html/body/*[local-name()='svg']/*[local-name()='a'][2]")
      );
      expect(links.length).toBe(1);
      expect(await links[0].getDomAttribute('href')).toBe('linkedpage2.html');
      // Which would be the XPath without the local names.
      expect(
        await wd.findElements(By.xpath('/html/body/svg/a[2]'))
      ).toHaveLength(0);
    });
  });

  test('Should report summary elements', async () => {
    // Given
    await enableZapEvents(server, driver);
    server.setRecordZapEvents(false);
    const wd = await driver.getWebDriver();
    const pageUrl = `http://localhost:${_HTTPPORT}/webpages/summary.html`;
    // When
    await wd.get(pageUrl);
    // Then
    await expectEventually(() => {
      expect(inAnyOrder(actualData)).toEqual(
        inAnyOrder([
          reportEvent('pageLoad', pageUrl),
          reportObject(
            'nodeAdded',
            'SUMMARY',
            'sum',
            'SUMMARY',
            pageUrl,
            undefined,
            'More',
            {
              elementLocator: {type: 'id', element: 'sum'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
        ])
      );
    });
  });

  test('Should report pointer elements', async () => {
    // Given
    await enableZapEvents(server, driver);
    server.setRecordZapEvents(false);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/pointerelements.html`);
    // Then
    await expectEventually(() => {
      expect(inAnyOrder(actualData)).toEqual(
        inAnyOrder([
          reportEvent(
            'pageLoad',
            'http://localhost:1801/webpages/pointerelements.html'
          ),
          reportObject(
            'nodeAdded',
            'IMG',
            'img1',
            'IMG',
            'http://localhost:1801/webpages/pointerelements.html',
            undefined,
            '',
            {
              elementLocator: {type: 'id', element: 'img1'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportObject(
            'nodeAdded',
            'DIV',
            'div1',
            'DIV',
            'http://localhost:1801/webpages/pointerelements.html',
            undefined,
            'Page 1',
            {
              elementLocator: {type: 'id', element: 'div1'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportObject(
            'nodeAdded',
            'DIV',
            'div2',
            'DIV',
            'http://localhost:1801/webpages/pointerelements.html',
            undefined,
            'Page 2',
            {
              elementLocator: {type: 'id', element: 'div2'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
        ])
      );
    });
  });

  test('Should not report pointer elements with interactable tag ancestor', async () => {
    // Given
    await enableZapEvents(server, driver);
    server.setRecordZapEvents(false);
    const wd = await driver.getWebDriver();
    const url = `http://localhost:${_HTTPPORT}/webpages/pointerelementsparent.html`;
    // When
    await wd.get(url);
    // Then
    await expectEventually(() => {
      expect(inAnyOrder(actualData)).toEqual(
        inAnyOrder([
          reportEvent('pageLoad', url),
          reportObject(
            'nodeAdded',
            'A',
            '',
            'A',
            url,
            `${url}#`,
            'link child',
            {
              elementLocator: {type: 'cssSelector', element: 'body > a'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-deep',
            'BUTTON',
            url,
            undefined,
            'deep',
            {
              elementLocator: {type: 'id', element: 'btn-deep'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-outer',
            'BUTTON',
            url,
            undefined,
            'beyond',
            {
              elementLocator: {type: 'id', element: 'btn-outer'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'DIV',
            'div1',
            'DIV',
            url,
            undefined,
            'Standalone',
            {
              elementLocator: {type: 'id', element: 'div1'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportObject(
            'nodeAdded',
            'SPAN',
            'span-beyond-limit',
            'SPAN',
            url,
            undefined,
            'beyond',
            {
              elementLocator: {type: 'id', element: 'span-beyond-limit'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
        ])
      );
    });
  });

  test('Should report textarea', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    // Then
    await expectEventually(() => {
      expect(actualData).toContainEqual(
        reportObject(
          'nodeAdded',
          'TEXTAREA',
          'textarea-1',
          'TEXTAREA',
          `http://localhost:${_HTTPPORT}/webpages/interactions.html`,
          undefined,
          'Existing text',
          {
            elementLocator: {type: 'id', element: 'textarea-1'},
            interactable: {visible: true, enabled: true, pointer: false},
          }
        )
      );
    });
  });

  test('Should report select', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    // When
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/interactions.html`);
    // Then
    await expectEventually(() => {
      expect(actualData).toContainEqual(
        reportObject(
          'nodeAdded',
          'SELECT',
          'cars',
          'SELECT',
          `http://localhost:${_HTTPPORT}/webpages/interactions.html`,
          undefined,
          'volvo',
          {
            elementLocator: {type: 'id', element: 'cars'},
            interactable: {visible: true, enabled: true, pointer: false},
          }
        )
      );
      expect(actualData).toContainEqual(
        reportObject(
          'nodeAdded',
          'SELECT',
          'longlist',
          'SELECT',
          `http://localhost:${_HTTPPORT}/webpages/interactions.html`,
          undefined,
          'v01',
          {
            elementLocator: {type: 'id', element: 'longlist'},
            interactable: {visible: true, enabled: true, pointer: false},
          }
        )
      );
    });
  });

  test('Should use className for input with stable unique class', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/stableClassInput.html`
    );
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.css('.stable-class')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/stableClassInput.html'
        ),
        reportZestStatementScrollTo(3, 'stable-class', 'className'),
        reportZestStatementSendKeys(
          4,
          'stable-class',
          'testinput',
          'className'
        ),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should use cssSelector when static input class changes on typing', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/dynamicClassStatic.html`
    );
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.css('.input-empty')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/dynamicClassStatic.html'
        ),
        reportZestStatementScrollTo(3, 'body > input', 'cssSelector'),
        reportZestStatementSendKeys(
          4,
          'body > input',
          'testinput',
          'cssSelector'
        ),
        reportZestStatementScrollTo(5, 'click'),
        reportZestStatementClick(6, 'click'),
      ]);
    });
  });

  test('Should use cssSelector when dynamically added input class changes on typing', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/dynamicClassDynamic.html`
    );
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('add-input')).click();
    await wd.wait(until.elementLocated(By.css('input')));
    await wd.findElement(By.css('input')).sendKeys('testinput');
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/dynamicClassDynamic.html'
        ),
        reportZestStatementScrollTo(3, 'add-input'),
        reportZestStatementClick(4, 'add-input'),
        reportZestStatementScrollTo(5, 'body > input', 'cssSelector'),
        reportZestStatementSendKeys(
          6,
          'body > input',
          'testinput',
          'cssSelector'
        ),
        reportZestStatementScrollTo(7, 'click'),
        reportZestStatementClick(8, 'click'),
      ]);
    });
  });

  test('Should use cssSelector when dynamically added input has a pre-filled value', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(
      `http://localhost:${_HTTPPORT}/webpages/dynamicClassPrefilled.html`
    );
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('add-input')).click();
    await wd.wait(until.elementLocated(By.css('input')));
    await wd.findElement(By.css('input')).click();
    await wd.findElement(By.id('click')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/dynamicClassPrefilled.html'
        ),
        reportZestStatementScrollTo(3, 'add-input'),
        reportZestStatementClick(4, 'add-input'),
        reportZestStatementScrollTo(5, 'body > input', 'cssSelector'),
        reportZestStatementClick(6, 'body > input', 'cssSelector'),
        reportZestStatementScrollTo(7, 'click'),
        reportZestStatementClick(8, 'click'),
      ]);
    });
  });

  test('Should ignore ZAP div', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/divtest.html`);
    await recordingStarted(wd);
    await wd.wait(until.elementLocated(By.id('ZapfloatingDiv')));
    await wd.findElement(By.id('btn')).click();
    await eventsProcessed();
    await wd.findElement(By.xpath('/html/body/div[3]/button')).click();
    await eventsProcessed();
    await wd.findElement(By.xpath('/html/body/div[3]/span[1]')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/divtest.html'
        ),
        reportZestStatementScrollTo(3, 'btn'),
        reportZestStatementClick(4, 'btn'),
        reportZestStatementScrollTo(
          5,
          '/html/body/div[2]/button',
          'xpath',
          10000
        ),
        reportZestStatementClick(6, '/html/body/div[2]/button', 'xpath', 10000),
        reportZestStatementScrollTo(
          7,
          '/html/body/div[2]/span[1]',
          'xpath',
          10000
        ),
        reportZestStatementClick(
          8,
          '/html/body/div[2]/span[1]',
          'xpath',
          10000
        ),
      ]);
    });
  });

  test('Should insert ZAP div after frameset', async () => {
    // Given / When
    await driver.toggleRecording();
    const wd = await driver.getWebDriver();
    await wd.get(`http://localhost:${_HTTPPORT}/webpages/frameset.html`);
    await recordingStarted(wd);
    await wd.findElement(By.xpath('/html/div/button')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual([
        reportZestStatementComment(),
        reportZestStatementLaunch(
          'http://localhost:1801/webpages/frameset.html'
        ),
        reportZestStatementClose(3),
      ]);
    });
  });

  testif(browserName === BROWSERNAME.FIREFOX)(
    'Should open help from popup',
    async () => {
      // Given / When
      const wd = await driver.getWebDriver();
      await wd.get(await driver.getPopupURL());
      await wd.findElement(By.id('help-btn')).click();
      await eventsProcessed();
      await wd.switchTo().window((await wd.getAllWindowHandles())[0]);
      // Then
      expect(await wd.getPageSource()).toContain('Summary');
    }
  );

  test('Should report non interactable for disabled/hidden elements', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    const url = `http://localhost:${_HTTPPORT}/webpages/interactableTest.html`;
    // When
    await wd.get(url);
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual(
        expect.arrayContaining([
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-aria-disabled',
            'BUTTON',
            url,
            undefined,
            'aria disabled',
            {
              elementLocator: {type: 'id', element: 'btn-aria-disabled'},
              interactable: {visible: true, enabled: false, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'INPUT',
            'input-disabled',
            'INPUT',
            url,
            undefined,
            '',
            {
              elementLocator: {type: 'id', element: 'input-disabled'},
              interactable: {visible: true, enabled: false, pointer: false},
              tagType: 'text',
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-aria-hidden',
            'BUTTON',
            url,
            undefined,
            'aria hidden',
            {
              elementLocator: {type: 'id', element: 'btn-aria-hidden'},
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-css-display',
            'BUTTON',
            url,
            undefined,
            'css display',
            {
              elementLocator: {type: 'id', element: 'btn-css-display'},
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-css-opacity',
            'BUTTON',
            url,
            undefined,
            'css opacity',
            {
              elementLocator: {type: 'id', element: 'btn-css-opacity'},
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-css-visibility',
            'BUTTON',
            url,
            undefined,
            'css visibility',
            {
              elementLocator: {type: 'id', element: 'btn-css-visibility'},
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-css-offset',
            'BUTTON',
            url,
            undefined,
            'css offset',
            {
              elementLocator: {type: 'id', element: 'btn-css-offset'},
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-css-transition',
            'BUTTON',
            url,
            undefined,
            'css transition',
            {
              elementLocator: {type: 'id', element: 'btn-css-transition'},
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-pointer',
            'BUTTON',
            url,
            undefined,
            'pointer style',
            {
              elementLocator: {type: 'id', element: 'btn-pointer'},
              interactable: {visible: true, enabled: false, pointer: true},
            }
          ),
          reportObject(
            'nodeAdded',
            'BUTTON',
            'btn-in-transition-parent',
            'BUTTON',
            url,
            undefined,
            'child of transition',
            {
              elementLocator: {
                type: 'id',
                element: 'btn-in-transition-parent',
              },
              interactable: {visible: false, enabled: true, pointer: false},
            }
          ),
        ])
      );
    });
  });

  test('Should send nodeChanged when elements become interactable', async () => {
    // Given
    await enableZapEvents(server, driver);
    const wd = await driver.getWebDriver();
    const url = `http://localhost:${_HTTPPORT}/webpages/interactableTest.html`;
    await wd.get(url);
    await eventsProcessed();
    actualData.length = 0;
    // When
    await wd.findElement(By.id('enable-btn')).click();
    // Then
    await expectEventually(() => {
      expect(actualData).toEqual(
        expect.arrayContaining([
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-aria-disabled',
            'BUTTON',
            url,
            undefined,
            'aria disabled',
            {
              elementLocator: {type: 'id', element: 'btn-aria-disabled'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'INPUT',
            'input-disabled',
            'INPUT',
            url,
            undefined,
            '',
            {
              elementLocator: {type: 'id', element: 'input-disabled'},
              interactable: {visible: true, enabled: true, pointer: false},
              tagType: 'text',
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-aria-hidden',
            'BUTTON',
            url,
            undefined,
            'aria hidden',
            {
              elementLocator: {type: 'id', element: 'btn-aria-hidden'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-css-display',
            'BUTTON',
            url,
            undefined,
            'css display',
            {
              elementLocator: {type: 'id', element: 'btn-css-display'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-css-opacity',
            'BUTTON',
            url,
            undefined,
            'css opacity',
            {
              elementLocator: {type: 'id', element: 'btn-css-opacity'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-css-visibility',
            'BUTTON',
            url,
            undefined,
            'css visibility',
            {
              elementLocator: {type: 'id', element: 'btn-css-visibility'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-css-offset',
            'BUTTON',
            url,
            undefined,
            'css offset',
            {
              elementLocator: {type: 'id', element: 'btn-css-offset'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-css-transition',
            'BUTTON',
            url,
            undefined,
            'css transition',
            {
              elementLocator: {type: 'id', element: 'btn-css-transition'},
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-pointer',
            'BUTTON',
            url,
            undefined,
            'pointer style',
            {
              elementLocator: {type: 'id', element: 'btn-pointer'},
              interactable: {visible: true, enabled: true, pointer: true},
            }
          ),
          reportObject(
            'nodeChanged',
            'BUTTON',
            'btn-in-transition-parent',
            'BUTTON',
            url,
            undefined,
            'child of transition',
            {
              elementLocator: {
                type: 'id',
                element: 'btn-in-transition-parent',
              },
              interactable: {visible: true, enabled: true, pointer: false},
            }
          ),
        ])
      );
    });
  });

  describe('popup windows', () => {
    const openerUrl = `http://localhost:${_HTTPPORT}/webpages/popupOpener.html`;
    // The query of the second popup is not matched
    const popupPattern = `\\Qhttp://localhost:${_HTTPPORT}/webpages/popupWindow.html\\E.*`;
    const mainPattern = `\\Q${openerUrl}\\E.*`;
    // How long a recorded statement waited depends on how long the test took
    const anyWait = expect.any(Number) as unknown as number;

    function clicked(
      index: number,
      element: string,
      handle = 'windowHandle1'
    ): object[] {
      return [
        reportZestStatementScrollTo(index, element, 'id', anyWait, handle),
        reportZestStatementClick(index + 1, element, 'id', anyWait, handle),
      ];
    }

    function typed(
      index: number,
      element: string,
      value: string,
      handle: string
    ): object[] {
      return [
        reportZestStatementScrollTo(index, element, 'id', anyWait, handle),
        reportZestStatementSendKeys(
          index + 1,
          element,
          value,
          'id',
          anyWait,
          handle
        ),
      ];
    }

    function popupFound(index: number, handle: string): object[] {
      return [
        reportZestStatementSleep(index),
        reportZestStatementWindowHandle(index + 1, handle, popupPattern),
      ];
    }

    function switched(index: number, handle: string): object {
      return reportZestStatementWindowHandle(
        index,
        handle,
        handle === 'windowHandle1' ? mainPattern : popupPattern
      );
    }

    async function openPopup(
      buttonId: string,
      recording = true
    ): Promise<string> {
      const wd = await driver.getWebDriver();
      const known = await wd.getAllWindowHandles();
      await wd.findElement(By.id(buttonId)).click();
      const handle = await switchToNewWindow(wd, known);
      if (recording) {
        // Once registered, the popup starts recording
        await recordingStarted(wd);
      } else {
        await eventsProcessed(500);
      }
      return handle;
    }

    async function submitInPopup(value: string): Promise<void> {
      const wd = await driver.getWebDriver();
      await wd.findElement(By.id('popup-input')).sendKeys(value);
      await wd.findElement(By.id('popup-submit')).click();
    }

    async function startOnOpener(): Promise<string> {
      await driver.toggleRecording();
      const wd = await driver.getWebDriver();
      await wd.get(openerUrl);
      await recordingStarted(wd);
      return wd.getWindowHandle();
    }

    test('Should record interactions in a popup window', async () => {
      // Given
      await startOnOpener();
      // When
      await openPopup('open-popup');
      await submitInPopup('a');
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...typed(7, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(9, 'popup-submit', 'windowHandle2'),
        ]);
      });
    });

    test('Should start the recording in a window that has an opener', async () => {
      // Given
      const wd = await driver.getWebDriver();
      await wd.get(openerUrl);
      await pageLoaded(wd);
      const mainHandle = await wd.getWindowHandle();
      const popupHandle = await openPopup('open-popup', false);
      const popupUrl = await wd.getCurrentUrl();
      // A popup window can't have tabs
      await wd.switchTo().window(mainHandle);
      await driver.toggleRecording();
      await wd.switchTo().window(popupHandle);
      // When
      await wd.navigate().refresh();
      await recordingStarted(wd);
      await submitInPopup('a');
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(popupUrl),
          ...typed(3, 'popup-input', 'a', 'windowHandle1'),
          ...clicked(5, 'popup-submit'),
        ]);
      });
    });

    test('Should keep the main window handle when the window the recording started in redirects', async () => {
      // Given
      const wd = await driver.getWebDriver();
      await wd.get(openerUrl);
      await pageLoaded(wd);
      const mainHandle = await wd.getWindowHandle();
      const popupHandle = await openPopup('open-popup', false);
      // A popup window can't have tabs
      await wd.switchTo().window(mainHandle);
      await driver.toggleRecording();
      await wd.switchTo().window(popupHandle);
      const redirectUrl = `http://localhost:${_HTTPPORT}/webpages/popupRedirect.html`;
      // When
      await wd.get(redirectUrl);
      await wd.wait(until.urlContains('popupWindow.html'), 10000);
      await recordingStarted(wd);
      await submitInPopup('a');
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(redirectUrl),
          ...typed(3, 'popup-input', 'a', 'windowHandle1'),
          ...clicked(5, 'popup-submit'),
        ]);
      });
    });

    test('Should record clearing and synthetic clicks in a popup window with its handle', async () => {
      // Given
      const wd = await driver.getWebDriver();
      await startOnOpener();
      await openPopup('open-popup');
      // When
      await wd.findElement(By.id('popup-prefilled')).sendKeys('y');
      await wd.findElement(By.id('popup-hijacked')).click();
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          reportZestStatementScrollTo(
            7,
            'popup-prefilled',
            'id',
            anyWait,
            'windowHandle2'
          ),
          reportZestStatementClear(8, 'popup-prefilled', 'id', 'windowHandle2'),
          reportZestStatementSendKeys(
            9,
            'popup-prefilled',
            'xy',
            'id',
            anyWait,
            'windowHandle2'
          ),
          ...clicked(10, 'popup-hijacked', 'windowHandle2'),
        ]);
      });
    });

    test('Should keep the popup window handle when the popup loses its opener', async () => {
      // Given
      const wd = await driver.getWebDriver();
      await startOnOpener();
      await openPopup('open-popup');
      // When
      await wd.findElement(By.id('popup-coop')).click();
      await wd.wait(until.urlContains('?coop'), 10000);
      await pageLoaded(wd);
      await eventsProcessed(500);
      expect(await wd.executeScript('return window.opener === null')).toBe(
        true
      );
      await wd.findElement(By.id('popup-input')).sendKeys('a');
      await wd.findElement(By.id('popup-hijacked')).click();
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...clicked(7, 'popup-coop', 'windowHandle2'),
          ...typed(9, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(11, 'popup-hijacked', 'windowHandle2'),
        ]);
      });
    });

    test('Should record closing a popup window and going back to the main one', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      await openPopup('open-popup');
      await submitInPopup('a');
      await eventsProcessed(500);
      // When
      await wd.close();
      await wd.switchTo().window(main);
      await eventsProcessed(500);
      await wd.findElement(By.id('main-click')).click();
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...typed(7, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(9, 'popup-submit', 'windowHandle2'),
          reportZestStatementClose(11, 'windowHandle2'),
          switched(12, 'windowHandle1'),
          ...clicked(13, 'main-click'),
        ]);
      });
    });

    test('Should record closing a popup window from the main one', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      await openPopup('open-popup');
      await submitInPopup('a');
      await eventsProcessed(500);
      // When
      await wd.switchTo().window(main);
      await wd.findElement(By.id('close-popup')).click();
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...typed(7, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(9, 'popup-submit', 'windowHandle2'),
          switched(11, 'windowHandle1'),
          ...clicked(12, 'close-popup'),
          switched(14, 'windowHandle2'),
          reportZestStatementClose(15, 'windowHandle2'),
        ]);
      });
    });

    test('Should record closing a popup window before a click in the main one right after', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      await openPopup('open-popup');
      await submitInPopup('a');
      await eventsProcessed(500);
      // When
      await wd.close();
      await wd.switchTo().window(main);
      await wd.findElement(By.id('main-click')).click();
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...typed(7, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(9, 'popup-submit', 'windowHandle2'),
          reportZestStatementClose(11, 'windowHandle2'),
          switched(12, 'windowHandle1'),
          ...clicked(13, 'main-click'),
        ]);
      });
    });

    test('Should not register a popup window again when it is reloaded', async () => {
      // Given
      const wd = await driver.getWebDriver();
      await startOnOpener();
      await openPopup('open-popup');
      // When
      await wd.navigate().refresh();
      await pageLoaded(wd);
      await eventsProcessed(500);
      await submitInPopup('a');
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...typed(7, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(9, 'popup-submit', 'windowHandle2'),
        ]);
      });
    });

    test('Should start the popup window handles again in a new recording', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      await openPopup('open-popup');
      await wd.close();
      await wd.switchTo().window(main);
      await driver.toggleRecording();
      await eventsProcessed(500);
      actualData.length = 0;
      // When
      await startOnOpener();
      await openPopup('open-popup');
      await submitInPopup('a');
      // Then
      await expectEventually(() => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          ...typed(7, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(9, 'popup-submit', 'windowHandle2'),
        ]);
      });
    });

    test('Should record switching between popup windows and the main window', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      const popupA = await openPopup('open-popup');
      await wd.switchTo().window(main);
      const popupB = await openPopup('open-popup-2');
      // When
      await wd.switchTo().window(popupA);
      await submitInPopup('a');
      await eventsProcessed(500);
      await wd.switchTo().window(main);
      await wd.findElement(By.id('main-click')).click();
      await eventsProcessed(500);
      await wd.switchTo().window(popupB);
      await submitInPopup('b');
      await eventsProcessed(500);
      await wd.switchTo().window(popupA);
      await wd.findElement(By.id('popup-submit')).click();
      await eventsProcessed(500);
      await wd.switchTo().window(main);
      await wd.findElement(By.id('main-click')).click();
      // Then
      await expectEventually(async () => {
        expect(actualData).toEqual([
          reportZestStatementComment(),
          reportZestStatementLaunch(openerUrl),
          ...clicked(3, 'open-popup'),
          ...popupFound(5, 'windowHandle2'),
          switched(7, 'windowHandle1'),
          ...clicked(8, 'open-popup-2'),
          ...popupFound(10, 'windowHandle3'),
          switched(12, 'windowHandle2'),
          ...typed(13, 'popup-input', 'a', 'windowHandle2'),
          ...clicked(15, 'popup-submit', 'windowHandle2'),
          switched(17, 'windowHandle1'),
          ...clicked(18, 'main-click'),
          switched(20, 'windowHandle3'),
          ...typed(21, 'popup-input', 'b', 'windowHandle3'),
          ...clicked(23, 'popup-submit', 'windowHandle3'),
          switched(25, 'windowHandle2'),
          ...clicked(26, 'popup-submit', 'windowHandle2'),
          switched(28, 'windowHandle1'),
          ...clicked(29, 'main-click'),
        ]);
        expect(await wd.findElement(By.id('result')).getText()).toBe(
          'a;main;b;a;main;'
        );
      });
    });

    async function stopAndReplay(
      mode: string
    ): Promise<{rows: string[]; result: string}> {
      return replayRecording(mode, openerUrl, (wd) =>
        wd.findElement(By.id('result')).getText()
      );
    }

    test.each(['window', 'tab'])(
      'Should replay a recorded popup window in a new %s',
      async (mode) => {
        // Given
        const wd = await driver.getWebDriver();
        const main = await startOnOpener();
        await openPopup('open-popup');
        await submitInPopup('a');
        await wd.findElement(By.id('popup-close')).click();
        await wd.switchTo().window(main);
        await eventsProcessed();
        // When
        const {rows, result} = await stopAndReplay(mode);
        // Then
        expect(states(rows)).toEqual([
          'skipped', // Comment
          ...Array(11).fill('ok'),
          'ok', // Close the popup, which closed itself
          'ok', // Switch back to the main window
          'skipped', // Close the main window
        ]);
        expect(result).toBe('a;');
        // The script view and the main window
        expect(await wd.getAllWindowHandles()).toHaveLength(2);
      },
      120000
    );

    test('Should replay closing a popup window from the main one', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      await openPopup('open-popup');
      await submitInPopup('a');
      await eventsProcessed(500);
      await wd.switchTo().window(main);
      await wd.findElement(By.id('close-popup')).click();
      await eventsProcessed();
      // When
      const {rows, result} = await stopAndReplay('tab');
      // Then
      expect(states(rows)).toEqual([
        'skipped', // Comment
        ...Array(12).fill('ok'),
        'ok', // Switch to the popup, closed by the main window
        'ok', // Close the popup
        'ok', // Switch back to the main window
        'skipped', // Close the main window
      ]);
      expect(result).toBe('a;');
      // The script view and the main window
      expect(await wd.getAllWindowHandles()).toHaveLength(2);
    }, 120000);

    test('Should replay switching between popup windows and the main window', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      const popupA = await openPopup('open-popup');
      await wd.switchTo().window(main);
      const popupB = await openPopup('open-popup-2');
      await wd.switchTo().window(popupA);
      await submitInPopup('a');
      await eventsProcessed(500);
      await wd.switchTo().window(main);
      await wd.findElement(By.id('main-click')).click();
      await eventsProcessed(500);
      await wd.switchTo().window(popupB);
      await submitInPopup('b');
      await eventsProcessed(500);
      await wd.switchTo().window(popupA);
      await wd.findElement(By.id('popup-submit')).click();
      await eventsProcessed();
      // Firefox cannot open a tab from a popup window
      await wd.switchTo().window(main);
      // When
      const {rows, result} = await stopAndReplay('window');
      // Then
      expect(states(rows).filter((s) => s === 'failed')).toEqual([]);
      expect(result).toBe('a;main;b;a;');
    }, 120000);

    test('Should fail the replay if the popup window is not opened', async () => {
      // Given
      const wd = await driver.getWebDriver();
      const main = await startOnOpener();
      await openPopup('open-popup');
      await submitInPopup('a');
      await eventsProcessed();
      // Firefox cannot open a tab from a popup window
      await wd.switchTo().window(main);
      await driver.toggleRecording();
      await eventsProcessed(500);
      await wd.switchTo().newWindow('tab');
      await wd.get(await driver.getScriptViewURL());
      await wd.wait(
        until.elementIsEnabled(wd.findElement(By.id('run-btn'))),
        10000
      );
      // Disable the click that opens the popup and the sleep after it
      for (const position of [3, 4]) {
        const row = (await wd.findElements(By.css('#script-body tr')))[
          position
        ];
        // The row's buttons are only shown while the mouse is over it
        await wd.executeScript(
          'arguments[0].dispatchEvent(new MouseEvent("dblclick", {bubbles: true}))',
          row
        );
        const enabled = await wd.findElement(
          By.css('#edit-fields input[name="enabled"]')
        );
        if (await enabled.isSelected()) {
          await enabled.click();
        }
        await wd.findElement(By.id('edit-save')).click();
        await eventsProcessed(500);
      }
      // When
      await wd.findElement(By.id('run-btn')).click();
      const rows = await replayFinished(wd, 90000);
      // Then
      expect(states(rows).slice(0, 6)).toEqual([
        'skipped',
        'ok',
        'ok',
        'skipped',
        'skipped',
        'failed',
      ]);
      expect(
        await wd.findElement(By.css('#script-body tr.failed')).getText()
      ).toContain('Window not found: windowHandle2');
    }, 120000);
  });
}

describe('Chrome Integration Test', () => {
  integrationTests(BROWSERNAME.CHROME, HTTPPORT, JSONPORT);
});

describe('Edge Integration Test', () => {
  integrationTests(BROWSERNAME.EDGE, HTTPPORT, JSONPORT);
});

describe('Firefox Integration Test', () => {
  integrationTests(BROWSERNAME.FIREFOX, HTTPPORT, JSONPORT);
});
