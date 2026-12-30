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
import {installCssEscape} from './shadowMocks';

jest.mock('webextension-polyfill');

// These lines must appear before the source import
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as typeof global.TextDecoder;

// eslint-disable-next-line import/order,import/first
import * as src from '../../source/ContentScript/index';
// eslint-disable-next-line import/order,import/first
import {
  getInteractableState,
  hasInteractableTagAncestor,
  isInteractableTag,
} from '../../source/ContentScript/util';

beforeAll(installCssEscape);

beforeEach(() => {
  document.body.innerHTML = '';
});

function reportedLinks(): src.ReportedElement[] {
  const mockFn = jest.fn();
  src.reportPageLinks(document, mockFn);
  return mockFn.mock.calls.map((call) => call[0] as src.ReportedElement);
}

function hrefs(links: src.ReportedElement[]): (string | null)[] {
  return links.map((link) => link.href);
}

describe('ReportedElement href', () => {
  test('resolves relative AREA href', () => {
    // Given
    document.body.innerHTML =
      '<map name="m"><area href="/score/area" shape="rect" coords="0,0,1,1"></map>';
    const area = document.querySelector('area') as Element;
    // When
    const re = new src.ReportedElement(area, 'http://localhost/');
    // Then
    expect(re.href).toBe('http://localhost/score/area');
  });

  test('resolves relative SVG A href', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/score/svg"><text>Link</text></a></svg>';
    const a = document.querySelector('svg a') as Element;
    // When
    const re = new src.ReportedElement(a, 'http://localhost/');
    // Then
    expect(re.href).toBe('http://localhost/score/svg');
  });

  test('resolves SVG A xlink:href', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="xlink"><text>Link</text></a></svg>';
    const a = document.querySelector('svg a') as Element;
    // When
    const re = new src.ReportedElement(a, 'http://localhost/');
    // Then
    expect(re.href).toBe('http://localhost/xlink');
  });

  test('keeps href that can not be resolved', () => {
    // Given
    const area = document.createElement('area');
    area.setAttribute('href', 'http://[invalid');
    // When
    const re = new src.ReportedElement(area, 'http://localhost/');
    // Then
    expect(re.href).toBe('http://[invalid');
  });

  test.each([
    [
      '<svg xmlns="http://www.w3.org/2000/svg"><use href="icons.svg#close"/></svg>',
      'use',
    ],
    [
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="logo.png"/></svg>',
      'image',
    ],
    ['<div href="other">x</div>', 'div'],
  ])('does not resolve href of other elements: %s', (html, selector) => {
    // Given: they are usually resources, which ZAP would request if full URLs
    document.body.innerHTML = html;
    const el = document.querySelector(selector) as Element;
    // When
    const re = new src.ReportedElement(el, 'http://localhost/');
    // Then
    expect(re.href).toBe(el.getAttribute('href'));
  });

  test('ignores xlink:href of other elements', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="icons.svg#close"/></svg>';
    const use = document.querySelector('use') as Element;
    // When
    const re = new src.ReportedElement(use, 'http://localhost/');
    // Then
    expect(re.href).toBeUndefined();
  });

  test('has no href if element has none', () => {
    // Given
    const el = document.createElement('div');
    // When
    const re = new src.ReportedElement(el, 'http://localhost/');
    // Then
    expect(re.href).toBeUndefined();
  });
});

