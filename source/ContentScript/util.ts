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
import {ElementLocator} from '../types/zestScript/ZestStatement';
import {
  HTML_NAMESPACE,
  SVG_NAMESPACE,
  ZAP_FLOATING_DIV,
} from '../utils/constants';
import {
  InteractableState,
  getLinkHref,
  isSvgLink,
} from '../types/ReportedModel';
import {
  getAttr,
  getBoundingRect,
  getClassList,
  getId,
  getLocalName,
  getNativeProperty,
  getNamespaceURI,
  getNextSibling,
  getNodeType,
  getOffsetSize,
  getOwnerDocument,
  getParentElement,
  getParentNode,
  getPreviousElementSibling,
  getPreviousSibling,
  getRootNodeOf,
  getTagName,
  hasAttr,
  hasNativeProperty,
  isDisabled,
} from '../utils/domProperties';

type Root = Document | ShadowRoot;

// Do not use instanceof, it does not work with nodes of other frames.
function isDocument(node: Node): node is Document {
  return getNodeType(node) === Node.DOCUMENT_NODE;
}

function isShadowRoot(node: Node): node is ShadowRoot {
  return getNodeType(node) === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node;
}

function isHtmlElement(node: Node): node is HTMLElement {
  return (
    getNodeType(node) === Node.ELEMENT_NODE &&
    getNamespaceURI(node as Element) === HTML_NAMESPACE
  );
}

const dynamicClassElements = new WeakSet<Element>();
const inputClassSnapshots = new WeakMap<Element, string>();

function markClassAsDynamic(element: Element): void {
  dynamicClassElements.add(element);
}

function snapshotInputClass(element: Element): void {
  if (!inputClassSnapshots.has(element)) {
    inputClassSnapshots.set(element, getAttr(element, 'class') ?? '');
  }
}

function hasClassChangedSinceSnapshot(element: Element): boolean {
  if (!inputClassSnapshots.has(element)) return false;
  return inputClassSnapshots.get(element) !== (getAttr(element, 'class') ?? '');
}

function isElementPathUnique(path: string, documentElement: Root): boolean {
  try {
    return documentElement.querySelectorAll(path).length === 1;
  } catch {
    // Not a valid selector (e.g. a class name with special characters).
    return false;
  }
}

function isElementXPathUnique(
  xpath: string,
  documentElement: Document
): boolean {
  const result = documentElement.evaluate(
    xpath,
    documentElement,
    null,
    XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
    null
  );
  return result.snapshotLength === 1;
}

/** The type selector of the element, the case matters for non HTML elements (e.g. SVG). */
function getTypeSelector(element: Element): string {
  return CSS.escape(getLocalName(element));
}

function getCSSSelector(
  element: HTMLElement,
  documentElement: Document
): string {
  let selector = getTypeSelector(element);
  const parent = getParentNode(element);
  if (selector === 'html') {
    selector = 'body';
  } else if (element === documentElement.body) {
    selector = 'body';
  } else if (parent) {
    const parentSelector = getCSSSelector(
      parent as HTMLElement,
      documentElement
    );
    selector = `${parentSelector} > ${selector}`;
  }
  return selector;
}

function isZapDiv(node: ChildNode): boolean {
  if (node instanceof Element) {
    return getAttr(node as Element, 'id') === ZAP_FLOATING_DIV;
  }
  return false;
}

function safeXPathString(value: string): string {
  if (!value.includes("'")) {
    return `'${value}'`;
  }
  if (!value.includes('"')) {
    return `"${value}"`;
  }
  const parts = value
    .split("'")
    .map((part) => `'${part}'`)
    .join(`, "'", `);
  return `concat(${parts})`;
}

function getFormAbsoluteXPath(
  form: HTMLElement,
  documentElement: Document
): string {
  const name = getAttr(form, 'name');
  if (name) {
    const nameXPath = `//form[@name=${safeXPathString(name)}]`;
    if (isElementXPathUnique(nameXPath, documentElement)) {
      return nameXPath;
    }
  }

  const forms = documentElement.getElementsByTagName('form');
  let index = 1;
  for (let i = 0; i < forms.length; i += 1) {
    if (forms[i] === form) {
      index = i + 1;
      break;
    }
  }
  return `//form[${index}]`;
}

