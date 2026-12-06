import { type ProviderAdapter } from '../types.js';
/**
 * MiMo speech adapter.
 *
 * `POST {baseURL}/chat/completions` with an `api-key` header; the response is
 * JSON and carries base64 audio, decoded and magic-byte validated here.
 */
export declare const mimoAdapter: ProviderAdapter;