describe('reportPageLinks', () => {
  test('reports SVG A links', () => {
    // Given
    document.body.innerHTML =
      '<a href="/html">html</a><svg xmlns="http://www.w3.org/2000/svg"><a href="/svg"><text>svg</text></a></svg>';
    // When
    const links = reportedLinks();
    // Then
    expect(hrefs(links)).toEqual([
      'http://localhost/html',
      'http://localhost/svg',
    ]);
    expect(links[1].elementLocator).toBeDefined();
  });

  test('reports links in NOSCRIPT text content', () => {
    // Given: as when scripting is enabled, the content is just text
    const noscript = document.createElement('noscript');
    noscript.textContent = '<a href="/noscript">Click me</a>';
    document.body.appendChild(noscript);
    // When
    const links = reportedLinks();
    // Then
    expect(hrefs(links)).toEqual(['http://localhost/noscript']);
    expect(links[0].tagName).toBe('A');
    expect(links[0].url).toBe('http://localhost/');
    expect(links[0].interactable).toEqual({
      visible: false,
      enabled: false,
      pointer: false,
    });
  });

  test('reports parsed NOSCRIPT links only once', () => {
    // Given: as when scripting is disabled, the content is parsed
    const noscript = document.createElement('noscript');
    const a = document.createElement('a');
    a.href = '/noscript';
    a.textContent = 'Click me';
    noscript.appendChild(a);
    document.body.appendChild(noscript);
    // When
    const links = reportedLinks();
    // Then
    expect(hrefs(links)).toEqual(['http://localhost/noscript']);
  });

  test('ignores NOSCRIPT without links', () => {
    // Given
    const noscript = document.createElement('noscript');
    noscript.textContent = 'Please enable JavaScript';
    document.body.appendChild(noscript);
    // When
    const links = reportedLinks();
    // Then
    expect(links).toEqual([]);
  });

  test('parses NOSCRIPT content only once, unless changed', () => {
    // Given
    const noscript = document.createElement('noscript');
    noscript.textContent = '<a href="/noscript">Click me</a>';
    document.body.appendChild(noscript);
    const parse = jest.spyOn(DOMParser.prototype, 'parseFromString');
    // When
    const first = reportedLinks();
    const second = reportedLinks();
    noscript.textContent = '<a href="/changed">Click me</a>';
    const changed = reportedLinks();
    // Then
    expect(parse).toHaveBeenCalledTimes(2);
    expect(hrefs(first)).toEqual(['http://localhost/noscript']);
    expect(second).toEqual([]);
    expect(hrefs(changed)).toEqual(['http://localhost/changed']);
    parse.mockRestore();
  });

  test('reports NOSCRIPT links again after the URL changes', () => {
    // Given
    const noscript = document.createElement('noscript');
    noscript.textContent = '<a href="noscript">Click me</a>';
    document.body.appendChild(noscript);
    const first = reportedLinks();
    // When
    window.history.pushState({}, '', '/dir/page');
    const afterPushState = reportedLinks();
    const again = reportedLinks();
    // Then
    window.history.pushState({}, '', '/');
    expect(hrefs(first)).toEqual(['http://localhost/noscript']);
    expect(hrefs(afterPushState)).toEqual(['http://localhost/dir/noscript']);
    expect(afterPushState[0].url).toBe('http://localhost/dir/page');
    expect(again).toEqual([]);
  });

  // The XPath expressions can't be evaluated here, jsdom does not support local-name() and matches
  // SVG elements by name, unlike browsers, the integration tests check that they match.
  test('reports SVG A links with XPath locators by local name', () => {
    // Given: links with the same CSS path, so located with XPath
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/svg1"><text>1</text></a><a href="/svg2"><text>2</text></a></svg>';
    // When
    const links = reportedLinks();
    // Then
    expect(hrefs(links)).toEqual([
      'http://localhost/svg1',
      'http://localhost/svg2',
    ]);
    expect(links.map((link) => link.elementLocator?.type)).toEqual([
      'xpath',
      'xpath',
    ]);
    expect(links.map((link) => link.elementLocator?.element)).toEqual([
      "/html/body/*[local-name()='svg']/*[local-name()='a'][1]",
      "/html/body/*[local-name()='svg']/*[local-name()='a'][2]",
    ]);
  });

  test('locates SVG elements with mixed-case names with XPath', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><a href="/fo1">x</a><a href="/fo2">x</a></foreignObject></svg>';
    // When
    const links = reportedLinks();
    // Then
    expect(links[1].elementLocator?.element).toBe(
      "/html/body/*[local-name()='svg']/*[local-name()='foreignObject']/a[2]"
    );
  });

  test('locates SVG elements with mixed-case names with CSS selectors', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><a href="/fo">x</a></foreignObject></svg>';
    // When
    const links = reportedLinks();
    // Then
    expect(links[0].elementLocator?.type).toBe('cssSelector');
    expect(links[0].elementLocator?.element).toBe(
      'body > svg > foreignObject > a'
    );
  });

  test('indexes the XPath steps among the siblings they match', () => {
    // Given: HTML and SVG A siblings, the local name step matches both
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/svg1"><text>1</text></a></svg>';
    const svg = document.querySelector('svg') as Element;
    const html = document.createElement('a');
    html.href = '/html';
    svg.appendChild(html);
    const svgLink = document.createElementNS('http://www.w3.org/2000/svg', 'a');
    svgLink.setAttribute('href', '/svg2');
    svg.appendChild(svgLink);
    // When
    const links = reportedLinks();
    // Then
    expect(hrefs(links)).toEqual([
      'http://localhost/svg1',
      'http://localhost/html',
      'http://localhost/svg2',
    ]);
    expect(links.map((link) => link.elementLocator?.element)).toEqual([
      "/html/body/*[local-name()='svg']/*[local-name()='a'][1]",
      "/html/body/*[local-name()='svg']/a",
      "/html/body/*[local-name()='svg']/*[local-name()='a'][3]",
    ]);
  });

  test('reports NOSCRIPT links apart from the same links in the page', () => {
    // Given
    document.body.innerHTML = '<a href="/page">Page</a>';
    const noscript = document.createElement('noscript');
    noscript.textContent = '<a href="/page">Page</a>';
    document.body.appendChild(noscript);
    // When
    const links = reportedLinks();
    // Then: not deduplicated, the link in the page has a locator
    expect(hrefs(links)).toEqual([
      'http://localhost/page',
      'http://localhost/page',
    ]);
    expect(links[0].toShortString()).not.toBe(links[1].toShortString());
    expect(links[1].toString()).not.toContain('noscript');
  });

  test('still reports the links in the page if NOSCRIPT content can not be parsed', () => {
    // Given: for example, not allowed by Trusted Types
    document.body.innerHTML = '<a href="/page">Page</a>';
    const noscript = document.createElement('noscript');
    noscript.textContent = '<a href="/noscript">No JS</a>';
    document.body.appendChild(noscript);
    const parse = jest
      .spyOn(DOMParser.prototype, 'parseFromString')
      .mockImplementation(() => {
        throw new TypeError('Not a TrustedHTML');
      });
    // When
    let links: src.ReportedElement[] = [];
    try {
      links = reportedLinks();
    } finally {
      parse.mockRestore();
    }
    // Then
    expect(hrefs(links)).toEqual(['http://localhost/page']);
  });
});

