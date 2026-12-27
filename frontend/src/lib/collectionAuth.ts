import type { HeaderEntry } from '../types/models';
import { encodeUtf8Base64 } from './utf8Base64';

type AuthSource = {
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: string;
};

/** Apply request auth, inheriting collection auth when the request says inherit. */
export function applyCollectionAuth(
  headers: HeaderEntry[],
  request: AuthSource,
  collection: AuthSource | null | undefined,
  expand: (value: string) => string,
): HeaderEntry[] {
  let authType = request.authType || 'inherit';
  let authUser = expand(request.authUser || '');
  let authPass = expand(request.authPass || '');
  let authToken = expand(request.authToken || '');
  let authKey = expand(request.authKey || '');
  let authValue = expand(request.authValue || '');
  let authApiKeyIn = request.authApiKeyIn || 'header';
  if (authType === 'inherit') {
    if (collection?.authType && collection.authType !== 'none') {
      authType = collection.authType;
      authUser = expand(collection.authUser || '');
      authPass = expand(collection.authPass || '');
      authToken = expand(collection.authToken || '');
      authKey = expand(collection.authKey || '');
      authValue = expand(collection.authValue || '');
      authApiKeyIn = collection.authApiKeyIn || 'header';
    } else {
      authType = 'none';
    }
  }
  const next = headers.map((h) => ({ ...h }));
  const upsert = (key: string, value: string) => {
    const i = next.findIndex((h) => h.key.toLowerCase() === key.toLowerCase());
    if (i >= 0) next[i] = { ...next[i], key, value };
    else next.push({ key, value });
  };
  if (authType === 'basic' && authUser) upsert('Authorization', `Basic ${encodeUtf8Base64(`${authUser}:${authPass}`)}`);
  else if (authType === 'bearer' && authToken) upsert('Authorization', `Bearer ${authToken}`);
  else if (authType === 'apikey' && authKey && authApiKeyIn !== 'query') upsert(authKey, authValue);
  return next;
}