function isStableClass(element: Element): boolean {
  return (
    !dynamicClassElements.has(element) && !hasClassChangedSinceSnapshot(element)
  );
}

function isUniqueClassName(
  element: HTMLElement,
  documentElement: Document
): boolean {
  const classList = getClassList(element);
  return (
    classList?.length === 1 &&
    classList.item(0) != null &&
    isStableClass(element) &&
    isElementPathUnique(`.${classList.item(0)}`, documentElement)
  );
}

function buildFullXPath(
  element: HTMLElement,
  documentElement: Document
): string {
  const tagName = getTagName(element);
  if (!tagName) {
    return '';
  }

  // In HTML documents XPath name tests match only HTML elements, so others (e.g. SVG) are matched
  // by local name, in any namespace.
  const isHtml = isHtmlElement(element);
  const localName = getLocalName(element);
  let selector = isHtml
    ? tagName.toLowerCase()
    : `*[local-name()=${safeXPathString(localName)}]`;
  const id = getId(element);
  // The siblings the step matches, to index the element among them.
  const isMatchedSibling = (sibling: Node): boolean =>
    getNodeType(sibling) === Node.ELEMENT_NODE &&
    getLocalName(sibling) === localName &&
    (!isHtml || isHtmlElement(sibling));

  if (id && isElementXPathUnique(selector, documentElement)) {
    selector += `[@id=${safeXPathString(id)}]`;
  } else {
    let index = 1;
    let sibling = getPreviousSibling(element);
    let isUnique = true;
    while (sibling) {
      if (isMatchedSibling(sibling) && !isZapDiv(sibling)) {
        index += 1;
        isUnique = false;
      }
      sibling = getPreviousSibling(sibling);
    }

    if (isUnique) {
      sibling = getNextSibling(element);
      while (sibling) {
        if (isMatchedSibling(sibling)) {
          isUnique = false;
          break;
        }
        sibling = getNextSibling(sibling);
      }
    }

    if (index !== 1 || !isUnique) {
      selector += `[${index}]`;
    }
  }

  const parent = getParentNode(element);
  if (parent) {
    const parentSelector = buildFullXPath(
      parent as HTMLElement,
      documentElement
    );
    selector = `${parentSelector}/${selector}`;
  }
  return selector;
}

function getXPath(element: HTMLElement, documentElement: Document): string {
  const tag = getTagName(element);
  if (!tag) {
    return '';
  }

  if (tag === 'A') {
    const text = element.textContent;
    if (text) {
      const textXPath = `//a[text()=${safeXPathString(text)}]`;
      if (isElementXPathUnique(textXPath, documentElement)) {
        return textXPath;
      }
    }
  }

  return buildFullXPath(element, documentElement);
}

function getLocator(
  element: HTMLElement,
  documentElement: Document
): ElementLocator {
  const path: ElementLocator = new ElementLocator('', '');

  const tagName = getTagName(element);
  if (tagName === 'FORM') {
    path.type = 'xpath';
    path.element = getFormAbsoluteXPath(element, documentElement);
    return path;
  }

  const labelable = element as HTMLInputElement;
  if (labelable.labels?.length) {
    const firstLabel = labelable.labels[0] as HTMLLabelElement;
    const text = firstLabel.textContent;
    if (text) {
      const tag = tagName.toLowerCase();
      const labelXPath = `//${tag}[@id=//label[text()=${safeXPathString(text)}]/@for]`;
      if (isElementXPathUnique(labelXPath, documentElement)) {
        path.type = 'xpath';
        path.element = labelXPath;
        return path;
      }
    }
  }

  const labelFor =
    tagName === 'LABEL' ? (element as HTMLLabelElement).htmlFor : '';
  const labelForSelector = labelFor
    ? `label[for=${JSON.stringify(labelFor)}]`
    : '';

  const id = getId(element);
  if (id) {
    path.type = 'id';
    path.element = id;
  } else if (
    labelForSelector &&
    isElementPathUnique(labelForSelector, documentElement)
  ) {
    path.type = 'cssSelector';
    path.element = labelForSelector;
  } else if (isUniqueClassName(element, documentElement)) {
    path.type = 'className';
    path.element = `${getClassList(element)?.item(0)}`;
  } else {
    const selector = getCSSSelector(element, documentElement);
    if (selector && isElementPathUnique(selector, documentElement)) {
      path.type = 'cssSelector';
      path.element = selector;
    } else {
      const xpath = getXPath(element, documentElement);
      if (xpath) {
        path.type = 'xpath';
        path.element = xpath;
      }
    }
  }

  return path;
}

