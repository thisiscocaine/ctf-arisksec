import { config } from '../config';
let csrfToken = '';
export function rememberCsrf(value:string) { csrfToken = value || ''; }
export function clearCsrf() { csrfToken = ''; }
export async function csrfForApi():Promise<string> {
  if (csrfToken) return csrfToken;
  const response = await fetch(`${config.apiBase}/auth/session`,{credentials:'include',headers:{Accept:'application/json'}});
  if (!response.ok) throw new Error('Your secure session has expired. Sign in again.');
  const payload = await response.json();
  csrfToken = payload.csrfToken || '';
  if (!csrfToken) throw new Error('The API session did not return a CSRF token.');
  return csrfToken;
}
export async function graphQL<T>(query:string,variables:Record<string,unknown>={}) : Promise<T> {
  const csrf = await csrfForApi();
  const response = await fetch(`${config.apiBase}/graphql`,{
    method:'POST', credentials:'include', headers:{'Content-Type':'application/json',Accept:'application/json','X-CSRF-Token':csrf},
    body:JSON.stringify({query,variables})
  });
  const payload = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(payload.error || `API request failed (${response.status}).`);
  if (payload.errors?.length) throw new Error(payload.errors[0].message || 'GraphQL request failed.');
  return payload.data as T;
}
