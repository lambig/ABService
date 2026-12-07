// Page identity includes fragments; HTTP Document requests do not send them.
// Do not decode or normalize query/encoded path characters when matching observations.
export const samePageUrl = (left, right) => left === right;
export const sameRequestUrl = (left, right) => left === right;
export const matchesDocumentUrl = (requestUrl, pageUrl) => requestUrl === pageUrl.split('#', 1)[0];