/** Gets a selector, by id or class, that is unique in the root, if there is one. */
function getUniqueRootSelector(element: Element, root: Root): string | null {
  const id = getId(element);
  if (id) {
    const idSelector = `#${CSS.escape(id)}`;
    if (isElementPathUnique(idSelector, root)) {
      return idSelector;
    }
  }
  const classList = getClassList(element);
  if (classList?.length === 1 && isStableClass(element)) {
    const classSelector = `.${CSS.escape(classList.item(0) as string)}`;
    if (isElementPathUnique(classSelector, root)) {
      return classSelector;
    }
  }
  return null;
}

function isFirstMatch(selector: string, element: Element, root: Root): boolean {
  try {
    // The first match is the one used when replaying.
    return root.querySelector(selector) === element;
  } catch {
    return false;
  }
}

function getNthOfType(element: Element): string {
  let index = 1;
  const localName = getLocalName(element);
  const namespaceURI = getNamespaceURI(element);
  let sibling = getPreviousElementSibling(element);
  while (sibling) {
    if (
      getLocalName(sibling) === localName &&
      getNamespaceURI(sibling) === namespaceURI
    ) {
      index += 1;
    }
    sibling = getPreviousElementSibling(sibling);
  }
  return `${getTypeSelector(element)}:nth-of-type(${index})`;
}

/**
 * Gets a CSS selector of the element, relative to the given root (document or shadow root), that
 * finds it as the first match, the shortest found climbing from the element.
 */
function getRootCssSelector(element: Element, root: Root): string {
  const unique = getUniqueRootSelector(element, root);
  if (unique) {
    return unique;
  }
  const parts: string[] = [];
  let current: Element | null = element;
  while (current) {
    parts.unshift(getNthOfType(current));
    const suffix = parts.join(' > ');
    // Unique, not just the first match, as it is not anchored.
    if (isElementPathUnique(suffix, root)) {
      return suffix;
    }
    current =
      getParentNode(current) === root ? null : getParentElement(current);
    const anchor: string | null = current
      ? getUniqueRootSelector(current, root)
      : null;
    if (anchor && isFirstMatch(`${anchor} > ${suffix}`, element, root)) {
      return `${anchor} > ${suffix}`;
    }
  }
  const full = parts.join(' > ');
  // The chain alone is not anchored to the root, it might match other elements first.
  const candidates = [full];
  if (isShadowRoot(root)) {
    // The top level elements of a shadow root are the only ones without a parent element.
    candidates.push([`${parts[0]}:not(* > *)`, ...parts.slice(1)].join(' > '));
  }
  const selector = candidates.find((candidate) =>
    isFirstMatch(candidate, element, root)
  );
  if (!selector) {
    console.warn('ZAP Failed to find a selector for the element', element);
    return full;
  }
  return selector;
}

/**
 * Gets the locator of the given element, if it's in a shadow root the locator is a CSS selector
 * relative to that root and the CSS selectors of the (open or closed) hosts are in the shadow path.
 */
function getPath(
  element: HTMLElement,
  documentElement: Document | ShadowRoot
): ElementLocator {
  const root = getRootNodeOf(element);
  if (isDocument(root)) {
    // The element might be slotted into the given shadow root, locate it in its own document.
    return getLocator(element, root);
  }
  if (!isShadowRoot(root)) {
    // Not connected.
    return getLocator(
      element,
      isDocument(documentElement)
        ? documentElement
        : (getOwnerDocument(element) as Document)
    );
  }

  const hosts: string[] = [];
  let current: Node = root;
  while (isShadowRoot(current)) {
    const {host} = current;
    // Forms cannot be shadow hosts, no controls shadow the method.
    const hostRoot = host.getRootNode() as Root;
    hosts.unshift(getRootCssSelector(host, hostRoot));
    current = hostRoot;
  }
  return new ElementLocator(
    'cssSelector',
    getRootCssSelector(element, root),
    hosts
  );
}

/**
 * Gets the shadow root of the given element, including closed ones (extension APIs only).
 */
