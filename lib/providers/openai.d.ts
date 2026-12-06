import { type ProviderAdapter } from '../types.js';
/**
 * OpenAI-compatible speech adapter.
 *
 * `POST {baseURL}/audio/speech` with a Bearer token; the response body is the
 * audio file itself, so it is validated by magic bytes before it is returned.
 */
export declare const openaiAdapter: ProviderAdapter;