describe('reportPageLoaded', () => {
  test('reports SUMMARY elements', () => {
    // Given
    document.body.innerHTML =
      '<details><summary id="sum">More</summary><p>Hidden</p></details>';
    const mockFn = jest.fn();
    // When
    src.reportPageLoaded(document, mockFn);
    // Then
    const summaries = mockFn.mock.calls
      .map((call) => call[0] as src.ReportedElement)
      .filter((re) => re.tagName === 'SUMMARY');
    expect(summaries.length).toBe(1);
    expect(summaries[0].id).toBe('sum');
  });

  test('reports SVG A elements without links as pointer elements', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a id="nolink" style="cursor: pointer"><text>svg</text></a></svg>';
    const mockFn = jest.fn();
    // When
    src.reportPageLoaded(document, mockFn);
    // Then
    const reported = mockFn.mock.calls
      .map((call) => call[0] as src.ReportedElement)
      .filter((re) => re.id === 'nolink');
    expect(reported.length).toBe(1);
    expect(reported[0].tagName).toBe('a');
    expect(reported[0].href).toBeUndefined();
  });

  test('reports A elements without links as pointer elements', () => {
    // Given
    document.body.innerHTML =
      '<a id="nolink" onclick="void 0" style="cursor: pointer">x</a>';
    const mockFn = jest.fn();
    // When
    src.reportPageLoaded(document, mockFn);
    // Then
    const reported = mockFn.mock.calls
      .map((call) => call[0] as src.ReportedElement)
      .filter((re) => re.id === 'nolink');
    expect(reported.length).toBe(1);
    expect(reported[0].tagName).toBe('A');
  });
});

