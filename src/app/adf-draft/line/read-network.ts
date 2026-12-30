import { isApiAddress, isWsdl } from 'src/app/shared/utilities/api-description';
import { ParsedCurl, parseCurl } from 'src/app/shared/utilities/curl-parser';

/** Another server that is to become an API here. */
export interface NetworkAsked {
  type: 'rws' | 'soap';
  /** A request to it, or the address of its description. */
  curl: ParsedCurl | null;
  address: string;
  /** Its host, to say what it is. */
  host: string;
}

const CURL = /^\s*(?:\$\s*)?curl\s/i;
/** An address of a server like this one. */
const OWN = /\/api\/v2(?:\/|$)/i;

const urlOf = (text: string): URL | null => {
  try {
    const url = new URL(
      /^[a-z][\w+.-]*:\/\//i.test(text) ? text : `https://${text}`
    );
    return /^https?:$/.test(url.protocol) && url.hostname ? url : null;
  } catch {
    return null;
  }
};

/** What stands beside an address that is itself the wish. Anything else is a
 *  sentence of its own, and the address only a part of it. */
const BESIDE =
  /^(?:please|connect|import|add|create|make|new|use|call|openapi|swagger|wsdl|soap|rest|http|api|apis|service|spec|specification|definition|description|to|from|for|with|of|at|the|an?|this|that|our|its|is|here|us)$/i;

/** The request a text begins with, and the lines behind it. It can stand in
 *  several lines, each but the last with a sign that it goes on, or with an
 *  open quotation mark. */
export function requestIn(
  text: string
): { network: NetworkAsked; rest: string } | null {
  const lines = text.replace(/\\\r?\n/g, ' ').split('\n');
  if (!CURL.test(lines[0])) return null;
  let whole = '';
  while (lines.length) {
    whole += `${whole && '\n'}${lines.shift()}`;
    if ((whole.match(/(?<!\\)'/g)?.length ?? 0) % 2 === 0) break;
  }
  const network = networkIn(whole);
  return network && { network, rest: lines.join('\n') };
}

/** A pasted request to another server, or the address of the description of an
 *  API, alone or with a word before it. */
export function networkIn(text: string): NetworkAsked | null {
  if (CURL.test(text)) {
    try {
      const curl = parseCurl(text.trim().replace(/^\$\s*/, ''));
      const url = urlOf(curl.baseUrl);
      return !url || OWN.test(url.pathname) || url.origin === location.origin
        ? null
        : { type: 'rws', curl, address: curl.baseUrl, host: url.host };
    } catch {
      return null;
    }
  }
  const address = text
    .match(/\bhttps?:\/\/\S+/i)?.[0]
    .replace(/[)\]"',;.]+$/, '');
  if (!address || !isApiAddress(address)) return null;
  const words = text.replace(/\bhttps?:\/\/\S+/i, ' ').match(/[\w'-]+/g) ?? [];
  if (!words.every(word => BESIDE.test(word))) return null;
  const url = urlOf(address);
  if (!url || OWN.test(url.pathname)) return null;
  return {
    type: isWsdl(address) ? 'soap' : 'rws',
    curl: null,
    address,
    host: url.host,
  };
}

/** "api.weather.example.com" as the name of an API: "weather". */
export const nameOfHost = (host: string): string => {
  const parts = host
    .replace(/:\d+$/, '')
    .toLowerCase()
    .split('.')
    .filter(part => !/^(www|api|apis|rest|gateway)$/.test(part));
  const name = /^\d+$/.test(parts.at(-1) ?? '') ? host : (parts[0] ?? host);
  return name.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
};

/** Where the API is that a description is about: without the file. */
export const baseOf = (address: string): string => {
  const url = new URL(address);
  const path = url.pathname
    .replace(/\/[^/]*$/, '')
    .replace(/\/(swagger|swagger-ui|api-docs|docs|openapi)$/i, '');
  return `${url.origin}${path}`;
};
