/** The address of a SOAP service's description. */
export const isWsdl = (address: string): boolean =>
  /(?:\?|&)(?:single)?wsdl(?:[=&]|$)|\.wsdl(?:[?#]|$)/i.test(address);

/** An address that leads to the description of an API, not to a page. */
export const isApiAddress = (address: string): boolean =>
  isWsdl(address) ||
  /\/(?:[^/?#]*(?:openapi|swagger)[^/?#]*|v[23]\/api-docs|api-docs)(?:\.(?:json|ya?ml))?(?:[/?#]|$)/i.test(
    address
  );
