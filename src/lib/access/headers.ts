/**
 * Request headers the proxy (proxy.ts) stamps on every API request, so the guard knows which
 * module the request belongs to. The proxy overwrites any value a browser sends.
 */
export const ACCESS_PATH_HEADER = 'x-vcfo-path';
export const ACCESS_METHOD_HEADER = 'x-vcfo-method';