describe('getInteractableState', () => {
  test('gets the state of elements of other windows', () => {
    // Given: an element of another realm, as are those of a JSDOM created in a test
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const frameDoc = frame.contentDocument as Document;
    frameDoc.body.innerHTML = '<a href="/framed">framed</a>';
    const link = frameDoc.querySelector('a') as Element;
    expect(link instanceof HTMLElement).toBe(false);
    // When
    const state = getInteractableState(link);
    // Then
    expect(state.enabled).toBe(true);
  });

  test('gets the visibility of SVG elements from their bounding box', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/svg"><text>svg</text></a></svg>';
    const a = document.querySelector('svg a') as Element;
    // On the prototype, the DOM's own methods are used, not the element's properties.
    const rect = jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({width: 20, height: 10} as DOMRect);
    // When
    const state = getInteractableState(a);
    rect.mockRestore();
    // Then
    expect(state).toEqual({visible: true, enabled: true, pointer: false});
  });

  test('gets SVG elements without size as not visible', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/svg"><text>svg</text></a></svg>';
    const a = document.querySelector('svg a') as Element;
    // When
    const state = getInteractableState(a);
    // Then
    expect(state.visible).toBe(false);
  });

  test('gets elements of other namespaces as not interactable', () => {
    // Given
    const el = document.createElementNS('http://www.example.com/ns', 'x');
    // When
    const state = getInteractableState(el);
    // Then
    expect(state).toEqual({visible: false, enabled: false, pointer: false});
  });
});

describe('hasInteractableTagAncestor', () => {
  test('finds SVG A ancestors', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/svg"><text>svg</text></a></svg>';
    const text = document.querySelector('svg text') as Element;
    // When / Then
    expect(hasInteractableTagAncestor(text)).toBe(true);
  });

  test('finds SVG A ancestors with xlink:href', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="/svg"><text>svg</text></a></svg>';
    const text = document.querySelector('svg text') as Element;
    // When / Then
    expect(hasInteractableTagAncestor(text)).toBe(true);
  });

  test('ignores SVG A ancestors without links', () => {
    // Given
    document.body.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><a><text>svg</text></a></svg>';
    const text = document.querySelector('svg text') as Element;
    // When / Then
    expect(hasInteractableTagAncestor(text)).toBe(false);
  });
});

describe('isInteractableTag', () => {
  test.each([
    ['<a href="/x">x</a>', 'a', true],
    ['<a>x</a>', 'a', false],
    ['<map><area href="/x"></map>', 'area', true],
    ['<map><area></map>', 'area', false],
    ['<button>x</button>', 'button', true],
    ['<details><summary>x</summary></details>', 'summary', true],
    ['<div>x</div>', 'div', false],
    [
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/x"><text>x</text></a></svg>',
      'svg a',
      true,
    ],
    [
      '<svg xmlns="http://www.w3.org/2000/svg"><a><text>x</text></a></svg>',
      'svg a',
      false,
    ],
    [
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="/x"><text>x</text></a></svg>',
      'svg text',
      false,
    ],
  ])('%s (%s) is interactable: %s', (html, selector, expected) => {
    // Given
    document.body.innerHTML = html;
    const el = document.querySelector(selector) as Element;
    // When / Then
    expect(isInteractableTag(el)).toBe(expected);
  });
});
