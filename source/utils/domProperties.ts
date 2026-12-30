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

// Forms expose their controls as own properties, by name and id, which shadow any of the form's
// properties and methods (e.g. <input name="name"> makes form.name the input). These read the
// DOM's own values instead, from the prototype chain of the node, so it works with nodes of other
// frames. The getters are cached by prototype. For the methods, the prototype that has them is
// cached, the method is read when called as it might be replaced (e.g. stubbed).

type Getter = (this: object) => unknown;

const NO_GETTER: Getter = () => undefined;

const getters = new Map<string, WeakMap<object, Getter>>();

const holders = new Map<string, WeakMap<object, object>>();

function cacheFor<V extends object>(
  cache: Map<string, WeakMap<object, V>>,
  name: string
): WeakMap<object, V> {
  let byProto = cache.get(name);
  if (!byProto) {
    byProto = new WeakMap();
    cache.set(name, byProto);
  }
  return byProto;
}

function findDescriptor(
  node: object,
  name: string
): PropertyDescriptor | undefined {
  let proto = Object.getPrototypeOf(node);
  while (proto) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor) {
      return descriptor;
    }
    proto = Object.getPrototypeOf(proto);
  }
  return undefined;
}

function findMethod(
  node: object,
  name: string
): ((...args: unknown[]) => unknown) | undefined {
  const byProto = cacheFor(holders, name);
  const nodeProto = Object.getPrototypeOf(node);
  const cached = byProto.get(nodeProto);
  if (cached) {
    const method = Object.getOwnPropertyDescriptor(cached, name)?.value;
    if (typeof method === 'function') {
      return method;
    }
  }
  for (let proto = nodeProto; proto; proto = Object.getPrototypeOf(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor) {
      if (typeof descriptor.value !== 'function') {
        return undefined;
      }
      byProto.set(nodeProto, proto);
      return descriptor.value;
    }
  }
  return undefined;
}

function getNativeGetter(node: object, name: string): Getter {
  const byProto = cacheFor(getters, name);
  const proto = Object.getPrototypeOf(node);
  let get = byProto.get(proto);
  if (!get) {
    const descriptor = findDescriptor(node, name);
    if (descriptor && !descriptor.get) {
      // Read as undefined, it should not stop the processing of the page.
      console.warn(`ZAP Not an accessor: ${name}`, proto);
    }
    get = (descriptor?.get as Getter) ?? NO_GETTER;
    byProto.set(proto, get);
  }
  return get;
}

function getNativeProperty<T>(node: object, name: string): T | undefined {
  return getNativeGetter(node, name).call(node) as T | undefined;
}

function getter<T>(name: string, other: T): (node: Node) => T {
  return (node) => getNativeProperty<T>(node, name) ?? other;
}

const getNodeType = getter<number>('nodeType', 0);
const getNodeName = getter('nodeName', '');
const getTextContent = getter<string | null>('textContent', null);
const getParentNode = getter<ParentNode | null>('parentNode', null);
const getParentElement = getter<HTMLElement | null>('parentElement', null);
const getPreviousSibling = getter<ChildNode | null>('previousSibling', null);
const getNextSibling = getter<ChildNode | null>('nextSibling', null);
const getOwnerDocument = getter<Document | null>('ownerDocument', null);
const getTagName = getter('tagName', '');
const getId = getter('id', '');
const getLocalName = getter('localName', '');
const getNamespaceURI = getter<string | null>('namespaceURI', null);
const getClassList = getter<DOMTokenList | null>('classList', null);
const getPreviousElementSibling = getter<Element | null>(
  'previousElementSibling',
  null
);
const getOffsetWidth = getter('offsetWidth', 0);
const getOffsetHeight = getter('offsetHeight', 0);

function hasNativeProperty(node: object, name: string): boolean {
  return findDescriptor(node, name) !== undefined;
}

function hasNativeMethod(node: object, name: string): boolean {
  return findMethod(node, name) !== undefined;
}

function callNativeMethod<T>(
  node: object,
  name: string,
  ...args: unknown[]
): T {
  const method = findMethod(node, name);
  if (!method) {
    throw new TypeError(`Not a function: ${name}`);
  }
  return method.apply(node, args) as T;
}

function getAttr(element: Element, name: string): string | null {
  return callNativeMethod<string | null>(element, 'getAttribute', name);
}

function getAttrNS(
  element: Element,
  namespace: string | null,
  name: string
): string | null {
  return callNativeMethod<string | null>(
    element,
    'getAttributeNS',
    namespace,
    name
  );
}

function hasAttr(element: Element, name: string): boolean {
  return callNativeMethod<boolean>(element, 'hasAttribute', name);
}

function querySelectorAllOf<E extends Element = Element>(
  node: ParentNode,
  selectors: string
): NodeListOf<E> {
  return callNativeMethod<NodeListOf<E>>(node, 'querySelectorAll', selectors);
}

function getElementsByTagNameOf(
  element: Element,
  name: string
): HTMLCollectionOf<Element> {
  return callNativeMethod<HTMLCollectionOf<Element>>(
    element,
    'getElementsByTagName',
    name
  );
}

function getBoundingRect(element: Element): DOMRect {
  return callNativeMethod<DOMRect>(element, 'getBoundingClientRect');
}

function getRootNodeOf(node: Node): Node {
  return callNativeMethod<Node>(node, 'getRootNode');
}

function getOffsetSize(element: HTMLElement): {width: number; height: number} {
  return {width: getOffsetWidth(element), height: getOffsetHeight(element)};
}

/** Whether the element is disabled, false for elements that cannot be (e.g. forms). */
function isDisabled(element: Element): boolean {
  return getNativeProperty<boolean>(element, 'disabled') === true;
}

export {
  callNativeMethod,
  getAttr,
  getAttrNS,
  getBoundingRect,
  getClassList,
  getElementsByTagNameOf,
  getId,
  getLocalName,
  getNamespaceURI,
  getNativeProperty,
  getNextSibling,
  getNodeName,
  getNodeType,
  getOffsetSize,
  getOwnerDocument,
  getParentElement,
  getParentNode,
  getPreviousElementSibling,
  getPreviousSibling,
  getRootNodeOf,
  getTagName,
  getTextContent,
  hasAttr,
  hasNativeProperty,
  hasNativeMethod,
  isDisabled,
  querySelectorAllOf,
};