function getShadowRoot(element: Element): ShadowRoot | null {
  // Firefox.
  if (hasNativeProperty(element, 'openOrClosedShadowRoot')) {
    return (
      getNativeProperty<ShadowRoot | null>(element, 'openOrClosedShadowRoot') ??
      null
    );
  }
  // Chrome and Edge.
  const dom = (
    globalThis as unknown as {
      chrome?: {
        dom?: {openOrClosedShadowRoot?: (e: Element) => ShadowRoot};
      };
    }
  ).chrome?.dom;
  if (dom?.openOrClosedShadowRoot) {
    // Only HTML elements are accepted.
    if (!isHtmlElement(element)) {
      return null;
    }
    try {
      return dom.openOrClosedShadowRoot(element) ?? null;
    } catch {
      return null;
    }
  }
  return getNativeProperty<ShadowRoot | null>(element, 'shadowRoot') ?? null;
}

// The elements reported on their own, not as pointer elements.
const INTERACTABLE_TAG_NAMES = new Set([
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'BUTTON',
  'SUMMARY',
]);

// Reported as links only if they have a link, otherwise they might be reported as pointer elements.
const LINK_TAG_NAMES = new Set(['A', 'AREA']);

function isInteractableTag(el: Element): boolean {
  if (isHtmlElement(el)) {
    const tagName = getTagName(el);
    if (LINK_TAG_NAMES.has(tagName)) {
      return hasAttr(el, 'href');
    }
    return INTERACTABLE_TAG_NAMES.has(tagName);
  }
  return isSvgLink(el) && getLinkHref(el) !== null;
}

function hasInteractableTagAncestor(el: Element): boolean {
  let parent = getParentElement(el);
  let depth = 0;
  // Do not traverse the whole tree.
  while (parent && depth < 15) {
    if (isInteractableTag(parent)) {
      return true;
    }
    parent = getParentElement(parent);
    depth += 1;
  }
  return false;
}

function getWindow(el: Element): Window {
  // The element might be of another window (realm), whose getComputedStyle is needed.
  return getOwnerDocument(el)?.defaultView ?? window;
}

function hasPointerStyle(el: Element): boolean {
  const compStyles = getWindow(el).getComputedStyle(el, 'hover');
  return compStyles.getPropertyValue('cursor') === 'pointer';
}

function isHiddenByParent(el: Element): boolean {
  let node: Element | null = el;
  while (node) {
    const nodeStyle =
      getOwnerDocument(node)?.defaultView?.getComputedStyle(node);
    if (
      nodeStyle?.display === 'none' ||
      nodeStyle?.opacity === '0' ||
      (nodeStyle as CSSStyleDeclaration & {contentVisibility?: string})
        ?.contentVisibility === 'hidden'
    ) {
      return true;
    }
    node = getParentElement(node);
  }
  return false;
}

function isSvgElement(el: Element): el is SVGElement {
  return getNamespaceURI(el) === SVG_NAMESPACE;
}

function hasSize(el: HTMLElement | SVGElement): boolean {
  if (isHtmlElement(el)) {
    const offset = getOffsetSize(el);
    return offset.width > 0 || offset.height > 0;
  }
  // SVG elements have no offset size.
  const rect = getBoundingRect(el);
  return rect.width > 0 || rect.height > 0;
}

function getInteractableState(el: Element): InteractableState {
  // Not instanceof, it does not match SVG elements nor the elements of other windows (realms).
  if (!isHtmlElement(el) && !isSvgElement(el)) {
    return {visible: false, enabled: false, pointer: false};
  }

  const enabled = !isDisabled(el) && getAttr(el, 'aria-disabled') !== 'true';

  const s = getWindow(el).getComputedStyle(el);
  const visible =
    getAttr(el, 'aria-hidden') !== 'true' &&
    s.display !== 'none' &&
    s.visibility !== 'hidden' &&
    s.visibility !== 'collapse' &&
    s.opacity !== '0' &&
    hasSize(el) &&
    !isHiddenByParent(el);
  const pointer = hasPointerStyle(el);

  return {visible, enabled, pointer};
}

export {
  getPath,
  getShadowRoot,
  isShadowRoot,
  hasPointerStyle,
  getInteractableState,
  hasInteractableTagAncestor,
  isInteractableTag,
  markClassAsDynamic,
  safeXPathString,
  snapshotInputClass,
};
